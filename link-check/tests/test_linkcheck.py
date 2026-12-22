"""A practice site with every kind of bad link, checked from start to finish.

    python3 -m unittest discover -s tests

Everything runs on this computer. "localhost" plays the outside world.
"""
import csv
import re
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from argparse import Namespace
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import linkcheck as L

MENU = '<a href="/">Home</a> <a href="/about/">About</a> <a href="{out}/partner-gone">Our partner</a>'

PAGES = {
    '/': '<h1>Practice blog</h1><a href="/posts/rome/">Rome</a> <a href="/posts/lima">Lima</a> <a href="/posts/moody/">Moody</a> <a href="/category/food/">Food</a> <a href="/secret/plan">Plan</a> <a href="/files/menu.pdf">Menu</a> <a href="/lost-page">Lost</a>',
    '/about/': '<h1 id="team">About</h1><a href="#team">Team</a> <a href="#nobody">Nobody</a> <a href="#">Up</a> <a href="mailto:a@b.c">Mail</a> <a href="javascript:void(0)">Menu</a>',
    '/posts/rome/': '''<h1>Rome</h1>
        <a href="{out}/fine">Fine</a>
        <a href="{out}/hotel-gone">The <b>Grand</b> Hotel</a>
        <a href="{out}/moved">Moved for good</a>
        <a href="{out}/detour">A detour</a>
        <a href="{out}/deep/article">Went home</a>
        <a href="{out}/says-gone">Says it's gone</a>
        <a href="{out}/for-sale">For sale</a>
        <a href="{yes}/some/hotel">Says yes to everything</a> <a href="{yes}/">Its home page</a> <a href="{yes}/old/tents">But this title fits</a>
        <a href="{out}/moved?tag=me-20">Affiliate link that moved</a>
        <a href="{out}/no-robots-please">Blocks checkers</a>
        <a href="{out}/members">Members</a>
        <a href="{out}/circle">Circle</a>
        <a href="{out}/hiccup">Hiccup</a>
        <a href="{out}/broken">Broken</a>
        <a href="{out}/sleepy">Sleepy</a>
        <a href="{out}/hangs">Hangs</a>
        <a href="http://no-such-site.invalid/">No such site</a>
        <a href="http://127.0.0.1:{closed}/">Switched off</a>
        <a href="www.forgot-the-start.invalid/tips">Forgot https</a>
        <a href="http://https://twice.invalid/">Twice</a>
        <a href="http://[oops/">Slipped on the keyboard</a>
        <a href="{out}/caf%C3%A9 bar">Spaces</a>
        <a href="/about/#nobody">Missing section</a>
        <a href="/about/#team">Real section</a>
        <a href="/about">No slash</a>
        <a href="/go/shop">Affiliate</a>
        <img src="/pics/gone.jpg" alt="Trevi fountain"> <img src="/pics/fine.jpg">
        <img src="data:image/gif;base64,R0lGOD" data-src="/pics/lazy-gone.jpg">
        <a href="?replytocom=12">Reply</a> <a href="/shop/?add-to-cart=4">Buy</a> <a href="/wp-login.php?action=logout">Log out</a>
        <a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a>''',
    '/posts/moody/': '<h1>Moody</h1><a href="{out}/only-on-the-moody-page">Gone</a>',
    '/posts/lima': '<h1>Lima</h1><a href="{out}/hotel-gone">Hotel</a> <a href="/posts/rome/">Rome</a>',
    '/category/food/': '<h1>Food</h1><a href="{out}/hotel-gone">The Grand Hotel</a>',
    '/posts/only-in-sitemap/': '<h1>Old post</h1><a href="{out}/old-gone">Old link</a>',
    # The outside world
    '/fine': '<title>Fine</title>', '/new-place': '<title>New</title>', '/temporary': '<title>Today</title>', '/login': '<title>Sign in</title>',
    '/says-gone': '<title>Page not found | Outside</title>', '/for-sale': '<title>x</title><p>This domain is for sale!</p>', '/caf%C3%A9%20bar': '<title>Bar</title>',
}
REDIRECTS = {'/moved': (301, '/new-place'), '/moved?tag=me-20': (301, '/new-place'), '/detour': (302, '/temporary'), '/deep/article': (301, '/'), '/members': (302, '/login'), '/circle': (302, '/circle'), '/about': (301, '/about/'), '/go/shop': (301, '{out}/fine')}
CODES = {'/no-robots-please': 403, '/broken': 500}


