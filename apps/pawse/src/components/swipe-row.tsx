import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { haptic } from "../lib/haptics";
import { display } from "../lib/type";

type Action = { label: string; color: string; onCommit: () => void };

// A short swipe only reveals the button (like Mail); a swipe past FULL of the width acts at once.
const OPEN = 104;
const FULL = 0.62;
const SPRING = { damping: 22, stiffness: 240 };

let lastSwipe = 0;
let swiping = false;
/** True during and right after a swipe, so the row's tap handler can ignore the release that ended it. */
export const swipedRecently = () => swiping || Date.now() - lastSwipe < 400;
const markSwipe = (on: boolean) => {
  swiping = on;
  lastSwipe = Date.now();
};
const armedTap = (on: boolean) => (on ? haptic.medium() : haptic.tick());

// Only one row stays open; touching another row closes it.
let openRow: { id: object; close: () => void } | null = null;
const setOpenRow = (row: typeof openRow) => {
  openRow = row;
};

/**
 * Swipe right for `right`, left for `left`. A short swipe opens a button to tap; letting go
 * early or swiping back cancels, and only a long deliberate swipe commits straight away.
 * The finger is followed on the UI thread, so a busy app never makes the row lag behind it.
 */
export function SwipeRow({
  children,
  right,
  left,
}: {
  children: ReactNode;
  right?: Action;
  left?: Action;
}) {
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const width = useSharedValue(1);
  const armed = useSharedValue(0);
  const [id] = useState(() => ({}));
  const [open, setOpen] = useState<0 | 1 | -1>(0);
  // The coloured buttons are drawn from the first touch on, so a long list doesn't carry them for every row.
  const [touched, setTouched] = useState(false);
  const canRight = !!right;
  const canLeft = !!left;

  const close = () => {
    x.set(withSpring(0, SPRING));
    setOpen(0);
    if (openRow?.id === id) setOpenRow(null);
  };
  const touch = () => {
    setTouched(true);
    if (openRow && openRow.id !== id) openRow.close();
  };
  const settle = (side: 0 | 1 | -1) => {
    markSwipe(false);
    setOpen(side);
    if (side) setOpenRow({ id, close });
    else if (openRow?.id === id) setOpenRow(null);
  };
  const run = (dir: number) => {
    (dir === 1 ? right : left)?.onCommit();
    // Back in place for a row that stays in the list.
    x.set(0);
  };
  const commit = (dir: 1 | -1) => {
    haptic.light();
    markSwipe(false);
    if (openRow?.id === id) setOpenRow(null);
    setOpen(0);
    // Let the slide-out read before the list changes.
    x.set(withTiming(dir * width.get(), { duration: 170 }));
    setTimeout(() => run(dir), 180);
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-22, 22])
    .failOffsetY([-10, 10])
    .onBegin(() => {
      scheduleOnRN(touch);
    })
    .onStart(() => {
      scheduleOnRN(markSwipe, true);
      start.set(x.get());
    })
    .onUpdate((e) => {
      const t = start.get() + e.translationX;
      // No action that way: a little give, then it stops.
      const allowed = (t > 0 && canRight) || (t < 0 && canLeft);
      x.set(allowed ? t : t * 0.12);
      const limit = width.get() * FULL;
      const next = !allowed ? 0 : t > limit ? 1 : t < -limit ? -1 : 0;
      if (next !== armed.get()) {
        armed.set(next);
        scheduleOnRN(armedTap, next !== 0);
      }
    })
    .onEnd((e) => {
      const dir = armed.get();
      armed.set(0);
      if (dir === 1 || dir === -1) {
        scheduleOnRN(commit, dir);
        return;
      }
      const t = x.get();
      // Flicking back toward the middle on release means "never mind".
      const back =
        (t > 0 && e.velocityX < -300) || (t < 0 && e.velocityX > 300);
      const side =
        back || Math.abs(t) <= OPEN * 0.55
          ? 0
          : t > 0 && canRight
            ? 1
            : t < 0 && canLeft
              ? -1
              : 0;
      x.set(withSpring(side * OPEN, SPRING));
      scheduleOnRN(settle, side);
    });

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
  }));

  return (
    <View onLayout={(e) => width.set(e.nativeEvent.layout.width || 1)}>
      {touched && right ? (
        <Strip
          side={1}
          action={right}
          x={x}
          width={width}
          open={open === 1}
          onPress={() => commit(1)}
        />
      ) : null}
      {touched && left ? (
        <Strip
          side={-1}
          action={left}
          x={x}
          width={width}
          open={open === -1}
          onPress={() => commit(-1)}
        />
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>
          {children}
          {open ? (
            // While open, a tap on the row only closes it.
            <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function Strip({
  side,
  action,
  x,
  width,
  open,
  onPress,
}: {
  side: 1 | -1;
  action: Action;
  x: SharedValue<number>;
  width: SharedValue<number>;
  open: boolean;
  onPress: () => void;
}) {
  // Colour fills only the strip the row has uncovered, so transparent rows don't tint.
  const bg = useAnimatedStyle(() => ({ width: Math.max(0, side * x.value) }));
  const label = useAnimatedStyle(() => ({
    opacity: interpolate(
      (side * x.value) / OPEN,
      [0, 0.5, 1],
      [0, 0.4, 1],
      "clamp",
    ),
    transform: [{ scale: side * x.value > width.value * FULL ? 1.12 : 1 }],
  }));
  return (
    <Animated.View
      style={[
        styles.bg,
        side === 1 ? styles.bgRight : styles.bgLeft,
        { backgroundColor: action.color },
        bg,
      ]}
    >
      <Pressable disabled={!open} onPress={onPress} style={styles.button}>
        <Animated.Text style={[styles.label, label]} numberOfLines={1}>
          {action.label}
        </Animated.Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // No padding here: the strip must be zero wide at rest.
  bg: {
    position: "absolute",
    top: 0,
    bottom: 0,
    justifyContent: "center",
    overflow: "hidden",
  },
  bgRight: { left: 0, alignItems: "flex-end" },
  bgLeft: { right: 0, alignItems: "flex-start" },
  button: {
    width: OPEN,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { color: "#000", fontSize: 14, ...display("800") },
});
