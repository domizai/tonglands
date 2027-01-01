"""Questions to the servers of the models, all in one place: a program of its own has other ways to ask them than a browser, where the
page does it. Whoever asks gets an answer, or one of the errors below, or a TimeoutError."""

import asyncio
import json
import sys
from dataclasses import dataclass

IN_BROWSER = sys.platform == "emscripten"


class Unreachable(OSError):
    """Nobody is there, or it broke off."""


class Untrusted(Unreachable):
    """There is somebody, but not provably the right one."""


class Rejected(Exception):
    """It has answered, with an error."""

    def __init__(self, status: int, why: str):
        super().__init__(f"{status} {why}".strip())
        self.status, self.why = status, why


@dataclass
class Answer:
    status: int
    why: str  # what goes with the status, such as "Not Found"
    headers: dict  # their names in small letters
    data: object  # what it says, None if that isn't JSON


class Wire:
    """`safe`: over a safe connection, to somebody the system vouches for. Python from python.org knows nobody itself."""

    def __init__(self, safe: bool = False):
        self.safe, self._session = safe, None

    async def send(self, url: str, body: dict | None = None, headers: dict | None = None, timeout: float = 5.0) -> Answer:
        """Asks, whatever the answer is. Without `body` it only fetches something."""
        return await (self._from_browser if IN_BROWSER else self._from_here)(url, body, headers or {}, timeout)

    async def ask(self, url: str, body: dict | None = None, headers: dict | None = None, timeout: float = 5.0) -> dict:
        """What it says; an error if that is one."""
        a = await self.send(url, body, headers, timeout)
        if a.status >= 400 or a.data is None:
            raise Rejected(a.status, a.why if a.status >= 400 else "and no JSON")
        return a.data

    async def _from_here(self, url, body, headers, timeout) -> Answer:
        import aiohttp

        if self._session is None or self._session.closed:
            safely = {}
            if self.safe:
                import ssl

                import truststore

                safely["connector"] = aiohttp.TCPConnector(ssl=truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT))
            self._session = aiohttp.ClientSession(**safely)
        try:
            async with self._session.request("GET" if body is None else "POST", url, json=body, headers=headers, timeout=aiohttp.ClientTimeout(total=timeout)) as r:
                try:
                    data = await r.json(content_type=None)
                except ValueError:
                    data = None
                return Answer(r.status, r.reason or "", {k.lower(): v for k, v in r.headers.items()}, data)
        except aiohttp.ClientSSLError:
            raise Untrusted("its certificate isn't trusted here") from None
        except TimeoutError:
            raise
        except (aiohttp.ClientError, OSError) as e:
            raise Unreachable(str(e) or type(e).__name__) from None

    async def _from_browser(self, url, body, headers, timeout) -> Answer:
        """The browser sees to safety itself, and doesn't say why something can't be reached."""
        from pyodide.ffi import JsException
        from pyodide.http import pyfetch

        how = {} if body is None else {"method": "POST", "body": json.dumps(body), "headers": {"content-type": "application/json", **headers}}

        async def fetched() -> Answer:
            r = await pyfetch(url, **(how or {"headers": headers}))
            try:
                data = json.loads(await r.string())
            except ValueError:
                data = None
            return Answer(r.status, r.status_text or "", {k.lower(): v for k, v in dict(r.headers).items()}, data)

        try:
            return await asyncio.wait_for(fetched(), timeout)
        except TimeoutError:
            raise
        except (JsException, OSError) as e:
            raise Unreachable(str(e)[:200]) from None

    async def close(self) -> None:
        if self._session is not None and not self._session.closed:
            await self._session.close()