class Practice(BaseHTTPRequestHandler):
    asked = Counter()

    def do_GET(self):
        inside = self.headers['Host'].startswith('127.')
        path = self.path
        Practice.asked[('in ' if inside else 'out ') + path] += 1
        fill = {'{out}': f'http://localhost:{self.server.server_port}', '{closed}': str(self.server.closed), '{yes}': self.server.yes, '{in}': f'http://127.0.0.1:{self.server.server_port}'}
        code, body, extra, kind = 200, PAGES.get(path), {}, 'text/html; charset=utf-8'
        if path == '/robots.txt':
            body, kind = 'User-agent: *\nDisallow: /secret/\nSitemap: {in}/map.xml', 'text/plain'
        elif path == '/map.xml':
            body, kind = '<urlset><url><loc>{in}/posts/only-in-sitemap/</loc></url></urlset>', 'text/xml'
        elif path in REDIRECTS:
            code, to = REDIRECTS[path]
            body, extra = '', {'Location': to.replace('{out}', fill['{out}'])}
        elif path in CODES:
            code, body = CODES[path], 'no'
        elif path == '/hiccup':
            code, body = (503 if Practice.asked['out /hiccup'] < 2 else 200), '<title>Back</title>'
        elif path == '/posts/moody/' and Practice.asked['in /posts/moody/'] < 2:
            code, body = 503, 'busy'
        elif path == '/sleepy':
            time.sleep(0.6)
            body = '<title>Sleepy</title>'
        elif path == '/hangs':
            time.sleep(1.6)
        elif path in ('/pics/fine.jpg', '/files/menu.pdf'):
            body, kind = 'x', 'image/jpeg'
        if body is None:
            code, body = 404, '<title>Nope</title>'
        for key, value in fill.items():
            body = body.replace(key, value)
        if inside and 'html' in kind and code == 200:
            body = MENU.replace('{out}', fill['{out}']) + body
        try:
            self.send_response(code)
            for key, value in {'Content-Type': kind, **extra}.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body.encode())
        except OSError:
            pass  # the checker gave up waiting, which is the point of /hangs

    def log_message(self, *args):
        pass


class SaysYes(BaseHTTPRequestHandler):
    """Big shops and social sites do this. Every address looks fine, even one that never existed."""

    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(b'<title>Tents and more | Shop</title>' if 'tents' in self.path else b'<title>Shop</title>')

    def log_message(self, *args):
        pass


