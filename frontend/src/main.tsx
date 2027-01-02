import { render } from "@solidjs/web";
import type { Mock } from "./net/mock";
import { LiveView } from "./ui/LiveView";
import { StyleTest } from "./ui/StyleTest";
import "./style.css";

// The live world. With #style the style test; with #gui a made-up world to judge the panels, which needs no simulation:
// #gui-night is the same by night, #gui-monster at dusk with the monster on its way through, #gui-new one that has just begun, #gui-over one in which everybody has died, #gui-stuck one that has stopped as nobody can think any more, #gui-waits one that waits until somebody can, and #gui-offline what one sees when Tonglands isn't running.
const MOCKS: Record<string, Mock> = { "#gui": "full", "#gui-night": "night", "#gui-monster": "monster", "#gui-new": "new", "#gui-over": "over", "#gui-stuck": "stuck", "#gui-waits": "waits", "#gui-offline": "offline" };
const mock = MOCKS[location.hash];
const style = location.hash === "#style";
window.addEventListener("hashchange", () => location.reload());
render(() => (style ? <StyleTest /> : <LiveView mock={mock} />), document.getElementById("app")!);
