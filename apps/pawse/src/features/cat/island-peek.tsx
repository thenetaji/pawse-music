import { player, usePlayerStore } from "@pawse/player";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  AppState,
  type GestureResponderEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import Svg, {
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";
import { create } from "zustand";

import { PawseIsland } from "../../../modules/pawse-island-android";
import { onLike } from "../../data/library";
import { haptic } from "../../lib/haptics";
import { push } from "../../lib/nav";
import { getSetting, useSetting } from "../../lib/settings";
import { readable, useNowPalette } from "../now-playing/now-palette";
import { useWatch } from "../watch/store";
import { beatFeed, useBeatFeed } from "./beat-feed";
import type { CatColor, FUR } from "./cat";
import { RivePet } from "./rive-pet";
import { afterPetSettles } from "./pet-settle";
import { useCurrentSongEmotion } from "./song-emotion";

// The pet lives behind the Dynamic Island while a track is selected: its paws grip the rim and it looks around.
// iPhone draws the island over every app, so nothing can show
// inside it; on phones without one Pawse draws its own black pill to peek from.

const usePeek = create<{
  run: number;
  reason: "song" | "like";
  /** Swiped up out of the way; "video" ones come back on their own when the video closes. */
  tucked: false | "video" | "always";
  /** False until the app has opened and settled, so the pet never draws over a black, loading screen. */
  ready: boolean;
}>(() => ({
  run: 0,
  reason: "song",
  tucked: false,
  ready: false,
}));

function tuck(): void {
  usePeek.setState({ tucked: useWatch.getState().id ? "video" : "always" });
}
let lastAt = 0;
// Song changes are a reason to peek now and then, not every time; a like always is.
const SONG_GAP_MS = 4 * 60_000;
const LIKE_GAP_MS = 8_000;

/** Makes the cat peek out of the island, unless it did a moment ago or it's turned off. */
export function peekCat(reason: "song" | "like" = "like"): void {
  if (Platform.OS === "web" || !getSetting("catPeek", false)) return;
  if (AppState.currentState !== "active" || usePeek.getState().tucked) return;
  const now = Date.now();
  if (now - lastAt < (reason === "song" ? SONG_GAP_MS : LIKE_GAP_MS)) return;
  lastAt = now;
  usePeek.setState((s) => ({ run: s.run + 1, reason }));
}

/** Peeks on a like, and now and then as a new song starts. Called once the first screen has settled. */
export function startIslandPeeks(): () => void {
  let cancelSettle = () => {};
  const settle = () => {
    cancelSettle();
    if (usePeek.getState().ready || AppState.currentState !== "active") return;
    cancelSettle = afterPetSettles(() => usePeek.setState({ ready: true }));
  };
  settle();
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "active") settle();
    else cancelSettle();
  });
  const offLike = onLike((_t, on) => on && peekCat("like"));
  const offSong = usePlayerStore.subscribe((s, prev) => {
    const id = s.tracks[s.index]?.id;
    if (id && id !== prev.tracks[prev.index]?.id) peekCat("song");
  });
  const offWatch = useWatch.subscribe((s, prev) => {
    if (prev.id && !s.id && usePeek.getState().tucked === "video")
      usePeek.setState({ tucked: false });
  });
  return () => {
    cancelSettle();
    appState.remove();
    offLike();
    offSong();
    offWatch();
  };
}

// iOS shows the island above everything, sheets and full-screen pages included; so does this.
const Overlay = Platform.OS === "ios" ? FullWindowOverlay : Fragment;

const RUN_MS = 3600;
const HOLD_MS = 2300;
// A second tap this soon after the first is a double tap.
const DOUBLE_TAP_MS = 320;
const HOLD_PRESS_MS = 450;
// A swipe up this far (or a quick flick) tucks the pet away; it rises this far as it goes.
const TUCK_SWIPE = 24;
const TUCK_LIFT = 70;

// The island cat drawn in Rive (source in rive/island-cat). Its artboard is 220 x 120 with the
// island's lower edge at y = 40.
const RIVE_CAT = require("../../../assets/rive/island-cat.riv");
const RIVE_W = 220;
const RIVE_H = 120;
const RIVE_EDGE = 40;

const hex = (c: string) =>
  `#${colorParts(c)
    .map((n) => Math.round(n).toString(16).padStart(2, "0"))
    .join("")}`;

const blinkLoop = () =>
  withRepeat(
    withSequence(
      withTiming(0.08, { duration: 70 }),
      withTiming(1, { duration: 110 }),
      withDelay(2400, withTiming(1, { duration: 1 })),
    ),
    -1,
  );

