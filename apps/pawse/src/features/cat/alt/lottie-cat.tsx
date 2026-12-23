import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import type LottieView from "lottie-react-native";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import sleep from "../../../../assets/cats/sleep.json";
import { Lottie } from "../../../components/lottie";
import { useCurrentSongEmotion } from "../song-emotion";
import { useCatCalm, useCatVisible } from "../use-cat-motion";
import { createDancePicker, DANCES, type Dance, placed } from "./dances";

const KittenCat = lazy(() =>
  import("./kitten-cat").then((m) => ({ default: m.KittenCat })),
);

const FADE_MS = 400;
const CALM_FADE_MS = 250;
const INTRO_MS = 450;
// How much the cat that is fading out shrinks, and the one fading in grows from.
const SETTLE = 0.06;

const danceFor = createDancePicker();

const SLEEPERS: Record<"cat" | "capybara", Dance> = {
  cat: { id: "sleep", load: () => sleep, lift: 0 },
  capybara: {
    id: "capy-sleep",
    load: () => require("../../../../assets/cats/dances/capy-sleep.json"),
    box: [0.031, 0.05, 0.931, 0.881],
  },
};

/**
 * Who is on the progress bar and Home: the song's mood picks, and each song brings another one. A pause crossfades to
 * a sleeper, or holds the picture still. Both stay loaded, so there is never an empty frame.
 */
export function LottieCat({
  size,
  playing,
  track,
  jump = false,
}: {
  size: number;
  playing: boolean;
  track?: string;
  /** Just liked: the pixel kitten jumps. */
  jump?: boolean;
}) {
  const visible = useCatVisible();
  const calm = useCatCalm();
  const vibe = useCurrentSongEmotion();
  const index = useMemo(() => danceFor(track, vibe), [track, vibe]);
  const dance = DANCES[index];
  const sleeper =
    dance.rest === "still" ? undefined : SLEEPERS[dance.rest ?? "cat"];
  const awake = playing || !sleeper;
  const run = visible && !calm;
  const mix = useSharedValue(awake ? 1 : 0);
  const intro = useSharedValue(0);
  const settle = calm ? 0 : SETTLE;

  useEffect(() => {
    intro.set(withTiming(1, { duration: calm ? CALM_FADE_MS : INTRO_MS }));
  }, [calm, intro]);

  useEffect(() => {
    mix.set(
      withTiming(awake ? 1 : 0, {
        duration: calm ? CALM_FADE_MS : FADE_MS,
        easing: Easing.inOut(Easing.quad),
      }),
    );
  }, [awake, calm, mix]);

  const rootStyle = useAnimatedStyle(() => ({ opacity: intro.get() }));

  // Rebuilt when Reduce motion changes, so each starts from its first frame.
  return (
    <Animated.View style={[{ width: size, height: size }, rootStyle]}>
      {sleeper ? (
        <Sleeper
          key={`${sleeper.id}:${calm ? "still" : "live"}`}
          dance={sleeper}
          size={size}
          run={run && !playing}
          mix={mix}
          settle={settle}
        />
      ) : null}
      <Dancer
        key={calm ? "still" : "live"}
        dance={dance}
        size={size}
        run={run && playing}
        mix={mix}
        settle={settle}
        jump={jump}
      />
    </Animated.View>
  );
}

type LayerProps = {
  dance: Dance;
  size: number;
  run: boolean;
  mix: SharedValue<number>;
  settle: number;
};

/** One picture, playing while `run`; it keeps moving through the fade before it stops. */
function Picture({
  dance,
  size,
  run,
}: Pick<LayerProps, "dance" | "size" | "run">) {
  const ref = useRef<LottieView>(null);
  useEffect(() => {
    if (run) {
      ref.current?.resume();
      return;
    }
    const id = setTimeout(() => ref.current?.pause(), FADE_MS);
    return () => clearTimeout(id);
  }, [run]);
  if (!dance.load) return null;
  const { picture, left, top } = placed(dance, size);
  return (
    <View style={{ position: "absolute", left, top }}>
      <Lottie
        ref={ref}
        source={dance.load()}
        size={picture}
        flip={dance.flip}
        autoPlay={run}
      />
    </View>
  );
}

function Sleeper({ dance, size, run, mix, settle }: LayerProps) {
  // The cat underneath stays solid until the one on top is half there, so nothing shows through in between.
  const style = useAnimatedStyle(() => {
    const m = mix.get();
    return {
      opacity: interpolate(m, [0, 0.5, 1], [1, 1, 0]),
      transform: [{ scale: 1 - settle * m }],
    };
  });
  return (
    <Animated.View style={[styles.layer, style]}>
      <Picture dance={dance} size={size} run={run} />
    </Animated.View>
  );
}

function Dancer({
  dance,
  size,
  run,
  mix,
  settle,
  jump,
}: LayerProps & { jump: boolean }) {
  const style = useAnimatedStyle(() => {
    const m = mix.get();
    return { opacity: m, transform: [{ scale: 1 - settle * (1 - m) }] };
  });
  return (
    <Animated.View style={[styles.layer, style]}>
      <Animated.View
        key={dance.id}
        entering={FadeIn.duration(FADE_MS)}
        exiting={FadeOut.duration(FADE_MS)}
        style={styles.layer}
      >
        {dance.load ? (
          <Picture dance={dance} size={size} run={run} />
        ) : (
          <View style={styles.kitten}>
            <Suspense fallback={null}>
              <KittenCat size={size * 0.8} playing={run} liked={jump} />
            </Suspense>
          </View>
        )}
      </Animated.View>
    </Animated.View>
  );
}

// Everyone stands on the bottom edge, so scaling pivots there.
const styles = StyleSheet.create({
  layer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    transformOrigin: "50% 100%",
  },
  kitten: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
});
