/** Grass bends down around small animals, or one would not find them in it. A map with two points along every cell
 *  says where, and how much. */

import { ClampToEdgeWrapping, DataTexture, LinearFilter, RedFormat, UnsignedByteType, Vector2 } from "three";

const FINE = 2;

export const pressed = {
  pressMap: { value: null as DataTexture | null },
  pressSize: { value: new Vector2(1, 1) },
};
let data = new Uint8Array(0);
let marked: number[] = [];

/** `w`, `h`: size of the block; the places are counted from its middle. */
export function press(w: number, h: number, places: readonly { x: number; z: number; wide: number }[]): void {
  const [cols, rows] = [w * FINE, h * FINE];
  if (pressed.pressSize.value.x !== w || pressed.pressSize.value.y !== h || !pressed.pressMap.value) {
    pressed.pressSize.value.set(w, h);
    pressed.pressMap.value?.dispose();
    data = new Uint8Array(cols * rows);
    marked = [];
    const map = new DataTexture(data, cols, rows, RedFormat, UnsignedByteType);
    map.minFilter = map.magFilter = LinearFilter;
    map.wrapS = map.wrapT = ClampToEdgeWrapping;
    map.unpackAlignment = 1;
    pressed.pressMap.value = map;
  }
  if (!places.length && !marked.length) return;
  for (const k of marked) data[k] = 0;
  marked = [];
  for (const { x, z, wide } of places) {
    const [u, v] = [(x + w / 2) * FINE - 0.5, (z + h / 2) * FINE - 0.5];
    const reach = Math.ceil(wide * FINE) + 1;
    for (let j = Math.floor(v) - reach + 1; j <= Math.floor(v) + reach; j++) {
      for (let i = Math.floor(u) - reach + 1; i <= Math.floor(u) + reach; i++) {
        if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
        const much = Math.max(0, Math.min(1, 1.5 - Math.hypot(i - u, j - v) / (wide * FINE)));
        const k = j * cols + i;
        if (much * 255 <= data[k]) continue;
        data[k] = much * 255;
        marked.push(k);
      }
    }
  }
  pressed.pressMap.value!.needsUpdate = true;
}
