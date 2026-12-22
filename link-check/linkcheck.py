#!/usr/bin/env python3
"""Finds the dead links on a website and puts them in a spreadsheet.

    python3 linkcheck.py https://example.com
    python3 linkcheck.py links.txt

Needs Python 3.9 or newer. Nothing to install.
"""

import argparse
import csv
import html
import http.client
import ipaddress
import json
import os
import re
import signal
import socket
import ssl
import threading
import time
import urllib.error
import urllib.request
import zipfile
import zlib
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urljoin, urlsplit, urlunsplit
from xml.sax.saxutils import escape, quoteattr

NAME = 'LinkCheck'
HEADERS = {'User-Agent': f'Mozilla/5.0 (compatible; {NAME}/1.0)', 'Accept': 'text/html,*/*;q=0.8', 'Accept-Language': 'en'}
KINDS = ['Dead', 'Check by hand', 'Moved', 'Slow']
ADVICE = ['Fix or remove these.', "The site blocks link checkers or gives an unclear answer. Open these yourself.", 'These still work. Swap in the new address when you can.', 'These opened slowly every time.']

# Opening these would do something, like fill a cart or log someone out. They're never followed.
ACTIONS = re.compile(r'(?i)[?&](?:replytocom|add-to-cart|remove_item|action|share|like_comment|_wpnonce|logout|unsubscribe)=|/(?:wp-login|wp-admin|xmlrpc|logout|signout)\b')
# Share buttons and map boxes are different on every page and can't really break.
SHARE = re.compile(r'(?i)//(?:www\.|m\.|web\.)?(?:facebook\.com/(?:sharer|share\.php|dialog)|(?:twitter|x)\.com/(?:intent|share)|pinterest\.[a-z.]+/pin/create|linkedin\.com/(?:shareArticle|sharing)|reddit\.com/submit|tumblr\.com/(?:share|widgets/share)|t\.me/share|wa\.me/\?|api\.whatsapp\.com/send|getpocket\.com/(?:save|edit)|bufferapp\.com/add|share\.flipboard\.com|google\.[a-z.]+/maps/embed)')
# Short links and affiliate links redirect on purpose, so they're never called moved.
REDIRECTORS = tuple('bit.ly tinyurl.com t.co amzn.to a.co ow.ly buff.ly is.gd rebrand.ly lnkd.in fb.me youtu.be geni.us tidd.ly awin1.com shareasale.com linksynergy.com anrdoezrs.net dpbolvw.net jdoqocy.com kqzyfj.com tkqlhce.com prf.hn pxf.io sjv.io rstyle.me cutt.ly goo.gl g.co gyg.me amzn.eu amzn.asia pin.it shrsl.com skimresources.com viglink.com tp.media tp.st'.split())
NOT_A_PAGE = re.compile(r'(?i)\.(?:jpe?g|png|gif|webp|avif|svg|ico|bmp|pdf|zip|gz|rar|mp3|m4a|wav|mp4|mov|webm|docx?|xlsx?|pptx?|css|js|json|xml|rss|txt|csv|epub|gpx|kml|ics|woff2?|exe|dmg|apk)$')
LISTING = re.compile(r'(?i)/(?:page|tags?|category|categories|author|archives?|search)/|/\d{4}/(?:\d{1,2}/)?$')
GONE = re.compile(r"(?i)(?:^|[|:!?\u00b7\u00bb\u2013\u2014-]\s*)\W*(?:(?:the|this|that|your|sorry,?|oops,?) )*(?:(?:error\W*)?404(?:\W*$|\W*(?:not found|error|page|file)\b|\s*[|:\u2013\u2014-])|(?:page|post|content|listing|video|file) (?:(?:was |is |could |can)?\s?not|can't|couldn't|wasn't|isn't) (?:be )?found\b|not found\W*(?:$|[|:\u2013\u2014-]))")
MAYBE_GONE = re.compile(r"(?i)\bno longer (?:exists|available)|\bdoes(?:n't| not) exist\b|\bnothing (?:was )?found\b|\b(?:page|post|listing|video) (?:isn't|is not) available\b")
# A page this small that says one of these is what's left when a site goes away.
PARKED = re.compile(r"""(?i)location\.href\s*=\s*["']/lander["']|sedoparking|parkingcrew|namebright|directnic parking|\bbuy this domain|\bdomain(?: name)? (?:is |may be |has )?(?:currently )?(?:available for sale|for sale|parked|expired|not available)""")
# Some shops stop a checker with a "are you human" page and still call it 200 OK.
WALL = re.compile(r"(?i)click the button below to continue shopping|enter the characters you see below|(?:verify|confirm|make sure) (?:that )?you(?:'re| are) (?:a )?(?:human|not a (?:ro)?bot)")
SELLER = re.compile(r'(?i)//(?:[\w-]+\.)*(?:hugedomains\.com|afternic\.com|dan\.com|sedo\.com|buydomains\.com|atom\.com|godaddy\.com/forsale)(?:/|$)')
MADE_UP = 'linkcheck-made-up-page'
SIGN_IN = re.compile(r'(?i)/(?:log-?in|sign-?in|signup|sso|auth)\b')


# ---------------------------------------------------------------- addresses

