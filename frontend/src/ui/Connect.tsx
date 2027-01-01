/** Where one connects a model to think with, if the world runs in the page: a key for each provider, and in plain words what happens with it.
 *  Whatever is said here has to be true: net/keyring.ts, browser.py and tools/world.ts are where it is done. */

import { createSignal, For, Show } from "solid-js";
import { type Connection, type Connections, type Provider, PROVIDERS } from "../net/keyring";
import type { Status } from "../net/link";
import { Confirm } from "./Confirm";
import { draft } from "./draft";
import { Trash } from "./Icons";
import { hint } from "./shortcuts";
import { dollars } from "./state";
import { readNumber } from "./tune";

export const WHO: Record<Provider, { name: string; model: string; looks: string; keys: string; limits: string }> = {
  anthropic: { name: "Anthropic", model: "Haiku 5.5", looks: "sk-ant-…", keys: "https://platform.claude.com/settings/keys", limits: "https://platform.claude.com/settings/limits" },
  openai: { name: "OpenAI", model: "GPT-6 Luna", looks: "sk-…", keys: "https://platform.openai.com/api-keys", limits: "https://platform.openai.com/settings/organization/limits" },
};

/** Where one gets Tonglands to run it oneself: only then a local model can be asked. */
export const GITHUB = "https://github.com/domizai/tonglands";

/** What is said below a field. */
export function saidOf(c: Connection): string {
  if (c.state === "checking") return "Asking whether the key works. That costs nothing …";
  if (c.given && c.state !== "refused") return c.ends ? "Connected. The key comes from .env." : "Connected. You are signed in on this computer.";
  if (c.state === "works") return "Connected. The key works.";
  if (c.state === "unsure") return c.said ? `${c.said}.` : "Connected.";
  return c.said ? `${c.said}.` : "";
}
export const connected = (all: Connections | null): boolean => !!all && PROVIDERS.some((p) => all[p].ends !== undefined);
/** The same, and there is nothing about it that one should read first. */
export const settled = (all: Connections): boolean => PROVIDERS.some((p) => all[p].ends !== undefined && !all[p].said);

/** Where the world runs in the page. */
const STAYS = (locked: boolean): [string, string][] => [
  ["It goes to the provider, and to nobody else.", `This site has no server that could see it. Your browser sends it straight to Anthropic or OpenAI with every thought.${locked ? " It blocks connections from this page to anywhere else." : ""}`],
  ["It is forgotten when you close this tab,", "unless you switch on “Remember on this device”. Then this browser keeps it, unencrypted, until you delete it here."],
];
/** Where a program beside the page runs it. */
const HANDED: [string, string][] = [
  ["It goes to the provider, and to nobody else.", "Your browser hands it to Tonglands, the program you have started, which sends it straight to Anthropic or OpenAI with every thought. It is never written into a world or a record."],
  ["It is forgotten when you stop Tonglands and close this tab,", "unless you switch on “Remember on this device”. Then this browser keeps it, unencrypted, until you delete it here. You can also put it into the file .env, as the README says."],
];
/** `locked`: the browser itself sees to it that the page reaches nobody else, which is so for the finished one. */
export const promises = (locked: boolean, beside = false): [what: string, how: string][] => [
  ...(beside ? HANDED : STAYS(locked)),
  ["No browser is perfectly safe.", "Whoever uses this one after you, or an extension that can read pages, could get at the key. OpenAI advises against keys in browsers altogether. So make a key for Tonglands alone, set a low limit for it at the provider, and delete it there when you no longer need it."],
];

export function Connect(props: { all: Connections; minds: Status["minds"]; locked: boolean; does: { connect(p: Provider, key: string): void; remember(on: boolean): void; limit(usd: number): void; anew(): void }; status: () => void; close: () => void }) {
  return (
    <section class="panel connect" aria-label="Connect">
      <header>
        <h2>Connect</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
        <p>The Tonglings think with the help of Anthropic or OpenAI. Enter a key for one of them, or both, and they begin to talk and act. You pay the provider directly, roughly $0.35 for 1,000 thoughts.</p>
      </header>
      <div class="inside">
        <For each={PROVIDERS}>{(p) => <One provider={p} now={props.all[p]} last={PROVIDERS.every((q) => q === p || props.all[q].ends === undefined)} connect={(key) => props.does.connect(p, key)} />}</For>
        <p class="local">What you have spent so far is listed in the <button type="button" class="link" onClick={props.status}>Status</button> panel.</p>
        <p class="local">Want to use a model that runs on your own computer? Follow the instructions on <a href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a>.</p>
        <label class="remember">
          <span>Remember on this device<small>{props.all.remember ? (props.all.kept === false ? "On, but there is nothing to keep yet: enter a key" : "Kept in this browser until you delete them") : props.all.beside ? "Off: forgotten when you stop Tonglands and close this tab" : "Off: forgotten when you close this tab"}</small></span>
          <button type="button" class="switch" role="switch" aria-checked={props.all.remember ? "true" : "false"} aria-label="Remember on this device" onClick={() => props.does.remember(!props.all.remember)}><i /></button>
        </label>
        <Show when={connected(props.all)}><Spending minds={props.minds} limit={props.does.limit} anew={props.does.anew} /></Show>
        <h3>What happens with your key</h3>
        <ul class="promises"><For each={promises(props.locked, props.all.beside)}>{([what, how]) => <li><b>{what}</b> {how}</li>}</For></ul>
      </div>
    </section>
  );
}

