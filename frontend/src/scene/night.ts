/** How much darker the night is than it was first painted. Everything that shines on the world gets weaker by the
 *  same share, so that colours and shadows keep their balance; by day nothing changes. */

/** What is left of the light in the deepest night at full strength. With less, there are too few dark colours. */
export const LEAST = 0.22;
/** How bright the background is at midnight: the hour that counts as fully night. */
const MIDNIGHT = 0.3;

/** How far into the night it is, 0 to 1, from how bright the background is at this hour (1 by day). Evenings stay
 *  lighter for longer. */
export const nightly = (bright: number) => Math.max(0, Math.min(1, (1 - bright) / (1 - MIDNIGHT))) ** 1.5;

/** The share of light that is left. `strength`: 0 to 1. */
export const lightLeft = (bright: number, strength: number) => 1 - strength * (1 - LEAST) * nightly(bright);

/** In the dark, eyes see hardly any colour. 0: all colours as they are, 1: none left where no light reaches. */
export const paleness = { value: 0 };

/** Light of a fire or of lightning: with less than the first, colours are as pale as the night makes them; from
 *  the second on they are all there. */
const LIT = [0.35, 3] as const;

/** The share of its colour that a place keeps, as in the shader below. */
export function colourLeft(lamp: number, pale: number): number {
  const t = Math.max(0, Math.min(1, (lamp - LIT[0]) / (LIT[1] - LIT[0])));
  return 1 - pale * (1 - t * t * (3 - 2 * t));
}

/** For shaders that draw without three's own lighting, on a material with `lights: true`: how much light of fires and
 *  of lightning arrives at a place, in the view of the camera. Falls off as three's point lights do. */
export const LAMPS = `
  #if NUM_POINT_LIGHTS > 0
    struct PointLight { vec3 position; vec3 color; float distance; float decay; };
    uniform PointLight pointLights[NUM_POINT_LIGHTS];
  #endif
  vec3 lamps(vec3 place) {
    vec3 sum = vec3(0.0);
    #if NUM_POINT_LIGHTS > 0
      for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        float away = length(pointLights[i].position - place);
        float ends = clamp(1.0 - pow(away / pointLights[i].distance, 4.0), 0.0, 1.0);
        sum += pointLights[i].color * ends * ends / max(pow(away, pointLights[i].decay), 0.01);
      }
    #endif
    return sum;
  }`;

/** For shaders: faded(color, how much light of a fire or of lightning there is). */
export const FADED = `
  uniform float paleness;
  vec3 faded(vec3 color, float lamp) {
    // What eyes still see in the dark is mostly green and blue; red things look darker.
    float grey = dot(color, vec3(0.13, 0.67, 0.2));
    return mix(color, vec3(grey), paleness * (1.0 - smoothstep(${LIT[0].toFixed(2)}, ${LIT[1].toFixed(2)}, lamp)));
  }`;