def address(raw, base):
    """The full address a browser would open. None if it isn't a web page, ValueError if it makes no sense."""
    parts = urlsplit(urljoin(base, re.sub(r'[\t\r\n]', '', raw).strip()))
    if parts.scheme not in ('http', 'https'):
        return None
    host = parts.hostname or ''
    if not host:
        raise ValueError('no site name')
    if ':' in host:
        host = f'[{host}]'
    elif not host.isascii():
        host = host.encode('idna').decode()
    port = parts.port
    if port and port != {'http': 80, 'https': 443}[parts.scheme]:
        host += f':{port}'
    keep = "/%:@!$&'()*+,;=~"
    return urlunsplit((parts.scheme, host, quote(parts.path or '/', safe=keep), quote(parts.query, safe=keep + '?'), parts.fragment))


def meant(raw):
    """The address the writer probably meant, for the usual slips."""
    raw = raw.strip()
    twice = re.match(r'(?i)(?:https?:?/*)+(https?):?/+(?=[\w-]+\.)(.+)', raw)       # http://https://site.com
    if twice:
        return f'{twice[1].lower()}://{twice[2]}'
    colon = re.match(r'(?i)(https?)(?:/+|:/?(?!/)|;/+)(?=[\w-]+\.)(.+)', raw)       # https//site.com
    if colon:
        return f'{colon[1].lower()}://{colon[2]}'
    return 'https://' + raw if re.match(r'(?i)www\.[\w-]+\.[a-z]', raw) else ''      # www.site.com


def site_of(url):
    host = urlsplit(url).netloc.lower()
    return host[4:] if host.startswith('www.') else host


def belongs_to(url, sites):
    site = site_of(url)
    return any(site == s or site.endswith('.' + s) for s in sites)


def same_page(a, b):
    """True when only http/https, www, a slash, capitals or the country (.net, .co.uk) differ."""
    def path(url):
        return re.sub(r'(?:/index\.(?:html?|php))?/*$', '', unquote(urlsplit(url).path).lower())

    def brand(url):
        names = site_of(url).split('.')
        return names[-3 if len(names) > 2 and len(names[-2]) <= 3 else -2] if len(names) > 1 else names[0]
    if site_of(a) != site_of(b):
        return brand(a) == brand(b) and path(a) == path(b)
    return path(a) == path(b) and (path(a) != '' or urlsplit(a).query == urlsplit(b).query)


def is_home(url):
    """True for a front page, also with a referral code on the end. ?p=12 is a post, so that doesn't count."""
    parts = urlsplit(url)
    return not re.search(r'(?:^|&)(?:p|page_id|attachment_id|id|s|q)=', parts.query) and bool(re.fullmatch(r'/?(?:[a-z]{2}(?:[-_][a-z]{2})?/?)?(?:index\.\w+)?', parts.path.lower()))


def words(text):
    return set(re.findall(r'\w{4,}', unquote(text).lower()))


def is_private(url):
    host = urlsplit(url).hostname or ''
    if host == 'localhost' or host.endswith(('.localhost', '.local', '.test', '.internal')):
        return True
    try:
        return not ipaddress.ip_address(host).is_global
    except ValueError:
        return False


def video(url):
    """YouTube says 200 OK for videos that are gone. This gives the address of a lookup that tells the truth."""
    parts = urlsplit(url)
    if belongs_to(url, ['youtu.be']):
        found = parts.path.strip('/')
    elif belongs_to(url, ['youtube.com', 'youtube-nocookie.com']):
        found = parse_qs(parts.query).get('v', [''])[0] if parts.path == '/watch' else (re.match(r'/(?:embed|shorts|live|v)/([\w-]+)', parts.path) or ['', ''])[1]
    else:
        vimeo = belongs_to(url, ['vimeo.com']) and re.fullmatch(r'/(?:video/)?(\d+)(?:/(\w+))?/?', parts.path)
        if not vimeo:
            return ''
        key = vimeo[2] or parse_qs(parts.query).get('h', [''])[0]
        return 'https://vimeo.com/api/oembed.json?url=' + quote(f'https://vimeo.com/{vimeo[1]}' + (f'/{key}' if key else ''), safe='')
    if not re.fullmatch(r'[\w-]{11}', found) or found == 'videoseries':
        return ''
    return 'https://www.youtube.com/oembed?format=json&url=' + quote('https://www.youtube.com/watch?v=' + found, safe='')


# ---------------------------------------------------------------- one page

class Page(HTMLParser):
    """The title, the section names and every link a visitor can click or see."""

    SEEN = {'img': 'Picture', 'iframe': 'Embed', 'embed': 'Embed', 'video': 'Video', 'audio': 'Audio', 'source': 'Media'}

    def __init__(self, url, markup):
        super().__init__(convert_charrefs=True)
        self.base, self.links, self.ids = url, [], set()   # links: (address as written, text)
        self.text = {'title': '', 'h1': ''}
        self.inside = self.link = None
        try:
            self.feed(markup)
            self.close()
        except (AssertionError, NotImplementedError, ValueError):
            pass  # too broken for Python's reader, so what came before it has to do
        self.end_link()

    def end_link(self):
        if self.link:
            href, words, label = self.link
            self.links.append((href, ' '.join(''.join(words).split()) or label))
            self.link = None

    def handle_starttag(self, tag, attrs):
        a = {}
        for key, value in attrs:
            a.setdefault(key, value or '')
        self.ids.update(x for x in (a.get('id'), a.get('name') if tag == 'a' else '') if x)
        if tag == 'base' and a.get('href'):
            self.base = urljoin(self.base, a['href'])
        elif tag in ('a', 'area') and 'href' in a:
            self.end_link()  # somebody forgot a closing tag
            self.link = [a['href'], [], a.get('aria-label') or a.get('title') or a.get('alt', '')]
            if tag == 'area':
                self.end_link()
        elif tag in self.SEEN:
            src, alt = a.get('src', ''), a.get('alt') or a.get('title', '')
            if not src or src.startswith('data:'):  # pictures that load as you scroll
                src = a.get('data-src') or a.get('data-lazy-src', '')
            if src:
                self.links.append((src, f'{self.SEEN[tag]}: {alt}' if alt else self.SEEN[tag]))
            if self.link and tag == 'img':
                self.link[1].append(f' {alt or "picture"} ')
        elif tag in self.text and not self.text[tag]:
            self.inside = tag

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == 'a':
            self.end_link()
        elif tag == self.inside:
            self.inside = None

    def handle_data(self, data):
        if self.link:
            self.link[1].append(data)
        if self.inside:
            self.text[self.inside] += data


