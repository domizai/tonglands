/** The settings of the simulation, on the left, while the world goes on. What they do can be seen beside it. */

import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { clock, readTime, seasonOf } from "./words";
import { aboutHard, changed, type Difficulty, found, howHard, fromSlider, nameOf, noteOf, ofMonsters, type Param, type Params, readNumber, STEPS, tidy, toSlider, written } from "./tune";
import { hint } from "./shortcuts";
import type { Tuned, Status } from "../net/link";
import { shared } from "./state";

export interface TuningDoes {
  set(section: string, key: string, value: number): void;
  /** Everything as Tonglands started with it. */
  reset(): void;
  /** So that every new world begins like that; and no longer. */
  save(): void;
  forget(): void;
  close(): void;
  /** Another time of day: only its light, or really. */
  preview(hour: number): void;
  setTime(hour: number): void;
  /** Another day of the year, from 1 on. */
  setDay(day: number): void;
  /** Everybody gets a model anew, by the shares. */
  deal(): void;
  /** Lets so many monsters in at once. */
  summon(many: number): void;
  /** Times as fast as one tick a second; 0 is as fast as it goes. */
  speed(times: number): void;
}

const SPEEDS: [times: number, name: string][] = [[0.25, "¼×"], [1, "1×"], [5, "5×"], [20, "20×"], [100, "100×"], [0, "Max"]];

/** What was open and looked for last time. */
const kept = { open: new Set<string>(), search: "", many: 1 };

export function Tuning(props: { params: Params | null; tuned: Tuned; hour: number; speed: number; leaps: boolean; monsters: { able: boolean; here: number; last: { wanted: number; came: number } | null }; year: { day: number; days: number; season: string }; /** Dollars for paid models since Tonglands was started. */ spent: number | null; minds: Status["minds"]; dealt?: string; does: TuningDoes }) {
  const [search, setSearch] = createSignal(kept.search);
  // News of the world comes all the time, new parameters only when one has changed.
  const params = createMemo(() => props.params);
  const groups = createMemo(() => (params() ? found(params()!, search()) : []));
  const hard = createMemo(() => params()?.difficulty);
  const many = createMemo(() => (params()?.params.filter(changed).length ?? 0) + (hard() && hard()!.level !== hard()!.default ? 1 : 0));
  const said = createMemo(() => props.tuned.said ?? (props.tuned.kept ? `New worlds begin with ${props.tuned.kept} ${props.tuned.kept === 1 ? "setting" : "settings"} of your own.` : ""));
  const about = (words: string) => search().toLowerCase().split(/\s+/).every((w) => words.includes(w));
  const wanted = createMemo(() => about("time of day hour clock morning noon evening night light"));
  const yearly = createMemo(() => props.year.days > 0 && about("day of the year season calendar winter spring summer autumn snow"));
  const harder = createMemo(() => hard() && about("difficulty how hard easy normal life level"));
  const paced = createMemo(() => about("speed of time how fast slow max tick"));
  return (
    <section class="panel tuning" aria-label="Tuning">
      <header>
        <h2>Tuning</h2>
        <button type="button" class="close" onClick={props.does.close} aria-label="Close" title={hint("Close", "tuning")}>×</button>
        <p>{many() ? `${many()} changed` : "Takes effect at once"}</p>
      </header>
      <div class="search">
        <input type="search" placeholder="Search, such as rain or Snarls" aria-label="Search" value={search()} onInput={(e) => setSearch((kept.search = e.currentTarget.value))} />
      </div>
      <div class="inside">
        <Show when={harder() && hard()}>{(d) => <Hardness now={d()} does={props.does} />}</Show>
        <Show when={paced()}><Speed speed={props.speed} does={props.does} /></Show>
        <Show when={wanted()}><Daytime hour={props.hour} leaps={props.leaps} does={props.does} /></Show>
        <Show when={yearly()}><Yearday {...props.year} does={props.does} /></Show>
        <Show when={params()} fallback={<p class="empty">This version has no parameters to tune.</p>}>
          <For each={groups()} keyed={(g) => g.section} fallback={wanted() || paced() || yearly() || harder() ? null : <p class="empty">Nothing with that name.</p>}>
            {(g) => (
              <details open={!!search() || kept.open.has(untrack(g).section)} onToggle={(e) => void (search() || (e.currentTarget.open ? kept.open.add(g().section) : kept.open.delete(g().section)))}>
                <summary>{g().label}<Show when={g().params.filter(changed).length}>{(n) => <small>{n()} changed</small>}</Show></summary>
                <Show when={untrack(g).section === "minds" && props.minds?.switch}><Deal minds={props.minds} dealt={props.dealt} does={props.does} /></Show>
                <Show when={untrack(g).section === "monster"}><Summon {...props.monsters} does={props.does} /></Show>
                <For each={g().params} keyed={nameOf}>{(p) => (untrack(p).choices ? <Pick param={p()} set={props.does.set} /> : <Row param={p()} note={noteOf(p(), props.spent)} set={props.does.set} />)}</For>
              </details>
            )}
          </For>
        </Show>
      </div>
      <Show when={params()}>
        <footer>
          <button type="button" disabled={!many()} onClick={props.does.reset}>Reset all</button>
          <button type="button" disabled={!many()} onClick={props.does.save} title="Every new world begins with the settings as they are now. They are kept in this browser">Save</button>
          <Show when={props.tuned.kept}><button type="button" onClick={props.does.forget} title="New worlds begin with the usual settings again. This one stays as it is">Forget</button></Show>
          <Show when={said()}>{(text) => <p role="status">{text()}</p>}</Show>
        </footer>
      </Show>
    </section>
  );
}