export function IslandPeek() {
  const run = usePeek((s) => s.run);
  const reason = usePeek((s) => s.reason);
  const tucked = usePeek((s) => s.tucked);
  const ready = usePeek((s) => s.ready);
  const hasTrack = usePlayerStore((s) => Boolean(s.tracks[s.index]?.id));
  const playing = usePlayerStore((s) => s.status === "playing");
  const enabled = useSetting("catPeek", false);
  // Reduce motion stills the pet (no nodding to the beat) but never hides it: it was turned on here.
  const reduceMotion = useSetting("reduceMotion", false);
  const pet = useSetting<PeekPet>("catPeekPet", "artwork");
  const artworkAccent = useNowPalette((s) => s.palette.accent);
  const artworkDark = useNowPalette((s) => s.palette.dark);
  const landscapeVideo = useWatch((s) =>
    Boolean(s.id && s.mode === "full" && s.fullscreen),
  );
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  // The run whose peek has finished; a newer run shows until its own time is up.
  const [doneRun, setDoneRun] = useState(0);
  // Keep the pet anchored to its track so pause/resume and skip transitions
  // never make it duck in and out.
  const perched = enabled && hasTrack && !landscapeVideo;
  useBeatFeed(ready && foreground && perched && playing && !reduceMotion);

  useEffect(() => {
    let cancelResume = () => {};
    const sub = AppState.addEventListener("change", (state) => {
      cancelResume();
      if (state === "active")
        cancelResume = afterPetSettles(() => setForeground(true), 120);
      else setForeground(false);
    });
    return () => {
      cancelResume();
      sub.remove();
    };
  }, []);

  const canPeek = enabled && foreground && !landscapeVideo;
  const showing = canPeek && run !== doneRun ? run : 0;
  useEffect(() => {
    if (!run || !canPeek) return;
    const t = setTimeout(() => setDoneRun(run), RUN_MS);
    return () => clearTimeout(t);
  }, [run, canPeek]);
  if (
    !ready ||
    landscapeVideo ||
    (!perched && (!showing || !enabled || !foreground))
  )
    return null;
  if (tucked)
    return perched ? (
      <Overlay>
        <Nub fur={peekFur(pet, artworkAccent)} />
      </Overlay>
    ) : null;
  return (
    <Overlay>
      <Peek
        key={perched ? "listening" : showing}
        perched={perched}
        pet={pet}
        artworkAccent={artworkAccent}
        artworkDark={artworkDark}
        reason={reason}
        run={run}
        playing={playing}
        active={foreground && !reduceMotion}
        visible={foreground}
      />
    </Overlay>
  );
}

// Where the island's lower edge is: iPhones with one put it 11 points below the top of the safe area's padding.
const ISLAND_W = 126;
const ISLAND_GAP = 11;
const PILL_W = 112;
const PILL_H = 32;
// The cat's face and paws slide out from this far inside the island's edge, so they seem to come out of it.
const TUCK = 6;
const HEAD_W = 80;
const HEAD_H = 66;
// The part of the face that shows below the edge starts just above the eyes; ears stay behind the island.
const FACE_TOP = 26;
type Fur = (typeof FUR)[keyof typeof FUR];
// Its own colours, not the Now Playing cat's: a dusky violet creature of the dark, like Georgie.
const VIOLET: Fur = {
  fur: ["#8C6CD6", "#5B3FA6", "#2A1858"],
  stripe: "#1C0F3D",
  muzzle: ["#A58BE6", "#6F55B8"],
};
type PeekPet = CatColor | "violet" | "artwork" | "mouse";
export const PEEK_PETS: [PeekPet, string][] = [
  ["artwork", "Cat · match artwork"],
  ["violet", "Violet cat"],
  ["orange", "Mochi · orange"],
  ["black", "Midnight cat"],
  ["white", "Snow cat"],
  ["grey", "Silver cat"],
  ["mouse", "Little mouse"],
];
const PEEK_FURS: Record<Exclude<PeekPet, "artwork">, Fur> = {
  violet: VIOLET,
  orange: {
    fur: ["#FFC27A", "#F49A3C", "#D9772A"],
    stripe: "#C9661E",
    muzzle: ["#FFF6EA", "#FBE3C8"],
  },
  black: {
    fur: ["#5A5A66", "#2E2E36", "#1C1C22"],
    stripe: "#141418",
    muzzle: ["#6E6E7A", "#4A4A54"],
  },
  white: {
    fur: ["#FFFFFF", "#F1EEE9", "#D9D4CC"],
    stripe: "#CFC8BD",
    muzzle: ["#FFFFFF", "#F4EFE8"],
  },
  grey: {
    fur: ["#C9CDD6", "#9AA0AD", "#7B8190"],
    stripe: "#6A7080",
    muzzle: ["#F2F3F6", "#DADDE4"],
  },
  mouse: {
    fur: ["#FFF2E8", "#D7C8C0", "#A9948C"],
    stripe: "#8E7772",
    muzzle: ["#FFF8F4", "#F4DED7"],
  },
};

function colorParts(color: string): [number, number, number] {
  const parts = color.match(/\d+(?:\.\d+)?/g);
  if (parts?.length && parts.length >= 3)
    return parts.slice(0, 3).map(Number) as [number, number, number];
  if (color.startsWith("#") && color.length === 7) {
    const value = Number.parseInt(color.slice(1), 16);
    return [value >> 16, (value >> 8) & 255, value & 255];
  }
  return [139, 124, 255];
}

function rgb([r, g, b]: [number, number, number]): string {
  return `rgb(${r},${g},${b})`;
}

function blend(
  from: [number, number, number],
  to: [number, number, number],
  amount: number,
): string {
  return rgb(
    from.map((value, i) =>
      Math.round(value * (1 - amount) + to[i] * amount),
    ) as [number, number, number],
  );
}

function shade(color: [number, number, number], amount: number): string {
  return rgb(
    color.map((value) => Math.round(value * amount)) as [
      number,
      number,
      number,
    ],
  );
}