# ---------------------------------------------------------------- asking a site

@dataclass
class Answer:
    url: str                                   # where the link ended up
    code: int = 0                              # 0 when nothing answered
    hops: list = field(default_factory=list)   # (code, next address) for each redirect on the way
    text: str = ''
    seconds: float = 0
    error: str = ''
    detail: str = ''
    wait: float = 0                            # how long the site asked us to stay away


class Stay(urllib.request.HTTPRedirectHandler):
    """Stops urllib from following redirects, so every hop can be looked at."""

    def redirect_request(self, *args):
        return None


def trouble(error):
    """Sorts Python's network errors into the few kinds that matter here."""
    reason = getattr(error, 'reason', error)
    if isinstance(reason, socket.gaierror):
        return 'dns' if reason.errno in (socket.EAI_NONAME, getattr(socket, 'EAI_NODATA', None)) else 'lookup'
    if isinstance(reason, ssl.SSLCertVerificationError):
        return 'certificate'
    if isinstance(reason, (socket.timeout, TimeoutError)) or 'timed out' in str(reason):
        return 'timeout'
    if isinstance(reason, ssl.SSLError):
        return 'secure'
    if isinstance(reason, ConnectionRefusedError):
        return 'refused'
    if isinstance(reason, (http.client.InvalidURL, UnicodeError, ValueError)):
        return 'address'
    return 'broken'


def fetch(url, timeout=20, limit=65536):
    """Asks for one page and follows redirects. Only text is read, and only the first part of it."""
    here, hops = url, []
    opener = urllib.request.build_opener(Stay, urllib.request.HTTPCookieProcessor())
    start = time.monotonic()
    try:
        while True:
            try:
                r = opener.open(urllib.request.Request(here, headers=HEADERS), timeout=timeout)
            except urllib.error.HTTPError as e:
                r = e
            seconds = time.monotonic() - start
            try:
                to = r.headers.get('Location')
                if r.code in (301, 302, 303, 307, 308) and to:
                    if len(hops) == 10:
                        return Answer(here, r.code, hops, error='loop')
                    if not to.isascii():
                        to = to.encode('latin-1', 'replace').decode('utf-8', 'replace')
                    here = address(to, here)
                    if here is None:
                        return Answer(to, r.code, hops, error='app')
                    hops.append((r.code, here))
                    if is_private(here) and not is_private(url):
                        return Answer(here, r.code, hops, error='private')
                    continue
                kind, text = r.headers.get_content_type(), ''
                if kind.startswith('text/') or 'xml' in kind or 'json' in kind or here.endswith('.gz'):
                    text = decode(read(r, limit, start + 3 * timeout), r.headers)
                wait = r.headers.get('Retry-After', '')
                return Answer(here, r.code, hops, text, seconds, wait=float(wait) if wait.isdigit() else 0)
            finally:
                r.close()
    except (OSError, http.client.HTTPException, UnicodeError, ValueError) as e:
        reason = getattr(e, 'reason', e)
        return Answer(here, 0, hops, seconds=time.monotonic() - start, error=trouble(e), detail=getattr(reason, 'verify_message', ''))


def read(r, limit, until):
    parts, size = [], 0
    while size < limit and time.monotonic() < until:
        part = r.read(min(65536, limit - size))
        if not part:
            break
        parts.append(part)
        size += len(part)
    return b''.join(parts)


def decode(body, headers):
    if body[:2] == b'\x1f\x8b':  # gzip, whether the site mentioned it or not
        try:
            body = zlib.decompressobj(31).decompress(body)
        except zlib.error:
            return ''
    named = re.search(rb'(?i)<meta[^>]+charset=["\']?([\w-]+)', body[:4096])
    for charset in (headers.get_content_charset(), named and named[1].decode(), 'utf-8'):
        try:
            return body.decode(charset, 'replace')
        except (LookupError, TypeError):
            pass


class Pace:
    """Leaves a gap between two requests to the same site."""

    def __init__(self, gap):
        self.gap, self.next, self.lock = gap, {}, threading.Lock()

    def wait(self, url, gap=0):
        host = urlsplit(url).netloc
        with self.lock:
            now = time.monotonic()
            turn = max(now, self.next.get(host, 0))
            self.next[host] = turn + max(gap, self.gap)
        time.sleep(turn - now)


