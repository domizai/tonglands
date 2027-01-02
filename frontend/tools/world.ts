/** For the page in which the world runs by itself ("vite --mode browser"): brings along what the browser needs for it, under world/. That is
 *  Python as it runs in browsers (Pyodide, from node_modules), numpy built for it, and the simulation from ../src as it is. */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const PYODIDE = join(HERE, "../node_modules/pyodide");
const CACHE = join(HERE, "../node_modules/.cache/tonglands");
const PYTHON = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
/** Parts of the simulation that only a program of its own needs. */
const NOT_THERE = ["server.py", "viewer.py", "bias.py", "compare.py", "persona.py"];
/** What the finished page may do: load only its own files, and reach nobody but the providers of the models. So even if something foreign got
 *  into it, a key couldn't be sent anywhere else. Python needs "wasm-unsafe-eval"; styles that stand in the page are harmless, and the font stands in the stylesheet (font.ts). */
export const ONLY = [
  "default-src 'none'", "script-src 'self' blob: 'wasm-unsafe-eval'", "worker-src 'self' blob:", "connect-src 'self' https://api.anthropic.com https://api.openai.com",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src data:", "base-uri 'none'", "form-action 'none'",
].join("; ");
const KINDS: Record<string, string> = { mjs: "text/javascript", json: "application/json", wasm: "application/wasm" };

/** The simulation and its settings, each file by its place in the project. Another config: TONGLANDS_CONFIG=path. */
export function program(): string {
  const files: Record<string, string> = { "config/default.toml": readFileSync(process.env.TONGLANDS_CONFIG ?? join(ROOT, "config/default.toml"), "utf8") };
  const from = join(ROOT, "src/tonglands");
  for (const f of readdirSync(from, { recursive: true, encoding: "utf8" }).sort()) if (f.endsWith(".py") && !NOT_THERE.includes(f)) files[`src/tonglands/${f.replaceAll("\\", "/")}`] = readFileSync(join(from, f), "utf8");
  return JSON.stringify(files);
}

/** numpy isn't on npm: it comes from where Pyodide publishes it, once, and only if it is the one that Pyodide's own list names. */
async function numpy(): Promise<string> {
  const { version } = JSON.parse(readFileSync(join(PYODIDE, "package.json"), "utf8")) as { version: string };
  const { file_name: name, sha256 } = (JSON.parse(readFileSync(join(PYODIDE, "pyodide-lock.json"), "utf8")) as { packages: { numpy: { file_name: string; sha256: string } } }).packages.numpy;
  const path = join(CACHE, name);
  const right = (b: Uint8Array) => createHash("sha256").update(b).digest("hex") === sha256;
  if (existsSync(path) && right(readFileSync(path))) return path;
  console.log(`Getting numpy for the browser, once: ${name}`);
  const r = await fetch(`https://cdn.jsdelivr.net/pyodide/v${version}/full/${name}`);
  const file = new Uint8Array(await r.arrayBuffer());
  if (!r.ok || !right(file)) throw new Error(`${name} can't be had from Pyodide's server (${r.status}), or isn't what it should be`);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(path, file);
  return path;
}

export function world(): Plugin {
  /** The site's own domain, which GitHub writes into this file. A build empties the folder, so it has to be put back. */
  let domain: string | null = null;
  return {
    name: "tonglands-world",
    apply: (_, { mode }) => mode === "browser",
    configResolved({ root, build }) {
      const file = join(resolve(root, build.outDir), "CNAME");
      domain = existsSync(file) ? readFileSync(file, "utf8") : null;
    },
    configureServer(server) {
      const wheel = numpy();
      wheel.catch(() => {}); // told when somebody asks for it
      server.middlewares.use((q, a, next) => {
        const name = /^\/world\/([^/?]+)(?:\?.*)?$/.exec(q.url ?? "")?.[1];
        if (!name) return next();
        void (async () => {
          const file = name === "program.json" ? program() : PYTHON.includes(name) ? readFileSync(join(PYODIDE, name)) : name.endsWith(".whl") ? readFileSync(await wheel) : null;
          a.statusCode = file === null ? 404 : 200;
          a.setHeader("content-type", KINDS[name.split(".").at(-1)!] ?? "application/octet-stream");
          a.end(file ?? "");
        })().catch((e: Error) => ((a.statusCode = 500), a.end(e.message)));
      });
    },
    transformIndexHtml: { order: "post", handler: (_, { bundle }) => (bundle ? [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: ONLY }, injectTo: "head-prepend" }, { tag: "meta", attrs: { name: "referrer", content: "no-referrer" }, injectTo: "head" }] : []) },
    async generateBundle() {
      const add = (name: string, source: string | Uint8Array) => this.emitFile({ type: "asset", fileName: `world/${name}`, source });
      for (const f of PYTHON) add(f, readFileSync(join(PYODIDE, f)));
      const wheel = await numpy();
      add(relative(CACHE, wheel), readFileSync(wheel));
      add("program.json", program());
      this.emitFile({ type: "asset", fileName: ".nojekyll", source: "" }); // GitHub Pages takes the files as they are
      if (domain) this.emitFile({ type: "asset", fileName: "CNAME", source: domain });
    },
  };
}
