/** What there is to know about this world, for whoever watches it or steps into it. In plain words: what holds in the
 *  world, not how it is made. Whatever the config can change comes from the simulation (guide_facts() in host.py). */

import { keyFor, keysFor } from "./shortcuts";

export interface GuideFacts {
  /** Days in a year, 0 without seasons. */
  year: number;
  /** Days a life lasts, and until one is grown up; roughly. */
  life: number;
  grown: number;
  /** More than so many at a time are too many. */
  most: number;
  /** What it takes to build: wood for a shelter and a spear, clay for a pot, metal and wood for an axe and for a pickaxe. */
  shelter: number;
  /** A house: wood, clay and stone, and how much less wood on a shelter; and hours of sleep in one. */
  house: [wood: number, clay: number, stone: number, saved: number];
  housed: number;
  spear: number;
  /** Wood for a bow, wood for arrows and how many that makes, and how many steps they fly. */
  bow: [wood: number, arrowWood: number, arrows: number, range: number];
  /** Wood for a rowboat, and days until it falls apart. */
  boat: [wood: number, days: number];
  clay: number;
  metal: number;
  axe: number;
  pickaxe: [metal: number, wood: number];
  /** Of ten felled trees, how many sprout again from their stump. */
  sprouts: number;
  /** Hours a campfire burns on one piece of wood, and hours of sleep: by a campfire, in a shelter and in the open, and from one
   *  such sleep to the next. */
  burns: number;
  sleep: number;
  sheltered: number;
  wild: number;
  cycle: number;
  mellows: boolean;
  snarls: boolean;
  monster: boolean;
}

/** For versions that don't say. */
export const USUAL: GuideFacts = { year: 8, life: 31, grown: 5, most: 30, shelter: 8, house: [6, 4, 4, 4], housed: 4, spear: 1, bow: [2, 1, 3, 10], boat: [5, 15], clay: 2, metal: 1, axe: 1, pickaxe: [1, 1], sprouts: 7, burns: 10, sleep: 7, sheltered: 5, wild: 9, cycle: 48, mellows: true, snarls: true, monster: true };

export interface Chapter {
  title: string;
  text: string[];
}