/** Other models for everybody. */
function Deal(props: { minds: Status["minds"]; dealt?: string; does: TuningDoes }) {
  const from = createMemo(() => shared(props.minds));
  return (
    <div class="param deal">
      <span>Deal models anew</span>
      <button type="button" disabled={!from()} onClick={() => props.does.deal()}>Deal</button>
      <small role="status">{props.dealt ?? (from() ? `Everybody alive gets one by the shares in the config: ${from()}. To give one of them another, use its panel.` : "No available model has a share in the config.")}</small>
    </div>
  );
}

/** Monsters, whenever one likes. */
function Summon(props: { able: boolean; here: number; last: { wanted: number; came: number } | null; does: TuningDoes }) {
  const able = createMemo(() => props.able);
  const said = createMemo(() => (able() ? ofMonsters(props.here, props.last) : "Restart Tonglands to be able to do that."));
  const [many, setMany] = createSignal(kept.many);
  return (
    <div class="param summon">
      <span>Let monsters in</span>
      <select aria-label="How many monsters" disabled={!able()} value={String(many())} onChange={(e) => setMany((kept.many = Number(e.currentTarget.value)))}>
        <For each={Array.from({ length: 10 }, (_, i) => i + 1)}>{(n) => <option value={String(n)}>{n}</option>}</For>
      </select>
      <button type="button" disabled={!able()} onClick={() => props.does.summon(many())}>Let in</button>
      <small role="status">{said()}</small>
    </div>
  );
}

/** How hard life is. It is only sent when one lets go: what they are told of the world follows from it, and is told anew. */
function Hardness(props: { now: Difficulty; does: TuningDoes }) {
  const theirs = createMemo(() => props.now.level);
  const [mine, setMine] = createSignal<number | null>(null);
  createEffect(theirs, () => void setMine(null)); // it has arrived
  const at = createMemo(() => mine() ?? theirs());
  const other = createMemo(() => theirs() !== props.now.default);
  return (
    <div class={["param hardness", { changed: other() }]}>
      <span>Difficulty</span>
      <output>{howHard(at())}</output>
      <input type="range" min="0" max="100" step="5" aria-label="Difficulty" aria-valuetext={howHard(at())} value={Math.round(at() * 100)} onInput={(e) => setMine(Number(e.currentTarget.value) / 100)} onChange={(e) => props.does.set("difficulty", "level", Number(e.currentTarget.value) / 100)} />
      <div class="ends"><i>Easy</i><i>Normal</i><i>Hard</i></div>
      <small title={props.now.sets.join("\n")}>{aboutHard({ ...props.now, level: at() })}</small>
    </div>
  );
}

/** How fast the world goes on. */
function Speed(props: { speed: number; does: TuningDoes }) {
  const now = createMemo(() => props.speed);
  return (
    <div class="param speed">
      <span>Speed</span>
      <select aria-label="Speed" value={String(now())} onChange={(e) => props.does.speed(Number(e.currentTarget.value))}>
        <For each={SPEEDS}>{([times, name]) => <option value={String(times)}>{name}</option>}</For>
      </select>
      <small>1× is one tick a second, Max as many as the computer can do. At any speed, the world waits for whoever is thinking.</small>
    </div>
  );
}

/** The time of day. The slider goes with the clock, until somebody takes it. */
function Daytime(props: { hour: number; leaps: boolean; does: TuningDoes }) {
  // News comes many times a second; only another minute may touch the fields.
  const now = createMemo(() => Math.floor(props.hour * 60 + 1e-6) % DAY);
  const able = createMemo(() => props.leaps);
  /** What is being chosen, in minutes, and whether it was sent and is to arrive. */
  const [mine, setMine] = createSignal<number | null>(null);
  const [typed, setTyped] = createSignal<string | null>(null);
  let timer = 0;
  createEffect(now, (at) => {
    const m = untrack(mine);
    if (timer && m !== null && Math.abs(at - m) < 6) done();
  });
  const done = () => {
    clearTimeout(timer);
    timer = 0;
    setMine(null);
  };
  const set = (minutes: number) => {
    setMine(minutes);
    props.does.setTime(minutes / 60);
    clearTimeout(timer);
    timer = window.setTimeout(done, 2000);
  };
  const at = createMemo(() => mine() ?? now());
  return (
    <div class="param daytime">
      <span>Time of day</span>
      <input type="text" inputmode="numeric" maxlength="8" aria-label="Time of day" disabled={!able()} value={typed() ?? clock(at() / 60)} onInput={(e) => setTyped(e.currentTarget.value)} onChange={(e) => { const h = readTime(e.currentTarget.value); setTyped(null); if (h === null) e.currentTarget.value = clock(at() / 60); else set(Math.round(h * 60) % DAY); }} />
      <input type="range" min="0" max={DAY - 1} step="1" aria-label="Time of day" disabled={!able()} value={at()} onInput={(e) => { clearTimeout(timer); timer = 0; setMine(Number(e.currentTarget.value)); props.does.preview(Number(e.currentTarget.value) / 60); }} onChange={(e) => set(Number(e.currentTarget.value))} />
      <small>{able() ? "An earlier time is that of the next day. Nobody gets older by it." : "Restart Tonglands to be able to change it."}</small>
    </div>
  );
}

