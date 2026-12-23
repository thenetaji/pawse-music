import type { AnimationObject } from "lottie-react-native";

import type { Vibe } from "../../../lib/vibe";

export type Dance = {
  id: string;
  /** Missing for the pixel kitten, which is a sprite sheet. */
  load?: () => AnimationObject;
  /** Empty space under the feet, as a share of the picture's height; the cat is moved down by this to stand on the wire. */
  lift?: number;
  /** For a cat drawn small inside its picture. */
  scale?: number;
  /** Where the drawing sits in its square picture (left, top, width, height as shares), used instead of `lift` and `scale`. */
  box?: [number, number, number, number];
  /** Drawn walking left; the bar moves right. */
  flip?: boolean;
  /** What a pause shows: the sleeping cat unless set, the sleeping capybara, or the same picture held still. */
  rest?: "capybara" | "still";
};

// How much of the square a cropped drawing may fill, matched to the older dances.
const BOX_H = 0.78;
const BOX_W = 1;

// Each is loaded the first time it comes up, so the ones never shown cost nothing at startup.
export const DANCES: Dance[] = [
  {
    id: "mochi",
    load: () => require("../../../../assets/cats/dances/mochi.json"),
    lift: 0.12,
  },
  {
    id: "night",
    load: () => require("../../../../assets/cats/dances/night.json"),
    lift: 0,
  },
  {
    id: "party",
    load: () => require("../../../../assets/cats/dances/party.json"),
    lift: 0.08,
  },
  {
    id: "confetti",
    load: () => require("../../../../assets/cats/dances/confetti.json"),
    lift: 0.08,
  },
  {
    id: "giggle",
    load: () => require("../../../../assets/cats/dances/giggle.json"),
    lift: 0.25,
    scale: 1.5,
  },
  {
    id: "rainbow",
    load: () => require("../../../../assets/cats/dances/rainbow.json"),
    lift: 0.05,
  },
  {
    id: "box",
    load: () => require("../../../../assets/cats/dances/box.json"),
    lift: 0,
  },
  {
    id: "pounce",
    load: () => require("../../../../assets/cats/dances/pounce.json"),
    lift: 0.02,
  },
  {
    id: "poses",
    load: () => require("../../../../assets/cats/dances/poses.json"),
    lift: 0.14,
  },
  {
    id: "snack",
    load: () => require("../../../../assets/cats/dances/snack.json"),
    lift: 0,
  },
  {
    id: "moon",
    load: () => require("../../../../assets/cats/dances/moon.json"),
    lift: 0,
  },
  {
    id: "hello",
    load: () => require("../../../../assets/cats/dances/hello.json"),
    box: [0.05, 0.194, 0.9, 0.806],
  },
  {
    id: "blink",
    load: () => require("../../../../assets/cats/dances/blink.json"),
    box: [0.175, 0.094, 0.694, 0.806],
  },
  {
    id: "tabby",
    load: () => require("../../../../assets/cats/dances/tabby.json"),
    box: [0.181, 0.175, 0.688, 0.581],
    flip: true,
  },
  {
    id: "walker",
    load: () => require("../../../../assets/cats/dances/walker.json"),
    box: [0.138, 0.169, 0.769, 0.713],
  },
  {
    id: "lucky",
    load: () => require("../../../../assets/cats/dances/lucky.json"),
    box: [0.156, 0.069, 0.725, 0.838],
  },
  {
    id: "roll",
    load: () => require("../../../../assets/cats/dances/roll.json"),
    box: [0.019, 0.037, 0.969, 0.956],
  },
  {
    id: "capy-laugh",
    load: () => require("../../../../assets/cats/dances/capy-laugh.json"),
    box: [0.075, 0.063, 0.831, 0.869],
    rest: "capybara",
  },
  {
    id: "capy-love",
    load: () => require("../../../../assets/cats/dances/capy-love.json"),
    box: [0.056, 0.037, 0.887, 0.912],
    rest: "capybara",
  },
  {
    id: "capy-soak",
    load: () => require("../../../../assets/cats/dances/capy-soak.json"),
    box: [0.019, 0.031, 0.963, 0.869],
    rest: "capybara",
  },
  {
    id: "capy-cry",
    load: () => require("../../../../assets/cats/dances/capy-cry.json"),
    box: [0.031, 0.081, 0.919, 0.875],
    rest: "capybara",
  },
  {
    id: "corgi",
    load: () => require("../../../../assets/cats/dances/corgi.json"),
    box: [0.256, 0.263, 0.487, 0.425],
    rest: "still",
    flip: true,
  },
  {
    id: "puppy",
    load: () => require("../../../../assets/cats/dances/puppy.json"),
    box: [0.081, 0.15, 0.819, 0.75],
    rest: "still",
  },
  {
    id: "fox",
    load: () => require("../../../../assets/cats/dances/fox.json"),
    box: [0.044, 0.119, 0.819, 0.756],
    rest: "still",
  },
  {
    id: "shiba",
    load: () => require("../../../../assets/cats/dances/shiba.json"),
    box: [0.056, 0.031, 0.8, 0.912],
    rest: "still",
  },
  {
    id: "bunny",
    load: () => require("../../../../assets/cats/dances/bunny.json"),
    box: [0.281, 0.031, 0.475, 0.912],
    rest: "still",
  },
  {
    id: "goose",
    load: () => require("../../../../assets/cats/dances/goose.json"),
    box: [0.069, 0, 0.863, 1],
    rest: "still",
  },
  {
    id: "sloth",
    load: () => require("../../../../assets/cats/dances/sloth.json"),
    box: [0.188, 0.081, 0.619, 0.756],
    rest: "still",
  },
  {
    id: "penguin",
    load: () => require("../../../../assets/cats/dances/penguin.json"),
    box: [0.181, 0.144, 0.644, 0.656],
    rest: "still",
  },
  {
    id: "panda",
    load: () => require("../../../../assets/cats/dances/panda.json"),
    box: [0.319, 0.263, 0.35, 0.45],
    rest: "still",
  },
  {
    id: "boombox",
    load: () => require("../../../../assets/cats/dances/boombox.json"),
    box: [0.131, 0.306, 0.8, 0.419],
    rest: "still",
  },
  {
    id: "ufo",
    load: () => require("../../../../assets/cats/dances/ufo.json"),
    box: [0.006, 0.212, 0.988, 0.581],
    rest: "still",
  },
  {
    id: "rocket",
    load: () => require("../../../../assets/cats/dances/rocket.json"),
    box: [0.244, 0.338, 0.569, 0.35],
    rest: "still",
  },
  {
    id: "ghost",
    load: () => require("../../../../assets/cats/dances/ghost.json"),
    box: [0.188, 0.194, 0.631, 0.594],
    rest: "still",
  },
  {
    id: "robot",
    load: () => require("../../../../assets/cats/dances/robot.json"),
    box: [0.231, 0.125, 0.537, 0.644],
    rest: "still",
  },
  {
    id: "avocado",
    load: () => require("../../../../assets/cats/dances/avocado.json"),
    box: [0.163, 0.181, 0.644, 0.688],
    rest: "still",
  },
  {
    id: "skateboard",
    load: () => require("../../../../assets/cats/dances/skateboard.json"),
    box: [0.131, 0.3, 0.738, 0.406],
    rest: "still",
  },
  { id: "kitten" },
];