class Robots:
    """What robots.txt asks of us. The longest matching rule wins, and a tie means yes."""

    def __init__(self, text=''):
        groups, names, naming = {}, [], False
        self.sitemaps, self.rules, self.delay = [], [], 0
        for line in text.splitlines():
            key, _, value = line.split('#')[0].partition(':')
            key, value = key.strip().lower(), value.strip()
            if key == 'user-agent':
                names = names + [value.lower()] if naming else [value.lower()]
                groups.setdefault(value.lower(), [])
                naming = True
            elif key == 'sitemap':
                self.sitemaps.append(value)
            elif key in ('allow', 'disallow', 'crawl-delay'):
                naming = False
                for name in names:
                    groups[name].append((key, value))
        for key, value in groups.get(NAME.lower(), groups.get('*', [])):
            if key == 'crawl-delay':
                self.delay = min(10, float(value)) if re.fullmatch(r'\d+(?:\.\d+)?', value) else 0
            elif value:
                rule = re.escape(value).replace(r'\*', '.*')
                self.rules.append((len(value), key == 'allow', re.compile(rule[:-2] + '$' if rule.endswith(r'\$') else rule)))

    def allows(self, url):
        parts = urlsplit(url)
        path = parts.path + ('?' + parts.query if parts.query else '')
        return max(((size, yes) for size, yes, rule in self.rules if rule.match(path)), default=(0, True))[1]


def title(a):
    found = re.search(r'(?is)<title[^>]*>(.*?)</title>', a.text)
    return html.unescape(found[1]) if found else ''


# ---------------------------------------------------------------- what an answer means

@dataclass
class Verdict:
    kind: str = ''        # one of KINDS, or nothing when the link is fine
    why: str = ''
    better: str = ''      # the address to use instead
    again: bool = False   # worth another try later


ERRORS = {
    'dns': ('Dead', "This site doesn't exist any more.", True),
    'refused': ('Dead', "The site doesn't answer.", True),
    'address': ('Dead', "The address is written wrong, so it can't open.", False),
    'private': ('Dead', "It points at a private computer, so visitors can't open it.", False),
    'loop': ('Dead', 'It keeps redirecting in a circle.', False),
    'lookup': ('Check by hand', "The site's address couldn't be looked up just now.", True),
    'timeout': ('Check by hand', 'No answer in time. Open it in a browser.', True),
    'broken': ('Check by hand', 'The site hung up without an answer. Open it in a browser.', True),
    'secure': ('Check by hand', "This computer couldn't make a secure connection. Open it in a browser.", False),
    'certificate': ('Check by hand', 'The security certificate has a problem, so visitors may see a warning', False),
    'app': ('Check by hand', "It opens an app instead of a web page.", False),
    'offline': ('Check by hand', 'Your internet was down when this was checked.', True),
}


def judge(link, a, own='', slow=10):
    if a.error:
        kind, why, again = ERRORS[a.error]
        if a.error == 'certificate':
            why += f' ({a.detail}).' if a.detail else '.'
        return Verdict(kind, why, again=again)
    on_purpose = belongs_to(link, REDIRECTORS) or (site_of(link) == own and site_of(a.url) != own)
    if SELLER.search(a.url) and not SELLER.search(link) and not on_purpose:
        return Verdict('Dead', 'The site is gone. Its address is for sale.')
    if video(link):
        if a.code in (400, 404):
            return Verdict('Dead', 'The video was taken down.')
        if a.code in (401, 403):
            return Verdict('Check by hand', "The video is private or can't be shown on other sites.")
    if a.code in (404, 410):
        return Verdict('Dead', f'The page is gone ({a.code}).')
    if a.code in (400, 414, 422):
        return Verdict('Dead', f'The site rejects this address ({a.code}).')
    if 500 <= a.code < 600:
        return Verdict('Check by hand', f'The server has a problem ({a.code}). It may come back.', again=True)
    if a.code == 202 or a.code >= 400:
        return Verdict('Check by hand', f"The site won't answer a link checker ({a.code}). Open it in a browser.", again=a.code in (408, 429))
    if a.code >= 300:
        return Verdict('Check by hand', 'It redirects, but the site forgot to say where to.')

    if '<' in a.text and len(a.text) < 20_000 and site_of(link) != own and PARKED.search(a.text):
        return Verdict('Dead', "The site is gone. There's only a placeholder left.")
    if len(a.text) < 20_000 and WALL.search(a.text):
        return Verdict('Check by hand', "The site won't answer a link checker. Open it in a browser.", again=True)
    if '<' in a.text and not video(link):
        page = Page(a.url, a.text)
        said = [' '.join(t.split()) for t in page.text.values()]
        if any(GONE.search(t) for t in said):
            return Verdict('Dead', "The page opens, but it says it can't be found.")
        maybe = next((t for t in said if MAYBE_GONE.search(t)), '')
        if maybe:
            return Verdict('Check by hand', f'It opens, but the page says "{maybe[:120]}".')
    if a.hops:
        if is_home(a.url) and not is_home(link) and not on_purpose:
            return Verdict('Check by hand', 'It opens a home page now, so the page you linked is probably gone.')
        if SIGN_IN.search(a.url) and not SIGN_IN.search(link):
            return Verdict('Check by hand', 'It asks visitors to sign in.')
        moved = link
        for code, to in a.hops:
            if code not in (301, 308):
                break
            moved = to
        if not same_page(link, moved) and not on_purpose:
            lost = parse_qs(urlsplit(link).query).keys() - parse_qs(urlsplit(moved).query).keys()
            code = f' The new address drops "{min(lost)}=", so check that you still get credit if this is an affiliate link.' if lost else ''
            return Verdict('Moved', 'It moved for good. The old address still works for now.' + code, better=moved)
    if a.seconds > slow:
        return Verdict('Slow', f'It took {a.seconds:.0f} seconds to open, more than once.', again=True)
    return Verdict()