class PracticeSite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Practice)
        spare = ThreadingHTTPServer(('127.0.0.1', 0), Practice)
        cls.server.closed = spare.server_port
        spare.server_close()  # nobody listens there now
        cls.yes_server = ThreadingHTTPServer(('127.0.0.1', 0), SaysYes)
        cls.server.yes = f'http://localhost:{cls.yes_server.server_port}'
        for server in (cls.server, cls.yes_server):
            threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.at = f'http://127.0.0.1:{cls.server.server_port}'
        cls.out = f'http://localhost:{cls.server.server_port}'
        cls.checker = L.Checker(Namespace(pages=100, delay=0, slow=0.4, timeout=1, rest=0, private=False, skip=[]), say=lambda *_: None)
        cls.checker.read_site(cls.at)
        cls.checker.check()
        cls.rows = {r[1].replace(cls.at, '').replace(cls.out, 'OUT').replace(cls.server.yes, 'YES'): r for r in cls.checker.problems()}

    @classmethod
    def tearDownClass(cls):
        for server in (cls.server, cls.yes_server):
            server.shutdown()
            server.server_close()

    def kind(self, link):
        return self.rows[link][0] if link in self.rows else 'fine'

    def test_every_link_gets_the_right_answer(self):
        expected = {
            'OUT/fine': 'fine', 'OUT/detour': 'fine', 'OUT/hiccup': 'fine', 'OUT/caf%C3%A9%20bar': 'fine', '/about': 'fine', '/go/shop': 'fine', '/pics/fine.jpg': 'fine', '/about/#team': 'fine', '/files/menu.pdf': 'fine',
            'OUT/hotel-gone': 'Dead', 'OUT/partner-gone': 'Dead', 'OUT/old-gone': 'Dead', 'OUT/only-on-the-moody-page': 'Dead', 'OUT/says-gone': 'Dead', 'OUT/for-sale': 'Dead', 'OUT/circle': 'Dead', '/lost-page': 'Dead', '/pics/gone.jpg': 'Dead', '/pics/lazy-gone.jpg': 'Dead',
            'http://no-such-site.invalid/': 'Dead', f'http://127.0.0.1:{self.server.closed}/': 'Dead', '/posts/rome/www.forgot-the-start.invalid/tips': 'Dead', 'http://https//twice.invalid/': 'Dead', 'http://[oops/': 'Dead',
            'OUT/deep/article': 'Check by hand', 'OUT/no-robots-please': 'Check by hand', 'OUT/members': 'Check by hand', 'OUT/broken': 'Check by hand', 'OUT/hangs': 'Check by hand', '/about/#nobody': 'Check by hand',
            'OUT/moved': 'Moved', 'OUT/moved?tag=me-20': 'Moved', 'OUT/sleepy': 'Slow', 'YES/some/hotel': 'Check by hand', 'YES/old/tents': 'fine', 'YES/': 'fine',
        }
        self.assertEqual({k: self.kind(k) for k in expected}, expected)
        self.assertEqual(set(self.rows) - set(expected), set(), 'reported something it should not')

    def test_moved_links_come_with_the_new_address(self):
        self.assertEqual(self.rows['OUT/moved'][6], self.out + '/new-place')
        self.assertIn('"tag="', self.rows['OUT/moved?tag=me-20'][5])
        self.assertNotIn('affiliate', self.rows['OUT/moved'][5])

    def test_slips_at_the_start_are_put_right(self):
        self.assertEqual(self.rows['/posts/rome/www.forgot-the-start.invalid/tips'][6], 'https://www.forgot-the-start.invalid/tips')
        self.assertEqual(self.rows['http://https//twice.invalid/'][6], 'https://twice.invalid/')

    def test_a_link_on_many_pages_is_one_row_with_the_best_page_to_edit(self):
        row = self.rows['OUT/hotel-gone']
        self.assertEqual((row[2], row[3], row[4]), ('The Grand Hotel', self.at + '/posts/rome/', 3))
        self.assertIn('menu, sidebar or footer', self.rows['OUT/partner-gone'][5])
        self.assertEqual(self.rows['OUT/partner-gone'][3], self.at + '/')
        self.assertEqual(self.rows['/pics/gone.jpg'][2], 'Picture: Trevi fountain')

    def test_it_stays_out_of_places_it_should(self):
        asked = Practice.asked
        for path in ('/secret/plan', '?replytocom', 'add-to-cart', 'wp-login'):
            self.assertFalse([k for k in asked if path in k], path)
        self.assertIn(self.at + '/secret/plan', self.checker.kept_out)

    def test_it_asks_once_unless_something_went_wrong(self):
        tries = {'in /posts/moody/': 2, 'out /hiccup': 2, 'out /broken': 3, 'out /sleepy': 3, 'out /hangs': 3, 'out /circle': 11}
        reached_twice = {'out /fine', 'out /new-place', 'out /', 'in /about/', 'in /'}  # directly and through a redirect, or once to find the site
        for path, times in Practice.asked.items():
            if path not in reached_twice:
                self.assertLessEqual(times, tries.get(path, 1), path)

    def test_the_spreadsheet_holds_every_problem(self):
        with tempfile.TemporaryDirectory() as folder:
            L.save(self.checker, folder + '/a.xlsx')
            L.save(self.checker, folder + '/a.csv')
            with zipfile.ZipFile(folder + '/a.xlsx') as z:
                for name in z.namelist():
                    ElementTree.fromstring(z.read(name))  # every part is valid XML
                sheet = z.read('xl/worksheets/sheet1.xml').decode()
                links = z.read('xl/worksheets/_rels/sheet1.xml.rels').decode()
            self.assertEqual(sheet.count('<row '), len(self.rows) + 1)
            self.assertEqual(sheet.count('<hyperlink '), links.count('<Relationship '))
            with open(folder + '/a.csv', encoding='utf-8-sig', newline='') as f:
                self.assertEqual(len(list(csv.reader(f))), len(self.rows) + 1)


