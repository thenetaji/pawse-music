import { usePlayerStore } from "@pawse/player";
import { Fragment, useEffect, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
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

import { onLike } from "../../data/library";
import { getSetting, useSetting } from "../../lib/settings";
import type { FUR } from "./cat";

// The cat lives behind the Dynamic Island: its paws grip the rim, its face drops out under it, it looks
// around with a grin, a note floats off, and it ducks back in. iPhone draws the island over every app, so
// nothing can show inside it; on phones without one Pawse draws its own black pill to peek from.

const usePeek = create<{ run: number }>(() => ({ run: 0 }));
let lastAt = 0;
// Song changes are a reason to peek now and then, not every time; a like always is.
const SONG_GAP_MS = 4 * 60_000;
const LIKE_GAP_MS = 8_000;

/** Makes the cat peek out of the island, unless it did a moment ago or it's turned off. */
export function peekCat(reason: "song" | "like" = "like"): void {
  if (Platform.OS === "web" || !getSetting("catPeek", false)) return;
  if (getSetting("reduceMotion", false)) return;
  if (AppState.currentState !== "active") return;
  const now = Date.now();
  if (now - lastAt < (reason === "song" ? SONG_GAP_MS : LIKE_GAP_MS)) return;
  lastAt = now;
  usePeek.setState((s) => ({ run: s.run + 1 }));
}

/** Peeks on a like, and now and then as a new song starts. */
export function startIslandPeeks(): () => void {
  const offLike = onLike((_t, on) => on && peekCat("like"));
  const offSong = usePlayerStore.subscribe((s, prev) => {
    const id = s.tracks[s.index]?.id;
    if (id && id !== prev.tracks[prev.index]?.id && s.status === "playing")
      peekCat("song");
  });
  return () => {
    offLike();
    offSong();
  };
}

// iOS shows the island above everything, sheets and full-screen pages included; so does this.
const Overlay = Platform.OS === "ios" ? FullWindowOverlay : Fragment;

const RUN_MS = 3600;
const HOLD_MS = 2300;

export function IslandPeek() {
  const run = usePeek((s) => s.run);
  const [showing, setShowing] = useState(0);
  useEffect(() => {
    if (!run) return;
    setShowing(run);
    const t = setTimeout(() => setShowing(0), RUN_MS);
    return () => clearTimeout(t);
  }, [run]);
  if (!showing) return null;
  return (
    <Overlay>
      <Peek key={showing} />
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
const SHADE: Fur = {
  fur: ["#8C6CD6", "#5B3FA6", "#2A1858"],
  stripe: "#1C0F3D",
  muzzle: ["#A58BE6", "#6F55B8"],
};
const GLOW_W = 300;
const GLOW_H = 170;
const PAW_W = 24;
const PAW_H = 17;
// Paws sit just outside the face, like hands on a ledge.
const PAW_SPREAD = HEAD_W / 2 + PAW_W / 2 - 1;

function Peek() {
  const insets = useSafeAreaInsets();
  const fur = SHADE;
  // A Dynamic Island iPhone has a tall top inset; anything else gets a pill drawn for it.
  const island = Platform.OS === "ios" && insets.top >= 51;
  const edge = island
    ? insets.top - ISLAND_GAP
    : Math.max(PILL_H + 6, insets.top - 4);

  const paws = useSharedValue(0);
  const head = useSharedValue(0);
  const look = useSharedValue(0);
  const blink = useSharedValue(1);
  const note = useSharedValue(0);
  const pill = useSharedValue(0);
  useEffect(() => {
    const out = Easing.out(Easing.back(1.6));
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
  }, [paws, head, look, blink, note, pill]);

  const headStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          head.value,
          [0, 1],
          [-HEAD_H - 4, TUCK - FACE_TOP],
        ),
      },
      // A little stretch as it drops, like it's pulling itself down.
      { scaleY: interpolate(head.value, [0, 0.6, 1], [1.08, 1.02, 1]) },
    ],
  }));
  const pawStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(paws.value, [0, 1], [-PAW_H - 2, 0]) },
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
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* Purple light spilling out of the island while the cat is out. */}
      <Animated.View
        style={[
          styles.glow,
          { top: edge - GLOW_H / 2 + 8, marginLeft: -GLOW_W / 2 },
          pillStyle,
        ]}
      >
        <Svg width={GLOW_W} height={GLOW_H}>
          <Defs>
            <RadialGradient id="peekGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#B26BFF" stopOpacity={0.55} />
              <Stop offset="0.45" stopColor="#7A3DDB" stopOpacity={0.25} />
              <Stop offset="1" stopColor="#3A1680" stopOpacity={0} />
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
      <View
        style={[styles.stage, { top: edge - TUCK, marginLeft: -width / 2 }]}
      >
        <View style={[styles.clip, { width }]}>
          <Animated.View
            style={[styles.head, { left: (width - HEAD_W) / 2 }, headStyle]}
          >
            <Face fur={fur} look={look} blink={blink} dark />
          </Animated.View>
          <Animated.View
            style={[
              styles.paw,
              { left: width / 2 - PAW_SPREAD - PAW_W / 2 },
              pawStyle,
            ]}
          >
            <Paw fur={fur} />
          </Animated.View>
          <Animated.View
            style={[
              styles.paw,
              { left: width / 2 + PAW_SPREAD - PAW_W / 2 },
              pawStyle,
            ]}
          >
            <Paw fur={fur} flip />
          </Animated.View>
        </View>
      </View>
      {island ? null : (
        <Animated.View
          style={[
            styles.pill,
            { top: edge - PILL_H, marginLeft: -PILL_W / 2 },
            pillStyle,
          ]}
        />
      )}
      <Animated.View
        style={[
          styles.note,
          { top: edge - 22, marginLeft: width / 2 - 14 },
          noteStyle,
        ]}
      >
        <Text style={styles.noteText}>♪</Text>
      </Animated.View>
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
      </Svg>
      <Eye x={27} look={look} blink={blink} lid={mid} tilt={18} dark={dark} />
      <Eye x={53} look={look} blink={blink} lid={mid} tilt={-18} dark={dark} />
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
}: {
  x: number;
  look: SharedValue<number>;
  blink: SharedValue<number>;
  lid: string;
  tilt: number;
  dark: boolean;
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
      <Animated.View style={[styles.pupil, pupil]}>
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

function Paw({ fur, flip }: { fur: Fur; flip?: boolean }) {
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
  noteText: {
    color: "#FF4FA3",
    fontSize: 22,
    fontWeight: "800",
    textShadowColor: "rgba(255,40,140,0.8)",
    textShadowRadius: 8,
  },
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
