"""Whether what runs is still what stands in the files. A page that was built, or a program that was started, before something was changed looks as
if a part of it were missing, and nothing would say why."""

import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
STARTED = time.time()
BUILD = "npm --prefix frontend run build"


def _latest(*places: Path) -> float:
    """When something in them was last changed, tests aside; 0 if there is nothing, as in a container that only has the finished page."""
    files = (f for p in places for f in (p.rglob("*") if p.is_dir() else [p]))
    return max((f.stat().st_mtime for f in files if f.is_file() and f.suffix in (".py", ".ts", ".tsx", ".css", ".html", ".mp3", ".png") and ".test." not in f.name), default=0.0)


def program_is_old() -> bool:
    """Whether the simulation has been changed since it was started."""
    return sys.platform != "emscripten" and _latest(HERE) > STARTED


def page_is_old(pages: Path) -> bool:
    """Whether the page has been changed since it was built, if it was built from the files beside it."""
    made = pages / "index.html"
    beside = pages.resolve().parent
    return made.is_file() and _latest(beside / "src", beside / "public", beside / "index.html") > made.stat().st_mtime


def with_notice(html: str) -> str:
    """The page with a line on top of it: an old one couldn't say it by itself."""
    style = "position:fixed;z-index:9999;top:0;left:0;right:0;margin:0;padding:8px 16px;background:#8c2f1b;color:#fff;font:14px/1.5 system-ui,sans-serif;text-align:center"
    notice = f'<p role="alert" style="{style}">This page is out of date: it was built before the last change, so something may be missing. Build it again with <code>{BUILD}</code> and reload.</p>'
    return html.replace("<body>", f"<body>{notice}", 1) if "<body>" in html else notice + html
