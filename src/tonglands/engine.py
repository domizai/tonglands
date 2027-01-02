"""The world loop: runs the systems once per tick at a chosen speed."""

import asyncio
import time
import traceback
from collections import deque

from .stocks import stocks
from .systems.seasons import closed, phase, season, snow_share, snow_until, year_day, year_days

SHORT = 5.0  # seconds the world may stand still for want of thoughts before one is told


class Engine:
    def __init__(self, world, systems):
        self.world = world
        self.systems = systems
        self.tick_seconds = float(world.cfg["time"]["tick_seconds"])
        self.running = False
        self.speed = 0.0          # multiple of real time; 0 = as fast as possible (the world still waits for whoever thinks)
        self.last_tick_ms = 0.0
        self.overruns = 0
        self.events = deque(maxlen=5000)
        self.next_event_id = 1
        self.breath: float | None = None  # as fast as it can go, it stops for a moment after so many seconds: a browser lets nothing else have its turn otherwise
        self.words = deque(maxlen=200)  # what will be said at the next tick, for whoever watches (agents/mind.py)
        self.next_word_id = 1
        self.runtime = None  # agents.mind.AgentRuntime, set by the server
        self.chronicler = None  # agents.chronicle.Chronicler, set by the server
        self.attempts = None  # agents.attempts.AttemptLog, set by the server
        self.cases = []  # (agent id, case) for the game master (agents/outcomes.py)
        self.hold = False  # no ticks and no new thoughts for a moment: the state is being saved
        self.waiting = False  # waiting for thinking agents
        self.guarded = False  # while running by itself, an error in one system must not stop the world
        self.error = ""  # the last such error, for the viewer
        self.errors = 0
        self.log_errors = False  # set by the server
        self.tick_times = deque(maxlen=4000)
        self.took = deque(maxlen=20)  # seconds from one tick to the next, with all the waiting; not across a pause
        self.worked = deque(maxlen=100)  # ms in which the ticks themselves were worked out
        self.early = None  # the first event of what was decided and done while the world stood still (agents/system.py)
        self._stocks = None  # (world, when, what was counted)
        self._peopled = None  # (world, whether anybody was alive when that was last looked at)
        self.stuck = None  # why the world has stopped by itself: nobody can think any more (AgentRuntime.speechless)
        self.without = False  # it is to go on all the same
        self.silent = None  # since when nobody can think, if that passes by itself: so long the world waits

    def reset(self, world) -> None:
        """Swap in a freshly generated world. Event ids keep counting up."""
        self.world = world
        self.running = False
        self.overruns = 0
        self.error, self.errors = "", 0
        self.last_tick_ms = 0.0
        self.took.clear()
        self.worked.clear()
        self.events.clear()
        self.cases.clear()
        self.words.clear()
        self.early = None
        self.stuck, self.without, self.silent = None, False, None

    def emit(self, kind: str, **data) -> None:
        by = self.world.agents.get(data.get("agent"))
        if by is not None and by.human:
            data["visitor"] = True  # outside influence, to be told apart in the data
        if any((p := self.world.agents.get(i)) is not None and p.human for i in data.get("parents", ())):
            data["of_visitor"] = True
        self.events.append({"id": self.next_event_id, "tick": self.world.tick, "kind": kind, **data})
        self.next_event_id += 1

    def will_say(self, agent: str, kind: str, text: str, to: list[str] = ()) -> None:
        """Somebody has decided to say something and the world waits for the others: whoever watches can hear it already.
        In the world it is said at the next tick, and only then is it an event."""
        self.words.append({"id": self.next_word_id, "tick": self.world.tick, "kind": kind, "agent": agent, "text": text, "to": list(to)})
        self.next_word_id += 1

    def words_after(self, word_id: int) -> list[dict]:
        return [w for w in self.words if w["id"] > word_id]

    def events_after(self, event_id: int) -> list[dict]:
        return [e for e in self.events if e["id"] > event_id]

    def step(self) -> None:
        t0 = time.perf_counter()
        for system in self.systems:
            try:
                system(self.world, self)
            except Exception as e:
                if not self.guarded:
                    raise
                self.report(e, getattr(system, "__name__", "?"))
        self.world.tick += 1
        self.last_tick_ms = (time.perf_counter() - t0) * 1000
        self.worked.append(self.last_tick_ms)

    def report(self, e: Exception, where: str) -> None:
        """An error the world survives: shown in the viewer, printed, and kept in full in runs/<start>/errors.log."""
        self.errors += 1
        self.error = f"{type(e).__name__} in {where} at tick {self.world.tick}: {e}"[:300]
        text = f"--- tick {self.world.tick}, {where}\n{''.join(traceback.format_exception(e))}"
        if self.errors <= 20:  # an error that comes back every tick must not flood the terminal
            print(text)
        if self.errors <= 500 and self.log_errors:
            from .agents.mind import record

            record("errors.log", text)

    def status(self) -> dict:
        return {
            "tick": self.world.tick,
            "time_of_day": round(self.world.time_of_day, 4),
            "season": season(self.world),  # "" without a year
            "year_day": year_day(self.world),  # from 1 on
            "year_days": year_days(self.world),
            **({"snows": snow_until(self.world)} if year_days(self.world) else {}),  # up to how many degrees, over bare ground and over snow
            "year": round(phase(self.world), 4),  # how far into it: 0 midwinter, 0.5 midsummer
            "wind_dir": round(self.world.wind_dir, 3),
            "wind_strength": round(self.world.wind_strength, 2),
            "cloud_speed": self.world.cfg["climate"]["cloud_speed"],  # cells per tick at wind strength 1
            "burning": int(self.world.burning.sum()),
            "climate": self.climate_status(),
            "stocks": self.stocks(),
            "wolves": sum(o.alive for o in self.world.wolves.values()),
            "deer": sum(d.alive for d in self.world.deer.values()),
            "monster": any(m.alive for m in self.world.monsters.values()),
            "monsters": sum(m.alive for m in self.world.monsters.values()),
            "minds": self.runtime.told() if self.runtime else None,
            "chronicle": self.chronicler.status() if self.chronicler else None,
            "running": self.running,
            "ended": self.ended(),
            "stuck": self.told_stuck(),
            "speed": self.speed,
            "day_ticks": self.world.cfg["time"]["day_ticks"],
            "clock_shift": self.world.clock_shift,
            "actual_speed": self.actual_speed(),
            "waiting_for_minds": self.waiting,
            "tick_ms": round(self.last_tick_ms, 3),
            "takes": round(sum(self.took) / len(self.took), 4) if self.took else None,
            "takes_of": len(self.took),  # so many ticks make up that average
            "works_ms": round(sum(self.worked) / len(self.worked), 3) if self.worked else None,
            "works_of": len(self.worked),
            "overruns": self.overruns,
            "error": self.error,
            "errors": self.errors,
        }

    def stocks(self) -> dict:
        """What the world has of everything (stocks.py). It is asked for with every picture, but counted once a second."""
        now = time.monotonic()
        if self._stocks is None or self._stocks[0] is not self.world or now - self._stocks[1] >= 1.0:
            self._stocks = (self.world, now, stocks(self.world))
        return self._stocks[2]

    def climate_status(self) -> dict:
        w = self.world
        cells = w.water.size
        return {
            "raining": round(100 * float((w.rain > 0).sum()) / cells, 1),
            "clouds": round(100 * float((w.cloud > w.cfg["climate"]["rain_threshold"] * 0.3).sum()) / cells, 1),
            "temp_min": round(float(w.temperature.min()), 1),
            "temp_max": round(float(w.temperature.max()), 1),
            "snow": round(100 * float((snow_share(w) > 0.1).sum()) / cells, 1),
            "ice": round(100 * float(closed(w).sum()) / cells, 1),
            "surface": round(float(w.water.sum(dtype="float64"))),
            "soil": round(float(w.soil.sum(dtype="float64"))),
            "vapour": round(float(w.vapour.sum(dtype="float64"))),
            "cloud": round(float(w.cloud.sum(dtype="float64"))),
        }

    def minds_busy(self) -> bool:
        """True while some agent wants to think or is thinking: the world waits for them."""
        return self.runtime is not None and self.runtime.busy(self.world)

    async def run(self) -> None:
        """Step the world at the chosen speed, but never ahead of thinking agents.

        Before each tick the world waits until every agent that wants to think has
        decided, so thinking takes no world time and the outcome doesn't depend on
        the speed setting or the machine. The speed is an upper limit; the actual
        speed is reported in status().
        """
        next_time = time.perf_counter()
        before = None  # when the last tick was done, unless there was a pause since
        breathed = next_time
        self.guarded = True
        while True:
            if not self.running:
                self.waiting, before = False, None
                await asyncio.sleep(0.05)
                next_time = time.perf_counter()
                continue
            if self.hold or self.minds_busy():
                self.waiting = True
                await asyncio.sleep(0.005)
                continue
            self.waiting = False
            if self.look_for_minds():
                await asyncio.sleep(0.05)
                continue
            now = time.perf_counter()
            interval = self.interval()
            if now < next_time:
                await asyncio.sleep(min(next_time - now, 0.05))
                continue
            next_time = max(next_time + interval, now)  # no catching up after waiting
            self.look_for_life()  # before the first tick of a world: one that is empty already may go on
            start = time.perf_counter()
            self.step()
            self.look_for_life()
            elapsed = time.perf_counter() - start
            done = time.perf_counter()
            self.tick_times.append(done)
            if before is not None:
                self.took.append(done - before)
            before = done
            if interval and elapsed > interval:
                self.overruns += 1
                self.emit("overrun", ms=round(elapsed * 1000, 2))
            if not interval:
                breathes = self.breath is not None and done - breathed >= self.breath
                await asyncio.sleep(0.004 if breathes else 0)  # up to 2 ms count as none there
                if breathes:
                    breathed = time.perf_counter()

    def look_for_life(self) -> None:
        """Once the last one has died, the world stops. Only then: who starts it again afterwards can watch it without them."""
        alive = any(a.alive for a in self.world.agents.values())
        if not alive and self._peopled is not None and self._peopled[0] is self.world and self._peopled[1]:
            self.running = False
        self._peopled = (self.world, alive)

    def look_for_minds(self) -> bool:
        """Whether the world has to stand still, as nobody can think: they would starve beside full bushes, and nobody would notice why. It waits
        if that passes by itself, and stops if somebody has to do something about it."""
        why = self.runtime.speechless(self.world) if self.runtime is not None else None
        if why is None:
            self.stuck = self.silent = None
            if self.runtime is not None and self.runtime.thinks():
                self.without = False
            return False
        if self.without:
            return False
        self.stuck = why
        if why["why"] == "waits":
            self.waiting, self.silent = True, self.silent or time.perf_counter()
        else:
            self.running, self.silent = False, None
        return True

    def told_stuck(self) -> dict | None:
        """What whoever watches is told of it. Only as long as it is so: once a limit is raised, all it takes is to press Play. A short wait is not
        worth a word."""
        if not self.stuck:
            return None
        if self.stuck["why"] == "waits":
            return self.stuck if self.running and self.silent and time.perf_counter() - self.silent >= SHORT else None
        return self.stuck if not self.running and self.runtime.speechless(self.world) else None

    def play(self, without: bool = False) -> None:
        """`without`: also if nobody can think."""
        self.running, self.stuck, self.without, self.silent = True, None, without, None
        if self.runtime is not None:
            self.runtime.try_again()

    def ended(self) -> dict | None:
        """How many have lived here and who was the last, once nobody is left; None as long as there is anybody, and where
        there never was."""
        lived = self.world.next_agent_number - 1
        if lived <= 0 or any(a.alive for a in self.world.agents.values()):
            return None
        last = next((e for e in reversed(self.events) if e["kind"] == "died"), None)
        return {"lived": lived, **({"last": {k: last[k] for k in ("agent", "cause", "tick")}} if last else {})}

    def interval(self) -> float:
        """Seconds from one tick to the next. While a person is in the world it takes its time: they have to think too."""
        interval = self.tick_seconds / self.speed if self.speed > 0 else 0.0
        pace = self.world.cfg["agents"]["person_pace"]
        if pace > 0 and any(a.human and a.alive for a in self.world.agents.values()):
            interval = max(interval, 1.0 / pace)
        return interval

    def actual_speed(self) -> float:
        """Ticks per second over the last two seconds, as a multiple of real time."""
        now = time.perf_counter()
        recent = [t for t in self.tick_times if now - t <= 2.0]
        if not self.running or len(recent) < 2:
            return 0.0
        return round(len(recent) / 2.0 * self.tick_seconds, 2)
