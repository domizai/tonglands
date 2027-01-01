"""The technical viewer as a service of its own: it serves the pages in viewer/ and listens to a world that runs somewhere.

    uv run tonglands-viewer --tonglands 127.0.0.1:8765

It can be started, stopped and started again without the simulation noticing. The pages only talk to this service, which
hands everything on in both directions; if that is gone, they try again until it is back.
"""

import argparse
import asyncio
import contextlib

import aiohttp
from aiohttp import WSCloseCode, WSMsgType, web

from .config import ROOT

PAGES = ROOT / "viewer"
PORT = 8770
GOODBYE = 2.0  # seconds the other side has to answer when a connection is closed


async def index(request: web.Request) -> web.FileResponse:
    return web.FileResponse(PAGES / "index.html")


@web.middleware
async def no_cache(request: web.Request, handler):
    """The viewer changes often during development; never serve a stale copy."""
    response = await handler(request)
    if not isinstance(response, web.WebSocketResponse):
        response.headers["Cache-Control"] = "no-store"
    return response


async def _hand_on(source, target) -> None:
    async for msg in source:
        if msg.type == WSMsgType.TEXT:
            await target.send_str(msg.data)
        elif msg.type == WSMsgType.BINARY:
            await target.send_bytes(msg.data)


async def connect(request: web.Request) -> web.StreamResponse:
    """A page wants to listen: a connection to the world for it alone, until one of the two goes."""
    app = request.app
    try:
        world = await app["session"].ws_connect(f"ws://{app['source']}/ws", max_msg_size=0, heartbeat=30)
    except (aiohttp.ClientError, OSError):
        return web.Response(status=502, text=f"Tonglands isn't running at {app['source']}.")
    page = web.WebSocketResponse(heartbeat=30, timeout=GOODBYE)
    await page.prepare(request)
    app["pages"].add(page)
    ways = [asyncio.create_task(_hand_on(world, page)), asyncio.create_task(_hand_on(page, world))]
    try:
        await asyncio.wait(ways, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for way in ways:
            way.cancel()
        await asyncio.gather(*ways, return_exceptions=True)
        app["pages"].discard(page)
        await world.close()
        with contextlib.suppress(ConnectionResetError):
            await page.close()
    return page


def make_viewer(source: str) -> web.Application:
    """`source`: where Tonglands runs, as host:port."""
    app = web.Application(middlewares=[no_cache])
    app["source"] = source
    app["pages"] = set()  # those that are open
    app.router.add_get("/", index)
    app.router.add_get("/ws", connect)
    app.router.add_static("/viewer/", PAGES)

    async def session(app):
        app["session"] = aiohttp.ClientSession()
        yield
        await app["session"].close()

    async def say_goodbye(app):
        await asyncio.gather(*(page.close(code=WSCloseCode.GOING_AWAY) for page in list(app["pages"])), return_exceptions=True)

    app.cleanup_ctx.append(session)
    app.on_shutdown.append(say_goodbye)
    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="The technical viewer: shows a world that runs somewhere.")
    parser.add_argument("--tonglands", default="127.0.0.1:8765", metavar="HOST:PORT", help="where it runs (default: %(default)s)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=PORT)
    args = parser.parse_args()
    print(f"Viewer: http://{args.host}:{args.port}/ (listens to Tonglands at {args.tonglands})", flush=True)
    try:
        web.run_app(make_viewer(args.tonglands), host=args.host, port=args.port, print=None)
    except OSError as e:
        if e.errno in (48, 98):  # address already in use (macOS, Linux)
            raise SystemExit(f"Port {args.port} is already in use. Stop what runs there, or start this with --port {args.port + 1}.") from None
        raise


if __name__ == "__main__":
    main()
