/** How it all looks: the section [view] of the config, which Tonglands sends along. What is here is for the
 *  style test, and for whatever an older version doesn't send. Keep it the same as in config/default.toml. */

import { sets } from "./scene/palette";
import type { Dither } from "./scene/pixels";

export interface Look {
  /** Tufts per cell of lush meadow, and the height of the tallest, in cells. */
  grass: number;
  grass_height: number;
  /** Per cell squared of a crown, and how long they are, in cells. */
  leaves: number;
  leaf_length: number;
  /** Pictures per second below which leaves and grass are thinned out; 0: never. */
  steady_fps: number;
  /** Borders between kinds of ground: how far they are frayed, how large the tongues are, and how grainy it is. */
  border_fray: number;
  border_size: number;
  border_grain: number;
  /** How much stronger the wind is in a gust, and how large one is, in cells. */
  gusts: number;
  gust_size: number;
  /** For every hundred cells; only for show. */
  insects: number;
  /** Pairs of eyes that look out of the woods on spring and summer nights, for every hundred cells. */
  night_eyes: number;
  /** How densely high grass and small bushes grow along the water. */
  bank_grass: number;
  bank_bushes: number;
  /** Frogs by the water in spring and summer, for every cell of bank. */
  frogs: number;
  /** Leaves of water lilies: how much of the open, quiet water has some. */
  water_lilies: number;
  /** Small fish, for every hundred cells of water. */
  fish: number;
  /** Flocks of small birds in a minute, on average. */
  birds: number;
  /** In how many seconds a new world springs open (0: at once), and how much it wobbles. */
  world_rises: number;
  world_wiggle: number;
  /** How much darker it is where little of the sky is seen, under trees as well, and how much of it the sunlight has to do with: hollows.ts. */
  hollows: number;
  hollows_trees: number;
  hollows_sun: number;
  /** For how many seconds the camera stays when it goes to see a birth, a death or lightning, before it returns; 0: it doesn't go. */
  visit_births: number;
  visit_deaths: number;
  visit_lightning: number;
  /** What one sees and hears of births and deaths: how many sparks, 1 as they were made. */
  life_effects: number;
  /** In how many seconds one leaves the world oneself, in a whirl; 0: one only shrinks. */
  leave_whirl: number;
  /** Of wildfires. */
  flames: number;
  smoke: number;
  /** How many glowing sparks rise from wildfires and from campfires: 1 as they were made. */
  wildfire_sparks: number;
  campfire_sparks: number;
  /** How long a trail each draws: what it flies in so many seconds. */
  spark_trails: number;
  /** For how many seconds they glow, on average. */
  spark_life: number;
  /** How large the flames on a Tongling that is on fire are: 1 as they were made, 0: one sees nothing of it. */
  burning_tonglings: number;
  /** How many blue and white sparks spray off where lightning hits the ground: 1 as they were made. */
  lightning_sparks: number;
  /** Where somebody hops through shallow water: how many drops fly, how high, how large they are, and how wide the rings get. */
  splash_drops: number;
  splash_height: number;
  splash_size: number;
  splash_rings: number;
  /** Seconds until the last of them is out. */
  lightning_spark_life: number;
  /** How strongly they and the ground around them glow, and how strongly the bolt does: 1 as they were made. */
  lightning_spark_glow: number;
  lightning_glow: number;
  /** Deep snow: how high it lies, in cells, how much of it stays on trees and roofs, and how much it glitters. */
  snow_height: number;
  snow_cling: number;
  snow_glitter: number;
  /** The veil of snow that a wind blows over the ground: how dense, how high and how long its ribbons are, in cells, how fast it is, 1 as
   *  the wind, and how dark its shadow. */
  blown_snow: number;
  blown_snow_height: number;
  blown_snow_length: number;
  blown_snow_speed: number;
  blown_snow_shadow: number;
  /** It comes in squalls: the share of the time in which it blows at a place, and how large they are, in cells. */
  blown_snow_often: number;
  blown_snow_squall: number;
  /** The same of sand, over dry and bare sand; and how much of it still flies where that is wet, 0 to 1. */
  blown_sand: number;
  blown_sand_height: number;
  blown_sand_length: number;
  blown_sand_speed: number;
  blown_sand_shadow: number;
  blown_sand_often: number;
  blown_sand_squall: number;
  blown_sand_wet: number;
  /** How deep one sinks into it, as a share of its height, and in how many seconds snowfall fills the prints (0: never). */
  footprints: number;
  footprints_last: number;
  /** The pattern of burnt ground: how clear, and how coarse. */
  burnt_texture: number;
  burnt_coarseness: number;
  /** How much of it is brown soil with a texture like that of grass; the rest is charcoal and ash. */
  burnt_soil: number;
  /** Bare rock: how far it goes up and down (0: flat), into how many pieces each edge of a facet is split, how large its slabs
   *  are, in cells, how clear the cracks between them, and how much their greys differ. */
  rock_ruggedness: number;
  rock_facets: number;
  rock_slabs: number;
  rock_cracks: number;
  rock_greys: number;
  /** Edge of a pixel in CSS pixels, in halves, as fine screens have two of theirs in each. 0: a smooth picture. */
  pixel_size: number;
  /** 0: all there are. */
  colours: keyof typeof sets | 0;
  /** What comes next if there are fewer than steady_fps pictures a second even without most leaves: first all colours, if that
   *  is wanted, then these sizes, one after the other. Empty: never. */
  slower_all_colours: boolean;
  slower_pixel_sizes: number[];
  dithering: Dither;
  /** Screen pixels per cell. */
  closest_zoom: number;
  cloud_height: number;
  /** Cells from the bottom of a cloud to the top of the highest. */
  cloud_thickness: number;
  /** How much what is far away fades into a slate blue. */
  distance_haze: number;
  /** Of the shadow on the ground around the block. */
  shadow_softness: number;
  /** Mist: how thick and how high it gets, how much of the land its banks pass over, and how large they are. */
  /** Haze that shows the light of a low sun and the shadows in it (scene/shafts.ts): how dense, how high, how much by day, how much brighter ahead. */
  light_haze: number;
  light_haze_height: number;
  light_haze_day: number;
  light_haze_ahead: number;
  fog: number;
  fog_height: number;
  fog_share: number;
  fog_bank: number;
  /** Sunrise and sunset: how strongly they colour everything, how many hours they last, and how low the sun gets. */
  twilight: number;
  twilight_hours: number;
  twilight_low: number;
  /** 0: nights almost as bright as evenings, 1: about a fifth of that light. */
  night_darkness: number;
  /** How much colours fade at night, away from fire and lightning. */
  night_paleness: number;
  /** A soft glow at night, and how bright something must be on the screen to have it. */
  night_bloom: number;
  bloom_threshold: number;
  /** 0: all creatures have the same fur. */
  fur_variation: number;
  /** The feet of the creatures: how long and how wide, and how far they waddle. */
  legs: number;
  leg_width: number;
  waddle: number;
  /** How large a newborn is next to a grown one, how much one sees of old age, and how much creatures differ in size. */
  newborn_size: number;
  old_age: number;
  size_variation: number;
  /** After what share of the time a body lies there only a skeleton is left; 1: never. */
  skeleton: number;
  water_shine: number;
  /** 0: two regular waves, which repeat; 1: many different ones. */
  water_variety: number;
  /** How rough the water is, how large its waves are and how much calm and ruffled places differ; 1 is usual. */
  water_roughness: number;
  water_wave_size: number;
  water_gusts: number;
  /** The bright seam where water meets land: how wide, in cells, from light blue (0) to white (1), how strong (0: none), how
   *  softly it fades, how much it washes in and out, and how unevenly wide it is. */
  shore_width: number;
  shore_white: number;
  shore_strength: number;
  shore_softness: number;
  shore_waves: number;
  shore_uneven: number;
  /** How clear shallow water is (0: not, and nothing of the following is seen); how much of its bed is stones, how large they
   *  are and how far they stand out, in cells; in how many steps the shader looks for them (parallax occlusion mapping); how
   *  much the waves bend the view, how bright the ripples of light are, and how many real rocks lie there. */
  water_clear: number;
  bed_stones: number;
  bed_size: number;
  bed_depth: number;
  bed_steps: number;
  bed_bend: number;
  bed_light: number;
  water_rocks: number;
  /** Seconds between two who speak at the same moment: their bubbles and voices come one after another. */
  speech_gap: number;
  /** The bleep of whoever says something: how much higher, in semitones, how much they differ, times as long, how far its
   *  pitch moves, 0 sharp to 1 soft, and how loud. */
  voice_pitch: number;
  voice_differences: number;
  voice_length: number;
  voice_swing: number;
  voice_vibrato: number;
  voice_softness: number;
  voice_volume: number;
  /** How loud the music in the background is; 0: none. */
  music_volume: number;
  /** What one hears of running water and of the weather: how loud each is, and how deep thunder is. */
  stream_volume: number;
  /** Of the campfires one sees. */
  campfire_volume: number;
  /** Of a wildfire, once much of the land burns; a small one is fainter. */
  wildfire_volume: number;
  /** Of the birds that fly by, and on how much of the land in sight it may rain until they stay away. */
  bird_volume: number;
  bird_rain: number;
  /** Of strong wind, and how strong it has to be to be heard. */
  wind_volume: number;
  wind_above: number;
  /** On winter nights, however hard it blows. */
  winter_wind_volume: number;
  /** What one hears at night. */
  cricket_volume: number;
  owl_volume: number;
  /** When something in the interface goes on or off. */
  button_volume: number;
  /** When the mouse comes over a button. */
  hover_volume: number;
  /** Of the music of a birth. */
  birth_volume: number;
  /** Of the pop with which a new world springs open. */
  pop_volume: number;
  /** Of that pop backwards, when one leaves the world. */
  leave_volume: number;
  /** Of the roar of the monster. */
  roar_volume: number;
  /** How much higher it is than recorded, in semitones. */
  roar_pitch: number;
  rain_volume: number;
  thunder_volume: number;
  thunder_depth: number;
  /** 0: always as if it struck right here. */
  thunder_distance: number;
  /** Pixels in other shades on the ground under the grass and on bare soil: turf.ts. */
  grass_noise: number;
  grass_hue: number;
  grass_grain: number;
  grass_share: number;
  grass_clumps: number;
  /** Whether the bar has the button for the Debug panel. */
  debug_button: boolean;
  /** Whether trees have a dithered hole where a creature is behind them. If not, its outline shows on them, as on everything else. */
  see_through: boolean;
}
/** What is thinned out or made coarser when pictures come too slowly (scene/pace.ts). In the Debug panel each can be forced to
 *  stay as it is wanted. */
