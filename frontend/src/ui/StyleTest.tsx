/** The style test: one piece of world, one creature, and knobs for the questions of taste. */

import { createSignal, For, onSettled, Show } from "solid-js";
import { FUR, type Fur, groom } from "../scene/fur";
import { BULK } from "../scene/passer";
import { type Act, dress, type Pelt } from "../scene/monster";
import { PACE, STRIKES, type Way as Blow } from "../scene/strikes";
import { type Pounce, POUNCES } from "../scene/pounce";
import { type Roof, ROOFS } from "../scene/houses";
import { USUAL } from "./chapters";
import { type Shelter, SHELTERS } from "../scene/shelters";
import { givesWay } from "../scene/see";
import { type Trailing, trailing } from "../scene/trails";
import { dim } from "./dark";
import { BOOK, type Doing, MOODS, type Mood } from "../scene/creature";
import { Demo, OCCUPANTS, type Stand } from "../scene/demo";
import { LESSON } from "../scene/lessons";
import { TOPICS } from "../scene/topics";
import { LOOK } from "../look";
import { sets } from "../scene/palette";
import { BEAN, type Shape } from "../scene/shape";
import type { Dither } from "../scene/pixels";
import type { Sky } from "../scene/stage";
import { glowing, SUNRISE, SUNSET } from "../scene/twilight";
import { Ear } from "../sound/ear";
import { Voices } from "../sound/player";
import { Birds, birdsOf, type BirdTuning } from "../sound/birds";
import type { Burns } from "../scene/ablaze";
import type { Bed } from "../scene/bed";
import { gleams, glitters } from "../scene/impact";
import { glow as aglow } from "../scene/lightning";
import type { Rock } from "../scene/rock";
import type { Shore } from "../scene/shore";
import { banksOf } from "../scene/banks";
import type { Snowing } from "../scene/snow";
import { type Dusting, dustingOf } from "../scene/sanddust";
import { type Drifting, driftingOf } from "../scene/spindrift";
import { exposed, life } from "../scene/sparks";
import { type Ripples, setRipples } from "../scene/ripples";
import type { Splash } from "../scene/splashes";
import { birthOf, BirthSound } from "../sound/birth";
import { buttonsOf, ButtonSound } from "../sound/buttons";
import { Campfire, campfireOf } from "../sound/campfire";
import { Music, musicOf, trackOf } from "../sound/music";
import { NightSounds, nightOf, type NightTuning } from "../sound/night";
import { Roar, roarOf, type RoarTuning } from "../sound/roar";
import { AWAY, Stream, streamOf } from "../sound/stream";
import { WildfireSound, wildfireOf } from "../sound/wildfire";
import { WindSound, windOf, type WindTuning } from "../sound/wind";
import { Weather, weatherOf, type WeatherTuning } from "../sound/weather";
import { semitones, soundOf, type Tuning, voiceOf } from "../sound/voice";
import { keys } from "./keys";
import { Bubbles } from "./bubbles";
import { Waiting } from "./Waiting";

const RUFFLES: { key: keyof Ripples; label: string; from: number; to: number; say: (v: number) => string }[] = [
  { key: "variety", label: "Variety of the waves", from: 0, to: 1, say: (v) => (v ? part(v) : "two regular ones") },
  { key: "rough", label: "Roughness of the water", from: 0, to: 2.5, say: (v) => (v ? part(v) : "flat") },
  { key: "size", label: "Size of the waves", from: 0.4, to: 3, say: (v) => part(v) },
  { key: "gusts", label: "Gusts on the water", from: 0, to: 1.75, say: (v) => (v ? part(v) : "none") },
];
const BEASTS = ["Mellow 1", "Mellow 2", "Mellow 3", "Mellow 4", "Mellow 5", "Snarl 1", "Snarl 2", "Snarl 3", "Snarl 4", "Snarl 5", "Snarl 6"];
/** So many pieces of wood, clay and stone a house takes, and how much of it is to be seen after each of them, as Tonglands tells it. */
const PIECES_OF_HOUSE = USUAL.house[0] + USUAL.house[1] + USUAL.house[2];
const built = (pieces: number) => (pieces < PIECES_OF_HOUSE ? (0.94 * pieces) / PIECES_OF_HOUSE : 1);
const PIECES = { things: "What they make", shapes: "Shapes", family: "Ages and sizes", voices: "Voices", beasts: "Mellows and Snarls", monsters: "The monster", shelters: "Shelters", houses: "Houses", lessons: "Lessons", hidden: "Hidden Tonglings", grain: "Grain", rock: "Bare rock", lake: "Lake", boats: "Rowboats", wading: "Shallow water", desert: "Desert", valley: "Valley", hills: "Hills", world: "Your 64 × 64 world" };
const SPLASHES = [["many", "Drops of a landing", 3], ["high", "How high they fly", 3], ["size", "How large they are", 3], ["rings", "Rings on the water", 2]] as const;
const SHAFTS = [["strength", "How dense", 0, 2], ["height", "How high above the ground", 0.3, 5], ["day", "Of that by day as well", 0, 1], ["ahead", "Brighter towards the sun", 0, 1]] as const;
const DEPTHS = [["strength", "How dark"], ["trees", "Of that under trees"], ["sun", "Sunlight is dimmed there as well"]] as const;
const SKIES: Record<Sky, string> = { blue: "Blue", teal: "Teal", sand: "Sand", pale: "Pale grey", light: "Light grey", middle: "Mid grey", dark: "Dark grey", mauve: "Warm grey" };

/** How large a pixel of the picture is on this screen. */
const onScreen = (size: number) => { const n = Math.round(size * Math.min(2, window.devicePixelRatio)); return `${size} = ${n} × ${n} of your screen`; };
const COLOURS = { 16: "16", 32: "32", 64: "64", 128: "128", 256: "256", 512: "512", 1024: "1024", 2048: "2048", 0: "All" };
const PATTERNS = { 0: "None", 2: "2 × 2", 4: "4 × 4", 8: "8 × 8" };
const ANGLES = { iso: "35°", even: "30°, even steps" };

const part = (v: number) => `${Math.round(v * 100)} %`;
const WEATHER: { key: keyof WeatherTuning; label: string; say: (v: number) => string }[] = [
  { key: "rain", label: "Volume of the rain", say: part },
  { key: "thunder", label: "Volume of the thunder", say: part },
  { key: "deep", label: "Depth of the thunder", say: part },
  { key: "distance", label: "Distance of the thunder", say: (v) => (v < 0.05 ? "always right here" : v > 0.95 ? "as far as it is seen" : part(v)) },
];
const SHORES: { key: keyof Shore; label: string; most: number; step: number; say: (v: number) => string }[] = [
  { key: "strong", label: "Shoreline", most: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "wide", label: "Width of the shoreline", most: 1.5, step: 0.05, say: (v) => `${v.toFixed(2)} cells` },
  { key: "white", label: "Colour of the shoreline", most: 1, step: 0.05, say: (v) => (v < 0.03 ? "light blue" : v > 0.97 ? "white" : `${part(v)} white`) },
  { key: "soft", label: "Softness of the shoreline", most: 1, step: 0.05, say: (v) => (v < 0.03 ? "a clear edge" : part(v)) },
  { key: "waves", label: "Waves at the shoreline", most: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "uneven", label: "Unevenness of the shoreline", most: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
];
const ROCKS: { key: keyof Rock; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "rugged", label: "Ruggedness of rock", from: 0, to: 3, step: 0.1, say: (v) => (v ? part(v) : "flat") },
  { key: "facets", label: "Facets of rock", from: 1, to: 8, step: 1, say: (v) => `${2 * v * v} per cell` },
  { key: "slabs", label: "Size of its slabs", from: 0.4, to: 4, step: 0.1, say: (v) => `${v.toFixed(1)} cells` },
  { key: "cracks", label: "Cracks in rock", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "greys", label: "Different greys", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
];
const BEDS: { key: keyof Bed; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "clear", label: "Clear shallows", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "stones", label: "Stones on the bed", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "only sand") },
  { key: "size", label: "Size of these stones", from: 0.3, to: 4, step: 0.1, say: part },
  { key: "deep", label: "Depth of the effect", from: 0, to: 0.6, step: 0.02, say: (v) => (v ? `${v.toFixed(2)} cells` : "flat") },
  { key: "steps", label: "Steps of the parallax mapping", from: 0, to: 96, step: 1, say: (v) => (v ? `${v}` : "off") },
  { key: "bend", label: "Waves bend the bed", from: 0, to: 2, step: 0.1, say: (v) => (v ? part(v) : "not at all") },
  { key: "light", label: "Ripples of light", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "rocks", label: "Rocks in the water", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
];
const SNOWS: { key: keyof Snowing; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "much", label: "Snow", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "deep", label: "Height of deep snow", from: 0.05, to: 0.8, step: 0.05, say: (v) => `${v.toFixed(2)} cells` },
  { key: "cling", label: "Snow on trees and roofs", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "prints", label: "Depth of footprints", from: 0, to: 0.95, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "lasts", label: "Snowfall fills them in", from: 0, to: 300, step: 5, say: (v) => (v ? `${v} seconds` : "never") },
  { key: "glitter", label: "Glitter of the snow", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "ice", label: "Ice on the water", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
];
const TUFTS: { key: "many" | "long" | "thick"; label: string; from: number; to: number }[] = [
  { key: "many", label: "Number of tufts", from: 0.3, to: 2.5 },
  { key: "long", label: "Their length", from: 0.4, to: 2 },
  { key: "thick", label: "Their thickness", from: 0.4, to: 2.5 },
];
const TRAILS: { key: keyof Trailing; label: string; to: number; step: number; say: (v: number) => string }[] = [
  { key: "long", label: "Length of the light trails", to: 3, step: 0.05, say: (v) => (v ? `${v.toFixed(2)} seconds` : "none") },
  { key: "wide", label: "Their width", to: 2.5, step: 0.05, say: part },
  { key: "bright", label: "Their brightness", to: 1, step: 0.05, say: part },
  { key: "drift", label: "Their drift", to: 2, step: 0.05, say: (v) => (v ? `${v.toFixed(2)} cells a second` : "none") },
  { key: "waver", label: "Their waver", to: 0.6, step: 0.02, say: (v) => (v ? part(v / 0.12) : "none") },
];
const HAIRS: { key: Exclude<keyof Fur, "coat">; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "long", label: "Length of the hairs", from: 0.2, to: 2, step: 0.05, say: part },
  { key: "deep", label: "Thickness of the coat", from: 0, to: 0.15, step: 0.005, say: (v) => `${((v / 1.37) * 100).toFixed(1)} % of its height` },
  { key: "thick", label: "Thickness of the hairs", from: 0.5, to: 4, step: 0.1, say: (v) => `${v.toFixed(1)}×` },
  { key: "relief", label: "Light on the hairs", from: 0, to: 2, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "shade", label: "Darkness between them", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "frayed", label: "Frayed outline", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
];
const DRIFTS: { key: keyof Drifting; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "strong", label: "Snow blown over the ground", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "share", label: "How often it blows", from: 0, to: 1, step: 0.05, say: (v) => (v ? `${part(v)} of the time` : "never") },
  { key: "squall", label: "Size of a squall", from: 5, to: 60, step: 1, say: (v) => `${v} cells` },
  { key: "high", label: "Height of blown snow", from: 0.1, to: 2, step: 0.05, say: (v) => `${v.toFixed(2)} cells` },
  { key: "long", label: "Length of its ribbons", from: 1, to: 14, step: 0.5, say: (v) => `${v} cells` },
  { key: "fast", label: "Speed of blown snow", from: 0.2, to: 2.5, step: 0.1, say: (v) => `${v.toFixed(1)}×` },
  { key: "shade", label: "Its shadow", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
];
const DUSTS: { key: keyof Dusting; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "strong", label: "Sand blown over the ground", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "share", label: "How often it blows", from: 0, to: 1, step: 0.05, say: (v) => (v ? `${part(v)} of the time` : "never") },
  { key: "squall", label: "Size of a squall", from: 5, to: 60, step: 1, say: (v) => `${v} cells` },
  { key: "high", label: "Height of blown sand", from: 0.1, to: 2, step: 0.05, say: (v) => `${v.toFixed(2)} cells` },
  { key: "long", label: "Length of its ribbons", from: 1, to: 14, step: 0.5, say: (v) => `${v} cells` },
  { key: "fast", label: "Speed of blown sand", from: 0.2, to: 2.5, step: 0.1, say: (v) => `${v.toFixed(1)}×` },
  { key: "shade", label: "Its shadow", from: 0, to: 1, step: 0.05, say: (v) => (v ? part(v) : "none") },
  { key: "moist", label: "Where the sand is wet", from: 0, to: 1, step: 0.05, say: (v) => (v ? `${part(v)} as much` : "none") },
];
const VOICE: { key: keyof Tuning; label: string; from: number; to: number; step: number; say: (v: number) => string }[] = [
  { key: "pitch", label: "Pitch", from: -12, to: 18, step: 1, say: (v) => `${v < 0 ? "−" : "+"}${Math.abs(v)} semitones` },
  { key: "differ", label: "Differences between them", from: 0, to: 2, step: 0.1, say: (v) => `${Math.round(v * 100)} %` },
  { key: "long", label: "Length", from: 0.5, to: 2.5, step: 0.05, say: (v) => `${v.toFixed(2)}×` },
  { key: "swing", label: "Swing", from: 0, to: 3, step: 0.1, say: (v) => `${Math.round(v * 100)} %` },
  { key: "vibrato", label: "Vibration", from: 0, to: 2, step: 0.05, say: (v) => (v ? `±${v.toFixed(2)} semitones` : "none") },
  { key: "soft", label: "Softness", from: 0, to: 1, step: 0.05, say: (v) => `${Math.round(v * 100)} %` },
  { key: "volume", label: "Volume", from: 0, to: 1, step: 0.05, say: (v) => `${Math.round(v * 100)} %` },
];

