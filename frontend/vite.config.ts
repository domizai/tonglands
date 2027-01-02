import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";
import { font } from "./tools/font.ts";
import { world } from "./tools/world.ts";

/** Another world than the usual one: TONGLANDS=127.0.0.1:8766 npm run dev */
const tonglands = process.env.TONGLANDS ?? "127.0.0.1:8765";

/** Usually the page shows the world that "uv run tonglands" runs. With --mode browser the world runs in the page, and nothing else is
 *  needed: beside the usual one, on a port and in a folder of its own. */
export default defineConfig(({ mode }) => {
  const inside = mode === "browser";
  return {
    plugins: [solid(), world(), font()],
    server: {
      port: inside ? 5174 : 5173,
      strictPort: true,
      ...(inside ? {} : { proxy: { "/ws": { target: `ws://${tonglands}`, ws: true } } }),
    },
    ...(inside ? { base: "./" } : {}), // wherever the files are put
    build: { chunkSizeWarningLimit: 900, ...(inside ? { outDir: "dist-browser" } : {}) }, // three.js is most of it
    worker: { format: "es" as const },
  };
});