function artworkFur(accent: string): Fur {
  const base = colorParts(readable(accent));
  const white: [number, number, number] = [255, 255, 255];
  return {
    fur: [blend(base, white, 0.62), rgb(base), shade(base, 0.52)],
    stripe: shade(base, 0.38),
    muzzle: [blend(base, white, 0.86), blend(base, white, 0.72)],
  };
}

function peekFur(pet: PeekPet, artworkAccent: string): Fur {
  return pet === "artwork" ? artworkFur(artworkAccent) : PEEK_FURS[pet];
}

/** The chosen pet for the Live Activity, which draws its own while Pawse is in the background; null when pets are off. */
export function islandPet(
  artworkAccent: string,
): { pet: "cat" | "mouse"; fur: string } | null {
  if (!getSetting("catPeek", false)) return null;
  const pet = getSetting<PeekPet>("catPeekPet", "artwork");
  return {
    pet: pet === "mouse" ? "mouse" : "cat",
    fur: peekFur(pet, artworkAccent).fur[1],
  };
}
const GLOW_W = 300;
const GLOW_H = 170;
const PAW_W = 24;
const PAW_H = 17;
// Paws sit just outside the face, like hands on a ledge.
const PAW_SPREAD = HEAD_W / 2 + PAW_W / 2 - 1;

// Where the pet hangs from: the island's lower edge, or the top of the screen under Android's camera.
function useIslandEdge() {
  const insets = useSafeAreaInsets();
  const island = Platform.OS === "ios" && insets.top >= 51;
  const android = Platform.OS === "android";
  const edge = island
    ? insets.top - ISLAND_GAP
    : android
      ? 0
      : Math.max(PILL_H + 6, insets.top - 4);
  const { width: screenW } = useWindowDimensions();
  const [camera] = useState(() => (android ? PawseIsland.cutout() : null));
  const shiftX = camera ? camera.x + camera.width / 2 - screenW / 2 : 0;
  return { island, android, edge, shiftX };
}

/** What's left of a tucked-away pet: a short glowing bar under the island. A tap brings the pet back. */
function Nub({ fur }: { fur: Fur }) {
  const { edge, shiftX } = useIslandEdge();
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.above,
        shiftX ? { transform: [{ translateX: shiftX }] } : null,
      ]}
      pointerEvents="box-none"
    >
      <Pressable
        onPress={() => {
          haptic.light();
          usePeek.setState({ tucked: false });
        }}
        accessibilityRole="button"
        accessibilityLabel="Bring the island pet back"
        style={[styles.nubTap, { top: edge }]}
      >
        <View
          style={[
            styles.nub,
            { backgroundColor: fur.fur[1], shadowColor: fur.fur[0] },
          ]}
        />
      </Pressable>
    </View>
  );
}