export const SPARED = ["pixel_size", "colours", "grass", "leaves", "bed_steps", "light_haze"] as const;
export type Spared = (typeof SPARED)[number];

/** All but what is only true or false, or a list. */
type Numbers = Exclude<keyof Look, "debug_button" | "see_through" | "slower_all_colours" | "slower_pixel_sizes">;

export const LOOK: Look = { debug_button: true, see_through: true, grass: 120, grass_height: 0.3, grass_noise: 0.25, grass_hue: 0.65, grass_grain: 0.015, grass_share: 1, grass_clumps: 0.75, leaves: 100, steady_fps: 50, leaf_length: 0.3, border_fray: 0.5, border_size: 0.5, border_grain: 0.5, gusts: 0.75, gust_size: 8, insects: 4, night_eyes: 0.2, bank_grass: 0.25, bank_bushes: 0.35, frogs: 0.15, water_lilies: 0.35, fish: 15, birds: 4, world_rises: 1, world_wiggle: 1, light_haze: 0.5, light_haze_height: 0.7, light_haze_day: 0, light_haze_ahead: 0.5, hollows: 1, hollows_trees: 0.9, hollows_sun: 0.5, visit_births: 3.5, visit_deaths: 4, visit_lightning: 3, life_effects: 1, leave_whirl: 1.3, flames: 0.8, smoke: 0.5, wildfire_sparks: 3, campfire_sparks: 1, spark_trails: 0.07, spark_life: 1, burning_tonglings: 1.1, lightning_sparks: 1.4, splash_drops: 1, splash_height: 0.75, splash_size: 1, splash_rings: 0.75, lightning_spark_life: 2, lightning_spark_glow: 0.1, lightning_glow: 3, snow_height: 0.25, snow_cling: 1, snow_glitter: 0.35, blown_snow: 1, blown_snow_height: 0.25, blown_snow_length: 5, blown_snow_speed: 0.6, blown_snow_shadow: 0.5, blown_snow_often: 0.1, blown_snow_squall: 10, blown_sand: 1, blown_sand_height: 0.3, blown_sand_length: 5, blown_sand_speed: 0.7, blown_sand_shadow: 0.6, blown_sand_often: 0.3, blown_sand_squall: 10, blown_sand_wet: 0.2, footprints: 0.75, footprints_last: 60, burnt_texture: 0.6, burnt_coarseness: 1.1, burnt_soil: 0.5, rock_ruggedness: 2, rock_facets: 4, rock_slabs: 1.5, rock_cracks: 0, rock_greys: 0.5, pixel_size: 1.5, colours: 2048, slower_all_colours: true, slower_pixel_sizes: [2, 2.5], dithering: 8, closest_zoom: 100, cloud_height: 7, cloud_thickness: 8, distance_haze: 0.5, shadow_softness: 0.3, fog: 0.35, fog_height: 1.5, fog_share: 0.25, fog_bank: 40, twilight: 0.8, twilight_hours: 2.5, twilight_low: 0.7, night_darkness: 1, night_paleness: 0.7, night_bloom: 0.1, bloom_threshold: 0.75, fur_variation: 1, legs: 0.12, leg_width: 0.2, waddle: 1, newborn_size: 0.4, old_age: 1.5, size_variation: 1, skeleton: 0.5, water_shine: 0.45, water_variety: 1, water_roughness: 1, water_wave_size: 1, water_gusts: 1, shore_width: 0.75, shore_white: 0.25, shore_strength: 1, shore_softness: 1, shore_waves: 0.35, shore_uneven: 0.35, water_clear: 0.5, bed_stones: 0.35, bed_size: 1.3, bed_depth: 0.4, bed_steps: 4, bed_bend: 1.5, bed_light: 0.35, water_rocks: 0.25, speech_gap: 0.4, voice_pitch: 8, voice_differences: 1, voice_length: 1.25, voice_swing: 0.1, voice_vibrato: 0.4, voice_softness: 0.1, voice_volume: 0.5, music_volume: 0.05, stream_volume: 0.0125, campfire_volume: 0.03, wildfire_volume: 0.3, bird_volume: 0.02, bird_rain: 0.1, wind_volume: 0.02, wind_above: 0.85, winter_wind_volume: 0.015, cricket_volume: 0.005, owl_volume: 0.08, button_volume: 0.0625, hover_volume: 0.4, birth_volume: 0.2, pop_volume: 0.35, leave_volume: 0.35, roar_volume: 0.35, roar_pitch: 6, rain_volume: 0.2, thunder_volume: 0.1, thunder_depth: 0.5, thunder_distance: 0 };