export function guide(f: GuideFacts): Chapter[] {
  const chapters: (Chapter | null)[] = [
    {
      title: "This world",
      text: [
        "A handful of Tonglings live here. They decide for themselves what they do and say. Nobody has given them a task, and there is nothing to win.",
        "You can watch what becomes of them, or step into the world as one of them. Then you too can do one thing at a time: while the others think, you have to wait like everybody else, you walk no faster than they do, and once asleep you sleep until you are rested or something wakes you.",
        "When somebody needs time to think, the whole world waits. When the last of them has died, it stops.",
      ],
    },
    {
      title: "Tonglings",
      text: [
        "Energy is life. Being awake, thinking, talking, working and the cold use it up; food brings it back. At zero they die. The bar above the head shows it: green is plenty, orange is less, red is little.",
        "Each has a character: calm or hot-tempered, timid or brave, stingy or generous. You can see in the face and the way they move whether somebody is happy, sad, lonely, hungry, angry or scared.",
        "They grow fond of those who are good to them, some quickly and some hardly ever. They miss them when they are away for long, and grieve when they see them dead. A death also shakes others who see it, more or less, depending on who they are. What one feels, the other doesn't know.",
        "They forget what happened a while ago, unless they write it into their notebook. But they never forget who helped them and who harmed them.",
        `They need sleep ${f.cycle === 24 ? "every day" : `about every ${Math.round(f.cycle / 2.4) / 10} days`}: ${f.sleep} hours by a campfire, ${f.sheltered} in a good shelter, ${f.housed} in a house and ${f.wild} out in the open. A night in the open costs a lot of energy, one by a fire none, and one in a shelter even gives a little. Whoever stays up too long gets slow, sees less and in the end falls asleep on the spot.`,
        "By night they see much less far, except for what a fire lights up.",
        "They can set themselves a goal, such as building a house, and pursue it over days. It is their own: they can change it or give it up at any time. Some finish what they have begun, others soon tire of it.",
        "What they do often they get better at. What they don't practise they slowly lose.",
      ],
    },
    {
      title: "What they know",
      text: [
        "At the beginning each of them knows only a few things about the world: how to farm, say, or how to fish. The others don't know that they know it.",
        "Knowledge spreads when one teaches another, when somebody watches often enough how it is done, or when they find it out by doing it.",
        "Children are born without it. What nobody passes on is lost with the last one who knew it, until somebody discovers it again.",
      ],
    },
    {
      title: "Food",
      text: [
        "Berries, fruit, grain, roots and pink mushrooms can be eaten. The white mushrooms with red dots are poisonous. Grain gives half as much energy again as any other food; it is green until it bears, and golden once it is ripe.",
        `Fish live in deeper water${f.mellows ? ", and Mellows give meat, more than one Tongling can carry" : ""}.`,
        "Whoever harvests plants keeps some of the seeds. Grain, roots, berries and fruit can be planted as well, instead of eating them. Planted ones grow much faster than wild ones, if it is warm and light and the soil is moist. Water can be carried there or led there with a ditch. Every harvest makes the soil a little poorer; left alone, it recovers within days. Ash makes it richer for a while.",
        "Food goes bad: fish, meat and berries within days, roots and fruit later, grain last. It keeps longer in the cold, in a shelter, in a house and longest in clay pots.",
      ],
    },
    {
      title: "What they build",
      text: [
        `Shelter, about ${f.shelter} wood: keeps those beside it warm and dry, and whoever sleeps in it is rested sooner. Food, wood and tools can be kept there, for anyone to take.`,
        `House, ${f.house[0]} wood, ${f.house[1]} clay and ${f.house[2]} stone: warmer than a shelter, for a better sleep, with room for twice as much food, which keeps longer. It lasts longer, and wildfire damages it far less. On a shelter it takes ${f.house[3]} wood less. The better the builder, the better the house. While somebody is inside, its window is lit and its chimney smokes.`,
        "Houses side by side grow together under one roof. Each needs a free side for its door, so nobody can build where that would close the last one.",
        `Campfire, 1 wood or more: gives warmth and light${f.snarls ? " and keeps Snarls away" : ""}. A piece of wood burns for about ${f.burns} hours. Rain puts it out, and left alone it can set the grass on fire.`,
        "Wall: 1 wood for each step, less with practice.",
        `Spear, ${f.spear} wood: hits harder, and from a distance. Whoever has thrown one picks it up again in passing, if nobody else has taken it.`,
        `Bow, ${f.bow[0]} wood, and ${f.bow[1]} more for ${f.bow[2]} arrows: hits from up to ${f.bow[3]} steps away${f.mellows ? ", before a Mellow notices anybody" : ""}, but no harder than bare hands. Arrows are lost.`,
        `Rowboat, ${f.boat[0]} wood: built at the shore of any water that leads to deep water, and holds one Tongling with all it carries. It floats in shallow water too. Rowing is faster than swimming, and far from the shore the fish are larger. Anyone can take a boat that lies empty. It falls apart after about ${f.boat[1]} days, unless somebody mends it with wood. In shallow water it can be taken apart for most of its wood.`,
        `Axe, ${f.metal} metal and ${f.axe} wood: fells a whole tree at once. ${f.sprouts ? `About ${f.sprouts} of 10 felled trees sprout again from their stump and take years to grow; the others are gone. ` : "Felled trees are gone. "}Fruit trees give wood too, but then bear nothing until they have grown back. Metal is in the reddish rock.`,
        `Pickaxe, ${f.pickaxe[0]} metal and ${f.pickaxe[1]} wood: breaks stone out of bare rock, which is too hard for anything else.`,
        `Clay pot, ${f.clay} clay: made beside a fire, and not every one holds. Clay lies beside water.`,
        "Ditch: leads water to where it is needed, and stops a wildfire.",
        "Nobody has to carry it all at once: what lies within one step counts as well, and so does what is kept in a shelter of one's own beside one.",
        "Water that rises puts out campfires. In a shelter or a house it takes away warmth and good sleep, the more the deeper it stands, and food in it goes bad sooner; once it is gone, all is as before.",
        "What lies on the ground minds water and fire: wood, arrows, bows and spears drift with the current, food and seeds spoil in it, and heavy things that end up in deep water are lost. A wildfire burns all but pots, metal, stone, clay and tools of metal.",
        "Shelters, walls and campfires need fairly flat ground. Shelters and walls fall apart in time, unless somebody repairs them.",
      ],
    },
    {
      title: f.year ? "Weather and seasons" : "Weather",
      text: [
        ...(f.year
          ? [
              `A year has ${f.year} days, so each season is over in about ${Math.round((f.year / 4) * 10) / 10}. In winter nothing grows, what hangs on plants rots, and the cold costs a lot of energy. Whoever has nothing stored may starve.`,
              "Still water freezes over and carries; one can fish through a hole in the ice. When it thaws, the ice gives way. Whoever falls in loses all they carry and swims to the shore, but far from it they can drown.",
            ]
          : []),
        "Rain moistens the soil and fills the rivers. Water flows downhill and gathers in hollows, where plants grow best. It is colder high up, by night and in the rain. Everybody can swim across deep water, slowly and only with empty hands: what they carry stays on the shore, unless they have a rowboat.",
        "Lightning can strike a Tongling or set fire to plants. A wildfire spreads from plant to plant, but not across water or bare ground.",
      ],
    },
    f.mellows || f.snarls
      ? {
          title: f.mellows && f.snarls ? "Mellows and Snarls" : f.mellows ? "Mellows" : "Snarls",
          text: [
            ...(f.mellows ? [`Mellows are gentle. They graze in herds, run from Tonglings${f.snarls ? " and Snarls" : ""}, and like to eat what grows in fields.${f.year ? " By the end of winter they are thin." : ""}`] : []),
            ...(f.snarls ? ["Snarls live in packs and hunt mostly from dusk to dawn, Mellows as well as Tonglings who are alone. They are faster than a Tongling. They keep away from groups, campfires and good shelters, and a blow drives them off."] : []),
            "If a kind dies out, a few others walk in from the edge of the world after a while, as long as there is food for them.",
          ],
        }
      : null,
    f.monster
      ? {
          title: "The monster",
          text: [
            "Once a year, in summer, a monster comes in over the edge of the world at dusk, though not in the first year. It crosses the land and leaves on the other side.",
            "It hunts nobody. But it breaks trees, walls and shelters in its way, damages houses, and strikes whoever comes too close. It keeps away from fire: right beside a campfire they are safe.",
            "It can be attacked and even killed, but it is very strong and goes after whoever has hit it. Several Tonglings with spears can drive it off together. Some Tonglings have heard of it; the others don't know what they see.",
          ],
        }
      : null,
    {
      title: "Living together",
      text: [
        "Whoever is close by hears what is said. A call for help carries much further.",
        "They can give, trade and teach, but also steal and attack. They can name places, and whoever hears the name finds the way there.",
        "Two who both want it can have a child. One of them chooses its name, and it takes after both, in looks and in character.",
        `Tonglings are grown up after about ${f.grown} days and live for about ${f.life}. With age they walk more slowly and see less far.`,
        "Below 30 thoughts of energy they feel hungry, below 12 they are starving. Whoever would starve that very moment eats what it has in its hands or in its own pot, without thinking about it.",
        "They die of hunger, old age, poison, fire, lightning, bites and blows. What they carried stays lying beside them.",
        `If more than ${f.most} live at a time, the sky strikes one of them.`,
      ],
    },
    {
      title: "Watching",
      text: [
        `Drag to move the world, scroll to come closer, and turn it with ${keyFor("left")} and ${keyFor("right")}.`,
        "Click a Tongling or an animal to follow it and to read about it. Click plants, water and buildings to see what they are.",
        "Chat shows what they say and do to each other. Status tells how the world is doing, and what happened last. Chronicle writes a report of the past days.",
        "When somebody is born or lightning strikes, the camera goes to see it and comes back to where it was; if you drag or zoom meanwhile, it stays with you. Under Settings you can switch that, the music, the energy bars and the clouds on and off, and open Tuning: there you can change the time of day, the speed and much of how the world works. Under World you can save the world, load one or begin another.",
      ],
    },
    {
      title: "Stepping in",
      text: [
        "Press You, choose a name and enter. You get hungry, tired and old like all of them, and you can die.",
        `Walk with ${keysFor("steer").replace(/^((?:\S+ ){3}\S+) /, "$1 or ")}, or click a place or a thing to see what you can do there. A right-click shows that at any time, also while you only watch. You can do it however far away it is, as you see more than your Tongling does. Press ${keyFor("talk")} to speak; with @ and a name you speak to one of them. While you type, a white line shows how far your voice carries.`,
        "Everything you do costs energy. While the world is paused nothing happens, but you can already choose what to say and do next.",
        "You can leave at any time and come back later.",
      ],
    },
  ];
  return chapters.filter((c) => c !== null);
}