class SmallParts(unittest.TestCase):
    def test_page_titles(self):
        for title in ('404', 'Page not found - My Blog', 'My Blog | 404', 'Error 404', 'Oops! 404 - nothing here', "Sorry, this page can't be found"):
            self.assertTrue(L.GONE.search(title), title)
        for title in ('404 miles across Spain', 'What a 404 error means for your blog', 'Hidden places not found in guidebooks', 'Room 404', 'Lost and found in Rome'):
            self.assertFalse(L.GONE.search(title), title)

    def test_removed_videos(self):
        self.assertTrue(L.video('https://youtu.be/jNQXAC9IVRw?t=3').endswith('v%3DjNQXAC9IVRw'))
        self.assertTrue(L.video('https://player.vimeo.com/video/76979871?h=abc').endswith('vimeo.com%2F76979871%2Fabc'))
        for page in ('https://www.youtube.com/embed/videoseries?list=x', 'https://www.youtube.com/@someone', 'https://vimeo.com/blog', 'https://a.example/watch?v=jNQXAC9IVRw'):
            self.assertEqual(L.video(page), '', page)
        self.assertEqual(L.judge('https://youtu.be/jNQXAC9IVRw', L.Answer('x', 404)).kind, 'Dead')

    def test_what_is_left_when_a_site_goes_away(self):
        def kind(text, url='https://blog.example/post', code=200):
            return L.judge('https://blog.example/post', L.Answer(url, code, [], text)).kind
        for text in ('<script>window.onload=function(){window.location.href="/lander"}</script>', '<title>NameBright - Coming Soon</title>', '<title>Directnic Parking</title>', '<title>STRATO - Domain not available</title>', '<p>This domain is for sale.'):
            self.assertEqual(kind(text), 'Dead', text)
        self.assertEqual(kind('', 'https://www.hugedomains.com/domain_profile.cfm?d=blog.example', 403), 'Dead')
        self.assertEqual(L.judge('https://bit.ly/host', L.Answer('https://www.godaddy.com/hosting', 200, [(301, 'https://www.godaddy.com/hosting')])).kind, '')
        for text in ('<title>Heathrow Airport Parking</title>', '<title>How I chose a domain name</title>'):
            self.assertEqual(kind(text), '', text)

    def test_a_referral_link_to_a_front_page_is_fine(self):
        front = L.Answer('https://shop.example/', 200, [(302, 'https://shop.example/')])
        self.assertEqual(L.judge('https://shop.example/?ref=me', front).kind, '')
        self.assertEqual(L.judge('https://shop.example/?p=12', front).kind, 'Check by hand')

    def test_a_broken_page_keeps_the_links_before_the_break(self):
        self.assertEqual(L.Page('https://a.example/', '<a href="/x">X</a><![what[ is this ]]><a href="/y">Y</a>').links[0], ('/x', 'X'))

    def test_a_wall_is_not_a_page(self):
        amazon = L.Answer('https://shop.example/dp/1', 200, [], '<title>Shop</title>Click the button below to continue shopping')
        self.assertEqual(L.judge('https://shop.example/dp/1', amazon).kind, 'Check by hand')

    def test_short_and_affiliate_links_are_not_called_moved(self):
        there = L.Answer('https://hotel.example/rooms', 200, [(301, 'https://hotel.example/rooms')])
        self.assertEqual(L.judge('https://bit.ly/abc', there).kind, '')
        self.assertEqual(L.judge('https://old.example/abc', there).kind, 'Moved')
        shop = L.Answer('https://www.shop.co.uk/tent', 200, [(301, 'https://www.shop.co.uk/tent')])
        self.assertEqual(L.judge('https://www.shop.com/tent', shop).kind, '')  # sent to the shop of my own country

    def test_robots_rules(self):
        r = L.Robots('User-agent: *\nDisallow: /private/\nAllow: /private/ok\nDisallow: /*.pdf$\nCrawl-delay: 2\n\nUser-agent: BadBot\nDisallow: /')
        self.assertEqual([r.allows('https://a.com' + x) for x in ('/', '/private/x', '/private/ok', '/a.pdf', '/a.pdf?x')], [True, False, True, False, True])
        self.assertEqual(r.delay, 2)

    def test_only_clean_addresses_are_clickable(self):
        self.assertTrue(L.CLICKABLE.fullmatch('https://web.archive.org/web/2018/http://a.example/x?y=1&z=%20#top'))
        for odd in ('https://exa mple.com/', 'http://a.example/#two words', 'http://a.example/"x"', '/about'):
            self.assertFalse(L.CLICKABLE.fullmatch(odd), odd)

    def test_private_addresses_are_dead_for_visitors(self):
        c = L.Checker(Namespace(pages=1, delay=0, slow=1, timeout=1, rest=0, private=False, skip=[]))
        c.start = 'https://blog.example/'
        self.assertEqual([c.look(x).kind for x in ('http://localhost:3000/', 'http://192.168.1.4/a')], ['Dead', 'Dead'])

    def test_a_saved_copy_is_from_before_the_site_died(self):
        c = L.Checker(Namespace(pages=1, delay=0, slow=1, timeout=1, rest=0, private=False, skip=[]))
        years = '[["timestamp","length"],["20150301000000","21000"],["20180301000000","19500"],["20230301000000","640"]]'
        c.get = lambda url, **_: L.Answer(url, 200, [], years)
        self.assertEqual(c.saved_copy('http://a.example/x'), 'https://web.archive.org/web/20180301000000/http://a.example/x')
        c.get = lambda url, **_: L.Answer(url, 200, [], '[]')
        self.assertEqual(c.saved_copy('http://a.example/x'), '')

    def test_a_list_keeps_line_numbers(self):
        c = L.Checker(Namespace(pages=1, delay=0, slow=1, timeout=1, rest=0, private=False, skip=[]))
        c.read_list('links.txt', 'one https://a.example/x, and\n(https://b.example/y).')
        self.assertEqual({k: v[0].page for k, v in c.where.items()}, {'https://a.example/x': 'links.txt, line 1', 'https://b.example/y': 'links.txt, line 2'})

    def test_skipped_sites_are_never_opened(self):
        c = L.Checker(Namespace(pages=1, delay=0, slow=1, timeout=1, rest=0, private=False, skip=['a.example']), say=lambda *_: None)
        c.read_list('links.txt', 'https://www.a.example/x https://go.a.example/y')
        c.get = lambda *_, **__: self.fail('it opened a skipped site')
        c.check()
        self.assertEqual((c.where, c.problems()), ({}, []))

    def test_a_list_can_be_a_csv_file(self):
        c = L.Checker(Namespace(pages=1, delay=0, slow=1, timeout=1, rest=0, private=False, skip=[]))
        c.read_list('links.csv', 'Link,Text\nhttps://a.example/x,Some text\n"https://b.example/1,2",More')
        self.assertEqual(list(c.where), ['https://a.example/x', 'https://b.example/1,2'])

    def test_a_list_can_be_a_markdown_file(self):
        c = L.Checker(Namespace(pages=1, delay=0, slow=1, timeout=1, rest=0, private=False, skip=[]))
        c.read_list('README.md', '[![Look](https://a.example/x.png)](https://b.example/) **[Try it](https://c.example/wiki/Rome_(city))**, `https://d.example`')
        self.assertEqual(list(c.where), ['https://a.example/x.png', 'https://b.example/', 'https://c.example/wiki/Rome_(city)', 'https://d.example/'])


if __name__ == '__main__':
    unittest.main()
