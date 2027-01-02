/** The world, beside the page in a thread of its own: Python, numpy and the simulation. What comes and goes are the same messages as over
 *  the connection to a program (host.py): text, and frames as bytes. */

import type { PyodideAPI } from "pyodide";

/** What the page sends first; then only text. */
export interface Start {
  /** Where tools/world.ts has put everything. */
  from: string;
  /** A world to go on with. */
  kept?: ArrayBuffer;
  /** Whether a model on this computer may be looked for. */
  local: boolean;
  /** Keys by provider, and how many dollars each world may cost: keyring.ts. */
  keys: Record<string, string>;
  limit?: number;
}
/** How far it is, or why it goes no further. Besides that text and frames are sent. */
export type Stage = { stage: string } | { problem: string };

const say = (m: string | ArrayBuffer | Stage) => (m instanceof ArrayBuffer ? postMessage(m, { transfer: [m] }) : postMessage(m));

const BEGIN = `
import sys
sys.path.insert(0, "/tonglands/src")
from pyodide.ffi import to_js
from tonglands import browser

async def begin(text, data, kept, more):
    return await browser.begin(text, lambda b: data(to_js(b)), kept.to_bytes() if kept else None, **more.to_py())
begin`;

async function begin({ from, kept, ...more }: Start): Promise<(text: string) => void> {
  say({ stage: "Getting the world ready. The first time takes a little longer…" });
  const program = fetch(`${from}program.json`).then(async (r) => (r.ok ? ((await r.json()) as Record<string, string>) : Promise.reject(new Error(`the simulation is missing (${r.status})`))));
  const { loadPyodide } = (await import(/* @vite-ignore */ `${from}pyodide.mjs`)) as { loadPyodide: (o: { indexURL: string }) => Promise<PyodideAPI> };
  const py = await loadPyodide({ indexURL: from });
  await py.loadPackage("numpy", { messageCallback: () => {} });
  for (const [path, text] of Object.entries(await program)) {
    const at = `/tonglands/${path}`;
    py.FS.mkdirTree(at.slice(0, at.lastIndexOf("/")));
    py.FS.writeFile(at, text);
  }
  say({ stage: kept ? "Going on with your last world…" : "Making a world…" });
  const start = (await py.runPythonAsync(BEGIN)) as (text: (t: string) => void, data: (b: Uint8Array<ArrayBuffer>) => void, kept: Uint8Array | null, more: object) => Promise<{ ask(text: string): void }>;
  const running = await start(say, (b) => say(b.buffer), kept ? new Uint8Array(kept) : null, more);
  return (text) => running.ask(text);
}

let ask: Promise<(text: string) => void> | undefined;
addEventListener("message", ({ data }: MessageEvent<Start | string>) => {
  if (typeof data === "string") return void ask?.then((to) => to(data), () => {});
  ask = begin(data);
  ask.catch((e: Error) => say({ problem: e.message.trim().split("\n").at(-1)! }));
});