function Peek({
  perched,
  pet,
  artworkAccent,
  artworkDark,
  reason,
  run,
  playing,
  active,
  visible,
}: {
  perched: boolean;
  pet: PeekPet;
  artworkAccent: string;
  artworkDark: boolean;
  reason: "song" | "like";
  run: number;
  playing: boolean;
  active: boolean;
  visible: boolean;
}) {
  const fur = peekFur(pet, artworkAccent);
  const dark =
    pet === "artwork" ? artworkDark : pet === "violet" || pet === "black";
  const faceTop = pet === "mouse" ? 13 : FACE_TOP;
  const glowColor = pet === "mouse" ? "#F48BA8" : fur.fur[0];
  // A Dynamic Island iPhone has a tall top inset; older iPhones get a pill drawn for it. Android has
  // no island, so the pet climbs down from the top of the screen, centred on the camera hole.
  const { island, android, edge, shiftX } = useIslandEdge();

  const emotion = useCurrentSongEmotion();
  const energetic = emotion === "hype";
  const reveal = useSharedValue(0);
  const arrived = useRef(false);
  const paws = useSharedValue(0);
  const head = useSharedValue(0);
  const look = useSharedValue(0);
  const blink = useSharedValue(1);
  // Half-shut, sleepy eyes while the music is paused; they open again when it plays.
  const sleep = useSharedValue(1);
  useEffect(() => {
    sleep.set(withTiming(perched && !playing ? 0.35 : 1, { duration: 450 }));
  }, [sleep, perched, playing]);
  const eyes = useDerivedValue(() => blink.value * sleep.value);
  const note = useSharedValue(0);
  const pill = useSharedValue(0);
  const bob = useSharedValue(0);
  const beatMotion = useSharedValue(0);
  const petted = useSharedValue(0);
  // The run a tap last petted on, so the heart shows for taps and the usual note for songs.
  const [tappedRun, setTappedRun] = useState(-1);
  const [lastTap, setLastTap] = useState(0);
  const tapped = tappedRun === run;
  const [pets, setPets] = useState(0);
  // The Rive cat for cats on phones; the mouse, the web and a file that fails keep the drawn one.
  const [riveFailed, setRiveFailed] = useState(false);
  const rive = Platform.OS !== "web" && pet !== "mouse" && !riveFailed;
  // The drawn cat stays until the Rive one has loaded, so a slow or silent load never leaves no cat.
  const [riveReady, setRiveReady] = useState(false);
  const riveShown = rive && riveReady;
  const wasRiveShown = useRef(false);
  useEffect(() => {
    if (riveShown && !wasRiveShown.current) {
      reveal.set(0);
      reveal.set(withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) }));
    }
    wasRiveShown.current = riveShown;
  }, [riveShown, reveal]);
  useEffect(() => {
    reveal.set(withTiming(visible ? 1 : 0, { duration: visible ? 220 : 0 }));
  }, [visible, reveal]);
  const revealStyle = useAnimatedStyle(() => ({
    opacity: reveal.get(),
    transform: [{ translateY: (1 - reveal.get()) * -3 }],
  }));
  // A passing peek ducks back in after a moment; a perched pet stays out.
  const [ducked, setDucked] = useState(false);
  useEffect(() => {
    if (perched) return;
    const t = setTimeout(() => setDucked(true), HOLD_MS + 300);
    return () => clearTimeout(t);
  }, [perched]);

  // Tap: it squishes under your finger and squints happily, with a heart. Double tap: play or pause.
  // Hold: open Now Playing.
  const onTap = () => {
    const now = Date.now();
    const double = now - lastTap < DOUBLE_TAP_MS;
    setLastTap(double ? 0 : now);
    setTappedRun(run);
    setPets((n) => n + 1);
    if (double) {
      haptic.medium();
      player.toggle();
    } else {
      haptic.light();
    }
    petted.set(
      withSequence(
        withTiming(1, { duration: 90 }),
        withSpring(0, { damping: 7, stiffness: 260 }),
      ),
    );
    blink.set(
      withSequence(
        withTiming(0.08, { duration: 60 }),
        withDelay(450, withTiming(1, { duration: 140 })),
        withDelay(1600, perched ? blinkLoop() : withTiming(1, { duration: 1 })),
      ),
    );
    note.set(
      withSequence(
        withTiming(0, { duration: 1 }),
        withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 1 }),
      ),
    );
  };
  const onHold = () => {
    haptic.medium();
    push("/now-playing");
  };

  // Swipe up: the pet follows the finger and tucks away behind the island. A swipe down near the top
  // belongs to the system and the screens below, so the nub it leaves brings it back with a tap.
  const lift = useSharedValue(0);
  const touch = useRef<{
    x: number;
    y: number;
    at: number;
    moved: boolean;
    held: boolean;
    timer?: ReturnType<typeof setTimeout>;
  }>({ x: 0, y: 0, at: 0, moved: false, held: false });
  const onGrant = (e: GestureResponderEvent) => {
    const t = touch.current;
    clearTimeout(t.timer);
    Object.assign(t, {
      x: e.nativeEvent.pageX,
      y: e.nativeEvent.pageY,
      at: Date.now(),
      moved: false,
      held: false,
    });
    t.timer = setTimeout(() => {
      if (t.moved) return;
      t.held = true;
      onHold();
    }, HOLD_PRESS_MS);
  };
  const onMove = (e: GestureResponderEvent) => {
    const t = touch.current;
    const dx = e.nativeEvent.pageX - t.x;
    const dy = e.nativeEvent.pageY - t.y;
    if (!t.moved && Math.hypot(dx, dy) > 8) {
      t.moved = true;
      clearTimeout(t.timer);
    }
    if (t.moved && !t.held) lift.set(Math.min(0, dy));
  };
  const onRelease = (e: GestureResponderEvent) => {
    const t = touch.current;
    clearTimeout(t.timer);
    if (t.held) return;
    if (!t.moved) return onTap();
    const dy = e.nativeEvent.pageY - t.y;
    const flick = dy < -10 && dy / Math.max(1, Date.now() - t.at) < -0.4;
    if (dy < -TUCK_SWIPE || flick) {
      haptic.light();
      lift.set(
        withTiming(-TUCK_LIFT, { duration: 180 }, (done) => {
          if (done) runOnJS(tuck)();
        }),
      );
    } else {
      lift.set(withSpring(0, { damping: 14, stiffness: 220 }));
    }
  };
  const onCancel = () => {
    clearTimeout(touch.current.timer);
    lift.set(withSpring(0, { damping: 14, stiffness: 220 }));
  };
  useEffect(() => () => clearTimeout(touch.current.timer), []);
  const liftStyle = useAnimatedStyle(() => ({
    opacity: interpolate(lift.value, [-TUCK_LIFT, 0], [0, 1], "clamp"),
    transform: [{ translateY: lift.value }],
  }));
  useAnimatedReaction(
    () => beatFeed.onsetAt.get(),
    (onset, previous) => {
      if (
        !active || !energetic || !perched || !playing ||
        onset <= 0 || onset === previous
      ) return;
      beatMotion.set(
        withSequence(
          withSpring(1, { damping: 16, stiffness: 360 }),
          withTiming(0, { duration: 180, easing: Easing.out(Easing.quad) }),
        ),
      );
    },
    [active, energetic, perched, playing],
  );
  useEffect(() => {
    const values = [paws, head, look, blink, note, pill, bob, beatMotion, petted];
    if (!active) {
      values.forEach((value) => cancelAnimation(value));
      bob.set(0);
      beatMotion.set(0);
      petted.set(0);
      look.set(0);
      blink.set(1);
      if (perched) {
        paws.set(1);
        head.set(1);
        pill.set(1);
      }
      return;
    }
    const returning = arrived.current;
    arrived.current = true;
    const out = Easing.out(Easing.cubic);
    if (perched) {
      pill.set(withTiming(1, { duration: 160 }));
      paws.set(returning ? 1 : withDelay(100,
        withTiming(1, { duration: 280, easing: out }),
      ));
      head.set(returning ? 1 : withDelay(260,
        withSpring(1, { damping: 15, stiffness: 130, mass: 0.8 }),
      ));
      bob.set(
        withDelay(
          900,
          withRepeat(
            withSequence(
              withTiming(-1.5, {
                duration: 900,
                easing: Easing.inOut(Easing.sin),
              }),
              withTiming(0, {
                duration: 900,
                easing: Easing.inOut(Easing.sin),
              }),
            ),
            -1,
          ),
        ),
      );
      look.set(
        withDelay(
          800,
          withRepeat(
            withSequence(
              withTiming(-1, { duration: 260 }),
              withDelay(500, withTiming(-1, { duration: 1 })),
              withTiming(1, { duration: 420 }),
              withDelay(500, withTiming(1, { duration: 1 })),
              withTiming(0, { duration: 240 }),
            ),
            -1,
          ),
        ),
      );
      blink.set(withDelay(2150, blinkLoop()));
      note.set(0);
      return;
    }
    bob.set(0);
    pill.set(
      withSequence(
        withTiming(1, { duration: 160 }),
        withDelay(HOLD_MS + 500, withTiming(0, { duration: 220 })),
      ),
    );
    paws.set(
      withDelay(
        120,
        withSequence(
          withTiming(1, { duration: 240, easing: out }),
          withDelay(HOLD_MS + 120, withTiming(0, { duration: 200 })),
        ),
      ),
    );
    head.set(
      withDelay(
        300,
        withSequence(
          withSpring(1, { damping: 9, stiffness: 170, mass: 0.8 }),
          withDelay(HOLD_MS - 200, withTiming(0, { duration: 240 })),
        ),
      ),
    );
    look.set(
      withDelay(
        800,
        withSequence(
          withTiming(-1, { duration: 260 }),
          withDelay(260, withTiming(1, { duration: 420 })),
          withDelay(260, withTiming(0, { duration: 240 })),
        ),
      ),
    );
    blink.set(
      withDelay(
        2150,
        withSequence(
          withTiming(0.08, { duration: 70 }),
          withTiming(1, { duration: 110 }),
        ),
      ),
    );
    note.set(
      withDelay(
        1150,
        withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) }),
      ),
    );
  }, [paws, head, look, blink, note, pill, bob, beatMotion, petted, perched, run, active]);

  useEffect(() => {
    if (!active || !perched || !run) return;
    note.set(
      withSequence(
        withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }),
        withDelay(900, withTiming(0, { duration: 500 })),
      ),
    );
  }, [active, perched, reason, run, note]);

  const headStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          interpolate(head.value, [0, 1], [-HEAD_H - 4, TUCK - faceTop]) +
          bob.value -
          beatMotion.value * (1.5 + beatFeed.amp.get() * 3) +
          petted.value * 3,
      },
      { scaleX: 1 + petted.value * 0.06 },
      // A little stretch as it drops, like it's pulling itself down.
      {
        scaleY:
          interpolate(head.value, [0, 0.6, 1], [1.08, 1.02, 1]) +
          beatMotion.value * (0.02 + beatFeed.amp.get() * 0.025) -
          petted.value * 0.08,
      },
    ],
  }));
  const pawStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          interpolate(paws.value, [0, 1], [-PAW_H - 2, 0]) -
          beatMotion.value * (0.6 + beatFeed.amp.get() * 1.4),
      },
    ],
  }));
  const pillStyle = useAnimatedStyle(() => ({ opacity: pill.value }));
  const noteStyle = useAnimatedStyle(() => ({
    opacity: interpolate(note.value, [0, 0.12, 0.7, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: note.value * 34 + Math.sin(note.value * 9) * 4 },
      { translateY: -note.value * 46 },
      { rotate: `${Math.sin(note.value * 7) * 14}deg` },
      { scale: interpolate(note.value, [0, 0.15, 1], [0.4, 1.1, 0.9]) },
    ],
  }));

  const width = island ? ISLAND_W : PILL_W;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.above,
        { opacity: visible ? 1 : 0 },
        shiftX ? { transform: [{ translateX: shiftX }] } : null,
      ]}
      pointerEvents={visible ? "box-none" : "none"}
    >
      {/* A soft halo follows the selected pet or current artwork palette. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.glow,
          { top: edge - GLOW_H / 2 + 8, marginLeft: -GLOW_W / 2 },
          pillStyle,
        ]}
      >
        <Svg width={GLOW_W} height={GLOW_H}>
          <Defs>
            <RadialGradient id="peekGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={glowColor} stopOpacity={0.55} />
              <Stop offset="0.45" stopColor={glowColor} stopOpacity={0.25} />
              <Stop offset="1" stopColor={glowColor} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse
            cx={GLOW_W / 2}
            cy={GLOW_H / 2}
            rx={GLOW_W / 2}
            ry={GLOW_H / 2}
            fill="url(#peekGlow)"
          />
        </Svg>
      </Animated.View>
      {rive ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.rive,
            { top: edge - RIVE_EDGE, marginLeft: -RIVE_W / 2 },
            liftStyle,
            revealStyle,
          ]}
        >
          <RivePet
            source={RIVE_CAT}
            playing={playing && energetic}
            active={active}
            shown={perched || !ducked}
            love={reason === "like" ? run : 0}
            pet={pets}
            colors={{
              furLight: hex(fur.fur[0]),
              fur: hex(fur.fur[1]),
              furDark: hex(fur.fur[2]),
              stripe: hex(fur.stripe),
              muzzle: hex(fur.muzzle[1]),
              whisker: dark ? "#FFFFFF8C" : "#28140A59",
            }}
            style={StyleSheet.absoluteFill}
            onFail={() => setRiveFailed(true)}
            onReady={() => setRiveReady(true)}
          />
        </Animated.View>
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.stage,
          { top: edge - TUCK, marginLeft: -width / 2 },
          riveShown && styles.hidden,
          liftStyle,
          revealStyle,
        ]}
      >
        <View style={[styles.clip, { width }]}>
          <Animated.View
            style={[styles.head, { left: (width - HEAD_W) / 2 }, headStyle]}
          >
            {pet === "mouse" ? (
              <MouseFace fur={fur} look={look} blink={eyes} />
            ) : (
              <Face fur={fur} look={look} blink={eyes} dark={dark} />
            )}
          </Animated.View>
          <Animated.View
            style={[
              styles.paw,
              { left: width / 2 - PAW_SPREAD - PAW_W / 2 },
              pawStyle,
            ]}
          >
            <Paw fur={fur} mouse={pet === "mouse"} />
          </Animated.View>
          <Animated.View
            style={[
              styles.paw,
              { left: width / 2 + PAW_SPREAD - PAW_W / 2 },
              pawStyle,
            ]}
          >
            <Paw fur={fur} flip mouse={pet === "mouse"} />
          </Animated.View>
        </View>
      </Animated.View>
      {island || android ? null : (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            { top: edge - PILL_H, marginLeft: -PILL_W / 2 },
            pillStyle,
          ]}
        />
      )}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.note,
          { top: edge - 22, marginLeft: width / 2 - 14 },
          noteStyle,
          riveShown && styles.hidden,
        ]}
      >
        <Text style={[styles.noteText, pet === "mouse" && styles.mouseNote]}>
          {tapped
            ? "♥"
            : reason === "like"
              ? pet === "mouse"
                ? "🧀"
                : "♥"
              : "♪"}
        </Text>
      </Animated.View>
      {/* Only the face below the island's edge takes touches; the rest of the overlay lets them through. */}
      <View
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={onGrant}
        onResponderMove={onMove}
        onResponderRelease={onRelease}
        onResponderTerminate={onCancel}
        accessible
        accessibilityRole="button"
        accessibilityLabel={pet === "mouse" ? "Island mouse" : "Island cat"}
        accessibilityHint="Tap to pet, double tap to play or pause, hold to open Now Playing, swipe up to tuck it away"
        accessibilityActions={[{ name: "activate" }, { name: "longpress" }]}
        onAccessibilityAction={(e) =>
          e.nativeEvent.actionName === "longpress" ? onHold() : onTap()
        }
        style={[
          styles.tap,
          {
            top: edge - 4,
            height: HEAD_H - faceTop + 8,
            width: HEAD_W + PAW_W * 2,
            marginLeft: -(HEAD_W + PAW_W * 2) / 2,
          },
        ]}
      />
    </View>
  );
}

