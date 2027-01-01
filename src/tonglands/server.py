"""Runs the world as a program of its own, and lets viewers listen to it and steer it through a WebSocket. What they can ask for is in
host.py. Usually it has no pages of its own: those are served by viewer.py and by the frontend, which come and go as they like. With --pages it
brings the finished 3D view along.

    uv run tonglands --size 256 --seed 42
"""

import argparse
import asyncio
import copy
import json
import time
from pathlib import Path
from urllib.parse import urlsplit

from aiohttp import WSCloseCode, WSMsgType, web

from . import difficulty, fresh, keys, saves
from .agents.models import read_keys
from .config import load
from .engine import Engine
from .host import Host, farewell, fresh_world, hand_over, handle, welcome
from .systems import SYSTEMS

GOODBYE = 2.0  # seconds a viewer has to answer when the connection is closed
HOW_TO_WATCH = """To watch it, start one of these beside it:
  npm --prefix frontend run dev   the 3D view, http://localhost:5173/
  uv run tonglands-viewer         the technical viewer, http://127.0.0.1:8770/"""


def local_address(url: str) -> str:
    """Where a llama-server is asked, from where it is: "http://192.168.1.5:8090" is enough."""
    url = url if "://" in url else f"http://{url}"
    return url if "/v1/" in url else url.rstrip("/") + "/v1/chat/completions"


async def index(request: web.Request) -> web.StreamResponse:
    """For whoever opens the address in a browser: the 3D view, if it was given along, or how to get it."""
    if pages := request.app["pages"]:
        if fresh.page_is_old(pages):
            return web.Response(text=fresh.with_notice((pages / "index.html").read_text(encoding="utf-8")), content_type="text/html", headers={"Cache-Control": "no-cache"})
        return web.FileResponse(pages / "index.html", headers={"Cache-Control": "no-cache"})
    return web.Response(text=f"Tonglands runs here, at /ws. It has no pages of its own.\n\n{HOW_TO_WATCH}\n")


def foreign(request: web.Request) -> bool:
    """Whether a page of somebody else's site asks. Every site one visits could reach a program on one's own computer, and this one has no
    password. Programs, which aren't pages, don't say where they come from."""
    origin = request.headers.get("Origin")  # "null" for a page that hides where it is from
    return origin is not None and urlsplit(origin).hostname not in ("localhost", "127.0.0.1", "::1", urlsplit(f"//{request.host}").hostname)


