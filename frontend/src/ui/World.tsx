/** The world as a whole: keep it, go back to one that was kept, begin again, or begin another. */

import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import type { Autosave, Keeping, Save, SaveState } from "../net/link";
import { Confirm } from "./Confirm";
import { founders as possible, mostFounders } from "./founders";
import { plan, planned } from "./plan";
import { clock, readTime, savedAt } from "./words";
import { Down, Trash } from "./Icons";
import { hint } from "./shortcuts";

export interface WorldNow {
  /** Another number, another world. */
  count: number;
  seed: number;
  /** Which kind of landscape, or "". */
  landscape: string;
  width: number;
  height: number;
  day: number;
  /** What a save is called if one doesn't say. */
  usual: string;
  /** Whether something would be lost by leaving it. */
  unsaved: boolean;
  /** Nobody could settle. */
  empty: boolean;
  /** The hour at which new worlds begin, if one doesn't say. */
  starts: number;
  /** Whether the hour can be chosen: not with older versions. */
  timed: boolean;
  /** How many Tonglings new worlds begin with, if one doesn't say; null with older versions, where one can't. */
  founders: number | null;
  /** More than so many living at a time are too many. */
  most: number;
}

export interface WorldDoes {
  save(name: string, overwrite?: boolean): void;
  load(name: string): void;
  /** Deletes one for good. */
  discard(name: string): void;
  autosave(on: boolean): void;
  /** Gets one as a file. */
  download(name: string): void;
  /** Goes on from such a file. */
  open(file: File): void;
  /** Without a size, as large as now. `any`: another seed will do if nobody can live there. */
  begin(seed: number, size?: number, any?: boolean, hour?: number, count?: number): void;
  close(): void;
}

/** Cells along each side, as the simulation allows. */
const SMALLEST = 16;
const LARGEST = 256;
/** For a new world, whatever the one is like that one is in. */
const USUAL = 48;
const fitting = (n: number) => Math.max(SMALLEST, Math.min(LARGEST, Math.round(n) || SMALLEST));
/** Any seed. */
const cast = () => Math.floor(Math.random() * 1e6);
/** What is about to be done, once it is confirmed. */
type Step = { what: "load"; name: string } | { what: "open"; file: File } | { what: "again" } | { what: "new"; /** From any seed, whatever stands in the field. */ random?: boolean };

