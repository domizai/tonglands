"""How the servers of the models are asked, and what becomes of everything that can go wrong."""

import asyncio

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from tonglands.agents.wire import Rejected, Unreachable, Wire


def asked(what, **kw):
    async def hears(request):
        body = await request.json() if request.can_read_body else None
        if request.path == "/slow":
            await asyncio.sleep(5)
        if request.path == "/busy":
            return web.json_response({"error": "later"}, status=429, headers={"Retry-After": "7"})
        if request.path == "/page":
            return web.Response(text="<html>")
        return web.json_response({"method": request.method, "body": body, "key": request.headers.get("Authorization")})

    async def go():
        app = web.Application()
        app.router.add_route("*", "/{any:.*}", hears)
        server, wire = TestServer(app), Wire()
        await server.start_server()
        try:
            return await what(wire, str(server.make_url("/")).rstrip("/"))
        finally:
            await wire.close()
            await wire.close()
            await server.close()

    return asyncio.run(go())


def test_what_is_asked_arrives_and_what_is_answered_comes_back():
    async def what(wire, url):
        return await wire.ask(url + "/x"), await wire.ask(url + "/x", {"a": "ü"}, {"Authorization": "Bearer k"}), await wire.send(url + "/busy", {})

    got, posted, busy = asked(what)
    assert got == {"method": "GET", "body": None, "key": None} and posted == {"method": "POST", "body": {"a": "ü"}, "key": "Bearer k"}
    assert (busy.status, busy.headers["retry-after"], busy.data) == (429, "7", {"error": "later"})


@pytest.mark.parametrize("path, error, says", [("/busy", Rejected, "429 Too Many Requests"), ("/page", Rejected, "200 and no JSON"), ("/slow", TimeoutError, "")])
def test_an_error_is_an_error(path, error, says):
    async def what(wire, url):
        with pytest.raises(error) as e:
            await wire.ask(url + path, timeout=0.2)
        assert says in str(e.value)

    asked(what)


def test_nobody_there():
    async def what(wire, url):
        with pytest.raises(Unreachable):
            await wire.ask("http://127.0.0.1:9/none")

    asked(what)
