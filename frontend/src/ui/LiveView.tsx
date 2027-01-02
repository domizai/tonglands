/** The running world, with only what one needs to watch it. */

import { createEffect, createMemo, createSignal, onSettled, Show, untrack } from "solid-js";
import { another, dealt } from "./state";
import { type Mock, MockWorld } from "../net/mock";
import { standing } from "../net/story";
import { Live, type News } from "../scene/live";
import { change } from "../sound/buttons";
import { Chat } from "./Chat";
import { Chronicle } from "./Chronicle";
import { dim } from "./dark";
import { LOOK } from "../look";
import { Debug, type DebugOf } from "./Debug";
import { AnimalDetails, Details } from "./Details";
import { hovering } from "./hover";
import { ready, stillThinking, waitingFor } from "./person";
import { holding, keys } from "./keys";
import { Connect, settled } from "./Connect";
import { INSIDE } from "../net/inside";
import { Sliders } from "./Icons";
import { Stuck } from "./Stuck";
import { Tip } from "./Tip";
import { type Action, actionOf, hint, way } from "./shortcuts";
import { Menu } from "./Menu";
import { Status } from "./Status";
import { Echo } from "./Echo";
import { Ending } from "./Ending";
import { Guide } from "./Guide";
import { type Setting, Settings } from "./Settings";
import { USUAL } from "./chapters";
import { calendar, called } from "./words";
import { ThingDetails } from "./ThingDetails";
import { Tuning } from "./Tuning";
import { underWay, Waiting } from "./Waiting";
import { World } from "./World";
import { talk, You } from "./You";