function One(props: { provider: Provider; now: Connection; /** There is no other. */ last: boolean; connect: (key: string) => void }) {
  const who = () => WHO[props.provider];
  const [key, setKey] = createSignal("");
  const [other, setOther] = createSignal(false);
  /** It is to be deleted, once that is confirmed. */
  const [goes, setGoes] = createSignal(false);
  const busy = () => props.now.state === "checking";
  return (
    <form class="provider" onSubmit={(e) => { e.preventDefault(); if (key().trim()) props.connect(key().trim()), setKey(""), setOther(false); }}>
      <h3>{who().name}<small>{who().model}</small></h3>
      <Show when={props.now.ends !== undefined && !other()} fallback={
        <>
          <div class="key">
            <input type="password" value={key()} placeholder={who().looks} autocomplete="off" spellcheck="false" aria-label={`Key for ${who().name}`} disabled={busy()} onInput={(e) => setKey(e.currentTarget.value)} />
            <button type="submit" class="strong" disabled={busy()}>Connect</button>
          </div>
          <p class="links"><a href={who().keys} target="_blank" rel="noopener noreferrer">Get a key</a><a href={who().limits} target="_blank" rel="noopener noreferrer">Set a limit</a></p>
        </>
      }>
        <div class="key">
          <span title="The last letters of the key">{props.now.ends ? `Key …${props.now.ends}` : "Signed in"}</span>
          <button type="button" onClick={() => setOther(true)}>Change</button>
          <button type="button" class="icon" title="Delete this key here" aria-label={`Delete the key for ${who().name}`} onClick={() => setGoes(true)}><Trash /></button>
        </div>
      </Show>
      <Show when={saidOf(props.now)}>{(text) => <p class={props.now.state === "refused" ? "note" : "done"} role="status">{text()}</p>}</Show>
      <Show when={goes()}>
        <Confirm title={`Delete the key for ${who().name}?`} yes="Delete" does={() => props.connect("")} close={() => setGoes(false)}>
          <p>{props.last ? "The Tonglings stop thinking until you connect them again." : `Tonglings that think with ${who().model} get the other one.`}</p>
          <p>{props.now.given ? (props.now.ends ? "It comes from .env and is used again when Tonglands is started the next time, unless you delete it there, too." : "You stay signed in on this computer, and that is used again when Tonglands is started the next time.") : `It is only deleted here. At ${who().name} it stays valid until you delete it there as well.`}</p>
        </Confirm>
      </Show>
    </form>
  );
}

function Spending(props: { minds: Status["minds"]; limit: (usd: number) => void; anew: () => void }) {
  const spent = () => props.minds?.usd ?? 0;
  const limit = () => props.minds?.limit ?? 0;
  const { text, setText } = draft(() => String(limit()));
  const enter = (typed: string) => {
    const v = readNumber(typed);
    if (v === null || v < 0) return setText(String(limit()));
    const usd = Math.min(50, v);
    setText(String(usd));
    props.limit(usd);
  };
  return (
    <div class="spending">
      <h3>Spending</h3>
      <div class="key">
        <span>{dollars(spent())} spent so far</span>
        <button type="button" disabled={!spent()} title="What has been spent so far no longer counts towards the limit" onClick={() => props.anew()}>Count anew</button>
      </div>
      <label>
        <span>Stop thinking at ($)</span>
        <input type="text" inputmode="decimal" value={text()} onInput={(e) => setText(e.currentTarget.value)} onChange={(e) => enter(e.currentTarget.value)} />
      </label>
      <Show when={spent() >= limit()}><p class="note" role="status">The limit is reached, so they have stopped thinking.</p></Show>
    </div>
  );
}