const EYE_W = 18;
const EYE_H = 16;

/** The cheeky face: half-lidded eyes that look about, a fanged grin, whiskers and blush. */
function Face({
  fur,
  look,
  blink,
  dark,
}: {
  fur: Fur;
  look: SharedValue<number>;
  blink: SharedValue<number>;
  dark: boolean;
}) {
  const [light, mid, deep] = fur.fur;
  const whisker = dark ? "rgba(255,255,255,0.55)" : "rgba(40,20,10,0.35)";
  return (
    <View style={{ width: HEAD_W, height: HEAD_H }}>
      <Svg width={HEAD_W} height={HEAD_H} viewBox={`0 0 ${HEAD_W} ${HEAD_H}`}>
        <Defs>
          <RadialGradient id="peekFur" cx="45%" cy="35%" r="70%">
            <Stop offset="0" stopColor={light} />
            <Stop offset="0.6" stopColor={mid} />
            <Stop offset="1" stopColor={deep} />
          </RadialGradient>
          <RadialGradient id="eyeGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#E6F59A" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#E6F59A" stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="peekShade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#05030A" stopOpacity={0.92} />
            <Stop offset="0.55" stopColor="#05030A" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#05030A" stopOpacity={0.1} />
          </LinearGradient>
        </Defs>
        <Path d="M9 32 L15 3 L35 19 Z" fill={mid} />
        <Path d="M71 32 L65 3 L45 19 Z" fill={mid} />
        <Path d="M15 25 L18 10 L29 19 Z" fill="#F59AB0" opacity={0.85} />
        <Path d="M65 25 L62 10 L51 19 Z" fill="#F59AB0" opacity={0.85} />
        <Ellipse cx={40} cy={38} rx={34} ry={27} fill="url(#peekFur)" />
        <G stroke={fur.stripe} strokeWidth={2.2} strokeLinecap="round">
          <Line x1={40} y1={13} x2={40} y2={20} />
          <Line x1={33} y1={14} x2={34.5} y2={19.5} />
          <Line x1={47} y1={14} x2={45.5} y2={19.5} />
        </G>
        <Ellipse
          cx={20}
          cy={47}
          rx={5.5}
          ry={3.2}
          fill="#FF7FA0"
          opacity={0.35}
        />
        <Ellipse
          cx={60}
          cy={47}
          rx={5.5}
          ry={3.2}
          fill="#FF7FA0"
          opacity={0.35}
        />
        <Ellipse cx={34} cy={47} rx={8} ry={5.5} fill={fur.muzzle[1]} />
        <Ellipse cx={46} cy={47} rx={8} ry={5.5} fill={fur.muzzle[1]} />
        {/* Coming out of the dark: shadow over the top of the face, fading out toward the grin. */}
        <Ellipse cx={40} cy={38} rx={34} ry={27} fill="url(#peekShade)" />
        {/* A wide grin with hot-pink lips and two fangs: up to something. */}
        <Path
          d="M23 48.5 Q40 67 57 48.5 Q40 55.5 23 48.5 Z"
          fill="#2A0716"
          stroke="#FF2E7E"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <Ellipse cx={40} cy={58.6} rx={5} ry={2.6} fill="#FF5C8A" />
        <Path d="M31.5 51.6 L33.6 57.2 L35.8 52.6 Z" fill="#fff" />
        <Path d="M48.5 51.6 L46.4 57.2 L44.2 52.6 Z" fill="#fff" />
        <Path d="M37 42.2 L43 42.2 L40 46 Z" fill="#FF7FA0" />
        <G stroke={whisker} strokeWidth={0.9} strokeLinecap="round">
          <Line x1={24} y1={46} x2={5} y2={42.5} />
          <Line x1={24} y1={49} x2={6} y2={51} />
          <Line x1={56} y1={46} x2={75} y2={42.5} />
          <Line x1={56} y1={49} x2={74} y2={51} />
        </G>
        {/* The eyes' glow, drawn here so it shows on Android, where views have no shadow. */}
        <Ellipse cx={27} cy={34} rx={15} ry={13} fill="url(#eyeGlow)" />
        <Ellipse cx={53} cy={34} rx={15} ry={13} fill="url(#eyeGlow)" />
      </Svg>
      <Eye x={27} look={look} blink={blink} lid={mid} tilt={18} dark={dark} />
      <Eye x={53} look={look} blink={blink} lid={mid} tilt={-18} dark={dark} />
    </View>
  );
}

