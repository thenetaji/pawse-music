import { type ReactNode, useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Ellipse, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { whenMarked } from "../../lib/startup-timing";

const SIZE = 220;
// Long enough to see the paw land. After that it leaves as soon as Home has something to show, and never waits
// longer than MAX_MS for it.
const MIN_MS = 850;
const MAX_MS = 2000;
const POP = { duration: 260, easing: Easing.bezier(0.2, 1.4, 0.4, 1) };

// The app icon's own shapes, in its 1024 box: the toes from left to right.
const TOES = [
  { cx: 338, cy: 462, rx: 66, ry: 86, turn: -24 },
  { cx: 446, cy: 338, rx: 68, ry: 92, turn: -8 },
  { cx: 578, cy: 338, rx: 68, ry: 92, turn: 8 },
  { cx: 686, cy: 462, rx: 66, ry: 86, turn: 24 },
];
const PAD =
  "M512 488 C606 488 694 572 724 660 C750 738 704 808 632 808 C582 808 560 780 512 780 C464 780 442 808 392 808 C320 808 274 738 300 660 C330 572 418 488 512 488 Z";
const BARS = [475, 549];

const px = (n: number) => (n / 1024) * SIZE;

/** Pops in from its own middle, `delay` after the launch. */
function Piece({
  cx,
  cy,
  delay,
  children,
}: {
  cx: number;
  cy: number;
  delay: number;
  children: ReactNode;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withTiming(1, POP)));
  }, [t, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, t.value * 2),
    transform: [{ scale: 0.4 + t.value * 0.6 }],
  }));
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { transformOrigin: [px(cx), px(cy), 0] },
        style,
      ]}
    >
      <Svg width={SIZE} height={SIZE} viewBox="0 0 1024 1024">
        {children}
      </Svg>
    </Animated.View>
  );
}

/** One of the two bars cut into the paw; they bounce once, like a song starting. */
function Bar({ x, delay }: { x: number; delay: number }) {
  const h: SharedValue<number> = useSharedValue(1);
  useEffect(() => {
    h.set(
      withDelay(
        delay,
        withSequence(
          withTiming(0.45, { duration: 130 }),
          withTiming(1.15, { duration: 150 }),
          withTiming(1, { duration: 120 }),
        ),
      ),
    );
  }, [h, delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: h.value }] }));
  return (
    <Animated.View
      style={[
        styles.bar,
        { left: px(x - 20), top: px(578), width: px(40), height: px(150) },
        style,
      ]}
    />
  );
}

/** Pawse's paw over the black start of the app, gone once Home is ready. */
export function LaunchScreen() {
  const [gone, setGone] = useState(Platform.OS === "web");
  const out = useSharedValue(0);
  useEffect(() => {
    if (gone) return;
    let ready = false;
    let shown = false;
    const leave = () =>
      out.set(
        withTiming(1, { duration: 240, easing: Easing.out(Easing.quad) }, () =>
          scheduleOnRN(setGone, true),
        ),
      );
    const off = whenMarked("home", () => {
      ready = true;
      if (shown) leave();
    });
    const min = setTimeout(() => {
      shown = true;
      if (ready) leave();
    }, MIN_MS);
    const max = setTimeout(leave, MAX_MS);
    // Even if the animation never reports back, nothing stays over the app.
    const last = setTimeout(() => setGone(true), MAX_MS + 600);
    return () => {
      off();
      clearTimeout(min);
      clearTimeout(max);
      clearTimeout(last);
    };
  }, [gone, out]);
  const cover = useAnimatedStyle(() => ({ opacity: 1 - out.value }));
  const paw = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + out.value * 0.3 }],
  }));
  if (gone) return null;
  return (
    <Animated.View style={[styles.cover, cover]} pointerEvents="none">
      <Animated.View style={[{ width: SIZE, height: SIZE }, paw]}>
        <Piece cx={512} cy={650} delay={0}>
          <Path d={PAD} fill="#fff" />
        </Piece>
        {TOES.map((t, i) => (
          <Piece key={t.cx} cx={t.cx} cy={t.cy} delay={140 + i * 70}>
            <Ellipse
              cx={t.cx}
              cy={t.cy}
              rx={t.rx}
              ry={t.ry}
              fill="#fff"
              transform={`rotate(${t.turn} ${t.cx} ${t.cy})`}
            />
          </Piece>
        ))}
        <View style={StyleSheet.absoluteFill}>
          {BARS.map((x, i) => (
            <Bar key={x} x={x} delay={430 + i * 80} />
          ))}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#000",
    zIndex: 100,
  },
  bar: { position: "absolute", borderRadius: 100, backgroundColor: "#000" },
});