const clock = (t: number) => {
  const minutes = Math.floor(t * 24 * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** Whether the picture is pixel art, switched with P, is remembered: one who looks for a mistake reloads a lot. */
const KEPT = "pixels";
const SKY = "clouds";
const TALK = "chat";
const BARS = "energy";
const HEAR = "sound";
const PLAYED = "music";
const STATE = "status";
const DEBUG = "debug";
const VISITS = "visits";
const REACH = "reach";
const WORLDS = "world";
const TIPPED = "tipped";
const BEGUN = "begun";

/** `mock`: a made-up world instead of the running one. */
export function LiveView(props: { mock?: Mock }) {
  let canvas!: HTMLCanvasElement;
  let layer!: HTMLDivElement;
  let live: Live;
  const [news, setNews] = createSignal<News>({ problem: "Getting the world ready…", outdated: false, loading: null, day: 0, living: 0, with: null, about: null, thinks: null, animal: null, place: null, lines: [], events: [], connections: null, deletes: false, keeping: { files: false, keepIn: "folder" }, dayTicks: 1200, guide: USUAL, beings: [], known: 0, saves: null, autosave: null, saveState: null, me: null, myProblem: null, late: false, outside: null, menu: null, chronicle: null, params: null, tuned: { kept: 0, said: null }, worlds: 0, seed: 0, size: [0, 0], landscape: "", fresh: false, starts: 6, timed: true, founders: null, leaps: true, summons: true, summoned: null, debug: false, unsaved: false });

  let pixelated = localStorage.getItem(KEPT) !== "off";
  const toggle = () => {
    pixelated = !pixelated;
    localStorage.setItem(KEPT, pixelated ? "on" : "off");
    live.pixelate(pixelated);
    live.pressed(pixelated);
  };
  let cloudy = localStorage.getItem(SKY) !== "off";
  const [clouds, setClouds] = createSignal(cloudy);
  // Whoever has asked their computer for less movement has to switch it on.
  let goes = (localStorage.getItem(VISITS) ?? (matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : "on")) === "on";
  const [visits, setVisits] = createSignal(goes);
  const toggleVisits = () => {
    setVisits((goes = !goes));
    localStorage.setItem(VISITS, goes ? "on" : "off");
    live.visits = goes;
  };
  /** The lines around whom one reads about: how far it sees and is heard. */
  let measured = localStorage.getItem(REACH) !== "off";
  const [reaches, setReaches] = createSignal(measured);
  const toggleReaches = () => {
    setReaches((measured = !measured));
    localStorage.setItem(REACH, measured ? "on" : "off");
  };
  const toggleClouds = () => {
    setClouds((cloudy = !cloudy));
    localStorage.setItem(SKY, cloudy ? "on" : "off");
    live.stage.clouds.shown = cloudy;
  };
  /** As long as nobody can think, nothing is open on the left and right but what one opens oneself, until it is known that there is something to
   *  think with. */
  let quiet = !props.mock;
  const talked = () => localStorage.getItem(TALK) !== "off";
  let talks = !quiet && talked();
  const [chat, setChat] = createSignal(talks);
  /** The last line there was when the chat was closed; what comes after is new. */
  const [readTo, setReadTo] = createSignal<number | null>(null);
  /** The settings and the reports take the place of the chat. */
  /** Something that was behind something else comes forward: that is what one hears, not what makes way for it. */
  let brought = false;
  let opened = false;
  type Beside = "tuning" | "chronicle" | "debug" | "connect";
  /** What is drawn and how fast stays open when the page is loaded anew: one who looks for a mistake does that a lot. */
  const kept = () => (localStorage.getItem(DEBUG) === "on" ? "debug" : null) as Beside | null;
  let instead = quiet ? null : kept();
  const [there, setBeside] = createSignal<Beside | null>(instead);
  /** The config may say that there is no debugging. */
  const beside = () => (there() === "debug" && !news().debug ? null : there());
  const toggleBeside = (which: Beside) => {
    // What is behind the panel for worlds comes forward; only what one sees can be closed.
    const behind = opened && instead === which;
    toggleWorld(false);
    if (behind) return void (brought = true);
    setBeside(() => (instead = instead === which ? null : which));
    if (!quiet) localStorage.setItem(DEBUG, instead === "debug" ? "on" : "off");
  };
  const toggleTuning = () => toggleBeside("tuning");
  const toggleChronicle = () => toggleBeside("chronicle");
  const toggleConnect = () => toggleBeside("connect");
  /** Whether there is something to think with: a key, or a local model that answers. Older versions of the program don't tell. */
  const joined = () => news().connections === null || settled(news().connections!) || news().status?.minds?.model === "online";
  /** Whether a local model answers is only known after a moment. The finished page with the world in it doesn't look for one. */
  const [sure, setSure] = createSignal(INSIDE && import.meta.env.PROD);
  const lost = () => !joined() && !!news().status && (sure() || news().status?.minds?.model !== "not yet asked");
  /** Points at where to connect, until one is there. */
  const points = () => lost() && !settings() && (beside() !== "connect" || world());
  /** Once that is done, the next thing to know is where worlds come from. Nothing else opens before, or one wouldn't see it. */
  let tipping = false;
  const [tip, setTip] = createSignal(false);
  /** It has been seen. `there`: one has gone where it points, and the rest opens as well. */
  const untip = (there: boolean) => {
    setTip((tipping = false));
    localStorage.setItem(TIPPED, "yes");
    if (there && quiet) localStorage.setItem(WORLDS, "on"), wake();
    else if (there) toggleWorld(true);
    quiet = false;
  };
  const turnWorld = () => (tipping && !opened ? untip(true) : (tipping && untip(false), toggleWorld()));
  let sought = false;
  createEffect(
    () => [lost(), !!news().status && !news().loading && joined()] as const, // not before the world can be seen
    ([without, now]) => {
      if (sought && now && instead === "connect") toggleBeside("connect");
      if (sought && now && !localStorage.getItem(TIPPED)) setTip((tipping = true));
      else if (now && quiet && !tipping) wake();
      sought = without || (sought && !now);
    },
  );
  const toggleChat = () => {
    if (opened) {
      toggleWorld(false);
      brought = true;
      if (talks && !instead) return; // it is there again
    }
    if (instead) {
      toggleBeside(instead);
      brought = true;
      if (talks) return; // it is there again
    }
    setChat((talks = !talks));
    setReadTo(talks ? null : live.lastLine);
    localStorage.setItem(TALK, talks ? "on" : "off");
  };
  let barred = localStorage.getItem(BARS) !== "off";
  const [bars, setBars] = createSignal(barred);
  let hears = localStorage.getItem(HEAR) !== "off";
  const [sound, setSound] = createSignal(hears);
  const toggleSound = () => {
    setSound((hears = !hears));
    localStorage.setItem(HEAR, hears ? "on" : "off");
    live.audible = hears;
  };
  let played = localStorage.getItem(PLAYED) !== "off";
  const [music, setMusic] = createSignal(played);
  const toggleMusic = () => {
    setMusic((played = !played));
    localStorage.setItem(PLAYED, played ? "on" : "off");
    live.musical = played;
  };
  let sets = false;
  const [settings, setSettings] = createSignal(false);
  const toggleSettings = () => {
    setSettings((sets = !sets));
    live.pressed(sets);
  };
  const toggleDebug = () => {
    if (untrack(() => news().debug)) toggleBeside("debug");
  };
  const toggleBars = () => {
    setBars((barred = !barred));
    localStorage.setItem(BARS, barred ? "on" : "off");
    live.meters.shown = barred;
  };
  let reads = true;
  const [read, setRead] = createSignal(true);
  /** The very first time in this browser, one sees at once how to begin a world and how it is doing, if there is room for both. */
  const first = !props.mock && innerWidth > 1040 && !localStorage.getItem(BEGUN);
  if (first) for (const [key, on] of [[BEGUN, "yes"], [WORLDS, "on"], [STATE, "on"]]) localStorage.setItem(key, on);
  /** The status has the place on the right as long as nobody and nothing else is looked at there. */
  const usually = () => (localStorage.getItem(STATE) ? localStorage.getItem(STATE) === "on" : innerWidth > 640);
  let told = !quiet && usually();
  const [state, setState] = createSignal(told);
  const taken = () => !!news().place || (read() && news().with !== null && !myself());
  const toggleState = () => {
    if (helps) {
      toggleHelp(false);
      brought = true;
      if (told && !live.looksAt && !(reads && live.follows)) return; // it is there again
    }
    const covered = !!live.looksAt || (reads && live.follows);
    if (told && covered) { // it is there, but behind something else
      live.pressed(true);
      live.lookAway();
      return void setRead((reads = false));
    }
    if (covered) live.lookAway(), setRead((reads = false));
    setState((told = !told));
    localStorage.setItem(STATE, told ? "on" : "off");
  };
  /** The same, but it never closes it. */
  const showState = () => void (untrack(() => state() && !taken() && !help()) || toggleState());
  /** The guide has the place on the right to itself, until one looks at somebody or something. */
  let helps = false;
  const [help, setHelp] = createSignal(false);
  const [atKeys, setAtKeys] = createSignal(false);
  const toggleHelp = (on = !helps, keys = false) => {
    setAtKeys(keys);
    setHelp((helps = on));
    if (on) live.lookAway(); // or the cell would still be marked, with nothing to be read about it
  };
  /** The guide, open at its keys, also if one is reading something else in it. */
  const toggleKeys = () => (helps && untrack(atKeys) ? toggleHelp(false) : toggleHelp(true, true));
  const [yaw, setYaw] = createSignal(Math.PI / 4);
  const keptWorld = () => !props.mock && innerWidth > 640 && localStorage.getItem(WORLDS) === "on";
  const [world, setWorld] = createSignal((opened = !quiet && keptWorld()));
  const toggleWorld = (on = !opened) => {
    if (on) toggleYou(false); // one at a time
    if (on !== opened) localStorage.setItem(WORLDS, on ? "on" : "off");
    setWorld((opened = on));
  };
  /** Now there is somebody to watch: what was open the last time opens, or the usual. */
  const wake = () => {
    quiet = false;
    setState((told = usually()));
    setChat((talks = talked()));
    if (!instead) setBeside(() => (instead = kept()));
    if (keptWorld()) setWorld((opened = true));
  };
  /** Which ending it is, and the one that has been closed. */
  const which = () => (news().status?.ended ? `${news().worlds}, ${news().status!.ended!.last?.tick}` : "");
  const [past, setPast] = createSignal("");
  const ending = () => (!news().problem && !news().status?.running && !world() && which() !== past() && news().status?.ended) || null;
  const closeEnding = () => (live.pressed(false), setPast(untrack(which)));
  /** Why nobody can think any more, unless that has been closed or one is where it can be changed. */
  const halt = () => (news().status?.stuck ? `${news().worlds}, ${news().status!.tick}, ${news().status!.stuck!.why}` : "");
  const [seen, setSeen] = createSignal("");
  const remedy = () => (news().connections ? "connect" : "tuning");
  const stuck = () => (!news().problem && !news().loading && (beside() !== remedy() || world()) && halt() !== seen() && news().status?.stuck) || null;
  const closeStuck = () => (live.pressed(false), setSeen(untrack(halt)));
  /** The same world again, or another one of its size; it runs at once. */
  const beginAgain = (another: boolean) => {
    live.pressed(true);
    if (another) live.begin(Math.floor(Math.random() * 1e6), undefined, true);
    else live.begin(untrack(() => news().seed));
    live.play(true);
  };
  let mine = false;
  const [you, setYou] = createSignal(false);
  /** One has chosen something for one's Tongling without being in the world: what comes of it is to be seen. */
  const [echoes, setEchoes] = createSignal(false);
  const [to, setTo] = createSignal("");
  const toggleYou = (on = !mine) => {
    setYou((live.steers = mine = on));
    if (!on) live.closeMenu(), (live.speaking = false);
    if (on) setWorld((opened = false)), setEchoes(false);
  };
  /** Whoever is in the world oneself has no panel on the right. */
  const myself = () => news().me !== null && news().with === news().me!.id && !mirror();
  /** Unless one wants to look at oneself. */
  const [mirror, setMirror] = createSignal(false);
  /** Goes to someone, and shows what there is to know, even if one had closed it before. */
  const go = (id: string) => {
    setRead((reads = true));
    live.goTo(id);
  };
  const known = createMemo(() => news().known);
  const colour = (id: string) => (known(), live.crowd.colour(id));
  onSettled(() => {
    setTimeout(() => setSure(true), 9000); // a local model that says nothing
    let before: string | null = null;
    let place: News["place"] = null;
    let shown = false; // the bubbles to be judged
    let waited = false; // closed from the start: what was said before counts as read
    live = new Live(canvas, layer, (now) => {
      if (now.with !== before) setRead((reads = true)), setMirror(false);
      if (helps && ((now.with && now.with !== before) || another(place, now.place))) toggleHelp(false);
      [before, place] = [now.with, now.place];
      if (!talks && !waited && now.lines.length) setReadTo(live.lastLine), (waited = true);
      setNews(now);
      if ((props.mock === "full" || props.mock === "night") && !shown && now.known) {
        shown = true;
        queueMicrotask(() => live.show(standing));
      }
    }, props.mock && ((to) => new MockWorld(to, props.mock)));
    live.pixelate(pixelated);
    live.stage.onTurn = setYaw;
    live.stage.clouds.shown = cloudy;
    live.visits = goes;
    live.meters.shown = barred;
    live.audible = hears;
    live.musical = played;
    live.onNight = dim;
    const steering = () => live.walking && live.running;
    const turn = (by: number) => () => live.stage.turn(by);
    // All but those that steer, which are held. Which key is for what: shortcuts.ts.
    const does: Record<Exclude<Action, "steer">, (key: string) => void> = {
      play: () => play(!live.running), left: turn(-1), right: turn(1),
      escape: () => (live.asked ? live.closeMenu() : live.plans ? live.forget() : untrack(ending) ? closeEnding() : untrack(stuck) ? closeStuck() : sets ? toggleSettings() : helps ? toggleHelp(false) : opened ? toggleWorld(false) : mine ? toggleYou(false) : live.looksAt ? live.lookAway() : read() && live.follows ? setRead((reads = false)) : live.stage.whole()), overview: () => live.stage.whole(),
      status: toggleState, chat: toggleChat, chronicle: toggleChronicle, tuning: toggleTuning, debug: toggleDebug, world: turnWorld, you: () => toggleYou(),
      talk: () => live.walking && talk(), sound: toggleSound, bars: toggleBars, clouds: toggleClouds, pixels: toggle, guide: () => toggleHelp(), next: () => live.next(), keys: () => toggleKeys(),
    };
    // Paused, they can still turn the world; but whoever wants to walk doesn't want another panel instead of their own.
    const release = keys(does, (key) => live.walking && !!way(key) && (live.running || !/^(left|right)$/.test(actionOf(key) ?? "")));
    const unhold = holding((right, up) => live.steer(right, up), steering);
    const away = hovering(() => live.hovered());
    live.onMeet = (id) => (mine || toggleYou(true), setTo(id), setTimeout(talk)); // talking takes the field for it
    (window as unknown as { live: Live }).live = live; // for looking around from the console
    return () => {
      release();
      unhold();
      away();
      live.stop();
    };
  });

  /** What is said in the middle instead of a world, and whether that is only for as long as it takes. */
  const said = () => news().problem ?? news().loading;
  const busy = createMemo(() => underWay(said()));

  /** Whether somebody's panel is open. */
  const reading = () => !news().problem && !help() && !news().place && read() && !myself() && news().about !== null;
  createEffect(
    () => [reaches() && reading(), chat() || beside() !== null || world()] as const,
    ([on, crowded]) => {
      if (live) Object.assign(live, { reaches: on, crowded });
    },
  );

  /** Whatever one can switch on and off or open and close, however one does it: the button, the key, the cross or Escape. */
  let switches: readonly boolean[] | undefined;
  createEffect(
    () => [world(), you(), state(), beside() === "tuning", beside() === "chronicle", beside() === "debug", beside() === "connect", chat(), help(), bars(), clouds(), music(), sound()],
    (now) => {
      const went = brought || (switches && change(switches, now));
      brought = false;
      const itself = !!switches && now.at(-1) !== switches.at(-1);
      switches = now;
      if (typeof went === "boolean") live.pressed(went, itself);
    },
  );
  const play = (on: boolean) => {
    if (on) setPast(untrack(which)); // it goes on without them
    if (on) setSeen(""); // if it stops again at once, one is told again
    live.pressed(on);
    live.play(on);
  };

  /** Whom the world waits for right now. */
  const thinks = () => (running() && news().status?.waiting_for_minds && news().thinks?.left) || [];
  const unread = createMemo(() => (readTo() === null ? 0 : news().lines.filter((l) => l.id > readTo()!).length));
  const choices = (): Setting[] => [
    { name: "Music", on: music(), title: "Music by day; at night and with the sound off it is quiet anyway", note: sound() ? undefined : "The sound is off", turn: toggleMusic },
    { name: "Energy bars", on: bars(), title: hint("Energy bars above the Tonglings", "bars"), turn: toggleBars },
    { name: "Clouds", on: clouds(), title: `${hint("Show or hide the clouds", "clouds")}; their shadows, rain and snow stay`, turn: toggleClouds },
    { name: "Visit events", on: visits(), title: "The camera goes to see births, deaths and lightning, and comes back to where it was", turn: toggleVisits },
  ];
  const panels = (): Setting[] => [
    ...(news().connections ? [{ name: "Connect", on: beside() === "connect" && !world(), title: "Enter a key, so that the Tonglings can think", calls: lost(), turn: toggleConnect }] : []),
    { name: "Tuning", on: beside() === "tuning" && !world(), title: hint("Adjust the simulation while it runs", "tuning"), turn: toggleTuning },
    { name: "Keys", on: false, title: hint("Which key does what, and how to change it", "keys"), turn: () => toggleHelp(true, true) },
    ...(news().debug ? [{ name: "Debug", on: beside() === "debug" && !world(), title: hint("What is drawn, how fast, and what is left out for it", "debug"), turn: toggleDebug }] : []),
  ];
  const running = () => news().status?.running ?? false;
  const inside: DebugOf = {
    pictures: () => live?.stage.pictures ?? 0,
    drawn: () => live?.stage.drawn ?? null,
    pixels: () => pixelated,
    look: () => live?.look ?? LOOK,
    usual: () => live?.usual ?? LOOK,
    minds: () => news().status?.minds?.models ?? [],
    forced: (what) => live?.stage.forced.has(what) ?? false,
    set: (key, value) => live.try(key, value as never),
    force: (what, on) => (live.force(what, on), live.pressed(on)),
    reset: () => live.untry(),
    close: toggleDebug,
  };
  return (
    <>
      <div class="view">
        <canvas ref={canvas} />
        <div class="bubbles" ref={layer} />
      </div>
      <Show when={news().outdated}><p class="outdated" role="alert">Tonglands is older than its files: it was started before the last change, so something may be missing. Stop it and start it again.</p></Show>
      <Show when={busy()}><Waiting text={said() ?? ""} /></Show>
      <Show when={!busy() && said()}>{(text) => <p class="problem" role="status">{text()}</p>}</Show>
      <Show when={!news().problem && news().status && beside() === "tuning" && !world()}>
        <Tuning params={news().params} tuned={news().tuned} hour={news().status!.time_of_day * 24} speed={news().status!.speed} leaps={news().leaps} monsters={{ able: news().summons, here: news().status?.monsters ?? 0, last: news().summoned }} year={{ day: news().status!.year_day ?? 0, days: news().status!.year_days ?? 0, season: news().status!.season ?? "" }} spent={news().status!.minds?.usd ?? null} minds={news().status!.minds} dealt={dealt(news().status!, news().dayTicks)} does={{ deal: () => live.dealModels(), summon: (many) => live.summon(many), setDay: (day) => live.setDay(day), speed: (v) => live.setSpeed(v), preview: (h) => live.preview(h), setTime: (h) => live.setTime(h), set: (s, k, v) => live.tune(s, k, v), reset: () => live.untune(), save: () => live.keepTuned(), forget: () => live.forgetTuned(), close: toggleTuning }} />
      </Show>
      <Show when={!news().problem && news().status && beside() === "chronicle" && !world()}>
        <Chronicle now={news().chronicle} tick={news().status!.tick} dayTicks={news().dayTicks} beings={news().beings.map((b) => b.id)} colour={colour} go={go} create={(length, model) => live.report(length, model)} close={toggleChronicle} />
      </Show>
      <Show when={beside() === "debug" && !world()}><Debug of={inside} /></Show>
      <Show when={!news().problem && beside() === "connect" && !world() && news().connections}>
        {(all) => (
          <Connect
            all={all()}
            minds={news().status?.minds}
            locked={import.meta.env.PROD}
            does={{ connect: (p, key) => live.connect(p, key), remember: (on) => (live.pressed(on), live.remember(on)), limit: (usd) => live.tune("minds", "spend_limit", usd) }}
            status={showState}
            close={toggleConnect}
          />
        )}
      </Show>
      <Show when={!news().problem && news().status && !beside() && chat() && !world()}>
        <Chat lines={news().lines} dayTicks={news().dayTicks} with={news().animal?.kind === "monster" ? null : news().with} colour={colour} go={go} close={toggleChat} />
      </Show>
      <Show when={!news().problem && !help() && news().place}>
        {(place) => <ThingDetails place={place()} colour={colour} go={go} close={() => live.lookAway()} />}
      </Show>
      <Show when={!news().problem && !help() && !news().place && read() && !myself() && news().about}>
        {(about) => <Details about={about()} minds={news().status?.minds} think={(id, model) => live.think(id, model)} size={news().size} reaches={reaches()} turnReaches={toggleReaches} dayTicks={news().dayTicks} colour={colour} go={go} visit={(x, y) => live.visit(x, y)} close={() => setRead((reads = false))} />}
      </Show>
      <Show when={!news().problem && !help() && !news().place && read() && news().animal}>{(animal) => <AnimalDetails animal={animal()} close={() => setRead((reads = false))} />}</Show>
      <Show when={!news().problem && news().status && help()}><Guide facts={news().guide} debug={news().debug} keys={atKeys()} close={() => toggleHelp(false)} /></Show>
      <Show when={!news().problem && state() && !taken() && !help() && news().status}>
        {(status) => <Status now={status()} beings={news().beings} events={news().events} visit={(x, y) => live.visit(x, y)} about={{ seed: news().seed, size: news().size, dayTicks: news().dayTicks, landscape: news().landscape }} yaw={yaw()} colour={colour} go={go} close={toggleState} />}
      </Show>
      <Show when={!news().problem && news().status && you()}>
        <You me={news().me} paused={!running()} outside={news().outside} problem={news().myProblem} to={to()} late={news().late} does={{ forget: () => live.forget(), speaks: (on) => (live.speaking = on), enter: (name) => (setTo(""), live.enter(name)), act: (what) => live.act(what), find: () => news().me && live.goTo(news().me!.id), unfold: (on) => live.pressed(on), close: () => toggleYou(false) }} />
      </Show>
      <Show when={!news().problem && !you() && echoes() && news().me}>
        {(me) => <Echo me={me()} paused={!running()} late={news().late} problem={news().myProblem} forget={() => live.forget()} done={() => setEchoes(false)} />}
      </Show>
      <Show when={!news().problem && news().menu} keyed>
        {(menu) => (
          <Menu
            menu={menu}
            wait={news().late || news().me?.asleep ? waitingFor(news().me?.awaited ?? [], news().me?.walks, news().me?.asleep) : ""}
            asleep={!!news().me?.asleep}
            hold={(e) => (live.menu = e)}
            choose={(c, words, label) => {
              if (!mine) setEchoes(!c.talk);
              live.choose(c, words, label);
            }}
            look={() => {
              const who = live.lookCloser();
              if (who) setRead((reads = true));
              if (who && who === untrack(() => news().me?.id)) setMirror(true);
            }}
            close={() => live.closeMenu()}
          />
        )}
      </Show>
      <Show when={stuck()}>
        {(now) => <Stuck now={now()} limit={news().status?.minds?.limit ?? 0} does={{ change: () => toggleBeside(untrack(remedy)), without: () => (live.pressed(true), live.play(true, true)), close: closeStuck }} />}
      </Show>
      <Show when={!news().loading && ending()}>{(now) => <Ending now={now()} dayTicks={news().dayTicks} does={{ begin: beginAgain, watch: () => play(true), close: closeEnding }} />}</Show>
      <Show when={!news().problem && news().status && world()}>
        <World
          now={{ count: news().worlds, seed: news().seed, landscape: news().landscape, width: news().size[0], height: news().size[1], day: news().day, usual: `seed ${news().seed}, day ${((news().status!.tick + calendar.shift) / news().dayTicks).toFixed(1)}`, unsaved: news().unsaved, empty: news().living === 0 && news().fresh, starts: news().starts, timed: news().timed, founders: news().founders, most: news().guide.most }}
          loading={news().loading}
          saves={news().saves}
          deletes={news().deletes}
          keeping={news().keeping}
          autosave={news().autosave}
          state={news().saveState}
          does={{ save: (n, over) => live.save(n, over), load: (n) => live.load(n), discard: (n) => live.discard(n), download: (n) => live.download(n), open: (f) => live.openFile(f), autosave: (on) => (live.pressed(on), live.autosaves(on)), begin: (seed, size, any, hour, count) => live.begin(seed, size, any, hour, count), close: () => toggleWorld(false) }}
        />
      </Show>
      <Show when={!news().problem && news().status}>
        {(status) => (
          <div class="bar">
            <button type="button" class="main" onClick={() => play(!running())}>{running() ? "Pause" : "Play"}</button>
            <span class="facts">
              Day {news().day}, {clock(status().time_of_day)}{status().season ? `, ${status().season}` : ""}
              <small title={thinks().length ? stillThinking(thinks()) : undefined}>
                {thinks().length
                  ? ready(thinks().length, news().living)
                  : `${news().living} ${news().living === 1 ? "Tongling" : "Tonglings"}${running() ? (status().stuck ? ", waiting" : status().waiting_for_minds ? ", thinking" : "") : ", paused"}`}
              </small>
            </span>
            <span class="spot">
              <button type="button" class={tip() ? "calls" : ""} aria-pressed={world() ? "true" : "false"} onClick={turnWorld} title={hint("Save, load or begin another world", "world")}>World</button>
              <Show when={tip()}><Tip title="World" text="Create new worlds here." press="World" open={() => untip(true)} close={() => untip(false)} /></Show>
            </span>
            <button type="button" aria-pressed={chat() && !beside() && !world() ? "true" : "false"} onClick={toggleChat} title={hint(unread() ? `Open the chat, ${unread()} new` : "What they say, on or off", "chat")}>Chat<Show when={unread()}><i class="unread" /></Show></button>
            <button type="button" aria-pressed={beside() === "chronicle" && !world() ? "true" : "false"} onClick={toggleChronicle} title={hint("Have the model report what has happened", "chronicle")}>Chronicle</button>
            <button type="button" onClick={() => live.next()} title={hint("Go to one after the other", "next")}>{news().with ? `With ${called(news().with!)}, next` : "Go to a Tongling"}</button>
            <button type="button" aria-pressed={you() ? "true" : "false"} onClick={() => toggleYou()} title={hint("Step into the world yourself", "you")}>You</button>
            <button type="button" aria-pressed={state() && !taken() && !help() ? "true" : "false"} onClick={toggleState} title={hint("How the world is doing", "status")}>Status</button>
            <button type="button" aria-pressed={sound() ? "true" : "false"} class="icon" aria-label="Sound" onClick={toggleSound} title={hint(sound() ? "Sound off" : "Sound on", "sound")}>
              <svg viewBox="0 0 12 12" width="18" height="18" aria-hidden="true">
                <path d="M0 4h2v-1h1v-1h1v-1h1v10h-1v-1h-1v-1h-1v-1h-2z" />
                <Show when={sound()} fallback={<path d="M7 4h1v1h1v1h1v-1h1v-1h1v1h-1v1h-1v1h1v1h1v1h-1v-1h-1v-1h-1v1h-1v1h-1v-1h1v-1h1v-1h-1v-1h-1z" />}><path d="M7 4h1v4h-1zM9 2h1v1h1v6h-1v1h-1v-1h1v-6h-1z" /></Show>
              </svg>
            </button>
            <button type="button" aria-pressed={help() ? "true" : "false"} class="icon ask" aria-label="Guide" onClick={() => toggleHelp()} title={hint("What there is to know about this world", "guide")}>?</button>
            <button type="button" aria-expanded={settings() ? "true" : "false"} aria-pressed={settings() ? "true" : "false"} class={["icon opens-settings", { calls: points() }]} aria-label="Settings" onClick={toggleSettings} title="Settings">
              <Sliders />
            </button>
            <Show when={points()}><Tip title="Connect" text="So that the Tonglings can think." press={<Sliders size={14} label="Settings" />} aside open={toggleSettings} /></Show>
            <Show when={settings()}><Settings all={choices()} panels={panels()} close={() => setSettings((sets = false))} /></Show>
          </div>
        )}
      </Show>
    </>
  );
}