export function World(props: { now: WorldNow; /** What is being done, if another world is on its way. */ loading: string | null; saves: Save[] | null; /** Whether they can be deleted. */ deletes: boolean; keeping: Keeping; autosave: Autosave | null; state: SaveState | null; does: WorldDoes }) {
  const [name, setName] = createSignal("");
  const [busy, setBusy] = createSignal<string | null>(null);
  const [ask, setAsk] = createSignal<Step | null>(null);
  /** The one that is to be deleted, once that is confirmed. */
  const [goner, setGoner] = createSignal<Save | null>(null);
  const [seed, setSeed] = createSignal(props.now.seed);
  /** What one has entered before stays, whatever world has come since. */
  const before = planned();
  const [size, setSize] = createSignal(String(before.size ?? USUAL));
  const [dice, setDice] = createSignal(false);
  /** How many Tonglings one would like, and what stands in the field: fewer, if the world is too small for them. */
  let wish = untrack(() => before.people ?? props.now.founders ?? 1);
  const most = createMemo(() => props.now.most);
  const [side, setSide] = createSignal(before.size ?? USUAL);
  const limit = createMemo(() => mostFounders(side(), most()));
  const [people, setPeople] = createSignal(String(untrack(() => possible(wish, before.size ?? USUAL, props.now.most))));
  /** A size that has been typed to the end. */
  const settle = (cells: number) => {
    setSide(cells);
    setPeople(String(possible(wish, cells, untrack(most))));
  };
  // `props.now` is another one with all the news. Whatever asks it is done anew each time, and with it everything else of
  // the same piece of the page: fields would be set back in the middle of a word. So they only get what has really changed.
  const usual = createMemo(() => props.now.usual);
  const loading = createMemo(() => props.loading);
  const mute = createMemo(() => props.saves === null);
  const timed = createMemo(() => props.now.timed);
  const peopled = createMemo(() => props.now.founders !== null);
  const empty = createMemo(() => props.now.empty);
  const about = createMemo(() => `Day ${props.now.day}, ${props.now.landscape && `${props.now.landscape}, `}seed ${props.now.seed}, ${props.now.width} × ${props.now.height} cells`);
  /** What stands in the field for the hour, and what it last meant. */
  let hour = untrack(() => before.hour ?? props.now.starts);
  const [time, setTime] = createSignal(clock(hour));
  const typed = (text: string) => {
    hour = readTime(text) ?? hour;
    setTime(text);
  };
  createEffect(
    () => props.state,
    () => void setBusy(null),
  );
  // News comes many times a second. Only another world may change what has been filled in.
  const which = createMemo(() => props.now.count);
  createEffect(which, () => {
    setSeed(untrack(() => props.now.seed));
    setDice(false);
    setName("");
    setBusy(null);
  });

  const save = (as: string, overwrite = false) => {
    setBusy("Saving. Thoughts that are under way are finished first …");
    props.does.save(as, overwrite);
  };
  const go = (step: Step) => {
    setAsk(null);
    if (step.what === "load") {
      setBusy(`Loading “${step.name}”…`);
      props.does.load(step.name);
    } else if (step.what === "open") {
      setBusy(`Loading “${step.file.name}”…`);
      props.does.open(step.file);
    } else {
      setBusy(""); // the button says it
      if (step.what === "again") props.does.begin(props.now.seed);
      else {
        const cells = fitting(Number(size()));
        props.does.begin(step.random ? cast() : seed(), cells, step.random || dice(), hour, props.now.founders === null ? undefined : possible(Number(people()), cells, props.now.most));
      }
    }
  };
  /** Asks first, if there is something to lose. */
  const want = (step: Step) => (props.now.unsaved ? setAsk(step) : go(step));
  const files = createMemo(() => props.keeping.files);
  const inBrowser = createMemo(() => props.keeping.keepIn === "browser");
  let chooser!: HTMLInputElement;
  const roll = () => {
    setSeed(cast());
    setDice(true);
  };
  const Sure = (p: { step: Step; does: string }) => (
    <div class="sure" role="alert">
      <p>What has happened since the last save will be lost.</p>
      <button type="button" class="strong" onClick={() => go(p.step)}>{p.does}</button>
      <button type="button" onClick={() => setAsk(null)}>Cancel</button>
    </div>
  );

  return (
    <section class="panel world" aria-label="World">
      <header>
        <h2>World</h2>
        <button type="button" class="close" onClick={props.does.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
        <p>{about()}</p>
      </header>
      <div class="inside">
        <Show when={empty()}><p class="note">Nobody lives here: there isn't enough land for them. Try another seed.</p></Show>

        <form onSubmit={(e) => { e.preventDefault(); save(name()); }}>
          <label>
            <span>Save as</span>
            <input type="text" value={name()} maxlength="60" placeholder={usual()} autocomplete="off" onInput={(e) => setName(e.currentTarget.value)} disabled={mute()} />
          </label>
          <button type="submit" class="strong" disabled={busy() !== null || mute()}>Save</button>
        </form>
        <Show when={busy()} fallback={
          <Show when={props.state}>
            {(s) => (
              <Show when={s().exists} fallback={<p class={s().problem ? "note" : "done"} role="status">{s().problem ? `${s().problem![0].toUpperCase()}${s().problem!.slice(1)}.` : s().saved ? `Saved as “${s().saved}”.` : s().deleted ? `Deleted “${s().deleted}”.` : `Loaded “${s().loaded}”.${s().dealt ? ` ${s().dealt}` : ""}`}</p>}>
                {(old) => (
                  <div class="sure" role="alert">
                    <p>There is already a save called “{old()}”.</p>
                    <button type="button" class="strong" onClick={() => save(old(), true)}>Replace it</button>
                  </div>
                )}
              </Show>
            )}
          </Show>
        }>
          {(text) => <p class="done" role="status">{text()}</p>}
        </Show>

        <Show when={props.autosave} fallback={
          <Show when={!mute()}>
            <div class="autosave">
              <div>
                <b>Autosave</b>
                <small>The running Tonglands is an older version. Save, then restart it to use this.</small>
              </div>
              <button type="button" class="switch" role="switch" aria-checked="false" aria-label="Autosave" disabled><i /></button>
            </div>
          </Show>
        }>
          {(auto) => (
            <div class="autosave">
              <div>
                <b>Autosave</b>
                <small>{auto().problem ? `That didn't work: ${auto().problem}` : `Every ${auto().minutes === 1 ? "minute" : `${auto().minutes} minutes`}${auto().page ? " while this page is open" : " and when Tonglands stops"}${auto().on && auto().at ? `, last at ${auto().at!.slice(11, 16)}` : ""}`}</small>
              </div>
              <button type="button" class="switch" role="switch" aria-checked={auto().on ? "true" : "false"} aria-label="Autosave" title={`${auto().on ? "On" : "Off"}. One file for each world, written over each time`} onClick={() => props.does.autosave(!auto().on)}><i /></button>
            </div>
          )}
        </Show>

        <h3>Saved worlds</h3>
        <Show when={props.saves?.length} fallback={<p class="empty">{props.keeping.problem ? `They can't be shown: ${props.keeping.problem}.` : props.saves ? "None yet." : "Looking for them…"}</p>}>
          <ul class="saves">
            <For each={props.saves!}>
              {(s) => (
                <li>
                  <div>
                    <b>{s.name}</b>
                    <small>Day {Math.floor(s.day) + 1}, {s.alive} alive, {s.size.join(" × ")}<br />{savedAt(s.saved)}</small>
                  </div>
                  <div class="does">
                    <button type="button" disabled={busy() !== null} onClick={() => want({ what: "load", name: s.name })}>Load</button>
                    <button type="button" class="icon" disabled={busy() !== null || !files()} title={files() ? "Download this world as a file" : "The running Tonglands is an older version. Restart it to download saved worlds"} aria-label={`Download “${s.name}”`} onClick={() => props.does.download(s.name)}><Down /></button>
                    <button type="button" class="icon" disabled={busy() !== null || !props.deletes} title={props.deletes ? "Delete this saved world" : "The running Tonglands is an older version. Restart it to delete saved worlds"} aria-label={`Delete “${s.name}”`} onClick={() => setGoner(s)}><Trash /></button>
                  </div>
                  <Show when={(() => { const a = ask(); return a?.what === "load" && a.name === s.name ? a : null; })()}>{(step) => <Sure step={step()} does="Load anyway" />}</Show>
                </li>
              )}
            </For>
          </ul>
        </Show>

        <Show when={inBrowser()}><p class="where">They are kept in this browser and go when its data are deleted. Download those that matter to you.</p></Show>
        <button type="button" class="open" disabled={busy() !== null || !files()} title={files() ? "Go on from a world that was downloaded" : "The running Tonglands is an older version. Restart it to load files"} onClick={() => chooser.click()}>Load from file</button>
        <input type="file" ref={chooser} accept=".tonglands,.npz" hidden aria-label="A saved world as a file" onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) want({ what: "open", file }); }} />
        <Show when={(() => { const a = ask(); return a?.what === "open" ? a : null; })()}>{(step) => <Sure step={step()} does="Load anyway" />}</Show>

        <Show when={goner()}>
          {(s) => (
            <Confirm title="Delete this saved world?" yes="Delete" does={() => props.does.discard(s().name)} close={() => setGoner(null)}>
              <p><b>{s().name}</b><br /><small>Day {Math.floor(s().day) + 1}, {s().alive} alive, saved {savedAt(s().saved)}</small></p>
              <p>This can't be undone. The world you are watching goes on as it is.</p>
            </Confirm>
          )}
        </Show>

        <h3>New world</h3>
        <form class="new-world" novalidate onSubmit={(e) => { e.preventDefault(); want({ what: "new" }); }}>
          <label>
            <span>Seed</span>
            <input type="number" min="0" max="999999999" step="1" value={seed()} onInput={(e) => { setSeed(Math.max(0, Math.floor(Number(e.currentTarget.value) || 0))); setDice(false); }} />
          </label>
          <button type="button" onClick={roll} title="Any seed whose world has land to live on">Random</button>
          <label class="cells">
            <span>Cells per side, {SMALLEST} to {LARGEST}</span>
            <input type="number" min={SMALLEST} max={LARGEST} step="1" value={size()} onInput={(e) => setSize(e.currentTarget.value)} onChange={(e) => { const n = String(fitting(Number(e.currentTarget.value))); setSize(n); e.currentTarget.value = n; settle(Number(n)); plan({ size: Number(n) }); }} />
          </label>
          <label title={`At most half as many as there are cells per side, and never more than ${most()}: above that, lightning strikes one of them`}>
            <span>{peopled() ? `Tonglings, 1 to ${limit()}` : "Tonglings"}</span>
            <input type="number" min="1" max={limit()} step="1" value={people()} disabled={!peopled()} onInput={(e) => setPeople(e.currentTarget.value)} onChange={(e) => { wish = possible(Number(e.currentTarget.value), side(), most()); setPeople(String(wish)); e.currentTarget.value = String(wish); plan({ people: wish }); }} />
          </label>
          <label class="begins">
            <span>Begins at</span>
            <input type="text" inputmode="numeric" maxlength="5" value={time()} onInput={(e) => typed(e.currentTarget.value)} onChange={(e) => { typed(e.currentTarget.value); setTime((e.currentTarget.value = clock(hour))); plan({ hour }); }} />
          </label>
          <button type="submit" class="strong" disabled={busy() !== null || loading() !== null}>{loading() === "Building…" ? loading() : "New world"}</button>
          <button type="button" class="any" disabled={busy() !== null || loading() !== null} onClick={() => want({ what: "new", random: true })} title="From any seed, with as many cells and Tonglings as above">New random world</button>
        </form>
        <Show when={!timed()}><p class="note">The running Tonglands is an older version: its worlds always begin at midnight. Restart Tonglands, and the time counts.</p></Show>
        <Show when={timed() && !peopled()}><p class="note">The running Tonglands is an older version. Restart it to choose how many Tonglings there are.</p></Show>
        <Show when={(() => { const a = ask(); return a?.what === "new" ? a : null; })()}>{(step) => <Sure step={step()} does="Start anyway" />}</Show>
        <button type="button" class="again" disabled={busy() !== null} onClick={() => want({ what: "again" })}>Reset this world to its first day</button>
        <Show when={ask()?.what === "again"}><Sure step={{ what: "again" }} does="Reset anyway" /></Show>
      </div>
    </section>
  );
}