/** Any dance but the one showing, so a new song always brings new steps. */
export function nextDance(current: number, random = Math.random): number {
  const pick = Math.floor(random() * (DANCES.length - 1));
  return pick >= current ? pick + 1 : pick;
}

// Which ones suit a song's mood. Sad and chill songs only get the calm ones, so nobody laughs through a heartbreak.
const CALM = ["moon", "night", "mochi", "poses", "box"];
const FOR_VIBE: Record<Vibe, string[]> = {
  sad: ["moon", "night", "capy-cry"],
  vibe: [...CALM, "blink", "capy-soak", "shiba", "sloth", "ghost", "ufo"],
  love: ["mochi", "poses", "rainbow", "capy-love", "bunny", "lucky", "panda"],
  hype: [
    "party",
    "confetti",
    "pounce",
    "rainbow",
    "giggle",
    "snack",
    "hello",
    "roll",
    "kitten",
    "capy-laugh",
    "puppy",
    "boombox",
    "rocket",
    "robot",
    "avocado",
    "skateboard",
  ],
  // Most songs: nothing says how they feel, so these are the easy-going ones.
  groove: [
    ...CALM,
    "blink",
    "tabby",
    "walker",
    "lucky",
    "capy-soak",
    "corgi",
    "fox",
    "shiba",
    "bunny",
    "goose",
    "penguin",
    "panda",
    "ghost",
    "ufo",
    "robot",
    "boombox",
  ],
};
export const QUIET_DANCES = ["moon", "night", "mochi", "poses"];

/** A dance that fits the mood and isn't the one showing; any other dance when the mood has no second choice. */
export function danceFor(
  vibe: Vibe,
  current: number,
  quiet = false,
  random = Math.random,
): number {
  const ids =
    quiet && vibe !== "hype" && vibe !== "sad" ? QUIET_DANCES : FOR_VIBE[vibe];
  const fits = DANCES.map((d, i) => (ids.includes(d.id) ? i : -1)).filter(
    (i) => i >= 0 && i !== current,
  );
  if (!fits.length) return DANCES.findIndex((dance) => ids.includes(dance.id));
  return fits[Math.floor(random() * fits.length)];
}

/** Where to put a picture so its drawing fills a square of `size` and stands on the bottom edge. */
export function placed(dance: Dance, size: number) {
  if (!dance.box) {
    const picture = size * (dance.scale ?? 1);
    return {
      picture,
      left: (size - picture) / 2,
      top: size - picture + size * (dance.lift ?? 0),
    };
  }
  const [x, y, w, h] = dance.box;
  const picture = size * Math.min(BOX_H / h, BOX_W / w);
  const middle = dance.flip ? 1 - x - w / 2 : x + w / 2;
  return {
    picture,
    left: size / 2 - middle * picture,
    top: size - (y + h) * picture,
  };
}

/** Both cat locations share a choice, but new metadata can change the song's mood. */
export function createDancePicker(random = Math.random) {
  const picks = new Map<string, number>();
  let last = -1;
  return (track: string | undefined, vibe: Vibe, quiet = false): number => {
    const key = `${track ?? "idle"}:${vibe}:${quiet ? "quiet" : "day"}`;
    let index = picks.get(key);
    if (index === undefined) {
      index = danceFor(vibe, last, quiet, random);
      if (picks.size >= 200) picks.clear();
      picks.set(key, index);
    }
    last = index;
    return index;
  };
}