/** Between two extremes, in words. */
const between = (less: string, more: string) => (v: number) => (Math.abs(v) < 0.05 ? "neither" : `${v < 0 ? less : more} ${Math.round(Math.abs(v) * 100)} %`);
const KNOBS: { gene: keyof Shape | "hue" | "light"; label: string; from: number; say: (v: number) => string }[] = [
  { gene: "top", label: "Shape: widest", from: -1, say: between("at the bottom", "at the top") },
  { gene: "waist", label: "Shape: middle", from: -1, say: between("belly", "waist") },
  { gene: "corner", label: "Shape: outline", from: -1, say: between("pointed", "boxy") },
  { gene: "slender", label: "Shape: figure", from: -1, say: between("short", "tall") },
  { gene: "hue", label: "Fur: colour", from: 0, say: (v) => `${Math.round(v * 360)}°` },
  { gene: "light", label: "Fur: lightness", from: 0, say: (v) => `${Math.round(v * 100)} %` },
];

function Choice<T extends string | number>(props: { label: string; options: Record<T, string>; value: T; pick: (v: T) => void }) {
  return (
    <fieldset>
      <legend>{props.label}</legend>
      <For each={Object.entries(props.options) as [T, string][]}>
        {([key, name]) => (
          <button type="button" aria-pressed={String(props.value) === String(key) ? "true" : "false"} onClick={() => props.pick(key)}>
            {name}
          </button>
        )}
      </For>
    </fieldset>
  );
}

const clock = (h: number) => `${String(Math.floor(h) % 24).padStart(2, "0")}:${String(Math.round((h % 1) * 60) % 60).padStart(2, "0")}`;
const word = (s: string) => s[0].toUpperCase() + s.slice(1);

