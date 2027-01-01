/** Everything about the creature one is with, on the right. */

import { createEffect, createMemo, For, Show } from "solid-js";
import type { Details as About, Status } from "../net/link";
import { choices } from "./state";
import type { Animal } from "../scene/live";
import { age, cannot, capital, carrying, character, doing, knowing, learning, memory, number, places, reach, rest, skills, thoughts, when, unknown } from "./words";
import { Long } from "./Long";
import { filled } from "./meters";
import { Who } from "./Who";
import { hint } from "./shortcuts";

interface Common {
  dayTicks: number;
  colour: (id: string) => string;
  go: (id: string) => void;
  close: () => void;
}

export function Details(props: Common & { about: About; visit: (x: number, y: number) => void; size: [number, number]; reaches: boolean; turnReaches: () => void; minds: Status["minds"]; think: (id: string, model: string) => void }) {
  const d = () => props.about;
  /** Told anew all the time; the list is only drawn again if it is another one. */
  const offered = createMemo(() => choices(props.minds, d().model).join("\n"));
  const models = createMemo(() => (offered() ? offered().split("\n") : []));
  const bar = () => filled(d().energy, (d().thoughts_left ?? 99) <= 12);
  let panel: HTMLElement | undefined;
  const id = createMemo(() => d().id); // by itself: news of the same one must not scroll anything
  createEffect(
    id,
    () => panel?.querySelectorAll(".inside, .long").forEach((e) => void (e.scrollTop = 0)), // somebody else: from the top
  );
  const now = () => d().alive && (d().plan !== null || d().lesson !== undefined || d().state === "sleeping" || d().state === "waiting" || d().state === "fishing" || d().state === "teaching");
  const family = () => [...(d().parents.length ? [{ is: d().parents.length > 1 ? "Parents" : "Parent", ids: d().parents }] : []), ...(d().children.length ? [{ is: d().children.length > 1 ? "Children" : "Child", ids: d().children }] : [])];
  return (
    <section class="panel details" ref={panel} aria-label={`About ${d().id}`}>
      <header>
        <i class="fur" style={{ background: props.colour(d().id) }} />
        <h2><button type="button" class="who" title={`Go to ${d().id}`} onClick={() => props.go(d().id)}>{d().id}</button></h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
        <p>{age(d(), props.dayTicks)}</p>
      </header>
      <div class="inside">
        <Show when={d().alive}>
          <div class={`energy ${bar().level}`}>
            <span>Energy</span>
            <output>{number(d().energy)}</output>
            <div class="bar-of"><i style={{ width: `${bar().share * 100}%` }} /></div>
            <Show when={d().thoughts_left !== undefined}>
              <small>{d().thoughts_left ? `Enough for about ${number(d().thoughts_left!)} more thoughts` : "This is its last thought"}</small>
            </Show>
          </div>
        </Show>
        <dl>
          <dt>{now() || !d().alive ? "Now" : "Last"}</dt>
          <dd>{capital(doing(d()))}</dd>
          <Show when={d().alive && d().goal}>{(goal) => <><dt>Goal</dt><dd>{capital(goal().text)} <small>since {when(goal().tick, props.dayTicks).replace("Day", "day")}</small></dd></>}</Show>
          <Show when={d().alive && d().calls}>{(need) => <><dt>Calls for</dt><dd>{capital(need())}</dd></>}</Show>
          <Show when={d().state !== "sleeping" && rest(d().tired)}>{(how) => <><dt>Rest</dt><dd>{how()}</dd></>}</Show>
          <Show when={d().feels?.length}><dt>Feels</dt><dd><For each={d().feels}>{(f) => <div>{capital(f.replace(/^you are |^you /, ""))}</div>}</For></dd></Show>
          <Show when={carrying(d())}>{(all) => <><dt>Carries</dt><dd>{capital(all())}</dd></>}</Show>
          <For each={family()}>{(f) => <><dt>{f.is}</dt><dd class="names-of"><For each={f.ids}>{(id) => <Who id={id} colour={props.colour} go={props.go} />}</For></dd></>}</For>
          <Show when={d().model}>{(name) => <><dt>Thinks with</dt><dd class="thinks-with"><Show when={d().alive && models().length} fallback={name()}>
            <select aria-label={`The model ${d().id} thinks with`} title="From its next thought on. Its memories, its character and all it knows stay" value={models().includes(name()) ? name() : ""} onChange={(e) => props.think(d().id, e.currentTarget.value)}>
              <Show when={!models().includes(name())}><option value="" disabled>{name()}</option></Show>
              <For each={models()}>{(m) => <option value={m}>{m}</option>}</For>
            </select></Show><Show when={d().stands_in_for}>{(own) => <small>until {own()} is back</small>}</Show><Show when={!d().stands_in_for && d().fills}>{(full) => <small>{Math.round(full() * 100)}% full</small>}</Show></dd></>}</Show>
          <Show when={knowing(d().knows)}>{(all) => <><dt>Knows</dt><dd>{capital(all())}</dd></>}</Show>
          <Show when={learning(d())}>{(all) => <><dt>Learning</dt><dd>{capital(all())}</dd></>}</Show>
          <Show when={knowing(d().forgotten)}>{(all) => <><dt>Forgotten</dt><dd>{capital(all())}</dd></>}</Show>
          <Show when={unknown(d())}>{(all) => <><dt>To learn</dt><dd>{capital(all())}</dd></>}</Show>
          <Show when={cannot(d())}>{(all) => <><dt>Can't yet</dt><dd>{capital(all())}</dd></>}</Show>
        </dl>
        <Show when={reach(d(), props.size)}>
          {(far) => (
            <label class="reaches" title="Shows on the ground how far it sees, in black, and how far it talks and hears, in white. At night it also sees what a fire lights further away">
              <span>Sight and voice<small>{far()}</small></span>
              <button type="button" class="switch" role="switch" aria-checked={props.reaches ? "true" : "false"} aria-label="Sight and voice" onClick={props.turnReaches}><i /></button>
            </label>
          )}
        </Show>
        <Long title="Its thoughts" kind="thoughts" items={thoughts(d())}>{(t) => <>{t.text} <Show when={t.tick !== undefined}><small>{when(t.tick!, props.dayTicks)}</small></Show><Show when={t.reasoning}>{(text) => <details class="reasoning"><summary>Reasoning{t.stake ? `, as ${t.stake}` : ""}</summary><p>{text()}</p></details>}</Show></>}</Long>
        <Show when={character(d()).length}>
          <h3>Character</h3>
          <ul class="character">
            <For each={character(d())} keyed={(t) => t.name}>
              {(t) => <li class={t().told ? "told" : ""} title={`${capital(t().name)}: ${Math.round(t().at * 100)} of 100${t().told ? ". It is told this about itself" : ""}`}><span>{t().low}</span><i style={{ "--at": `${t().at * 100}%` }} /><span>{t().high}</span></li>}
            </For>
          </ul>
        </Show>
        <Long title="What it knows of others" items={d().bonds}>{(b) => <><Who id={b.id} colour={props.colour} go={props.go} /><Show when={b.fond}><i class="heart" title={b.fond === "loves" ? "Loves them" : "Is fond of them"}>{b.fond === "loves" ? "♥" : "♡"}</i></Show> {b.history}</>}</Long>
        <Long title="Places it knows" items={places(d())}>
          {(p) => <><button type="button" class="who" title="Go there" onClick={() => props.visit(p.x, p.y)}>{p.name}</button><Show when={p.from}>{(from) => <> <small>told by {from()}</small></>}</Show></>}
        </Long>
        <Show when={skills(d()).length}>
          <h3>Good at</h3>
          <ul class="skills"><For each={skills(d())}>{(s) => <li><span>{capital(s.name)}</span><div class="bar-of"><i style={{ width: `${s.level * 100}%` }} /></div></li>}</For></ul>
        </Show>
        <Long title="Its notebook" items={d().notebook.slice().reverse()}>{(n) => <>{n.text} <small>at {n.day} days</small></>}</Long>
        <Long title="Fresh in its memory" items={d().memory.slice().reverse().map((l) => memory(l, props.dayTicks))}>{(m) => <>{capital(m.text)} <small>{m.at}</small></>}</Long>
      </div>
    </section>
  );
}

/** Mellows, Snarls and the monster have no thoughts to tell of. */
export function AnimalDetails(props: { animal: Animal; close: () => void }) {
  const a = () => props.animal;
  return (
    <section class="panel details" aria-label={`About ${a().id}`}>
      <header>
        <h2>{a().kind === "monster" ? "The monster" : `${a().kind === "deer" ? "Mellow" : "Snarl"} ${a().id.replace(/\D+/, "")}`}</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
        <p>{a().doing === "dead" ? "Dead" : a().kind === "monster" ? "On its way through" : a().size < 0.95 ? "Young" : "Grown up"}</p>
      </header>
      <div class="inside">
        <Show when={a().doing !== "dead"}>
          <dl>
            <dt>Now</dt>
            <dd>{capital(a().doing)}</dd>
            <dt>Health</dt>
            <dd>{Math.round(a().health * 100)}%</dd>
          </dl>
        </Show>
        <Show when={a().remains}>{(facts) => <ul class="facts-of"><For each={facts()}>{(f) => <li>{f}</li>}</For></ul>}</Show>
      </div>
    </section>
  );
}