/** A round-eared mouse with a soft muzzle and big round pupils, visibly different from the cat. */
function MouseFace({
  fur,
  look,
  blink,
}: {
  fur: Fur;
  look: SharedValue<number>;
  blink: SharedValue<number>;
}) {
  const [light, mid, deep] = fur.fur;
  return (
    <View style={{ width: HEAD_W, height: HEAD_H }}>
      <Svg width={HEAD_W} height={HEAD_H} viewBox={`0 0 ${HEAD_W} ${HEAD_H}`}>
        <Defs>
          <RadialGradient id="mouseFur" cx="45%" cy="35%" r="70%">
            <Stop offset="0" stopColor={light} />
            <Stop offset="0.62" stopColor={mid} />
            <Stop offset="1" stopColor={deep} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={17} cy={23} rx={14} ry={17} fill={mid} />
        <Ellipse cx={63} cy={23} rx={14} ry={17} fill={mid} />
        <Ellipse cx={17} cy={23} rx={8} ry={11} fill="#F59AB0" />
        <Ellipse cx={63} cy={23} rx={8} ry={11} fill="#F59AB0" />
        <Ellipse
          cx={40}
          cy={40}
          rx={33}
          ry={26}
          fill="url(#mouseFur)"
          stroke={deep}
          strokeWidth={0.8}
        />
        <Ellipse cx={22} cy={49} rx={5} ry={3} fill="#FF7FA0" opacity={0.32} />
        <Ellipse cx={58} cy={49} rx={5} ry={3} fill="#FF7FA0" opacity={0.32} />
        <Ellipse cx={33} cy={47} rx={9} ry={6.5} fill={fur.muzzle[1]} />
        <Ellipse cx={47} cy={47} rx={9} ry={6.5} fill={fur.muzzle[1]} />
        <Path
          d="M36 42 Q40 39 44 42 Q43 47 40 47 Q37 47 36 42 Z"
          fill="#E97791"
        />
        <Path
          d="M40 47 Q40 51 36.5 52 M40 47 Q40 51 43.5 52 M36.5 52 Q40 56 43.5 52"
          fill="none"
          stroke="#765B58"
          strokeWidth={1.2}
          strokeLinecap="round"
        />
        <Path d="M36 51 H39 V58 Q36 59 36 56 Z" fill="#fff" />
        <Path d="M41 51 H44 V56 Q44 59 41 58 Z" fill="#fff" />
        <G stroke="rgba(70,48,48,0.55)" strokeWidth={0.8} strokeLinecap="round">
          <Line x1={25} y1={47} x2={5} y2={43} />
          <Line x1={25} y1={50} x2={5} y2={52} />
          <Line x1={55} y1={47} x2={75} y2={43} />
          <Line x1={55} y1={50} x2={75} y2={52} />
        </G>
      </Svg>
      <Eye
        x={29}
        look={look}
        blink={blink}
        lid={mid}
        tilt={0}
        dark={false}
        round
      />
      <Eye
        x={51}
        look={look}
        blink={blink}
        lid={mid}
        tilt={0}
        dark={false}
        round
      />
    </View>
  );
}