/** What was sent, as far as it makes sense; for the rest what is usual. */
export function lookFrom(sent: Partial<Record<keyof Look, unknown>> = {}): Look {
  const number = (key: Numbers, low: number, high: number) => {
    const v = sent[key];
    return typeof v === "number" && Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : LOOK[key];
  };
  const one = <T extends number>(key: Numbers, of: readonly T[]) => (of as readonly unknown[]).includes(sent[key]) ? (sent[key] as T) : (LOOK[key] as T);
  const list = (key: "slower_pixel_sizes"): number[] => (Array.isArray(sent[key]) ? (sent[key] as unknown[]).filter((v): v is number => typeof v === "number") : LOOK[key]);
  return {
    debug_button: typeof sent.debug_button === "boolean" ? sent.debug_button : LOOK.debug_button,
    see_through: typeof sent.see_through === "boolean" ? sent.see_through : LOOK.see_through,
    grass: number("grass", 0, 120),
    grass_height: number("grass_height", 0.02, 1),
    grass_noise: number("grass_noise", 0, 1),
    grass_hue: number("grass_hue", 0, 1),
    grass_grain: number("grass_grain", 0.01, 1),
    grass_share: number("grass_share", 0, 1),
    grass_clumps: number("grass_clumps", 0, 1),
    leaves: number("leaves", 0, 140),
    steady_fps: number("steady_fps", 0, 120),
    leaf_length: number("leaf_length", 0.02, 1),
    border_fray: number("border_fray", 0, 1),
    border_size: number("border_size", 0.1, 3),
    border_grain: number("border_grain", 0, 1),
    gusts: number("gusts", 0, 2),
    gust_size: number("gust_size", 1, 100),
    insects: number("insects", 0, 20),
    night_eyes: number("night_eyes", 0, 5),
    bank_grass: number("bank_grass", 0, 1),
    bank_bushes: number("bank_bushes", 0, 1),
    frogs: number("frogs", 0, 1),
    water_lilies: number("water_lilies", 0, 1),
    birds: number("birds", 0, 20),
    world_rises: number("world_rises", 0, 10),
    world_wiggle: number("world_wiggle", 0, 2),
    hollows: number("hollows", 0, 1),
    hollows_trees: number("hollows_trees", 0, 1),
    hollows_sun: number("hollows_sun", 0, 1),
    visit_births: number("visit_births", 0, 20),
    visit_deaths: number("visit_deaths", 0, 20),
    visit_lightning: number("visit_lightning", 0, 20),
    life_effects: number("life_effects", 0, 3),
    leave_whirl: number("leave_whirl", 0, 4),
    fish: number("fish", 0, 60),
    flames: number("flames", 0, 3),
    smoke: number("smoke", 0, 1.5),
    wildfire_sparks: number("wildfire_sparks", 0, 3),
    campfire_sparks: number("campfire_sparks", 0, 3),
    spark_trails: number("spark_trails", 0.03, 1),
    spark_life: number("spark_life", 0.3, 8),
    burning_tonglings: number("burning_tonglings", 0, 2),
    lightning_sparks: number("lightning_sparks", 0, 3),
    splash_drops: number("splash_drops", 0, 3),
    splash_height: number("splash_height", 0, 3),
    splash_size: number("splash_size", 0, 3),
    splash_rings: number("splash_rings", 0, 2),
    lightning_spark_life: number("lightning_spark_life", 0.3, 6),
    lightning_spark_glow: number("lightning_spark_glow", 0, 3),
    lightning_glow: number("lightning_glow", 0, 3),
    snow_height: number("snow_height", 0, 0.8),
    snow_cling: number("snow_cling", 0, 1),
    snow_glitter: number("snow_glitter", 0, 1),
    blown_snow: number("blown_snow", 0, 1),
    blown_snow_height: number("blown_snow_height", 0, 5),
    blown_snow_length: number("blown_snow_length", 0.5, 50),
    blown_snow_speed: number("blown_snow_speed", 0, 5),
    blown_snow_shadow: number("blown_snow_shadow", 0, 1),
    blown_snow_often: number("blown_snow_often", 0, 1),
    blown_snow_squall: number("blown_snow_squall", 2, 500),
    blown_sand: number("blown_sand", 0, 1),
    blown_sand_height: number("blown_sand_height", 0, 5),
    blown_sand_length: number("blown_sand_length", 0.5, 50),
    blown_sand_speed: number("blown_sand_speed", 0, 5),
    blown_sand_shadow: number("blown_sand_shadow", 0, 1),
    blown_sand_often: number("blown_sand_often", 0, 1),
    blown_sand_squall: number("blown_sand_squall", 2, 500),
    blown_sand_wet: number("blown_sand_wet", 0, 1),
    footprints: number("footprints", 0, 0.95),
    footprints_last: number("footprints_last", 0, 3600),
    burnt_texture: number("burnt_texture", 0, 1.5),
    burnt_coarseness: number("burnt_coarseness", 0.2, 3),
    burnt_soil: number("burnt_soil", 0, 1),
    rock_ruggedness: number("rock_ruggedness", 0, 3),
    rock_facets: number("rock_facets", 1, 8),
    rock_slabs: number("rock_slabs", 0.4, 4),
    rock_cracks: number("rock_cracks", 0, 1),
    rock_greys: number("rock_greys", 0, 1),
    pixel_size: Math.round(number("pixel_size", 0, 12) * 2) / 2,
    slower_all_colours: typeof sent.slower_all_colours === "boolean" ? sent.slower_all_colours : LOOK.slower_all_colours,
    slower_pixel_sizes: list("slower_pixel_sizes").filter((n) => n >= 0.5 && n <= 12).map((n) => Math.round(n * 2) / 2),
    colours: one("colours", [0, 16, 32, 64, 128, 256, 512, 1024, 2048] as const),
    dithering: one("dithering", [0, 2, 4, 8] as const),
    closest_zoom: number("closest_zoom", 30, 400),
    cloud_height: number("cloud_height", 1, 40),
    cloud_thickness: number("cloud_thickness", 1, 30),
    distance_haze: number("distance_haze", 0, 1),
    shadow_softness: number("shadow_softness", 0, 1.5),
    light_haze: number("light_haze", 0, 2),
    light_haze_height: number("light_haze_height", 0.3, 5),
    light_haze_day: number("light_haze_day", 0, 1),
    light_haze_ahead: number("light_haze_ahead", 0, 1),
    fog: number("fog", 0, 1.5),
    fog_height: number("fog_height", 0.1, 8),
    fog_share: number("fog_share", 0, 1),
    fog_bank: number("fog_bank", 2, 300),
    twilight: number("twilight", 0, 1),
    twilight_hours: number("twilight_hours", 1, 4),
    twilight_low: number("twilight_low", 0, 1),
    night_darkness: number("night_darkness", 0, 1),
    night_paleness: number("night_paleness", 0, 1),
    night_bloom: number("night_bloom", 0, 1.5),
    bloom_threshold: number("bloom_threshold", 0, 1),
    fur_variation: number("fur_variation", 0, 2),
    legs: number("legs", 0, 0.45),
    leg_width: number("leg_width", 0.05, 0.35),
    waddle: number("waddle", 0, 3),
    newborn_size: number("newborn_size", 0.3, 1),
    old_age: number("old_age", 0, 1.5),
    size_variation: number("size_variation", 0, 2),
    skeleton: number("skeleton", 0, 1),
    water_shine: number("water_shine", 0, 1),
    water_variety: number("water_variety", 0, 1),
    water_roughness: number("water_roughness", 0, 2.5),
    water_wave_size: number("water_wave_size", 0.4, 3),
    water_gusts: number("water_gusts", 0, 1.75),
    shore_width: number("shore_width", 0, 1.5),
    shore_white: number("shore_white", 0, 1),
    shore_strength: number("shore_strength", 0, 1),
    shore_softness: number("shore_softness", 0, 1),
    shore_waves: number("shore_waves", 0, 1),
    shore_uneven: number("shore_uneven", 0, 1),
    water_clear: number("water_clear", 0, 1),
    bed_stones: number("bed_stones", 0, 1),
    bed_size: number("bed_size", 0.3, 4),
    bed_depth: number("bed_depth", 0, 0.6),
    bed_steps: number("bed_steps", 0, 96),
    bed_bend: number("bed_bend", 0, 2),
    bed_light: number("bed_light", 0, 1),
    water_rocks: number("water_rocks", 0, 1),
    speech_gap: number("speech_gap", 0, 3),
    voice_pitch: number("voice_pitch", -24, 24),
    voice_differences: number("voice_differences", 0, 2),
    voice_length: number("voice_length", 0.3, 4),
    voice_swing: number("voice_swing", 0, 4),
    voice_vibrato: number("voice_vibrato", 0, 2),
    voice_softness: number("voice_softness", 0, 1),
    voice_volume: number("voice_volume", 0, 1),
    music_volume: number("music_volume", 0, 1),
    stream_volume: number("stream_volume", 0, 1),
    campfire_volume: number("campfire_volume", 0, 1),
    wildfire_volume: number("wildfire_volume", 0, 1),
    bird_volume: number("bird_volume", 0, 1),
    bird_rain: number("bird_rain", 0, 1),
    wind_volume: number("wind_volume", 0, 1),
    wind_above: number("wind_above", 0, 5),
    winter_wind_volume: number("winter_wind_volume", 0, 1),
    cricket_volume: number("cricket_volume", 0, 1),
    owl_volume: number("owl_volume", 0, 1),
    button_volume: number("button_volume", 0, 1),
    hover_volume: number("hover_volume", 0, 1),
    birth_volume: number("birth_volume", 0, 1),
    pop_volume: number("pop_volume", 0, 1),
    leave_volume: number("leave_volume", 0, 1),
    roar_volume: number("roar_volume", 0, 1),
    roar_pitch: number("roar_pitch", -12, 12),
    rain_volume: number("rain_volume", 0, 1),
    thunder_volume: number("thunder_volume", 0, 1),
    thunder_depth: number("thunder_depth", 0, 1),
    thunder_distance: number("thunder_distance", 0, 1),
  };
}

/** The steps down from the picture as it should be, each with less to do than the one before: first all colours, which one hardly sees, then
 *  larger pixels. Fewer colours are no quicker: the table they are looked up in is read just as often (scene/pixels.ts).
 *  Not of what is `forced`. */
export function slower({ pixel_size, colours, slower_all_colours, slower_pixel_sizes }: Pick<Look, "pixel_size" | "colours" | "slower_all_colours" | "slower_pixel_sizes">, forced: ReadonlySet<Spared> = new Set()): { size: number; colours: Look["colours"] }[] {
  if (!pixel_size || !colours) return []; // smooth, or with all colours: nothing is searched for
  const out: { size: number; colours: Look["colours"] }[] = [];
  let [size, many]: [number, Look["colours"]] = [pixel_size, colours];
  if (slower_all_colours && !forced.has("colours")) out.push({ size, colours: (many = 0) });
  if (!forced.has("pixel_size")) for (const n of slower_pixel_sizes) if (n > size) out.push({ size: (size = n), colours: many });
  return out;
}