# ---------------------------------------------------------------- the whole site

@dataclass
class Place:
    page: str
    text: str
    raw: str


class Checker:
    def __init__(self, options, say=print):
        self.o, self.say = options, say
        self.pace = Pace(options.delay)
        self.own = ''              # the site being checked, empty for a list
        self.start = ''
        self.pages = {}            # address -> Page
        self.answers = {}          # pages that were already opened while reading the site
        self.where = {}            # link -> [Place]
        self.verdicts = {}         # link -> Verdict
        self.sections = []         # (page, section name, Place)
        self.robots = Robots()
        self.says_yes = {}         # site -> words in its title for a page that can't exist, or False if it says no
        self.titles = {}
        self.kept_out = set()      # pages the site asks crawlers to leave alone
        self.unread = set()        # pages that wouldn't open, so nobody knows what they link to
        self.left = 0              # pages found but not read, because of --pages
        self.rest = self.looked = 0

    def get(self, url, limit=65536, gap=0):
        self.pace.wait(url, gap)
        return fetch(url, self.o.timeout, limit)

    def note(self, link, page, text, raw):
        self.where.setdefault(link, []).append(Place(page, text, raw))

    def read_list(self, name, text):
        lines = text.splitlines()
        if name.lower().endswith('.csv'):
            lines = [' '.join(row) for row in csv.reader(lines)]
        for number, line in enumerate(lines, 1):
            for raw in re.findall(r'(?i)https?://(?:\([^\s()"<>|]*\)|[^\s()"<>|\]`])+', line):
                raw = raw.rstrip(".,;:!?*_'")
                try:
                    self.note(address(raw, raw).partition('#')[0], f'{name}, line {number}', '', raw)
                except (UnicodeError, ValueError):
                    self.note(raw, f'{name}, line {number}', '', raw)
                    self.verdicts[raw] = Verdict('Dead', ERRORS['address'][1], meant(raw))

    def read_site(self, start):
        first = self.get(start)
        if first.error or first.code != 200:
            raise SystemExit(f"Can't open {start}. {judge(start, first).why}\nIf it's your own site, make sure it lets {NAME} in.")
        self.start, self.own = address(first.url, first.url).partition('#')[0], site_of(first.url)
        answer = self.get(urljoin(self.start, '/robots.txt'), 500_000)
        robots = self.robots = Robots(answer.text if answer.code == 200 else '')
        queue = deque([self.start])
        seen = {self.start}
        for url in self.sitemap(robots.sitemaps or [urljoin(self.start, '/sitemap.xml')], robots.delay):
            if url not in seen:
                seen.add(url)
                queue.append(url)

        while queue and len(self.pages) < self.o.pages:
            url = queue.popleft()
            if not robots.allows(url):
                self.kept_out.add(url)
                continue
            a = self.answers[url] = self.get(url, 3_000_000, robots.delay)
            if a.error or a.code == 429 or a.code >= 500:
                if url not in self.unread:
                    self.unread.add(url)
                    queue.append(url)  # one more try, later
                continue
            self.unread.discard(url)
            if a.code != 200 or '<' not in a.text or site_of(a.url) != self.own:
                continue
            if a.hops and a.url in seen:
                continue  # it leads to a page that gets read anyway
            seen.add(a.url)
            page = self.pages[a.url] = Page(a.url, a.text)
            a.text = a.text[:65536]
            for raw, text in page.links:
                try:
                    full = address(raw, page.base)
                except (UnicodeError, ValueError):
                    self.note(raw, a.url, text, raw)
                    self.verdicts[raw] = Verdict('Dead', ERRORS['address'][1], meant(raw))
                    continue
                if full is None or SHARE.search(full):
                    continue
                link, _, section = full.partition('#')
                inside = site_of(link) == self.own
                if inside and ACTIONS.search(link):
                    continue
                if inside and section:
                    self.sections.append((link, section, Place(a.url, text, raw)))
                if raw.strip().startswith('#'):
                    continue
                self.note(link, a.url, text, raw)
                if inside and link not in seen and not NOT_A_PAGE.search(urlsplit(link).path):
                    seen.add(link)
                    queue.append(link)
            if len(self.pages) % 25 == 0:
                self.say(f'  {len(self.pages)} pages read, {len(self.where)} links found, {len(queue)} pages to go')
        self.left = sum(1 for url in queue if robots.allows(url))

    def sitemap(self, todo, gap):
        """Pages the site lists for search engines. Old posts are often linked from nowhere else."""
        found, done = [], set()
        todo = list(todo)
        while todo and len(done) < 50:
            url = todo.pop(0)
            if url in done:
                continue
            done.add(url)
            text = self.get(url, 10_000_000, gap).text
            places = [html.unescape(x.strip()) for x in re.findall(r'(?s)<loc>\s*(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?\s*</loc>', text)]
            if '<sitemapindex' in text:
                todo += places
                continue
            for place in places:
                try:
                    place = address(place, url)
                except (UnicodeError, ValueError):
                    continue
                if place and site_of(place) == self.own and not NOT_A_PAGE.search(urlsplit(place).path):
                    found.append(place)
        return found

    def visit(self, links):
        """Checks the links to one site. Then it asks for a page that can't exist, because some sites say OK to anything."""
        found = {link: self.look(link) for link in links}
        opened = [x for x in links if found[x].kind in ('', 'Moved', 'Slow') and not is_home(x) and not video(x)]
        host = urlsplit(video(links[0]) or links[0]).netloc
        if opened and host not in self.says_yes:
            fake = urljoin(opened[0].split('?')[0].rstrip('/'), MADE_UP)
            a = self.get(fake)
            self.says_yes[host] = judge(fake, a, self.own).kind in ('', 'Moved', 'Slow') and {'?'} | words(title(a))
        if opened and self.says_yes[host] and site_of(opened[0]) != self.own:
            for x in opened:
                if (words(self.titles.get(x, '')) - self.says_yes[host]) & words(urlsplit(x).path):
                    continue  # the title names what the link is about, so it's the real page
                found[x] = Verdict('Check by hand', 'This site says OK to any address, even a made-up one. Open it in a browser.', found[x].better)
        return found

    def look(self, link):
        self.looked += 1
        if self.looked % 100 == 0:
            self.say(f'  {self.looked} checked')
        try:
            return self.open(link)
        except Exception as e:  # one odd link shouldn't cost the whole run
            return Verdict('Check by hand', f'The checker tripped over this one ({type(e).__name__}). Open it in a browser.')

    def open(self, link):
        inside = bool(self.own) and site_of(link) == self.own
        if inside and not self.robots.allows(link):
            self.kept_out.add(link)
            return Verdict()
        if is_private(link) and not self.o.private and not is_private(self.start):
            return Verdict(*ERRORS['private'][:2])
        a = self.answers.pop(link, None)
        if a is None:
            a = self.get(video(link) or link, gap=self.robots.delay if inside else 0)
        if a.error == 'dns' and not self.online():
            a.error = 'offline'
        self.titles[link] = title(a)
        verdict = judge(link, a, self.own, self.o.slow)
        self.rest = max(self.rest, min(60, a.wait))
        return verdict

    def online(self):
        try:
            return bool(socket.getaddrinfo(urlsplit(self.start).hostname or 'example.com', 443))
        except OSError:
            return False

    def check(self):
        self.where = {link: places for link, places in self.where.items() if link in self.verdicts or not belongs_to(link, self.o.skip)}
        todo = [link for link in self.where if link not in self.verdicts]
        for turn in range(3):
            if not todo:
                break
            self.rest = self.o.rest
            sites = {}
            for link in todo:
                sites.setdefault(urlsplit(video(link) or link).netloc, []).append(link)
            if turn == 0:
                self.say(f'Checking {len(todo)} links on {len(sites)} sites')
            # Different sites at the same time, but each site gets one request at a time.
            with ThreadPoolExecutor(8) as pool:
                for done in pool.map(self.visit, sites.values()):
                    self.verdicts.update(done)
            todo = [link for link in todo if self.verdicts[link].again]
            if todo and turn < 2:
                self.say(f'Trying {len(todo)} again after a short break')
                time.sleep(self.rest)

        for link, places in self.where.items():
            verdict = self.verdicts[link]
            if verdict.kind == 'Dead' and not verdict.better:
                verdict.better = next(filter(None, (meant(p.raw) for p in places)), '')
                if verdict.better:
                    verdict.why = 'The start of the address is wrong, so it goes nowhere.'
        for link, section, place in self.sections:
            page = self.pages.get(link)
            if page and section != 'top' and not section.startswith(('!', '/', ':~:')) and not {section, unquote(section)} & page.ids:
                self.note(f'{link}#{section}', place.page, place.text, place.raw)
                self.verdicts[f'{link}#{section}'] = Verdict('Check by hand', f'The page is there, but it has no section called "{unquote(section)}".')

    def saved_copy(self, link):
        """The newest good copy on the Internet Archive. It looks at one copy a year and skips the tiny ones, because those show the placeholder that came after."""
        ask = 'https://web.archive.org/cdx/search/cdx?output=json&fl=timestamp,length&filter=statuscode:200&collapse=timestamp:4&url='
        try:
            copies = [(int(size), when) for when, size in json.loads(self.get(ask + quote(link, safe=''), gap=1.5).text)[1:]]
        except (ValueError, TypeError):
            return ''
        good = [when for size, when in copies if size * 2 >= max(copies)[0]]
        return f'https://web.archive.org/web/{max(good)}/{link}' if good else ''

    def problems(self):
        """One row per bad link, with the best page to fix it on."""
        rows = []
        for link, places in self.where.items():
            v = self.verdicts[link]
            if not v.kind:
                continue
            pages = {p.page for p in places}
            everywhere = len(self.pages) >= 5 and len(pages) > len(self.pages) / 2
            best = min(places, key=lambda p: ((p.page == self.start) != everywhere, bool(LISTING.search(p.page)), -len(p.page)))
            why = v.why + (' It sits in the menu, sidebar or footer.' if everywhere else '')
            rows.append([v.kind, link, best.text, best.page, len(pages), why, v.better])
        # Links to open by hand are grouped by site, the rest by how many pages they're on.
        rows.sort(key=lambda r: (KINDS.index(r[0]), 0 if r[0] == KINDS[1] else -r[4], site_of(r[1]) if r[0] == KINDS[1] else r[3], r[1]))
        return rows