function Eye({
  x,
  look,
  blink,
  lid,
  tilt,
  dark,
  round = false,
}: {
  x: number;
  look: SharedValue<number>;
  blink: SharedValue<number>;
  lid: string;
  tilt: number;
  dark: boolean;
  round?: boolean;
}) {
  const open = useAnimatedStyle(() => ({
    transform: [{ scaleY: blink.value }],
  }));
  const pupil = useAnimatedStyle(() => ({
    transform: [{ translateX: look.value * 3.2 }],
  }));
  return (
    <Animated.View
      style={[
        styles.eye,
        {
          left: x - EYE_W / 2,
          // Pale yellow-green, glowing out of the dark like a cat's at night.
          backgroundColor: "#E6F59A",
          shadowColor: "#E6F59A",
          shadowOpacity: 0.9,
          shadowRadius: 5,
          shadowOffset: { width: 0, height: 0 },
        },
        open,
      ]}
    >
      <Animated.View style={[styles.pupil, round && styles.roundPupil, pupil]}>
        <View style={styles.glint} />
      </Animated.View>
      {/* A slanted upper lid: the half-closed, up-to-something look. */}
      <View
        style={[
          styles.lid,
          { backgroundColor: lid, transform: [{ rotate: `${tilt}deg` }] },
        ]}
      />
    </Animated.View>
  );
}