const DAY = 24 * 60;

/** The day of the year. The slider goes with the calendar, until somebody takes it. */
function Yearday(props: { day: number; days: number; season: string; does: TuningDoes }) {
  const now = createMemo(() => props.day);
  const all = createMemo(() => props.days);
  const name = createMemo(() => props.season);
  /** What is being chosen, until it has arrived. */
  const [mine, setMine] = createSignal<number | null>(null);
  let timer = 0;
  createEffect(now, (day) => {
    if (day === untrack(mine)) setMine(null);
  });
  const set = (day: number) => {
    setMine(day);
    props.does.setDay(day);
    clearTimeout(timer);
    timer = window.setTimeout(() => setMine(null), 4000);
  };
  const at = createMemo(() => mine() ?? now());
  return (
    <div class="param daytime">
      <span>Day of the year</span>
      <output>{at()} of {all()}, {at() === now() ? name() : seasonOf(at(), all())}</output>
      <input type="range" min="1" max={all()} step="1" aria-label="Day of the year" value={at()} onInput={(e) => setMine(Number(e.currentTarget.value))} onChange={(e) => set(Number(e.currentTarget.value))} />
      <small>Day 1 is midwinter. Weather, snow and leaves change at once, but nobody gets older by it.</small>
    </div>
  );
}

/** One of a few ways, each with a name. */
function Pick(props: { param: Param; set: TuningDoes["set"] }) {
  const value = createMemo(() => props.param.value);
  const other = createMemo(() => changed(props.param));
  return (
    <fieldset class={["param pick", { changed: other() }]}>
      <legend>{props.param.label}</legend>
      <For each={untrack(() => props.param.choices!)}>
        {(name, i) => (
          <label>
            <input type="radio" name={nameOf(untrack(() => props.param))} checked={value() === i()} onChange={() => props.set(props.param.section, props.param.key, i())} />
            {name}
          </label>
        )}
      </For>
    </fieldset>
  );
}

function Row(props: { param: Param; note: string | null; set: TuningDoes["set"] }) {
  const p = () => props.param;
  const [value, setValue] = createSignal(untrack(p).value);
  const [text, setText] = createSignal(written(untrack(p).value));
  /** What was sent last. Until it comes back, older values are only echoes of a slider on its way. */
  let sent: { value: number; at: number } | null = null;
  const theirs = createMemo(() => p().value);
  createEffect(theirs, (now) => {
    if (sent && Math.abs(now - sent.value) > Math.abs(sent.value) * 1e-6 && performance.now() - sent.at < 1500) return;
    sent = null;
    setValue(now);
    setText(written(now));
  });
  const send = (v: number) => {
    const it = tidy(untrack(p), v);
    sent = { value: it, at: performance.now() };
    setValue(it);
    setText(written(it));
    props.set(untrack(p).section, untrack(p).key, it);
  };
  const other = createMemo(() => p().default !== undefined && Math.abs(value() - p().default!) > Math.abs(p().default!) * 1e-6);
  const at = createMemo(() => toSlider(p(), value()));
  const note = createMemo(() => props.note);
  return (
    <div class={["param", { changed: other() }]}>
      <span>{p().label}</span>
      <Show when={other()}>
        <button type="button" onClick={() => send(p().default!)} title={`Back to ${written(p().default!)}`} aria-label={`${p().label}: back to ${written(p().default!)}`}>↺</button>
      </Show>
      <input type="text" inputmode="decimal" aria-label={p().label} value={text()} onInput={(e) => setText(e.currentTarget.value)} onChange={(e) => { const v = readNumber(e.currentTarget.value); if (v === null) setText((e.currentTarget.value = written(value()))); else send(v); }} />
      <input type="range" min="0" max={STEPS} step="1" aria-label={p().label} value={at()} onInput={(e) => send(fromSlider(p(), Number(e.currentTarget.value)))} />
      <Show when={note()}>{(text) => <small>{text()}</small>}</Show>
    </div>
  );
}
