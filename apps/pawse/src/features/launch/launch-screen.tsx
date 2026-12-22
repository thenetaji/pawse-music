import { hideAsync } from "expo-splash-screen";
import LottieView from "lottie-react-native";
import { useEffect, useState } from "react";
import { Platform, StyleSheet } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import paw from "../../../assets/launch/paw.json";
import { whenMarked } from "../../lib/startup-timing";

// The drawing has room around the paw for its ring; at this size the paw matches the system splash's.
const SIZE = 344;
const PLAY_MS = 1100;
// Home gets this much longer to have something to show, then the paw leaves anyway.
const WAIT_MS = 900;
// Lets Home's first pictures reach the screen before the fade needs the same thread.
const SETTLE_MS = 80;

/**
 * Pawse's paw over the start of the app. It is a Lottie file because iPhone plays those outside the app's own
 * threads: they are at their busiest right now, and anything they animate stutters.
 */
export function LaunchScreen({ onShown }: { onShown: () => void }) {
  const [gone, setGone] = useState(false);
  const out = useSharedValue(0);
  useEffect(() => {
    let ready = false;
    let played = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const leave = () => {
      settle ??= setTimeout(
        () =>
          out.set(
            withTiming(
              1,
              { duration: 250, easing: Easing.out(Easing.quad) },
              () => scheduleOnRN(setGone, true),
            ),
          ),
        SETTLE_MS,
      );
    };
    const off = whenMarked("home", () => {
      ready = true;
      if (played) leave();
    });
    const play = setTimeout(() => {
      played = true;
      if (ready) leave();
    }, PLAY_MS);
    const max = setTimeout(leave, PLAY_MS + WAIT_MS);
    // Even if the fade never reports back, nothing stays over the app.
    const last = setTimeout(() => setGone(true), PLAY_MS + WAIT_MS + 800);
    return () => {
      off();
      for (const t of [settle, play, max, last]) clearTimeout(t);
    };
  }, [out]);
  const cover = useAnimatedStyle(() => ({ opacity: 1 - out.value }));
  const zoom = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + out.value * 0.25 }],
  }));
  if (gone) return null;
  return (
    <Animated.View
      style={[styles.cover, cover]}
      pointerEvents="none"
      onLayout={() => {
        // The system splash would otherwise stay up until the whole app is drawn.
        if (Platform.OS !== "web") void hideAsync().catch(() => {});
        onShown();
      }}
    >
      <Animated.View style={zoom}>
        <LottieView source={paw} autoPlay loop={false} style={styles.paw} />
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
  paw: { width: SIZE, height: SIZE },
});
