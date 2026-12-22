# Link check

Dead links pile up on any site that's been around for a while. This finds them and tells you which page to open to fix each one.

![A spreadsheet with one row for each bad link](docs/report.svg)

*Real output from a made-up travel blog.*

```bash
python3 linkcheck.py https://example.com
```

It reads your site, tries every link, picture and video, and saves `links.xlsx`. You need Python 3.9 or newer and nothing else. A text, CSV or Markdown file with links in it works too.

## What it catches

Most checkers only ask if an address answers. That misses a lot, so this one also finds:

- **Removed videos.** YouTube still says OK when a video is gone. This asks YouTube and Vimeo directly.
- **Sites that went away.** An expired domain usually still opens. It just shows a placeholder or a "for sale" page.
- **Sites that say OK to everything.** Some big shops and social sites do that. It asks each site for a page that can't exist, and if the answer is OK, the link goes on the list to check by hand.
- **Pages that quietly turned into a home page.**
- **Typos** like `https//site.com` or a missing `https://`, with the right address next to them.
- **Moved links that lose their code.** If the new address drops something like `?tag=`, it says so, because that could be your affiliate code.

## Reading the spreadsheet

There's one row per link, with the best page to fix it on. The second sheet lists every page it's on. A link in your menu or footer is marked, since you only have to fix that once.

| | |
|---|---|
| **Dead** | Fix it or remove it. |
| **Check by hand** | The site blocks link checkers or gives an unclear answer. It doesn't guess, so open these yourself. |
| **Moved** | Still works. Swap in the new address when you can. |
| **Slow** | Took more than 10 seconds every time. |

A site that doesn't answer gets two more tries before it's called dead.

## Going easy on your site

- One request at a time per site, half a second apart.
- It follows your robots.txt.
- It never opens links on your site that do something, like add to cart or log out.
- It says it's a link checker. It doesn't pretend to be a browser, which is why some big sites end up on the by-hand list.
- Affiliate links get opened too, so you may see an extra click in your stats. `--skip amzn.to,awin1.com` leaves them alone.

## Options

| | |
|---|---|
| `--out report.csv` | Save under another name, as .xlsx or .csv. A .csv only has the first sheet. |
| `--pages 3000` | Read more pages. It stops at 1000 otherwise. |
| `--delay 1` | Wait longer between requests. |
| `--skip a.com,b.com` | Leave these sites alone. |
| `--saved` | Look for an older copy of each dead page on archive.org. |

## What it can't do

It doesn't run scripts, so it won't see links that only show up after a page loads. It's only been tested on a Mac with Python 3.9.

## Tests

```bash
python3 -m unittest discover -s tests
```

They run on your own computer, against a practice site with every kind of bad link above. It was also tried on 56 real addresses, from big booking sites to expired domains.
