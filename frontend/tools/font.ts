/** The font of the interface, Satoshi. The file itself stays in ../private, which isn't in git: whoever has it there gets it written into the
 *  stylesheet, as base64. For everybody else the page takes the next font in style.css. */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "../../private/Satoshi_Complete/Fonts/WEB/fonts/Satoshi-Variable.woff2");

export function font(): Plugin {
  return {
    name: "tonglands-font",
    enforce: "pre",
    transform(css, id) {
      if (!id.split("?")[0].endsWith("/src/style.css")) return;
      if (!existsSync(FILE)) return void this.info("Satoshi isn't in ../private: the page gets the next font in style.css");
      return { code: `@font-face { font-family: Satoshi; src: url("data:font/woff2;base64,${readFileSync(FILE, "base64")}") format("woff2"); font-weight: 300 900; }\n${css}`, map: null };
    },
  };
}