export function StyleTest() {
  let canvas!: HTMLCanvasElement;
  let panel!: HTMLElement;
  let demo: Demo;
  const [piece, setPiece] = createSignal<keyof typeof PIECES>("things");
  const [waits, setWaits] = createSignal("no");
  const [through, setThrough] = createSignal(givesWay.value);
  const [backdrop, setBackdrop] = createSignal<Sky>("pale");
  const [hour, setHour] = createSignal(10);
  const vapour = { strength: LOOK.fog, height: LOOK.fog_height, share: LOOK.fog_share, bank: LOOK.fog_bank, humidity: 0.95 };
  const [fog, setFog] = createSignal({ ...vapour });
  const mist = (change: Partial<typeof vapour>) => {
    Object.assign(vapour, change);
    setFog({ ...vapour });
    demo.stage.setFog(vapour.strength, vapour.height, vapour.share, vapour.bank);
    if (change.humidity !== undefined) demo.stage.setHumidity(() => vapour.humidity);
  };
  const glow = { strength: LOOK.night_bloom, threshold: LOOK.bloom_threshold };
  const [bloom, setBloom] = createSignal({ ...glow });
  const shine = (change: Partial<typeof glow>) => {
    Object.assign(glow, change);
    setBloom({ ...glow });
    demo.stage.setBloom(glow.strength, glow.threshold);
    nightfall();
  };
  const [pale, setPale] = createSignal(LOOK.night_paleness);
  /** By day one would see nothing of what a slider for the night does. */
  const nightfall = () => {
    if (hour() <= 6 || hour() >= 20) return;
    setHour(0);
    demo.stage.setHour(0);
  };
  const [night, setNight] = createSignal(LOOK.night_darkness);
  const ear = new Ear();
  const voices = new Voices(ear);
  const weather = new Weather(ear);
  Object.assign(weather.tuning, weatherOf(LOOK));
  const [loud, setLoud] = createSignal({ ...weather.tuning, on: false });
  let hearing = 0;
  const listen = (on: boolean) => {
    setLoud((old) => ({ ...old, on }));
    clearInterval(hearing);
    const now = () => {
      const { share, pan, near } = demo.stage.rainInSight();
      weather.rains(share, pan, near);
      setFalls(share);
    };
    if (on) now(), (hearing = window.setInterval(now, 250));
    else weather.rains(0);
  };
  const [falls, setFalls] = createSignal(0);
  const stream = new Stream(ear);
  stream.volume = streamOf(LOOK);
  const [murmur, setMurmur] = createSignal({ volume: stream.volume, on: false });
  const [spotted, setSpotted] = createSignal("");
  let nearby = 0;
  const lap = (on: boolean) => {
    setMurmur((old) => ({ ...old, on }));
    clearInterval(nearby);
    const now = () => {
      const r = demo.stage.waterInSight();
      stream.runs(r);
      setSpotted(!r.share ? "there is no running water where you look" : r.near <= AWAY ? "you see running water, but from too far away" : "you see running water");
    };
    if (on) now(), (nearby = window.setInterval(now, 250));
    else stream.runs(null);
  };
  const music = new Music(ear);
  music.volume = musicOf(LOOK);
  const [tune, setTune] = createSignal({ volume: music.volume, on: false });
  let playing = 0;
  const strum = (on: boolean) => {
    setTune((old) => ({ ...old, on }));
    clearInterval(playing);
    music.plays(on, demo.stage.nighttime, trees.year);
    playing = window.setInterval(() => music.plays(on && !document.hidden, demo.stage.nighttime, trees.year), 250);
  };
  const campfire = new Campfire(ear);
  campfire.volume = campfireOf(LOOK);
  const [hearth, setHearth] = createSignal({ volume: campfire.volume, on: false, seen: 0 });
  let burning = 0;
  const kindle = (on: boolean) => {
    clearInterval(burning);
    const now = () => {
      const fires = demo.stage.firesInSight(demo.made.burning);
      campfire.burns(fires);
      setHearth((old) => ({ ...old, on, seen: fires.each.length }));
    };
    if (on) now(), (burning = window.setInterval(now, 250));
    else campfire.burns(null), setHearth((old) => ({ ...old, on }));
  };
  const wild = new WildfireSound(ear);
  wild.volume = wildfireOf(LOOK);
  const [raging, setRaging] = createSignal({ volume: wild.volume, on: false, size: 0 });
  let spreading = 0;
  const rage = (on: boolean) => {
    clearInterval(spreading);
    const now = () => {
      const seen = demo.stage.wildfireInSight();
      wild.rages(seen);
      setRaging((old) => ({ ...old, on, size: Math.ceil(seen.size) }));
    };
    if (on) now(), (spreading = window.setInterval(now, 250));
    else wild.rages(null), setRaging((old) => ({ ...old, on }));
  };
  const nights = new NightSounds(ear);
  nights.tuning = nightOf(LOOK);
  const [dusk, setDusk] = createSignal({ ...nights.tuning, on: false });
  let nightly = 0;
  const hush = (on: boolean) => {
    clearInterval(nightly);
    const now = () => {
      const { share, near } = demo.stage.rainInSight();
      nights.falls({ dark: demo.stage.nighttime, rain: demo.stage.still ? 1 : share, near }, () => demo.stage.anyTree());
    };
    if (on) nightfall(), now(), (nightly = window.setInterval(now, 250));
    else nights.falls(null, () => null);
    setDusk((old) => ({ ...old, on }));
  };
  const lull = (change: Partial<NightTuning>) => {
    Object.assign(nights.tuning, change);
    setDusk((old) => ({ ...old, ...change }));
  };
  const birds = new Birds(ear);
  birds.tuning = birdsOf(LOOK);
  const [song, setSong] = createSignal({ ...birds.tuning, on: false, wet: 0, there: false });
  const trill = (change: Partial<BirdTuning>) => {
    Object.assign(birds.tuning, change);
    setSong((old) => ({ ...old, ...change }));
  };
  let singing = 0;
  const chirp = (on: boolean) => {
    clearInterval(singing);
    const now = () => {
      const rain = demo.stage.rainInSight().share;
      const flock = demo.stage.birdsInSight();
      birds.sing({ dark: demo.stage.nighttime, rain }, flock);
      setSong((old) => ({ ...old, wet: rain, there: !!flock }));
    };
    if (on) {
      if (hour() < 7 || hour() > 17) at(10);
      now();
      singing = window.setInterval(now, 250);
    } else birds.sing(null, null);
    setSong((old) => ({ ...old, on }));
  };
  const gale = new WindSound(ear);
  gale.tuning = windOf(LOOK);
  const [howl, setHowl] = createSignal({ ...gale.tuning, on: false });
  let blowing = 0;
  const bluster = (on: boolean) => {
    clearInterval(blowing);
    const now = () => gale.blows(demo.stage.wind.length(), demo.stage.still ? demo.stage.nighttime : 0);
    if (on) now(), (blowing = window.setInterval(now, 250));
    else gale.blows(null);
    setHowl((old) => ({ ...old, on }));
  };
  const swell = (change: Partial<WindTuning>) => {
    Object.assign(gale.tuning, change);
    setHowl((old) => ({ ...old, ...change }));
  };
  const roar = (change: Partial<WeatherTuning>) => {
    Object.assign(weather.tuning, change);
    setLoud((old) => ({ ...old, ...change }));
  };
  Object.assign(voices.tuning, soundOf(LOOK));
  const [sound, setSound] = createSignal({ ...voices.tuning });
  const [words, setWords] = createSignal("Hello, little one.");
  let words_ = words();
  const [heard, setHeard] = createSignal("");
  let saying = "Momo";
  const speak = (name: string, calls = false) => {
    saying = name;
    demo.speak(name, calls);
  };
  let calls = 0;
  let again = 0;
  /** Whoever spoke last speaks again, so that one hears what a slider does. */
  const retune = (change: Partial<Tuning>) => {
    Object.assign(voices.tuning, change);
    setSound({ ...voices.tuning });
    clearTimeout(again);
    again = window.setTimeout(() => speak(saying), 250);
  };
  let turn = 0;
  /** One after the other: the next begins when the one before is done. */
  const chorus = (names: string[]) => {
    clearTimeout(turn);
    const next = ([name, ...rest]: string[]) => {
      if (!name) return;
      speak(name);
      turn = window.setTimeout(() => next(rest), took * 1000 + 350);
    };
    next(names);
  };
  let took = 0;
  const sunset = { strength: LOOK.twilight, hours: LOOK.twilight_hours, low: LOOK.twilight_low };
  const [twilight, setTwilight] = createSignal({ ...sunset });
  const at = (h: number) => {
    setHour(h);
    demo.stage.setHour(h);
  };
  /** Shown in the evening, unless it is already early or late enough to see something. */
  const redden = (change: Partial<typeof sunset>) => {
    Object.assign(sunset, change);
    setTwilight({ ...sunset });
    demo.stage.setTwilight(sunset);
    if (glowing(hour(), sunset.hours) < 0.3) at(SUNSET);
  };
  const [mood, setMood] = createSignal<Mood>("calm");
  const [doing, setDoing] = createSignal<Doing | "hopping" | "bones">("standing");
  const [kept, setKept] = createSignal(1);
  const stage = () => (kept() > 0.94 ? PIECES_OF_HOUSE : Math.max(1, Math.round((kept() / 0.94) * PIECES_OF_HOUSE)));
  const [wood, setWood] = createSignal(4);
  const [wet, setWet] = createSignal(0);
  const [tilts, setTilts] = createSignal(BOOK.tilt);
  const [thick, setThick] = createSignal(LOOK.cloud_thickness);
  const [sky, setSky] = createSignal({ on: true, rain: 0.4, wind: 1, soft: true });
  type Air = ReturnType<typeof sky>;
  const air = (change: Partial<Air>) => {
    setSky((old) => ({ ...old, ...change }));
    demo.sky(change);
  };
  const Slider = (props: { label: string; what: "rain" | "wind"; from: number; to: number; step: number; as: (v: number) => string }) => (
    <fieldset>
      <legend>{props.label} <output>{props.as(sky()[props.what])}</output></legend>
      <input type="range" min={props.from} max={props.to} step={props.step} value={sky()[props.what]} onInput={(e) => air({ [props.what]: Number(e.currentTarget.value) })} />
    </fieldset>
  );
  const percent = (v: number) => `${Math.round(v * 100)} %`;
  const [rays, setRays] = createSignal({ on: LOOK.light_haze > 0, strength: LOOK.light_haze || 0.5, height: LOOK.light_haze_height, day: LOOK.light_haze_day, ahead: LOOK.light_haze_ahead });
  /** Shown in the evening, unless it is already early or late enough to see something. */
  const ray = (change: Partial<{ on: boolean; strength: number; height: number; day: number; ahead: number }> = {}) => {
    const now = { ...rays(), ...change };
    setRays(now);
    demo.stage.setShafts(now.on ? now.strength : 0, now.height, now.day, now.ahead);
    if (Object.keys(change).length && !("day" in change) && glowing(hour(), sunset.hours) < 0.3) at(SUNSET);
  };
  const [deep, setDeep] = createSignal({ on: LOOK.hollows > 0, strength: LOOK.hollows || 1, trees: LOOK.hollows_trees, sun: LOOK.hollows_sun });
  const hollow = (change: Partial<{ on: boolean; strength: number; trees: number; sun: number }> = {}) => {
    const now = { ...deep(), ...change };
    setDeep(now);
    demo.stage.setHollows(now.on ? now.strength : 0, now.trees, now.sun);
  };
  const [mists, setMists] = createSignal<"pixels" | "soft">("pixels");
  const [clouds, setClouds] = createSignal<"pixels" | "soft">("pixels");
  const [fur, setFur] = createSignal<"facets" | "smooth">("smooth");
  const [prowls, setProwls] = createSignal<Act>("standing");
  const [hut, setHut] = createSignal<Shelter>("leaves");
  const [trial, setTrial] = createSignal<Demo["trial"]>({ size: 1, who: "tallest", asleep: false, ducks: true });
  const lodge = (change: Partial<Demo["trial"]>) => { demo.lodge(change); setTrial({ ...demo.trial }); };
  const [teaching, setTeaching] = createSignal<Demo["teaching"]>({ topic: "houses", ...LESSON });
  const school = (change: Partial<Demo["teaching"]>) => { demo.school(change); setTeaching({ ...demo.teaching }); };
  const [splash, setSplash] = createSignal<Splash>({ many: LOOK.splash_drops, high: LOOK.splash_height, size: LOOK.splash_size, rings: LOOK.splash_rings });
  const [regatta, setRegatta] = createSignal<Demo["regatta"]>({ size: 1, who: "usual", rows: true });
  const launch = (change: Partial<Demo["regatta"]>) => { demo.launch(change); setRegatta({ ...demo.regatta }); };
  const [street, setStreet] = createSignal({ painted: false, round: 1, size: 1, cells: true, stand: "apart" as Stand, join: true, cover: "wood" as Roof, lived: true });
  const build = (change: Partial<typeof demo.street>) => { demo.build(change); setStreet({ ...demo.street }); };
  const [pounce, setPounce] = createSignal<Pounce | "all">("all");
  const [blow, setBlow] = createSignal<Blow>("slam");
  const [pace, setPace] = createSignal(PACE);
  const [faced, setFaced] = createSignal<"far" | "close">("close");
  const [tufts, setTufts] = createSignal({ many: 1, long: 1, thick: 1 });
  const [trails, setTrails] = createSignal<Trailing>({ ...trailing });
  const [pelt, setPelt] = createSignal<Pelt>("tufts");
  const [bulk, setBulk] = createSignal(BULK);
  const [hair, setHair] = createSignal<Fur>({ ...FUR });
  const comb = (change: Partial<Fur>) => {
    setHair((old) => ({ ...old, ...change }));
    groom({ ...hair(), ...change });
  };
  const usual: Ripples = { variety: LOOK.water_variety, rough: LOOK.water_roughness, size: LOOK.water_wave_size, gusts: LOOK.water_gusts };
  const [waves, setWaves] = createSignal(usual);
  const ruffle = (change: Partial<Ripples>) => { const now = { ...waves(), ...change }; setRipples(now); setWaves(now); };
  const [water, setWater] = createSignal<"facets" | "smooth">("smooth");
  const lawn = { many: LOOK.grass, tall: LOOK.grass_height };
  const [grass, setGrass] = createSignal({ ...lawn });
  const sow = (change: Partial<typeof lawn>) => {
    Object.assign(lawn, change);
    setGrass({ ...lawn });
    demo.stage.setGrass(lawn.many, lawn.tall);
  };
  const foliage = { many: LOOK.leaves, long: LOOK.leaf_length };
  const [leaf, setLeaf] = createSignal({ ...foliage });
  const sprout = (change: Partial<typeof foliage>) => {
    Object.assign(foliage, change);
    setLeaf({ ...foliage });
    demo.stage.setLeaves(foliage.many, foliage.long);
  };
  // Something to begin with, as long as the real world has none.
  const none = !LOOK.grass_noise && !LOOK.grass_hue;
  const green = { noise: none ? 0.35 : LOOK.grass_noise, hue: none ? 0.35 : LOOK.grass_hue, size: LOOK.grass_grain, share: LOOK.grass_share, clumps: LOOK.grass_clumps };
  const [turf, setTurf] = createSignal({ ...green });
  const strew = (change: Partial<typeof green>) => {
    Object.assign(green, change);
    setTurf({ ...green });
    demo.stage.setTurf(green);
  };
  const rim = { wide: LOOK.border_fray, size: LOOK.border_size, grain: LOOK.border_grain };
  const [border, setBorder] = createSignal({ ...rim });
  const wear = (change: Partial<typeof rim>) => {
    Object.assign(rim, change);
    setBorder({ ...rim });
    demo.stage.setFray(rim.wide, rim.size, rim.grain);
  };
  const blast = { strength: LOOK.gusts, size: LOOK.gust_size };
  const [gusts, setGusts] = createSignal({ ...blast });
  const gust = (change: Partial<typeof blast>) => {
    Object.assign(blast, change);
    setGusts({ ...blast });
    demo.stage.setGusts(blast.strength, blast.size);
  };
  const flaming = { flames: LOOK.flames, smoke: LOOK.smoke, wild: LOOK.wildfire_sparks, camp: LOOK.campfire_sparks, trails: LOOK.spark_trails, life: LOOK.spark_life };
  const [blaze, setBlaze] = createSignal({ ...flaming });
  const burn = (change: Partial<typeof flaming>) => {
    Object.assign(flaming, change);
    setBlaze({ ...flaming });
    demo.stage.setWildfire(flaming.flames, flaming.smoke, flaming.wild);
    demo.made.setSparks(flaming.camp);
    exposed.value = flaming.trails;
    life.value = flaming.life;
  };
  const hewn: Rock = { rugged: LOOK.rock_ruggedness, facets: LOOK.rock_facets, slabs: LOOK.rock_slabs, cracks: LOOK.rock_cracks, greys: LOOK.rock_greys };
  const [stone, setStone] = createSignal({ ...hewn });
  const hew = (change: Partial<Rock>) => {
    Object.assign(hewn, change);
    setStone({ ...hewn });
    demo.stage.setRock(hewn);
  };
  const shoal: Bed = { clear: LOOK.water_clear, stones: LOOK.bed_stones, size: LOOK.bed_size, deep: LOOK.bed_depth, steps: LOOK.bed_steps, bend: LOOK.bed_bend, light: LOOK.bed_light, rocks: LOOK.water_rocks };
  const [shallows, setShallows] = createSignal({ ...shoal });
  const wade = (change: Partial<Bed>) => {
    Object.assign(shoal, change);
    setShallows({ ...shoal });
    demo.stage.setBed(shoal);
  };
  const beach: Shore = { wide: LOOK.shore_width, white: LOOK.shore_white, strong: LOOK.shore_strength, soft: LOOK.shore_softness, waves: LOOK.shore_waves, uneven: LOOK.shore_uneven };
  const [coast, setCoast] = createSignal({ ...beach });
  const wash = (change: Partial<Shore>) => {
    Object.assign(beach, change);
    setCoast({ ...beach });
    demo.stage.setShore(beach);
  };
  const frozen: Snowing = { much: 0, deep: LOOK.snow_height, cling: LOOK.snow_cling, prints: LOOK.footprints, lasts: LOOK.footprints_last, glitter: LOOK.snow_glitter, ice: 0 };
  let falling = false;
  const trees = { season: "summer", leaves: 1, autumn: false, year: 0.5 };
  const [winter, setWinter] = createSignal({ ...frozen, falls: falling, ...trees });
  const snows = (change: Partial<Snowing>, falls = falling, plants: Partial<typeof trees> = {}) => {
    Object.assign(frozen, change);
    Object.assign(trees, plants);
    falling = falls;
    setWinter({ ...frozen, falls, ...trees });
    demo.winter(frozen, falls, trees.leaves, trees.autumn, trees.year);
  };
  const drifting: Drifting = driftingOf(LOOK);
  const [veil, setVeil] = createSignal({ ...drifting });
  const drifts = (change: Partial<Drifting>) => {
    Object.assign(drifting, change);
    setVeil({ ...drifting });
    demo.stage.setSpindrift(drifting);
  };
  const dusting: Dusting = dustingOf(LOOK);
  const [sands, setSands] = createSignal({ ...dusting });
  const dusts = (change: Partial<Dusting>) => {
    Object.assign(dusting, change);
    setSands({ ...dusting });
    demo.stage.setSanddust(dusting);
  };
  const seasons: Record<string, [Partial<Snowing>, Partial<typeof trees>]> = {
    summer: [{ much: 0, ice: 0 }, { leaves: 1, autumn: false, year: 0.5 }], autumn: [{ much: 0, ice: 0 }, { leaves: 0.7, autumn: true, year: 0.72 }], late: [{ much: 0, ice: 0 }, { leaves: 0.3, autumn: true, year: 0.82 }],
    first: [{ much: 0.3, ice: 0.3 }, { leaves: 0.1, autumn: true, year: 0.9 }], winter: [{ much: 1, ice: 1 }, { leaves: 0, autumn: false, year: 0 }], spring: [{ much: 0, ice: 0 }, { leaves: 0.5, autumn: false, year: 0.25 }],
  };
  const [sprays, setSprays] = createSignal(LOOK.lightning_sparks);
  const [sprayed, setSprayed] = createSignal(LOOK.lightning_spark_life);
  const [glows, setGlows] = createSignal(LOOK.lightning_glow);
  const [gleam, setGleam] = createSignal(LOOK.lightning_spark_glow);
  const [torch, setTorch] = createSignal(LOOK.burning_tonglings || 1);
  const [alight, setAlight] = createSignal<Exclude<Burns, "runs">>("");
  const ignited = (how: Exclude<Burns, "runs">) => {
    setAlight(how);
    demo.setFire(how);
  };
  const burnt = { mottled: LOOK.burnt_texture, coarse: LOOK.burnt_coarseness, soil: LOOK.burnt_soil };
  const [cinders, setCinders] = createSignal({ ...burnt });
  const singe = (change: Partial<typeof burnt>) => {
    Object.assign(burnt, change);
    setCinders({ ...burnt });
    demo.stage.setBurnt(burnt.mottled, burnt.coarse, burnt.soil);
  };
  const moulded = { ...BEAN, hue: 0.06, light: 0.65 };
  const [body, setBody] = createSignal({ ...moulded });
  const mould = (change: Partial<typeof moulded>) => {
    Object.assign(moulded, change);
    setBody({ ...moulded });
    const { hue, light, ...shape } = moulded;
    demo.setShape(shape, { hue, light });
  };
  const [age, setAge] = createSignal(0.4);
  const growing = { newborn: LOOK.newborn_size, ageing: LOOK.old_age, builds: LOOK.size_variation };
  const [grows, setGrows] = createSignal({ ...growing });
  const grow = (change: Partial<typeof growing>) => {
    Object.assign(growing, change);
    setGrows({ ...growing });
    demo.stage.setLives(growing.newborn, growing.ageing, growing.builds);
  };
  const [soft, setSoft] = createSignal(LOOK.shadow_softness);
  let names!: HTMLDivElement;
  let over!: HTMLDivElement;
  /** They move with every picture: too often for signals. */
  const label = (all: { text: string; at: [number, number] | null }[]) => {
    while (names.children.length > all.length) names.lastChild!.remove();
    while (names.children.length < all.length) names.append(document.createElement("span"));
    all.forEach(({ text, at }, i) => {
      const span = names.children[i] as HTMLElement;
      if (span.textContent !== text) span.textContent = text;
      span.hidden = !at;
      if (at) span.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(-50%, 34px)`;
    });
  };
  const [rolls, setRolls] = createSignal<"awake" | "roll" | "attack" | "eating" | "asleep" | "dead">("awake");
  const [seen, setSeen] = createSignal(-1);
  const step = { long: LOOK.legs, thick: LOOK.leg_width, waddle: LOOK.waddle };
  const [gait, setGait] = createSignal({ ...step });
  const walk = (change: Partial<typeof step>) => {
    Object.assign(step, change);
    setGait({ ...step });
    demo.stage.setLegs(step.long, step.thick);
    demo.stage.setWaddle(step.waddle);
  };
  const [spring, setSpring] = createSignal({ seconds: LOOK.world_rises || 1, wiggle: LOOK.world_wiggle });
  const buttons = new ButtonSound(ear);
  buttons.tuning = buttonsOf(LOOK);
  const [click, setClick] = createSignal({ ...buttons.tuning });
  const throat = new Roar(ear);
  throat.tuning = roarOf(LOOK);
  const [bellow, setBellow] = createSignal(throat.tuning);
  const bellows = (change: Partial<RoarTuning>) => setBellow((throat.tuning = { ...throat.tuning, ...change }));
  const births = new BirthSound(ear);
  births.tuning = birthOf(LOOK);
  const [fanfare, setFanfare] = createSignal({ ...births.tuning });
  let away = LOOK.leave_whirl || 1.3;
  const [whirls, setWhirls] = createSignal(away);
  const [sparks, setSparks] = createSignal(LOOK.life_effects || 1);
  const [flocks, setFlocks] = createSignal(LOOK.birds);
  const banks = banksOf(LOOK);
  const [bank, setBank] = createSignal({ ...banks });
  const overgrow = (change: Partial<typeof banks>) => {
    Object.assign(banks, change);
    setBank({ ...banks });
    demo.stage.setBanks(banks);
  };
  const [frogs, setFrogs] = createSignal(LOOK.frogs);
  const croak = (many: number) => {
    setFrogs(many);
    demo.stage.setFrogs(many);
  };
  const [lilies, setLilies] = createSignal(LOOK.water_lilies);
  const float = (share: number) => {
    setLilies(share);
    demo.stage.setLilies(share);
  };
  const [insects, setInsects] = createSignal(LOOK.insects);
  const [eyes, setEyes] = createSignal(LOOK.night_eyes);
  const peer = (many: number) => {
    setEyes(many);
    demo.stage.setEyes(many);
  };
  const [fish, setFish] = createSignal(LOOK.fish);
  const [far, setFar] = createSignal(LOOK.distance_haze);
  const [close, setClose] = createSignal(false);
  const [size, setSize] = createSignal(LOOK.pixel_size);
  const [colours, setColours] = createSignal<keyof typeof COLOURS>(LOOK.colours);
  const [dither, setDither] = createSignal<Dither>(LOOK.dithering);
  const [angle, setAngle] = createSignal<keyof typeof ANGLES>("iso");
  // The keys of an object are strings, whatever its type says.
  const look: { size: number; colours: number; dither: number } = { size: LOOK.pixel_size, colours: LOOK.colours, dither: LOOK.dithering };
  const pixels = (what: Partial<typeof look>) => {
    Object.assign(look, what);
    demo.stage.pixelate(look.size, look.colours ? sets[look.colours as keyof typeof sets] : [], look.dither as Dither);
  };

  onSettled(() => {
    demo = new Demo(canvas);
    demo.stage.onView = setClose;
    const dimming = window.setInterval(() => dim(demo.stage.nighttime), 250);
    sow({});
    sprout({});
    gust({});
    demo.onLabels = label;
    demo.onRoar = (roars) => (roars ? void throat.sounds() : throat.hush());
    const bubbles = new Bubbles(over);
    let calling = "";
    demo.onCalls = (all) => {
      const now = all.map((c) => c.id).join();
      if (now !== calling) bubbles.clear(), all.forEach(({ id }) => bubbles.say(id, "Help! food", true, true));
      calling = now;
      bubbles.update(1 / 60, (id) => all.find((c) => c.id === id)?.at ?? null, () => false, false);
    };
    singe({});
    snows({}); // it is summer at first
    drifts({});
    peer(eyes());
    croak(frogs());
    float(lilies());
    overgrow({});
    burn({});
    strew({});
    walk({});
    demo.stage.setTwilight(sunset);
    demo.stage.onFlicker = ({ far, pan }) => { if (loud().on) weather.strikes(far, pan, true); };
    demo.onStrike = ({ far, pan }) => { if (loud().on) weather.strikes(far, pan); };
    demo.onSpeak = (name, life, x, calls) => {
      const s = life.shape;
      const voice = voiceOf(name, { look: s && [s.top, s.waist, s.corner, s.slender, life.coat?.hue ?? 0.5, life.coat?.light ?? 0.5], build: life.build, grown: life.grown, old: life.old }, voices.tuning.differ);
      const pan = x === null ? 0 : ((x / (window.innerWidth - demo.stage.covered)) * 2 - 1) * 0.7;
      took = calls ? voices.call(name, voice, pan) : voices.say(name, words_, voice, pan);
      if (took) setHeard(`${name}: ${Math.round(voice.pitch * semitones(voices.tuning.pitch))} Hz, ${(voice.long * voices.tuning.long).toFixed(2)} seconds, ${voice.curve}`);
      return took;
    };
    demo.passages.strength = sparks();
    demo.ablaze.strength = torch();
    demo.stage.impact.strength = sprays();
    demo.stage.setShore(beach);
    demo.stage.setRock(hewn);
    demo.stage.setBed(shoal);
    [glitters.value, gleams.value, aglow.value] = [sprayed(), gleam(), glows()];
    demo.onPassage = (kind, name, life, x) => {
      const voice = voiceOf(name, { look: [0, 0, 0, 0, life.coat?.hue ?? 0.5, life.coat?.light ?? 0.5], build: life.build, grown: life.grown, old: life.old }, voices.tuning.differ);
      const pan = x === null ? 0 : ((x / (window.innerWidth - demo.stage.covered)) * 2 - 1) * 0.7;
      if (kind === "begins") void births.play(pan);
      else if (kind === "leaves") void births.leave(away, pan);
      else voices.passes(kind, name, voice, pan);
    };
    demo.stage.setDistance(LOOK.distance_haze);
    mist({ humidity: vapour.humidity });
    pixels({});
    demo.stage.covered = window.innerWidth > 640 ? panel.offsetWidth + 16 : 0;
    hollow();
    ray();
    void demo.show("things");
    (window as unknown as { demo: Demo }).demo = demo; // for looking around from the console
    const release = keys({ left: () => demo.stage.turn(-1), right: () => demo.stage.turn(1) });
    return () => {
      release();
      clearInterval(dimming);
      clearTimeout(turn);
      clearInterval(hearing);
      clearInterval(nearby);
      clearInterval(playing);
      stream.close();
      music.close();
      clearInterval(burning);
      campfire.close();
      clearInterval(spreading);
      wild.close();
      clearInterval(nightly);
      nights.close();
      births.close();
      throat.close();
      buttons.close();
      clearInterval(singing);
      birds.close();
      clearInterval(blowing);
      gale.close();
      weather.close();
      ear.close();
      demo.stage.stop();
    };
  });

  return (
    <>
      <div class="view">
        <canvas ref={canvas} />
        <div class="names" ref={names} />
        <div class="bubbles" ref={over} />
      </div>
      <Show when={waits() === "yes"}><Waiting text="Making a world…" /></Show>
      <aside ref={panel}>
        <h1>Style test</h1>
        <Choice label="Season" options={{ summer: "Summer", autumn: "Autumn", late: "Late autumn", first: "First snow", winter: "Deep winter", spring: "Spring" }} value={winter().season} pick={(v) => snows(seasons[v][0], seasons[v][0].much ? falling : false, { ...seasons[v][1], season: v })} />
        <fieldset>
          <legend>Leaves on trees and bushes <output>{part(winter().leaves)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={winter().leaves} onInput={(e) => snows({}, falling, { leaves: Number(e.currentTarget.value) })} />
        </fieldset>
        <Choice label="Snowfall" options={{ on: "On", off: "Off" }} value={winter().falls ? "on" : "off"} pick={(v) => snows({}, v === "on")} />
        <Show when={winter().much > 0 || winter().ice > 0 || winter().falls}>
          <For each={SNOWS}>
            {(k) => (
              <fieldset>
                <legend>{k.label} <output>{k.say(winter()[k.key])}</output></legend>
                <input type="range" min={k.from} max={k.to} step={k.step} value={winter()[k.key]} onInput={(e) => snows({ [k.key]: Number(e.currentTarget.value) })} />
              </fieldset>
            )}
          </For>
          <For each={DRIFTS}>
            {(k) => (
              <fieldset>
                <legend>{k.label} <output>{k.say(veil()[k.key])}</output></legend>
                <input type="range" min={k.from} max={k.to} step={k.step} value={veil()[k.key]} onInput={(e) => drifts({ [k.key]: Number(e.currentTarget.value) })} />
              </fieldset>
            )}
          </For>
          <fieldset>
            <legend>Tracks</legend>
            <button type="button" onClick={() => { setDoing("hopping"); demo.setDoing("hopping"); }}>Let it hop around</button>
            <button type="button" onClick={() => demo.sweep()}>Cover all tracks</button>
          </fieldset>
        </Show>
        <Choice label="While a world is made" options={{ no: "Off", yes: "On" }} value={waits()} pick={setWaits} />
        <Choice label="Piece of world" options={PIECES} value={piece()} pick={(v) => { setPiece(v); setSeen(-1); setFaced("close"); if (v === "monsters") throat.prepare(); if (v === "grain") air({ on: false }); if (v === "wading") air({ on: false }), setDoing("hopping"), demo.setDoing("hopping"); void demo.show(v); }} />
        <Show when={piece() === "grain"}>
          <p>From left to right: young, grown but empty, filling, nearly ripe, ripe. Wild at the back, a field in front.</p>
        </Show>
        <Show when={piece() === "shelters"}>
          <fieldset>
            <legend>Their size (now 100 %) <output>{Math.round(trial().size * 100)} %</output></legend>
            <input type="range" min="0.6" max="1.3" step="0.05" value={trial().size} onInput={(e) => lodge({ size: Number(e.currentTarget.value) })} />
          </fieldset>
          <Choice label="Who is in them" options={Object.fromEntries(Object.entries(OCCUPANTS).map(([k, { name }]) => [k, name])) as Record<keyof typeof OCCUPANTS, string>} value={trial().who} pick={(who) => lodge({ who })} />
          <Choice label="They are" options={{ awake: "Awake", asleep: "Asleep" }} value={trial().asleep ? "asleep" : "awake"} pick={(v) => lodge({ asleep: v === "asleep" })} />
          <Choice label="In there" options={{ stand: "They stay as they are", duck: "They sit and duck" }} value={trial().ducks ? "duck" : "stand"} pick={(v) => lodge({ ducks: v === "duck" })} />
          <fieldset>
            <legend>Condition of what was built <output>{Math.round(kept() * 100)} %</output></legend>
            <input type="range" min="0.05" max="1" step="0.05" value={kept()} onInput={(e) => { const v = Number(e.currentTarget.value); setKept(v); demo.keep({ kept: v }); }} />
          </fieldset>
        </Show>
        <Show when={piece() === "lessons"}>
          <p>In front one teaches the other, and what about floats above them. Behind them is everything they can teach.</p>
          <fieldset>
            <legend>The lesson is about</legend>
            <select value={teaching().topic} onChange={(e) => school({ topic: e.currentTarget.value })}>
              <For each={TOPICS}>{(topic) => <option value={topic}>{topic[0].toUpperCase() + topic.slice(1)}</option>}</For>
            </select>
          </fieldset>
          <fieldset>
            <legend>Size of the models <output>{Math.round(teaching().size * 100)} %</output></legend>
            <input type="range" min="0.6" max="1.6" step="0.05" value={teaching().size} onInput={(e) => school({ size: Number(e.currentTarget.value) })} />
          </fieldset>
          <Choice label="The teacher" options={{ shows: "Only shows", talks: "Talks as well" }} value={teaching().talk ? "talks" : "shows"} pick={(v) => school({ talk: v === "talks" })} />
          <fieldset>
            <legend>How it ends</legend>
            <button type="button" onClick={() => demo.dismiss("learned")}>Learned</button>
            <button type="button" onClick={() => demo.dismiss("broken")}>Broken off</button>
          </fieldset>
        </Show>
        <Show when={piece() === "boats"}>
          <fieldset>
            <legend>Their size <output>{Math.round(regatta().size * 100)} %</output></legend>
            <input type="range" min="0.7" max="1.4" step="0.05" value={regatta().size} onInput={(e) => launch({ size: Number(e.currentTarget.value) })} />
          </fieldset>
          <Choice label="Who is in them" options={Object.fromEntries(Object.entries(OCCUPANTS).map(([k, { name }]) => [k, name])) as Record<keyof typeof OCCUPANTS, string>} value={regatta().who} pick={(who) => launch({ who })} />
          <Choice label="They" options={{ row: "Row", rest: "Rest" }} value={regatta().rows ? "row" : "rest"} pick={(v) => launch({ rows: v === "row" })} />
        </Show>
        <Show when={piece() === "wading"}>
          <Choice label="Tongling" options={{ hopping: "Hops", standing: "Stands" }} value={doing() === "hopping" ? "hopping" : "standing"} pick={(v) => { setDoing(v); demo.setDoing(v); }} />
          <For each={SPLASHES}>
            {([key, label, to]) => (
              <fieldset>
                <legend>{label} <output>{part(splash()[key])}</output></legend>
                <input type="range" min="0" max={to} step="0.05" value={splash()[key]} onInput={(e) => { demo.stage.splashes.tuning[key] = Number(e.currentTarget.value); setSplash({ ...demo.stage.splashes.tuning }); }} />
              </fieldset>
            )}
          </For>
        </Show>
        <Show when={piece() === "houses"}>
          <fieldset>
            <legend>Stage of building <output>{stage() < PIECES_OF_HOUSE ? `${stage()} of ${PIECES_OF_HOUSE} pieces` : "Finished"}</output></legend>
            <input type="range" min="1" max={PIECES_OF_HOUSE} step="1" value={stage()} onInput={(e) => { const v = built(Number(e.currentTarget.value)); setKept(v); demo.keep({ kept: v }); }} />
          </fieldset>
          <Choice label="Somebody at home" options={{ yes: "Yes", no: "No" }} value={street().lived ? "yes" : "no"} pick={(v) => build({ lived: v === "yes" })} />
          <Choice label="Clay walls" options={{ plain: "As clay is", painted: "Painted" }} value={street().painted ? "painted" : "plain"} pick={(v) => build({ painted: v === "painted" })} />
          <Choice label="How they stand" options={{ apart: "All kinds, apart", pair: "Two", row: "Four in a row", corner: "Around a corner", block: "Four in a block" }} value={street().stand} pick={(stand) => build({ stand })} />
          <Show when={street().stand !== "apart"}>
            <Choice label="Neighbours" options={{ on: "Connect", off: "Stay separate" }} value={street().join ? "on" : "off"} pick={(v) => build({ join: v === "on" })} />
            <Show when={street().join}><Choice label="Their roof" options={ROOFS} value={street().cover} pick={(cover) => build({ cover })} /></Show>
          </Show>
          <Choice label="The cells they stand on" options={{ on: "Show", off: "Hide" }} value={street().cells ? "on" : "off"} pick={(v) => build({ cells: v === "on" })} />
          <fieldset>
            <legend>How round the walls are <output>{Math.round(street().round * 100)} %</output></legend>
            <input type="range" min="0" max="2" step="0.1" value={street().round} onInput={(e) => build({ round: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Their size <output>{street().size.toFixed(2)}×</output></legend>
            <input type="range" min="0.7" max="1.5" step="0.05" value={street().size} onInput={(e) => build({ size: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Stones, straw and boards</legend>
            <button type="button" onClick={() => build({ seed: demo.street.seed + 1 })}>Lay them anew</button>
          </fieldset>
        </Show>
        <Show when={piece() === "hidden"}>
          <Choice label="Trees in front" options={{ through: "With a hole", solid: "With an outline" }} value={through() ? "through" : "solid"} pick={(v) => setThrough((givesWay.value = v === "through"))} />
        </Show>
        <Show when={piece() === "desert"}>
          <For each={DUSTS}>
            {(k) => (
              <fieldset>
                <legend>{k.label} <output>{k.say(sands()[k.key])}</output></legend>
                <input type="range" min={k.from} max={k.to} step={k.step} value={sands()[k.key]} onInput={(e) => dusts({ [k.key]: Number(e.currentTarget.value) })} />
              </fieldset>
            )}
          </For>
        </Show>
        <fieldset>
          <legend>A new world <output>{spring().seconds.toFixed(1)} seconds</output></legend>
          <input type="range" min="0.5" max="6" step="0.1" value={spring().seconds} onInput={(e) => { const seconds = Number(e.currentTarget.value); setSpring((old) => ({ ...old, seconds })); }} />
          <button type="button" onClick={() => { births.prepare(); demo.rise(spring().seconds, spring().wiggle, { opens: () => void births.pop(), lives: () => void births.play() }); }}>Let it spring open</button>
        </fieldset>
        <fieldset>
          <legend>Its wobble <output>{part(spring().wiggle)}</output></legend>
          <input type="range" min="0" max="2" step="0.05" value={spring().wiggle} onInput={(e) => { const wiggle = Number(e.currentTarget.value); setSpring((old) => ({ ...old, wiggle })); }} />
        </fieldset>
        <fieldset>
          <legend>Its pop <output>{part(fanfare().pop)}</output></legend>
          <input type="range" min="0" max="1" step="0.01" value={fanfare().pop} onInput={(e) => { births.tuning.pop = Number(e.currentTarget.value); setFanfare({ ...births.tuning }); }} />
        </fieldset>
        <Show when={piece() === "voices"}>
          <p>Click a Tongling to hear it: one bleep for whatever it says. A question ends higher. In front Momo and Pip with their children, behind them strangers.</p>
          <fieldset>
            <legend>What they say</legend>
            <input type="text" class="wide" maxlength="240" value={words()} onInput={(e) => setWords((words_ = e.currentTarget.value))} onKeyDown={(e) => { if (e.key === "Enter") speak(saying); }} aria-label="What they say" />
          </fieldset>
          <fieldset>
            <legend>Listen to</legend>
            <button type="button" onClick={() => chorus(["Momo", "Pip", "Luna", "Fluffo", "Nubo", "Sprout"])}>The family</button>
            <button type="button" onClick={() => chorus(["Zuzu", "Bubbo", "Tuffo", "Moffli", "Kurbel", "Wuki"])}>The strangers</button>
            <button type="button" onClick={() => ["Zuzu", "Momo", "Kurbel"].forEach((name) => speak(name))}>Three at once</button>
            <button type="button" onClick={() => speak(["Momo", "Zuzu", "Fluffo", "Tuffo", "Luna", "Wuki"][calls++ % 6], true)}>A call for help</button>
            <button type="button" onClick={() => void demo.show("voices")}>Others</button>
          </fieldset>
          <Show when={heard()}><p>{heard()}</p></Show>
          <For each={VOICE}>
            {(k) => (
              <fieldset>
                <legend>{k.label} <output>{k.say(sound()[k.key])}</output></legend>
                <input type="range" min={k.from} max={k.to} step={k.step} value={sound()[k.key]} onInput={(e) => retune({ [k.key]: Number(e.currentTarget.value) })} />
              </fieldset>
            )}
          </For>
        </Show>
        <Show when={piece() === "beasts"}>
          <Choice label="They" options={{ awake: "Sit", roll: "Roll", attack: "Snarls attack", eating: "Eat", asleep: "Sleep", dead: "Are dead" }} value={rolls()} pick={(v) => { setRolls(v); demo.rolling = v === "roll"; demo.attack = v === "attack"; demo.way = v === "roll" || v === "attack" ? "awake" : v; }} />
          <Choice label="How they attack" options={{ all: "In turns", ...Object.fromEntries(Object.entries(POUNCES).map(([k, { name }]) => [k, name])) } as Record<Pounce | "all", string>} value={pounce()} pick={(v) => { setPounce(v); demo.pounce = v === "all" ? null : v; setRolls("attack"); demo.attack = true; demo.rolling = false; demo.way = "awake"; }} />
          <Choice label="Go close to" options={{ "-1": "All", ...Object.fromEntries(BEASTS.map((b, i) => [i, b])) }} value={seen()} pick={(v) => { setSeen(Number(v)); demo.visit(Number(v) < 0 ? null : Number(v)); }} />
        </Show>
        <Show when={piece() === "monsters"}>
          <Choice label="It" options={{ standing: "Stands", walking: "Walks", roaring: "Roars", striking: "Strikes", dead: "Is dead" }} value={prowls()} pick={(v) => { setProwls(v); demo.act = v; }} />
          <fieldset>
            <legend>Volume of its roar <output>{part(bellow().volume)}</output></legend>
            <input type="range" min="0" max="1" step="0.05" value={bellow().volume} onInput={(e) => bellows({ volume: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Pitch of its roar <output>{bellow().pitch ? `${Math.abs(bellow().pitch)} semitone${Math.abs(bellow().pitch) === 1 ? "" : "s"} ${bellow().pitch > 0 ? "higher" : "lower"}` : "as recorded"}</output></legend>
            <input type="range" min="-6" max="12" step="0.5" value={bellow().pitch} onInput={(e) => bellows({ pitch: Number(e.currentTarget.value) })} onChange={() => void throat.sounds()} />
            <button type="button" onClick={() => void throat.sounds()}>Hear it</button>
          </fieldset>
          <Choice label="How it strikes" options={Object.fromEntries(Object.entries(STRIKES).map(([way, { name }]) => [way, name])) as Record<Blow, string>} value={blow()} pick={(v) => { setBlow(v); demo.blow = v; setProwls("striking"); demo.act = "striking"; }} />
          <fieldset>
            <legend>Speed of the strike <output>{part(pace())}</output></legend>
            <input type="range" min="0.2" max="1.6" step="0.05" value={pace()} onInput={(e) => setPace((demo.pace = Number(e.currentTarget.value)))} />
          </fieldset>
          <Choice label="Seen from" options={{ close: "Close by", far: "Further off" }} value={faced()} pick={(v) => { setFaced(v); demo.face(v === "close"); }} />
          <For each={TRAILS}>
            {(k) => (
              <fieldset>
                <legend>{k.label} <output>{k.say(trails()[k.key])}</output></legend>
                <input type="range" min="0" max={k.to} step={k.step} value={trails()[k.key]} onInput={(e) => { trailing[k.key] = Number(e.currentTarget.value); setTrails({ ...trailing }); }} />
              </fieldset>
            )}
          </For>
          <For each={TUFTS}>
            {(k) => (
              <fieldset>
                <legend>{k.label} <output>{part(tufts()[k.key])}</output></legend>
                <input type="range" min={k.from} max={k.to} step="0.1" value={tufts()[k.key]} onInput={(e) => { const change = { [k.key]: Number(e.currentTarget.value) }; setTufts((old) => ({ ...old, ...change })); demo.comb(change); }} />
              </fieldset>
            )}
          </For>
          <Choice label="Its fur" options={{ tufts: "Tufts", hairs: "Drawn hairs", both: "Both" }} value={pelt()} pick={(v) => { setPelt(v); dress((demo.pelt = v)); }} />
          <fieldset>
            <legend>Its size <output>{bulk().toFixed(2)}×</output></legend>
            <input type="range" min="0.5" max="1.6" step="0.05" value={bulk()} onInput={(e) => setBulk((demo.bulk = Number(e.currentTarget.value)))} />
          </fieldset>
        </Show>
        <Show when={piece() === "things"}>
          <fieldset>
            <legend>The archer</legend>
            <button type="button" onClick={() => demo.shoot()}>Shoot an arrow</button>
          </fieldset>
          <fieldset>
            <legend>Their notebooks</legend>
            <button type="button" onClick={() => demo.note("read")}>Read</button>
            <button type="button" onClick={() => demo.note("write")}>Write</button>
          </fieldset>
          <fieldset>
            <legend>Books tilted towards their faces <output>{Math.round((tilts() * 180) / Math.PI)}°</output></legend>
            <input type="range" min="-0.7" max="0.8" step="0.02" value={tilts()} onInput={(e) => setTilts((BOOK.tilt = Number(e.currentTarget.value)))} />
          </fieldset>
          <fieldset>
            <legend>Births and deaths</legend>
            <button type="button" onClick={() => demo.bear()}>A birth</button>
            <button type="button" onClick={() => demo.bury()}>A death</button>
          </fieldset>
          <fieldset>
            <legend>Leaving in a whirl <output>{whirls().toFixed(1)} seconds</output></legend>
            <input type="range" min="0.6" max="3" step="0.1" value={whirls()} onInput={(e) => setWhirls((away = Number(e.currentTarget.value)))} />
            <button type="button" onClick={() => demo.vanish(away)}>Leave the world</button>
          </fieldset>
          <fieldset>
            <legend>Its sound <output>{part(fanfare().leave)}</output></legend>
            <input type="range" min="0" max="1" step="0.01" value={fanfare().leave} onInput={(e) => { births.tuning.leave = Number(e.currentTarget.value); setFanfare({ ...births.tuning }); }} />
          </fieldset>
          <fieldset>
            <legend>Their sparks <output>{Math.round(sparks() * 100)} %</output></legend>
            <input type="range" min="0.2" max="3" step="0.1" value={sparks()} onInput={(e) => { const v = Number(e.currentTarget.value); setSparks(v); demo.passages.strength = v; }} />
          </fieldset>
          <fieldset>
            <legend>Music of a birth <output>{part(fanfare().music)}</output></legend>
            <input type="range" min="0" max="1" step="0.02" value={fanfare().music} onInput={(e) => { births.tuning.music = Number(e.currentTarget.value); setFanfare({ ...births.tuning }); }} />
          </fieldset>
          <Choice label="Shelters" options={Object.fromEntries(Object.entries(SHELTERS).map(([k, { name }]) => [k, name])) as Record<Shelter, string>} value={hut()} pick={(v) => { setHut(v); demo.hut = v; demo.keep({}); }} />
          <fieldset>
            <legend>Condition of what was built <output>{Math.round(kept() * 100)} %</output></legend>
            <input type="range" min="0.05" max="1" step="0.05" value={kept()} onInput={(e) => { const v = Number(e.currentTarget.value); setKept(v); demo.keep({ kept: v }); }} />
          </fieldset>
          <fieldset>
            <legend>Wood on the fire <output>{wood()}</output></legend>
            <input type="range" min="0" max="4" step="0.25" value={wood()} onInput={(e) => { const v = Number(e.currentTarget.value); setWood(v); demo.keep({ wood: v }); }} />
          </fieldset>
          <fieldset>
            <legend>Rain in the fire <output>{wet() < 1 ? `${part(wet())} wet` : "gone out"}</output></legend>
            <input type="range" min="0" max="1" step="0.05" value={wet()} onInput={(e) => { const v = Number(e.currentTarget.value); setWet(v); demo.keep({ wet: v }); }} />
          </fieldset>
        </Show>
        <Show when={piece() === "shapes"}>
          <div class="buttons">
            <button type="button" onClick={() => demo.reroll()}>Another family</button>
          </div>
        </Show>
        <For each={KNOBS}>{(k) => (
          <fieldset>
            <legend>{k.label} <output>{k.say(body()[k.gene])}</output></legend>
            <input type="range" min={k.from} max="1" step="0.01" value={body()[k.gene]} onInput={(e) => mould({ [k.gene]: Number(e.currentTarget.value) })} />
          </fieldset>
        )}</For>
        <fieldset>
          <legend>Age of the Tongling <output>{percent(age())} of its life</output></legend>
          <input type="range" min="0" max="1" step="0.01" value={age()} onInput={(e) => { const v = Number(e.currentTarget.value); setAge(v); demo.setAge(v); }} />
        </fieldset>
        <fieldset>
          <legend>Size of a newborn <output>{percent(grows().newborn)}</output></legend>
          <input type="range" min="0.3" max="1" step="0.01" value={grows().newborn} onInput={(e) => grow({ newborn: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Signs of old age <output>{percent(grows().ageing)}</output></legend>
          <input type="range" min="0" max="1.5" step="0.05" value={grows().ageing} onInput={(e) => grow({ ageing: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Differences in size <output>{percent(grows().builds)}</output></legend>
          <input type="range" min="0" max="2" step="0.05" value={grows().builds} onInput={(e) => grow({ builds: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Legs of the Tonglings <output>{gait().long ? percent(gait().long) : "none"}</output></legend>
          <input type="range" min="0" max="0.45" step="0.01" value={gait().long} onInput={(e) => walk({ long: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Thickness of the legs <output>{percent(gait().thick)}</output></legend>
          <input type="range" min="0.08" max="0.32" step="0.01" value={gait().thick} onInput={(e) => walk({ thick: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Waddle while hopping <output>{percent(gait().waddle)}</output></legend>
          <input type="range" min="0" max="3" step="0.05" value={gait().waddle} onInput={(e) => walk({ waddle: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Pixels on grass and soil, lighter and darker <output>{percent(turf().noise)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={turf().noise} onInput={(e) => strew({ noise: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Their colour, from yellow to blue <output>{percent(turf().hue)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={turf().hue} onInput={(e) => strew({ hue: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Their size <output>{`${turf().size.toFixed(2)} cells`}</output></legend>
          <input type="range" min="0.02" max="0.4" step="0.01" value={turf().size} onInput={(e) => strew({ size: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>How many of them <output>{percent(turf().share)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={turf().share} onInput={(e) => strew({ share: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>In patches <output>{percent(turf().clumps)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={turf().clumps} onInput={(e) => strew({ clumps: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Frayed borders of the ground <output>{border().wide ? `${border().wide.toFixed(2)} cells` : "off"}</output></legend>
          <input type="range" min="0" max="1" step="0.02" value={border().wide} onInput={(e) => wear({ wide: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Size of the tongues <output>{border().size.toFixed(2)} cells</output></legend>
          <input type="range" min="0.1" max="2" step="0.05" value={border().size} onInput={(e) => wear({ size: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Grains <output>{percent(border().grain)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={border().grain} onInput={(e) => wear({ grain: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Grass <output>{grass().many ? `${grass().many} tufts per cell` : "none"}</output></legend>
          <input type="range" min="0" max="120" step="1" value={grass().many} onInput={(e) => sow({ many: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Height of the grass <output>{grass().tall.toFixed(2)}</output></legend>
          <input type="range" min="0.06" max="0.6" step="0.01" value={grass().tall} onInput={(e) => sow({ tall: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Leaves and needles <output>{leaf().many ? `${leaf().many} per cell of crown` : "none"}</output></legend>
          <input type="range" min="0" max="140" step="5" value={leaf().many} onInput={(e) => sprout({ many: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Length of the leaves <output>{leaf().long.toFixed(2)}</output></legend>
          <input type="range" min="0.04" max="0.4" step="0.01" value={leaf().long} onInput={(e) => sprout({ long: Number(e.currentTarget.value) })} />
        </fieldset>
        <Slider label="Wind" what="wind" from={0} to={3} step={0.1} as={(v) => v.toFixed(1)} />
        <Choice label="Sound of the wind" options={{ on: "On", off: "Off" }} value={howl().on ? "on" : "off"} pick={(v) => bluster(v === "on")} />
        <Show when={howl().on}>
          <fieldset>
            <legend>Volume of the wind <output>{+(howl().volume * 100).toFixed(1)} %</output></legend>
            <input type="range" min="0" max="0.2" step="0.005" value={howl().volume} onInput={(e) => swell({ volume: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Heard only above a wind of <output>{howl().above.toFixed(2)}</output></legend>
            <input type="range" min="0" max="1.5" step="0.05" value={howl().above} onInput={(e) => swell({ above: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Volume on winter nights <output>{+(howl().winter * 100).toFixed(1)} %</output></legend>
            <input type="range" min="0" max="0.1" step="0.0025" value={howl().winter} onInput={(e) => swell({ winter: Number(e.currentTarget.value) })} />
          </fieldset>
        </Show>
        <fieldset>
          <legend>Gusts <output>{percent(gusts().strength)}</output></legend>
          <input type="range" min="0" max="2" step="0.05" value={gusts().strength} onInput={(e) => gust({ strength: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Size of a gust <output>{gusts().size} cells</output></legend>
          <input type="range" min="2" max="30" step="1" value={gusts().size} onInput={(e) => gust({ size: Number(e.currentTarget.value) })} />
        </fieldset>
        <Choice label="A Tongling on fire" options={{ "": "Not on fire", panics: "In panic", rolls: "Rolls on the ground" }} value={alight()} pick={ignited} />
        <fieldset>
          <legend>Flames on a Tongling <output>{percent(torch())}</output></legend>
          <input type="range" min="0" max="2" step="0.05" value={torch()} onInput={(e) => (demo.ablaze.strength = setTorch(Number(e.currentTarget.value)))} />
        </fieldset>
        <fieldset>
          <legend>Wildfire</legend>
          <button type="button" onClick={() => demo.ignite()}>Set a fire</button>
          <button type="button" onClick={() => void demo.regrow()}>Let it grow again</button>
        </fieldset>
        <Choice label="Sound of a wildfire" options={{ on: "On", off: "Off" }} value={raging().on ? "on" : "off"} pick={(v) => rage(v === "on")} />
        <Show when={raging().on}>
          <p>{raging().size ? `About ${raging().size} ${raging().size === 1 ? "cell burns" : "cells burn"} where you look. The more, the louder.` : "Nothing burns where you look."}</p>
          <fieldset>
            <legend>Volume of a wildfire <output>{part(raging().volume)}</output></legend>
            <input type="range" min="0" max="1" step="0.01" value={raging().volume} onInput={(e) => { const volume = Number(e.currentTarget.value); wild.volume = volume; setRaging((old) => ({ ...old, volume })); }} />
          </fieldset>
        </Show>
        <fieldset>
          <legend>Size of the flames <output>{percent(blaze().flames)}</output></legend>
          <input type="range" min="0" max="2" step="0.05" value={blaze().flames} onInput={(e) => burn({ flames: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Smoke of a wildfire <output>{percent(blaze().smoke)}</output></legend>
          <input type="range" min="0" max="1.5" step="0.05" value={blaze().smoke} onInput={(e) => burn({ smoke: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Sparks of a wildfire <output>{percent(blaze().wild)}</output></legend>
          <input type="range" min="0" max="3" step="0.1" value={blaze().wild} onInput={(e) => burn({ wild: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Sparks of a campfire <output>{percent(blaze().camp)}</output></legend>
          <input type="range" min="0" max="3" step="0.1" value={blaze().camp} onInput={(e) => burn({ camp: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Trails of the sparks <output>{blaze().trails.toFixed(2)} seconds</output></legend>
          <input type="range" min="0.03" max="1" step="0.01" value={blaze().trails} onInput={(e) => burn({ trails: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Life of a spark <output>{blaze().life.toFixed(1)} seconds</output></legend>
          <input type="range" min="0.3" max="8" step="0.1" value={blaze().life} onInput={(e) => burn({ life: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Texture of burnt ground <output>{percent(cinders().mottled)}</output></legend>
          <input type="range" min="0" max="1.5" step="0.05" value={cinders().mottled} onInput={(e) => singe({ mottled: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Its coarseness <output>{percent(cinders().coarse)}</output></legend>
          <input type="range" min="0.2" max="3" step="0.05" value={cinders().coarse} onInput={(e) => singe({ coarse: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Brown soil in burnt ground <output>{percent(cinders().soil)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={cinders().soil} onInput={(e) => singe({ soil: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>High grass by the water <output>{bank().grass ? part(bank().grass) : "none"}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={bank().grass} onInput={(e) => overgrow({ grass: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Bushes by the water <output>{bank().bushes ? part(bank().bushes) : "none"}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={bank().bushes} onInput={(e) => overgrow({ bushes: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Water lilies <output>{lilies() ? part(lilies()) : "none"}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={lilies()} onInput={(e) => float(Number(e.currentTarget.value))} />
        </fieldset>
        <fieldset>
          <legend>Frogs by the water <output>{frogs() ? `${frogs().toFixed(2)} per cell of bank` : "none"}</output></legend>
          <input type="range" min="0" max="1" step="0.01" value={frogs()} onInput={(e) => croak(Number(e.currentTarget.value))} />
        </fieldset>
        <fieldset>
          <legend>Insects <output>{insects() ? `${insects()} per 100 cells` : "none"}</output></legend>
          <input type="range" min="0" max="20" step="1" value={insects()} onInput={(e) => { const v = Number(e.currentTarget.value); setInsects(v); demo.stage.setInsects(v); }} />
        </fieldset>
        <fieldset>
          <legend>Eyes in the woods at night <output>{eyes() ? `${eyes()} per 100 cells` : "none"}</output></legend>
          <input type="range" min="0" max="5" step="0.1" value={eyes()} onInput={(e) => { nightfall(); peer(Number(e.currentTarget.value)); }} />
        </fieldset>
        <fieldset>
          <legend>Birds <output>{flocks() ? `about ${flocks()} ${flocks() === 1 ? "flock" : "flocks"} a minute` : "none"}</output></legend>
          <input type="range" min="0" max="10" step="0.5" value={flocks()} onInput={(e) => { const v = Number(e.currentTarget.value); setFlocks(v); demo.stage.setBirds(v); }} />
          <button type="button" onClick={() => demo.stage.sendBirds()}>Let some fly by</button>
        </fieldset>
        <fieldset>
          <legend>Fish <output>{fish() ? `${fish()} per 100 cells of water` : "none"}</output></legend>
          <input type="range" min="0" max="60" step="1" value={fish()} onInput={(e) => { const v = Number(e.currentTarget.value); setFish(v); demo.stage.setFish(v); }} />
        </fieldset>
        <fieldset>
          <legend>Softness of the shadow around the world <output>{percent(soft())}</output></legend>
          <input type="range" min="0" max="1.5" step="0.05" value={soft()} onInput={(e) => { const v = Number(e.currentTarget.value); setSoft(v); demo.stage.setShadow(v); }} />
        </fieldset>
        <fieldset>
          <legend>Distance (SW 6243) <output>{percent(far())}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={far()} onInput={(e) => { const v = Number(e.currentTarget.value); setFar(v); demo.stage.setDistance(v); }} />
        </fieldset>
        <Choice label="Tonglings" options={{ facets: "Facets", smooth: "Smooth" }} value={fur()} pick={(v) => { setFur(v); demo.stage.smoothCreatures(v === "smooth"); }} />
        <Choice label="Short fur" options={{ none: "None", normal: "Normal map", parallax: "Parallax" }} value={hair().coat} pick={(coat) => comb({ coat })} />
        <Show when={hair().coat !== "none"}>
          <For each={HAIRS}>
            {(h) => (
              <fieldset>
                <legend>{h.label} <output>{h.say(hair()[h.key])}</output></legend>
                <input type="range" min={h.from} max={h.to} step={h.step} value={hair()[h.key]} onInput={(e) => comb({ [h.key]: Number(e.currentTarget.value) })} />
              </fieldset>
            )}
          </For>
        </Show>
        <For each={RUFFLES}>
          {(k) => (
            <fieldset>
              <legend>{k.label} <output>{k.say(waves()[k.key])}</output></legend>
              <input type="range" min={k.from} max={k.to} step="0.05" value={waves()[k.key]} onInput={(e) => ruffle({ [k.key]: Number(e.currentTarget.value) })} />
            </fieldset>
          )}
        </For>
        <fieldset>
          <legend>The waves</legend>
          <button type="button" onClick={() => ruffle(usual)}>As in the world</button>
        </fieldset>
        <Choice label="Water" options={{ facets: "Facets", smooth: "Smooth" }} value={water()} pick={(v) => { setWater(v); demo.stage.smoothWater(v === "smooth"); }} />
        <For each={ROCKS}>
          {(k) => (
            <fieldset>
              <legend>{k.label} <output>{k.say(stone()[k.key])}</output></legend>
              <input type="range" min={k.from} max={k.to} step={k.step} value={stone()[k.key]} onInput={(e) => hew({ [k.key]: Number(e.currentTarget.value) })} />
            </fieldset>
          )}
        </For>
        <For each={BEDS}>
          {(k) => (
            <fieldset>
              <legend>{k.label} <output>{k.say(shallows()[k.key])}</output></legend>
              <input type="range" min={k.from} max={k.to} step={k.step} value={shallows()[k.key]} onInput={(e) => wade({ [k.key]: Number(e.currentTarget.value) })} />
            </fieldset>
          )}
        </For>
        <For each={SHORES}>
          {(k) => (
            <fieldset>
              <legend>{k.label} <output>{k.say(coast()[k.key])}</output></legend>
              <input type="range" min="0" max={k.most} step={k.step} value={coast()[k.key]} onInput={(e) => wash({ [k.key]: Number(e.currentTarget.value) })} />
            </fieldset>
          )}
        </For>
        <Choice label="Sound of running water" options={{ on: "On", off: "Off" }} value={murmur().on ? "on" : "off"} pick={(v) => lap(v === "on")} />
        <Show when={murmur().on}>
          <p>Only from close by: {spotted()}.</p>
          <fieldset>
            <legend>Volume of the water <output>{+(murmur().volume * 100).toFixed(2)} %</output></legend>
            <input type="range" min="0" max="0.2" step="0.0025" value={murmur().volume} onInput={(e) => { const volume = Number(e.currentTarget.value); stream.volume = volume; setMurmur((old) => ({ ...old, volume })); }} />
          </fieldset>
        </Show>
        <Choice label="Sound of campfires" options={{ on: "On", off: "Off" }} value={hearth().on ? "on" : "off"} pick={(v) => kindle(v === "on")} />
        <Show when={hearth().on}>
          <p>{hearth().seen ? "You see a fire. The closer, the louder." : "There is no fire where you look."}</p>
          <fieldset>
            <legend>Volume of campfires <output>{+(hearth().volume * 100).toFixed(1)} %</output></legend>
            <input type="range" min="0" max="0.3" step="0.005" value={hearth().volume} onInput={(e) => { const volume = Number(e.currentTarget.value); campfire.volume = volume; setHearth((old) => ({ ...old, volume })); }} />
          </fieldset>
        </Show>
        <Choice label="Music" options={{ on: "On", off: "Off" }} value={tune().on ? "on" : "off"} pick={(v) => strum(v === "on")} />
        <Show when={tune().on}>
          <p>{trackOf(winter().year).replace(/\.\w+$/, "").replaceAll("_", " ")}. Only by day: it fades out at dusk.</p>
          <fieldset>
            <legend>Volume of the music <output>{part(tune().volume)}</output></legend>
            <input type="range" min="0" max="0.5" step="0.01" value={tune().volume} onInput={(e) => { const volume = Number(e.currentTarget.value); music.volume = volume; setTune((old) => ({ ...old, volume })); }} />
          </fieldset>
        </Show>
        <Choice label="Darker in hollows and under trees" options={{ on: "On", off: "Off" }} value={deep().on ? "on" : "off"} pick={(v) => hollow({ on: v === "on" })} />
        <Show when={deep().on}>
          <For each={DEPTHS}>{([what, label]) => (
            <fieldset>
              <legend>{label} <output>{percent(deep()[what])}</output></legend>
              <input type="range" min="0" max="1" step="0.05" value={deep()[what]} onInput={(e) => hollow({ [what]: Number(e.currentTarget.value) })} />
            </fieldset>
          )}</For>
        </Show>
        <Choice label="Rain clouds" options={{ on: "On", off: "Off" }} value={sky().on ? "on" : "off"} pick={(v) => air({ on: v === "on" })} />
        <Show when={sky().on}>
          <Choice label="Clouds are drawn" options={{ pixels: "As pixels", soft: "Softly, after dithering" }} value={clouds()} pick={(v) => { setClouds(v); demo.stage.softClouds(v === "soft"); }} />
          <fieldset>
            <legend>Clouds from bottom to top <output>{thick()} cells</output></legend>
            <input type="range" min="1" max="30" step="0.5" value={thick()} onInput={(e) => setThick((demo.stage.clouds.thick = Number(e.currentTarget.value)))} />
          </fieldset>
          <Slider label="It rains over" what="rain" from={0} to={1} step={0.05} as={percent} />
          <fieldset>
            <legend>Lightning: large clouds flicker by themselves</legend>
            <button type="button" onClick={() => demo.strike()}>Strike the ground</button>
            <button type="button" onClick={() => demo.strikeHere()}>Strike beside the one in front</button>
          </fieldset>
          <fieldset>
            <legend>Sparks where it strikes <output>{percent(sprays())}</output></legend>
            <input type="range" min="0" max="3" step="0.1" value={sprays()} onInput={(e) => (demo.stage.impact.strength = setSprays(Number(e.currentTarget.value)))} />
          </fieldset>
          <fieldset>
            <legend>Life of these sparks <output>{sprayed().toFixed(1)} seconds</output></legend>
            <input type="range" min="0.3" max="6" step="0.1" value={sprayed()} onInput={(e) => (glitters.value = setSprayed(Number(e.currentTarget.value)))} />
          </fieldset>
          <fieldset>
            <legend>Glow of these sparks <output>{percent(gleam())}</output></legend>
            <input type="range" min="0" max="3" step="0.05" value={gleam()} onInput={(e) => (gleams.value = setGleam(Number(e.currentTarget.value)))} />
          </fieldset>
          <fieldset>
            <legend>Glow of the bolt <output>{percent(glows())}</output></legend>
            <input type="range" min="0" max="3" step="0.05" value={glows()} onInput={(e) => (aglow.value = setGlows(Number(e.currentTarget.value)))} />
          </fieldset>
          <Choice label="Sound of the weather" options={{ on: "On", off: "Off" }} value={loud().on ? "on" : "off"} pick={(v) => listen(v === "on")} />
          <Show when={loud().on}>
            <p>It follows the picture: {falls() < 0.005 ? "it doesn't rain where you look" : `it rains on ${Math.max(1, Math.round(falls() * 100))} % of the land you see`}. Move or zoom, and it changes.</p>
            <For each={WEATHER}>
              {(k) => (
                <fieldset>
                  <legend>{k.label} <output>{k.say(loud()[k.key])}</output></legend>
                  <input type="range" min="0" max="1" step="0.05" value={loud()[k.key]} onInput={(e) => roar({ [k.key]: Number(e.currentTarget.value) })} />
                </fieldset>
              )}
            </For>
            <fieldset>
              <button type="button" onClick={() => weather.strikes(1)}>Only thunder</button>
            </fieldset>
          </Show>
          <Choice label="At the edge of the block" options={{ soft: "Fade out", cut: "Cut off" }} value={sky().soft ? "soft" : "cut"} pick={(v) => air({ soft: v === "soft" })} />
        </Show>
        <fieldset>
          <legend>Pixel size <output>{size() ? onScreen(size()) : "smooth"}</output></legend>
          <input type="range" min="0" max="6" step="0.5" value={size()} onInput={(e) => { const v = Number(e.currentTarget.value); setSize(v); pixels({ size: v }); }} />
        </fieldset>
        <Show when={size() > 0}>
          <Choice label="Colours" options={COLOURS} value={colours()} pick={(v) => { setColours(v); pixels({ colours: Number(v) }); }} />
          <Show when={Number(colours()) > 0}>
            <Choice label="Dithering" options={PATTERNS} value={dither()} pick={(v) => { setDither(v); pixels({ dither: Number(v) }); }} />
          </Show>
          <Choice label="Fog is drawn" options={{ pixels: "As pixels", soft: "Softly, after dithering" }} value={mists()} pick={(v) => { setMists(v); demo.stage.softFog(v === "soft"); }} />
          <fieldset>
            <legend>Fog at most <output>{percent(fog().strength)}</output></legend>
            <input type="range" min="0" max="1.5" step="0.05" value={fog().strength} onInput={(e) => mist({ strength: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Height of the fog at most <output>{fog().height.toFixed(1)}</output></legend>
            <input type="range" min="0.3" max="4" step="0.1" value={fog().height} onInput={(e) => mist({ height: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Fog banks pass over <output>{percent(fog().share)} of the land</output></legend>
            <input type="range" min="0" max="1" step="0.05" value={fog().share} onInput={(e) => mist({ share: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Size of a fog bank <output>{fog().bank} cells</output></legend>
            <input type="range" min="4" max="40" step="1" value={fog().bank} onInput={(e) => mist({ bank: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Humidity of the air <output>{percent(fog().humidity)}</output></legend>
            <input type="range" min="0.6" max="1.2" step="0.02" value={fog().humidity} onInput={(e) => mist({ humidity: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Bloom at night <output>{percent(bloom().strength)}</output></legend>
            <input type="range" min="0" max="1.5" step="0.05" value={bloom().strength} onInput={(e) => shine({ strength: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Bloom from this brightness <output>{percent(bloom().threshold)}</output></legend>
            <input type="range" min="0.2" max="1" step="0.01" value={bloom().threshold} onInput={(e) => shine({ threshold: Number(e.currentTarget.value) })} />
          </fieldset>
        </Show>
        <Choice label="Angle" options={ANGLES} value={angle()} pick={(v) => { setAngle(v); demo.stage.tilt = v === "even" ? 30 : 35.264; }} />
        <fieldset>
          <legend>View</legend>
          <button type="button" onClick={() => demo.stage.turn(-1)} aria-label="Turn left" title="Turn left (← or A)">↺</button>
          <button type="button" onClick={() => demo.stage.turn(1)} aria-label="Turn right" title="Turn right (→ or D)">↻</button>
          <button type="button" onClick={() => (close() ? demo.stage.whole() : demo.closeUp())}>{close() ? "Whole block" : "Close to the Tongling"}</button>
        </fieldset>
        <fieldset>
          <legend>Time of day <output>{clock(hour())}</output></legend>
          <input type="range" min="0" max="24" step="0.25" value={hour()} onInput={(e) => { at(Number(e.currentTarget.value)); }} />
          <button type="button" onClick={() => at(SUNRISE)}>Sunrise</button>
          <button type="button" onClick={() => at(13)}>Midday</button>
          <button type="button" onClick={() => at(SUNSET)}>Sunset</button>
        </fieldset>
        <fieldset>
          <legend>Strength of sunrise and sunset <output>{percent(twilight().strength)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={twilight().strength} onInput={(e) => redden({ strength: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>How long they last <output>{twilight().hours.toFixed(2)} h</output></legend>
          <input type="range" min="1" max="4" step="0.25" value={twilight().hours} onInput={(e) => redden({ hours: Number(e.currentTarget.value) })} />
        </fieldset>
        <fieldset>
          <legend>Low sun, long shadows <output>{percent(twilight().low)}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={twilight().low} onInput={(e) => redden({ low: Number(e.currentTarget.value) })} />
        </fieldset>
        <Choice label="Haze that shows the light" options={{ on: "On", off: "Off" }} value={rays().on ? "on" : "off"} pick={(v) => ray({ on: v === "on" })} />
        <Show when={rays().on}>
          <For each={SHAFTS}>{([what, label, from, to]) => (
            <fieldset>
              <legend>{label} <output>{what === "height" ? `${rays().height.toFixed(1)} cells` : percent(rays()[what])}</output></legend>
              <input type="range" min={from} max={to} step={what === "height" ? 0.1 : 0.05} value={rays()[what]} onInput={(e) => ray({ [what]: Number(e.currentTarget.value) })} />
            </fieldset>
          )}</For>
        </Show>
        <fieldset>
          <legend>Darkness of the night <output>{percent(night())}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={night()} onInput={(e) => {
            const v = Number(e.currentTarget.value);
            setNight(v);
            demo.stage.setNight(v);
            nightfall();
          }} />
        </fieldset>
        <fieldset>
          <legend>Colours fade at night, away from light <output>{percent(pale())}</output></legend>
          <input type="range" min="0" max="1" step="0.05" value={pale()} onInput={(e) => {
            const v = Number(e.currentTarget.value);
            setPale(v);
            demo.stage.setPale(v);
            nightfall();
          }} />
        </fieldset>
        <fieldset>
          <legend>Sound of the buttons <output>{+(click().press * 100).toFixed(1)} %</output></legend>
          <input type="range" min="0" max="0.5" step="0.01" value={click().press} onInput={(e) => { buttons.tuning.press = Number(e.currentTarget.value); setClick({ ...buttons.tuning }); }} />
          <button type="button" onClick={() => void buttons.press(true)}>Something goes on</button>
          <button type="button" onClick={() => void buttons.press(false)}>Something goes off</button>
        </fieldset>
        <fieldset>
          <legend>Click when the mouse comes over one <output>{part(click().hover)}</output></legend>
          <input type="range" min="0" max="1" step="0.01" value={click().hover} onInput={(e) => { buttons.tuning.hover = Number(e.currentTarget.value); setClick({ ...buttons.tuning }); }} />
          <button type="button" onPointerEnter={() => void buttons.hover()}>Point at me</button>
        </fieldset>
        <Choice label="Birdsong by day" options={{ on: "On", off: "Off" }} value={song().on ? "on" : "off"} pick={(v) => chirp(v === "on")} />
        <Show when={song().on}>
          <p>Only by day and while some fly by: {song().there ? "now you see some" : "now there are none"}. It rains on {part(song().wet)} of the land you see{song().wet > song().rain ? ", so they are silent" : ""}.</p>
          <fieldset>
            <legend>Volume of the birds <output>{+(song().volume * 100).toFixed(1)} %</output></legend>
            <input type="range" min="0" max="0.2" step="0.005" value={song().volume} onInput={(e) => trill({ volume: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Silent when it rains on more than <output>{part(song().rain)}</output></legend>
            <input type="range" min="0" max="0.5" step="0.01" value={song().rain} onInput={(e) => trill({ rain: Number(e.currentTarget.value) })} />
          </fieldset>
        </Show>
        <Choice label="Sounds of the night" options={{ on: "On", off: "Off" }} value={dusk().on ? "on" : "off"} pick={(v) => hush(v === "on")} />
        <Show when={dusk().on}>
          <p>Only at night and when it is dry. The owl hoots every one or two minutes, from one of the trees.</p>
          <fieldset>
            <legend>Volume of the crickets <output>{+(dusk().crickets * 100).toFixed(1)} %</output></legend>
            <input type="range" min="0" max="0.2" step="0.005" value={dusk().crickets} onInput={(e) => lull({ crickets: Number(e.currentTarget.value) })} />
          </fieldset>
          <fieldset>
            <legend>Volume of the owl <output>{+(dusk().owl * 100).toFixed(1)} %</output></legend>
            <input type="range" min="0" max="0.2" step="0.005" value={dusk().owl} onInput={(e) => lull({ owl: Number(e.currentTarget.value) })} />
            <button type="button" onClick={() => void nights.hoots(demo.stage.anyTree() ?? { far: 0.5, pan: 0 })}>Hoot now</button>
          </fieldset>
        </Show>
        <Choice label="Background" options={SKIES} value={backdrop()} pick={(v) => { setBackdrop(v); demo.stage.setSky(v); }} />
        <Choice label="Tongling" options={{ standing: "Stands", hopping: "Hops", sleeping: "Sleeps", dead: "Is dead", bones: "Turns into a skeleton" }} value={doing()} pick={(v) => { setDoing(v); demo.setDoing(v); }} />
        <Choice label="Face" options={Object.fromEntries(MOODS.map((m) => [m, word(m)])) as Record<Mood, string>} value={mood()} pick={(v) => { setMood(v); demo.setMood(v); }} />
        <p>Drag to move, scroll to zoom. <a href="#">To the live world</a></p>
      </aside>
    </>
  );
}
