/** Oneself in the world: a Tongling like the others, only that a person decides for it. In the world it is a slim strip, so
 *  that one sees where one walks; news and questions come up above it, and an arrow unfolds the rest. */

import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { Me, Outside } from "../net/link";
import { filled } from "./meters";
import { completed, epitaph, hearers, mentioned, news, proposal, since, told, waitingFor } from "./person";
import { hint } from "./shortcuts";

export interface YouDo {
  enter(name: string): void;
  act(what: { do: string } & Record<string, string>): void;
  /** Not what waits to be done, after all. */
  forget(): void;
  find(): void;
  /** One is about to say something, or no longer. */
  speaks(on: boolean): void;
  /** Unfolded, or folded up again. */
  unfold(on: boolean): void;
  close(): void;
}

const NAME = "name";
const SHAPE = "you";

/** Into the field for talking, if there is one. */
export const talk = () => document.querySelector<HTMLInputElement>(".you .say input")?.focus();
const n = (v: number) => v.toLocaleString("en-GB");

export function You(props: { me: Me | null; /** The world is paused: what one chooses is done when it goes on. */ paused: boolean; outside: Outside | null; problem: string | null; /** Whom one has gone up to last. */ to: string; /** One has to wait before one can do anything more. */ late: boolean; does: YouDo }) {
  // The state comes several times a second: fields and buttons only get what has really changed.
  const id = createMemo(() => props.me?.id ?? null);
  const near = createMemo(() => props.me?.near.join() ?? "");
  const met = createMemo(() => props.to);
  const heard = createMemo(() => hearers(near() ? near().split(",") : []));
  const lines = createMemo(() => news(props.me?.happened ?? []).join("\n"));
  const problem = createMemo(() => props.problem);
  const paused = createMemo(() => props.paused);
  const late = createMemo(() => props.late && !props.paused);
  const wait = createMemo(() => waitingFor(props.me?.awaited ?? [], props.me?.walks, props.me?.asleep));
  const next = createMemo(() => props.me?.next ?? "");
  const walks = createMemo(() => !!props.me?.walks);
  const asleep = createMemo(() => !!props.me?.asleep);
  const energy = createMemo(() => props.me?.energy ?? 0);
  const deeds = createMemo(() => props.me?.deeds);
  const body = createMemo(() => (props.me ? `${props.me.looks[0].toUpperCase()}${props.me.looks.slice(1)}, ${props.me.days} days old${props.me.tired === "tired" || props.me.tired === "exhausted" ? `, ${props.me.tired}` : ""}` : ""));
  const bag = createMemo(() => props.me?.bag.join(", ") ?? "");
  const offers = createMemo(() => JSON.stringify(props.me?.offers ?? []));
  const wishes = createMemo(() => props.me?.wishes.join() ?? "");
  const away = createMemo(() => props.outside?.away.map((a) => a.id).join() ?? "");
  const died = createMemo(() => (props.outside?.died ? epitaph(props.outside.died) : ""));
  const [name, setName] = createSignal(localStorage.getItem(NAME) ?? "");
  const [child, setChild] = createSignal("");
  createEffect(died, (text) => {
    if (text && text.startsWith(`${untrack(name)} `)) setName(""); // nobody is called that again
  });
  const [text, setText] = createSignal("");
  /** Whom one spoke to last: proposed first. */
  const [last, setLast] = createSignal("");
  /** Those who can hear one, the most likely first. */
  const names = createMemo(() => {
    const all = near().split(",").filter(Boolean);
    const first = [last(), met()].filter((n) => all.includes(n));
    return [...new Set([...first, ...all])];
  });
  const meant = createMemo(() => proposal(text(), names()));
  createEffect(met, (who) => {
    // Gone up to somebody: the words are for them, unless one is already saying something.
    if (who && /^\s*(@\S*)?\s*$/.test(untrack(text))) setText(`@${who} `);
  });
  const complete = () => {
    const name = meant();
    if (name) setText(completed(text(), name));
    field?.focus();
  };
  let field: HTMLInputElement | undefined;
  const [open, setOpen] = createSignal(localStorage.getItem(SHAPE) === "open");
  /** What happened is news only if it came after this. */
  const happened = createMemo(() => (props.me?.happened ?? []).join("\n"));
  const [seen, setSeen] = createSignal<string | null>(untrack(() => since(props.me?.happened ?? [], null).at(-1) ?? null));
  const fresh = createMemo(() => since(happened().split("\n"), seen()).join("\n"));
  const unfold = (on: boolean) => {
    localStorage.setItem(SHAPE, on ? "open" : "slim");
    setSeen(since(untrack(happened).split("\n"), null).at(-1) ?? null);
    setOpen(on);
    props.does.unfold(on);
  };
  /** The buttons below may need more than one row. */
  const [lift, setLift] = createSignal(0);
  onSettled(() => {
    const bar = document.querySelector(".bar");
    if (!bar) return;
    const watch = new ResizeObserver(() => setLift(window.innerHeight - bar.getBoundingClientRect().top + 8));
    watch.observe(bar);
    return () => watch.disconnect();
  });
  const enter = (as = name().trim()) => {
    localStorage.setItem(NAME, as);
    props.does.enter(as);
  };
  const say = () => {
    const words = text().trim();
    if (!words) return field?.blur(); // back to walking
    if (/^@\S*$/.test(words)) return; // only a name isn't said
    setLast(mentioned(words, names()) ?? last());
    props.does.act({ do: "say", text: words, label: `Say “${words.length > 30 ? `${words.slice(0, 29)}…` : words}”` });
    setText("");
  };
  /** To say no needs no turn. Whoever doesn't answer at all leaves the other in the dark. */
  const No = (its: { to: string; what: "child" | "trade" }) => {
    const say = (how: "" | "quiet") => props.does.act({ do: "decline", from: its.to, what: its.what, quiet: how });
    return (
      <>
        <button type="button" disabled={asleep()} title={`${its.to} is told that you don't want to`} onClick={() => say("")}>No</button>
        <button type="button" class="ignore" disabled={asleep()} aria-label="Ignore" title={`Ignore: ${its.to} gets no answer`} onClick={() => say("quiet")}>×</button>
      </>
    );
  };
  /** Who waits for an answer. */
  const questions = () => (
    <>
      <For each={JSON.parse(offers()) as Me["offers"]} keyed={(o) => o.from}>
        {(o) => <div class="wish"><span>{o().from} offers {o().give} for your {o().want}</span><button type="button" class="strong" disabled={late() || asleep()} onClick={() => props.does.act({ do: "accept", from: o().from, label: `Trade with ${o().from}` })}>Agree</button><No to={o().from} what="trade" /></div>}
      </For>
      <For each={wishes().split(",").filter(Boolean)}>
        {(who) => (
          <form class="wish" onSubmit={(e) => { e.preventDefault(); props.does.act({ do: "act", action: "reproduce", id: who, child: child().trim(), label: `Have a child with ${who}` }); setChild(""); }}>
            <span>{who} wants a child with you</span>
            <input type="text" aria-label="Name of the child" placeholder="Its name" maxlength="12" autocomplete="off" value={child()} onInput={(e) => setChild(e.currentTarget.value)} />
            <button type="submit" class="strong" disabled={late() || asleep()}>Agree</button>
            <No to={who} what="child" />
          </form>
        )}
      </For>
    </>
  );
  /** That one has to wait, for whom, and what one does then. */
  const waiting = () => (
    <Show when={late() || (paused() && next())}>
      <div class="waits" role="status">
        <span>{paused() ? "When the world goes on:" : wait()}</span>
        <Show when={next()}>{(what) => <span class="next">{paused() ? "" : walks() ? "Then: " : "Next: "}{what()}</span>}</Show>
        <Show when={next() || walks()}><button type="button" onClick={props.does.forget} aria-label={walks() && !next() ? "Stop" : "Don't do that"} title={hint(walks() && !next() ? "Stop" : "Don't do that", "escape")}>×</button></Show>
      </div>
    </Show>
  );
  const speech = () => (
      <form class="say" onSubmit={(e) => { e.preventDefault(); say(); }}>
        <div class="words">
          {/* The rest of the name, in grey, behind the field: it begins where the typed text ends. */}
          <span class="ghost" aria-hidden="true"><i>{text()}</i>{meant() ? meant()!.slice(text().length - text().lastIndexOf("@") - 1) : ""}</span>
          <input ref={field} type="text" aria-label="What you say" placeholder={asleep() ? "You are asleep" : "Say something, @ for someone"} disabled={asleep()} maxlength="240" autocomplete="off" value={text()} onFocus={() => props.does.speaks(true)} onBlur={() => props.does.speaks(false)} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Tab" && !e.shiftKey && meant()) { e.preventDefault(); complete(); } else if (e.key === "Escape") e.currentTarget.blur(); }} />
          <Show when={meant()}>{(who) => <button type="button" tabindex="-1" class="tab" onClick={complete} title={`Complete to ${who()}`} aria-label={`Complete to ${who()}`}>Tab</button>}</Show>
        </div>
        <button type="submit" class={late() ? "strong later" : "strong"} disabled={asleep()}>Say</button>
      </form>
  );
  const slim = () => (
    <section class="you slim" aria-label="You" style={{ bottom: `${lift() || 76}px` }}>
      <div class="above">
        <For each={fresh().split("\n").filter(Boolean)} keyed>{(l) => <p class="flash">{told(l)}</p>}</For>
        <Show when={problem()}>{(p) => <p class="flash wrong" role="alert">{p()}</p>}</Show>
        {questions()}
        {waiting()}
      </div>
      <div class="strip">
        <b title={`${body()}. ${heard()}`}>{id()}</b>
        <span class="left" title={deeds() === undefined ? "Energy" : `Energy, enough for about ${n(deeds()!)} more ${deeds() === 1 ? "deed" : "deeds"}`}>
          <span class={`bar-of ${filled(energy()).level}`}><i style={{ width: `${filled(energy()).share * 100}%` }} /></span>
          <output>{n(energy())}</output>
        </span>
        <span class="bag" title={bag() ? `You carry ${bag()}` : "You carry nothing"}>{bag() || "Nothing in hand"}</span>
        {speech()}
        <button type="button" class="unfold" onClick={() => unfold(true)} aria-label="Unfold" title="Unfold: what happened, find me, leave"><Arrow /></button>
      </div>
    </section>
  );
  return (
    <Show when={!id() || open()} fallback={slim()}>
    <section class="panel you" aria-label="You">
      <header>
        <h2>{id() ?? "You"}</h2>
        <Show when={id()}><button type="button" class="close fold" onClick={() => unfold(false)} aria-label="Fold up" title="Fold up"><Arrow down /></button></Show>
        <button type="button" class="close" onClick={props.does.close} aria-label="Close" title={hint("Close", "you")}>×</button>
        <p>{id() ? `${body()}. ${heard()}` : "Step into the world as one of them"}</p>
      </header>
      <div class="inside">
        <Show
          when={id()}
          fallback={
            <>
              <Show when={died()}>{(text) => <p class="ended">{text()}</p>}</Show>
              <For each={away().split(",").filter(Boolean)}>{(who) => <button type="button" class="again" onClick={() => enter(who)}>Come back as {who}</button>}</For>
              <form onSubmit={(e) => { e.preventDefault(); enter(); }}>
                <input type="text" aria-label="Your name" placeholder="Your name" maxlength="12" autocomplete="off" value={name()} onInput={(e) => setName(e.currentTarget.value)} />
                <button type="submit" class="strong">Enter</button>
              </form>
              <Show when={problem()}>{(p) => <p class="note" role="alert">{p()}</p>}</Show>
              <p class="hint">You get hungry and old, can be hurt and die like all of them, and can have children with whoever agrees. Each deed and each walk costs energy, as each thought does the others. While you are away, you grow older. What you cause is marked as a visit in the records.</p>
            </>
          }
        >
          <div class="energy">
            <span>Energy<Show when={deeds() !== undefined}><small title="Each deed and each walk costs energy, as each thought does the others">, about {n(deeds()!)} more {deeds() === 1 ? "deed" : "deeds"}</small></Show></span>
            <output>{n(energy())}</output>
            <div class={`bar-of ${filled(energy()).level}`}><i style={{ width: `${filled(energy()).share * 100}%` }} /></div>
          </div>
          <p class="bag">{bag() ? `You carry ${bag()}` : "You carry nothing"}</p>
          {waiting()}
          {questions()}
          <Show when={lines()}><ul class="happened"><For each={lines().split("\n")}>{(l) => <li>{l}</li>}</For></ul></Show>
          <Show when={problem()}>{(p) => <p class="note" role="alert">{p()}</p>}</Show>
          {speech()}
          <footer>
            <button type="button" onClick={props.does.find}>Find me</button>
            <button type="button" onClick={() => props.does.act({ do: "leave" })} title="Leave the world; you can come back, but you grow older meanwhile">Leave world</button>
          </footer>
        </Show>
      </div>
    </section>
    </Show>
  );
}

const Arrow = (props: { down?: boolean }) => (
  <svg viewBox="0 0 8 8" width="12" height="12" aria-hidden="true" fill="currentColor" shape-rendering="crispEdges"><path d={props.down ? "M0 2h2v1h1v1h2v-1h1v-1h2v1h-1v1h-1v1h-1v1h-2v-1h-1v-1h-1v-1h-1z" : "M0 6h2v-1h1v-1h2v1h1v1h2v-1h-1v-1h-1v-1h-1v-1h-2v1h-1v1h-1v1h-1z"} /></svg>
);