# ---------------------------------------------------------------- the spreadsheet

def clean(value):
    return re.sub('[^\t\n\r\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]', '', str(value))[:32000]


# Excel complains about a whole file when one clickable address is odd, so odd ones stay plain text.
CLICKABLE = re.compile(r"(?a)https?://[\w.:-]+(?:[/?#][\w/%:@!$&'()*+,;=~.?#-]*)?")


def workbook(path, sheets):
    """Writes a plain .xlsx. Each sheet is (name, column widths, rows), and the first row is the header."""
    ink, paper = ['B3261E', '6B3A8F', '205F96', '8A4B00'], ['FBE4E2', 'F1E6F7', 'E1EDF8', 'FCEBD3']
    fonts = ['<font><sz val="10"/><name val="Arial"/></font>', '<font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Arial"/></font>', '<font><u/><color rgb="FF205F96"/><sz val="10"/><name val="Arial"/></font>']
    fonts += [f'<font><b/><color rgb="FF{c}"/><sz val="10"/><name val="Arial"/></font>' for c in ink]
    fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'] + [f'<fill><patternFill patternType="solid"><fgColor rgb="FF{c}"/></patternFill></fill>' for c in ['1F6B43'] + paper]
    top = '<alignment vertical="top" wrapText="1"/>'
    styles = [(0, 0), (1, 2), (2, 0)] + [(3 + i, 3 + i) for i in range(4)]
    ns = 'http://schemas.openxmlformats.org'
    main, rel = f'xmlns="{ns}/spreadsheetml/2006/main"', f'{ns}/officeDocument/2006/relationships'
    head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        def add(name, xml):
            z.writestr(name, head + xml)
        numbers = range(1, len(sheets) + 1)
        add('[Content_Types].xml', f'<Types xmlns="{ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + ''.join(f'<Override PartName="/xl/worksheets/sheet{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for n in numbers) + '</Types>')
        add('_rels/.rels', f'<Relationships xmlns="{ns}/package/2006/relationships"><Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        add('xl/workbook.xml', f'<workbook {main} xmlns:r="{rel}"><sheets>' + ''.join(f'<sheet name={quoteattr(s[0])} sheetId="{n}" r:id="rId{n}"/>' for n, s in zip(numbers, sheets)) + '</sheets></workbook>')
        add('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{ns}/package/2006/relationships">' + ''.join(f'<Relationship Id="rId{n}" Type="{rel}/worksheet" Target="worksheets/sheet{n}.xml"/>' for n in numbers) + f'<Relationship Id="rId{len(sheets) + 1}" Type="{rel}/styles" Target="styles.xml"/></Relationships>')
        add('xl/styles.xml', f'<styleSheet {main}><fonts count="{len(fonts)}">{"".join(fonts)}</fonts><fills count="{len(fills)}">{"".join(fills)}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="{len(styles)}">' + ''.join(f'<xf fontId="{f}" fillId="{p}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">{top}</xf>' for f, p in styles) + '</cellXfs></styleSheet>')
        for n, (name, widths, rows) in zip(numbers, sheets):
            body, links = [], []
            for y, row in enumerate(rows, 1):
                cells = []
                for x, value in enumerate(row):
                    at = f'{chr(65 + x)}{y}'
                    if isinstance(value, int):
                        cells.append(f'<c r="{at}" s="0"><v>{value}</v></c>')
                        continue
                    value = clean(value)
                    web = y > 1 and CLICKABLE.fullmatch(value) and len(value) < 2000 and len(links) < 60000
                    if web:
                        links.append((at, value))
                    style = 1 if y == 1 else 2 if web else 3 + KINDS.index(value) if x == 0 and value in KINDS else 0
                    cells.append(f'<c r="{at}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{escape(value)}</t></is></c>')
                body.append(f'<row r="{y}">{"".join(cells)}</row>')
            last = f'{chr(64 + len(rows[0]))}{len(rows)}'
            first = ' tabSelected="1"' if n == 1 else ''
            add(f'xl/worksheets/sheet{n}.xml', f'<worksheet {main} xmlns:r="{rel}"><sheetViews><sheetView workbookViewId="0"{first}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + ''.join(f'<col min="{i}" max="{i}" width="{w}" customWidth="1"/>' for i, w in enumerate(widths, 1)) + f'</cols><sheetData>{"".join(body)}</sheetData>' + (f'<autoFilter ref="A1:{last}"/>' if len(rows) > 1 and len(rows[0]) > 2 else '') + ('<hyperlinks>' + ''.join(f'<hyperlink ref="{at}" r:id="rId{i}"/>' for i, (at, _) in enumerate(links, 1)) + '</hyperlinks>' if links else '') + '</worksheet>')
            if links:
                add(f'xl/worksheets/_rels/sheet{n}.xml.rels', f'<Relationships xmlns="{ns}/package/2006/relationships">' + ''.join(f'<Relationship Id="rId{i}" Type="{rel}/hyperlink" Target={quoteattr(url)} TargetMode="External"/>' for i, (_, url) in enumerate(links, 1)) + '</Relationships>')


def save(checker, path, saved=None):
    rows = checker.problems()
    header = ["What's wrong", 'Link', 'Link text', 'Page to edit', 'Pages', 'Details', 'Use this instead']
    if saved is not None:
        header.append('Saved copy')
        rows = [r + [saved.get(r[1], '')] for r in rows]
    if str(path).lower().endswith('.csv'):
        with open(path, 'w', newline='', encoding='utf-8-sig') as f:
            # A cell that starts like a formula gets a quote, because link text comes from other people.
            csv.writer(f).writerows([["'" + c if isinstance(c, str) and c[:1] in '=+-@' and c else c for c in r] for r in [header] + rows])
        return rows
    every = [["What's wrong", 'Page to edit', 'Link text', 'Link']]
    for row in rows:
        every += sorted({(row[0], p.page, p.text, row[1]) for p in checker.where[row[1]]})
    counts = Counter(r[0] for r in rows)
    about = [['About this check', ''], ['Checked', checker.start or 'A list of links'], ['Date', date.today().strftime('%B %d, %Y').replace(' 0', ' ')], ['Pages read', len(checker.pages)], ['Links checked', len(checker.where)]]
    about += [[k, f'{counts[k]}. {advice}' if counts[k] else 0] for k, advice in zip(KINDS, ADVICE)]
    if checker.left:
        about.append(['Not read', f'{checker.left} more pages were found. Run it again with a higher --pages to include them.'])
    if checker.unread:
        about.append(['Would not open', f"{len(checker.unread)} pages, so the links on them weren't checked: " + ', '.join(sorted(checker.unread)[:20])])
    if checker.kept_out:
        about.append(['Kept out', f"{len(checker.kept_out)} pages, because the site's robots.txt asks for that."])
    if checker.says_yes.get(urlsplit(checker.start).netloc):
        about.append(['Careful', "This site says OK to pages that don't exist, so some of its own dead pages may be missing here."])
    if checker.o.skip:
        about.append(['Skipped', 'Links to ' + ', '.join(checker.o.skip) + '.'])
    about.append(['Not checked', 'Share buttons, map boxes, email and phone links, and links that would do something, like add to cart.'])
    workbook(path, [('To fix', [15, 50, 28, 50, 8, 52, 50] + [50] * (saved is not None), [header] + rows), ('Every place', [15, 60, 34, 60], every), ('About', [18, 80], about)])
    return rows


def main(args=None):
    p = argparse.ArgumentParser(prog='linkcheck.py', description='Finds the dead links on a website and puts them in a spreadsheet.')
    p.add_argument('what', metavar='site-or-file', help='a website, or a text file with links in it')
    p.add_argument('--out', default='links.xlsx', help='where to save (.xlsx or .csv), links.xlsx if you leave it out')
    p.add_argument('--pages', type=int, default=1000, help='stop after this many pages (1000)')
    p.add_argument('--delay', type=float, default=0.5, help='seconds between two requests to the same site (0.5)')
    p.add_argument('--slow', type=float, default=10, help='seconds before a link counts as slow (10)')
    p.add_argument('--timeout', type=float, default=20, help='seconds before giving up on an answer (20)')
    p.add_argument('--skip', metavar='SITES', default='', help='sites to leave alone, with commas between them')
    p.add_argument('--saved', action='store_true', help='look for a saved copy of each dead page on archive.org')
    o = p.parse_args(args)
    o.rest, o.private = 20, False
    o.skip = [site_of('//' + re.sub(r'^\w+://', '', x.strip())) for x in o.skip.split(',') if x.strip()]
    if not str(o.out).lower().endswith(('.xlsx', '.csv')):
        p.error('--out has to end in .xlsx or .csv')

    checker = Checker(o)
    if Path(o.what).is_file():
        checker.read_list(Path(o.what).name, Path(o.what).read_text('utf-8', 'replace'))
    else:
        site = o.what if re.match(r'(?i)https?://', o.what) else 'https://' + o.what
        print(f'Reading {site}')
        checker.read_site(site)
    if not checker.where:
        raise SystemExit("The site's robots.txt asks link checkers to stay out." if checker.kept_out else 'No links found.')
    checker.check()
    saved = None
    if o.saved:
        dead = [r[1] for r in checker.problems() if r[0] == 'Dead' and CLICKABLE.fullmatch(r[1]) and not video(r[1]) and not is_private(r[1])]
        print(f'Looking for saved copies of {len(dead)} dead pages')
        saved = {link: checker.saved_copy(link) for link in dead}
    try:
        rows = save(checker, o.out, saved)
    except PermissionError:  # the old one is still open in Excel
        o.out = re.sub(r'(\.\w+)$', r'-new\1', o.out)
        rows = save(checker, o.out, saved)
    counts = Counter(r[0] for r in rows)
    print(f'\n{len(checker.where)} links checked' + (f' on {len(checker.pages)} pages' if checker.pages else ''))
    for kind, words in zip(KINDS, ('dead', 'to check by hand', 'moved', 'slow')):
        print(f'{counts[kind]:5} {words}')
    if checker.left:
        print(f'{checker.left} more pages were found but not read. Add --pages {len(checker.pages) + checker.left} to include them.')
    print(f'Saved {o.out}')


def stop(*_):
    print('\nStopped. Nothing was saved.', flush=True)
    os._exit(130)


if __name__ == '__main__':
    signal.signal(signal.SIGINT, stop)  # Ctrl+C stops right away, even with requests on the way
    main()