function Paw({
  fur,
  flip,
  mouse,
}: {
  fur: Fur;
  flip?: boolean;
  mouse?: boolean;
}) {
  const [, mid, deep] = fur.fur;
  return (
    <Svg
      width={PAW_W}
      height={PAW_H}
      viewBox={`0 0 ${PAW_W} ${PAW_H}`}
      style={flip ? { transform: [{ scaleX: -1 }] } : undefined}
    >
      <Defs>
        <LinearGradient id="pawShade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#05030A" stopOpacity={0.85} />
          <Stop offset="1" stopColor="#05030A" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {/* Three toes curled over the edge, the back of the paw tucked behind it. */}
      <Path
        d="M1.5 0 H22.5 V9 Q22.5 16.5 18.6 16.5 Q16.4 16.5 15.6 13.8 Q14.6 16.8 12 16.8 Q9.4 16.8 8.4 13.8 Q7.6 16.5 5.4 16.5 Q1.5 16.5 1.5 9 Z"
        fill={mid}
      />
      <G stroke={deep} strokeWidth={1.2} strokeLinecap="round" opacity={0.8}>
        <Line x1={8.4} y1={11} x2={8.4} y2={14.2} />
        <Line x1={15.6} y1={11} x2={15.6} y2={14.2} />
      </G>
      {mouse ? (
        <Ellipse cx={12} cy={10} rx={3.5} ry={2.2} fill="#F59AB0" />
      ) : null}
      {/* Darker where the paw goes back into the dark, like the face. */}
      <Path d="M1.5 0 H22.5 V9 H1.5 Z" fill="url(#pawShade)" />
      <Path
        d="M4 6 Q12 3 20 6"
        stroke="#fff"
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
        opacity={0.25}
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  stage: { position: "absolute", left: "50%" },
  glow: { position: "absolute", left: "50%" },
  // Clips the face and paws at the line they slide out from, just inside the island's edge.
  clip: { height: HEAD_H + 10, overflow: "hidden" },
  head: { position: "absolute", top: 0 },
  paw: { position: "absolute", top: 0 },
  pill: {
    position: "absolute",
    left: "50%",
    width: PILL_W,
    height: PILL_H,
    borderRadius: PILL_H / 2,
    backgroundColor: "#000",
  },
  note: { position: "absolute", left: "50%" },
  tap: { position: "absolute", left: "50%" },
  nubTap: {
    position: "absolute",
    left: "50%",
    width: 72,
    height: 28,
    marginLeft: -36,
    alignItems: "center",
    paddingTop: 5,
  },
  nub: {
    width: 30,
    height: 5,
    borderRadius: 3,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  rive: { position: "absolute", left: "50%", width: RIVE_W, height: RIVE_H },
  hidden: { display: "none" },
  // Android draws raised views over flat ones whatever their order, so the pet is raised above the screens.
  above: { zIndex: 1000, elevation: 1000 },
  noteText: {
    color: "#FF4FA3",
    fontSize: 22,
    fontWeight: "800",
    textShadowColor: "rgba(255,40,140,0.8)",
    textShadowRadius: 8,
  },
  mouseNote: { fontSize: 20, textShadowColor: "transparent" },
  eye: {
    position: "absolute",
    top: 34 - EYE_H / 2,
    width: EYE_W,
    height: EYE_H,
    borderRadius: EYE_H / 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  pupil: {
    width: 4.2,
    height: 13,
    borderRadius: 2.1,
    backgroundColor: "#1A1420",
  },
  roundPupil: { width: 8, height: 8, borderRadius: 4 },
  glint: {
    position: "absolute",
    top: 1.5,
    right: 1,
    width: 2.8,
    height: 2.8,
    borderRadius: 1.4,
    backgroundColor: "#fff",
  },
  lid: {
    position: "absolute",
    top: -EYE_H * 0.62,
    left: -4,
    right: -4,
    height: EYE_H,
  },
});