async def websocket(request: web.Request) -> web.WebSocketResponse:
    if foreign(request):
        raise web.HTTPForbidden(text="Only Tonglands' own pages may connect to it.")
    host: Host = request.app["host"]
    ws = web.WebSocketResponse(heartbeat=30, timeout=GOODBYE, max_msg_size=saves.LARGEST * 3 // 2)  # saved worlds come this way, written as text
    await ws.prepare(request)
    try:
        await welcome(host, ws)
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                await handle(host, ws, json.loads(msg.data))
    finally:
        farewell(host, ws)
    return ws


def last_one(cfg: dict) -> saves.Loaded | None:
    """The world that was saved last, by somebody or by itself: whoever comes back wants to go on. None if there is none that can be read."""
    for info in saves.listing()[:1]:
        try:
            return saves.read(saves.path_for(info["name"]), cfg)
        except saves.SaveError as e:
            print(f"Beginning a new world: {e}")
    return None


def make_app(engine: Engine, base_cfg: dict | None = None, loaded: saves.Loaded | None = None, config: str | None = None, play: bool = False, pages: Path | None = None, goes_on: bool = False) -> web.Application:
    """See Host. `pages`: the folder of the finished 3D view, to be served along with the world."""
    app = web.Application()
    app["host"] = host = Host(engine, base_cfg, loaded, config, play, goes_on)
    app["pages"] = pages
    app.router.add_get("/", index)
    app.router.add_get("/ws", websocket)
    if pages:
        app.router.add_static("/", pages)

    async def start(app):
        await host.start()

    async def say_goodbye(app):
        """Close the viewers' connections. Left open, aiohttp breaks them off itself, with a long error."""
        host.wait_no_longer()
        await hand_over(host)
        await asyncio.gather(*(ws.close(code=WSCloseCode.GOING_AWAY) for ws in list(host.clients)), return_exceptions=True)

    async def stop(app):
        await host.stop()

    app.on_startup.append(start)
    app.on_shutdown.append(say_goodbye)
    app.on_cleanup.append(stop)
    return app


def main() -> None:
    try:
        run()
    except KeyboardInterrupt:  # while the world was still being made; later aiohttp sees to it
        raise SystemExit(130) from None


def run() -> None:
    parser = argparse.ArgumentParser(description="Run the world. Viewers are started separately and listen to it.")
    parser.add_argument("--config", help="path to a TOML config (default: config/default.toml)")
    parser.add_argument("--size", type=int, help="world width and height in cells")
    parser.add_argument("--seed", type=int)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--load", nargs="?", const="", metavar="NAME", help="go on from this save; without a name from the latest one")
    parser.add_argument("--new", action="store_true", help="begin a new world, instead of going on with the one that was saved last. So do --size, --seed and --config")
    parser.add_argument("--play", action="store_true", help="let time pass at once, without anybody pressing Play")
    parser.add_argument("--pages", type=Path, metavar="FOLDER", help="serve the finished 3D view from here as well: frontend/dist, after npm --prefix frontend run build")
    parser.add_argument("--llm", metavar="URL", help="where the local model is asked, instead of llm_url in the config, such as http://192.168.1.5:8090")
    args = parser.parse_args()
    if args.pages and not (args.pages / "index.html").is_file():
        parser.error(f"there is no page in {args.pages}. Build it first: npm --prefix frontend run build")
    read_keys()  # before the first of them get their models
    keys.start_with()
    if args.load is not None and (args.size or args.seed is not None or args.new):
        parser.error("--load brings its own world, size and seed")

    overrides = {}
    if args.size:
        overrides.update({"world.width": args.size, "world.height": args.size})
    if args.seed is not None:
        overrides["world.seed"] = args.seed
    if args.llm:
        overrides["agents.llm_url"] = local_address(args.llm)
    cfg = load(args.config, overrides)
    if mistakes := difficulty.wrong(cfg):
        raise SystemExit("\n".join(mistakes))

    t0 = time.perf_counter()
    loaded = None
    goes_on = args.load is None and not (args.new or args.size or args.seed is not None or args.config)
    if goes_on and cfg["saves"]["keep_in"] == "folder":  # otherwise a page brings it: Host
        loaded = last_one(cfg)
    if loaded:
        world = loaded.world
        print(f"Going on with “{loaded.info['name']}”: day {loaded.info['day']}, {loaded.info['alive']} alive, saved {loaded.info['saved']}. It keeps its settings. For a new world: --new, or the panel World")
    elif args.load is not None:
        try:
            latest = saves.listing()[:1] if not args.load else [{"name": args.load}]
            if not latest:
                raise saves.SaveError("there are no saves yet")
            loaded = saves.read(saves.path_for(latest[0]["name"]), cfg)
        except saves.SaveError as e:
            raise SystemExit(f"Can't load: {e}") from None
        world = loaded.world
        print(f"Loaded “{loaded.info['name']}”: tick {loaded.info['tick']}, {loaded.info['alive']} alive, saved {loaded.info['saved']}")
    else:
        begins = copy.deepcopy(cfg)
        difficulty.put(begins, cfg, difficulty.level(cfg))
        world = fresh_world(begins)
        print(f"Generated {world.w}x{world.h}x{world.depth} world in {(time.perf_counter() - t0) * 1000:.0f} ms")
    print(f"The world {'runs' if args.play else 'is paused'}. Viewers can listen at ws://{args.host}:{args.port}/ws")
    if args.pages and fresh.page_is_old(args.pages):
        print(f"THE PAGE IS OUT OF DATE: {args.pages} was built before the last change. Build it again: {fresh.BUILD}")
    print(f"Watch it at http://localhost:{args.port}/" if args.pages else HOW_TO_WATCH + ("" if args.port == 8765 else f"\nBoth look for port 8765: use TONGLANDS={args.host}:{args.port} before npm, and --tonglands {args.host}:{args.port} for the other."), flush=True)
    try:
        web.run_app(make_app(Engine(world, SYSTEMS), cfg, loaded, args.config, args.play, args.pages, goes_on), host=args.host, port=args.port, print=None)
    except OSError as e:
        if e.errno in (48, 98):  # address already in use (macOS, Linux)
            raise SystemExit(
                f"Port {args.port} is already in use, probably by another Tonglands. "
                f"Stop it, or start this one with --port {args.port + 1}."
            ) from None
        raise


if __name__ == "__main__":
    main()
