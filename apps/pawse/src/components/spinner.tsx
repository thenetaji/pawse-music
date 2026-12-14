import { useEffect, useState } from "react";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";

/** A ring that spins on the UI thread, so it keeps turning even while JS is busy. */
export function Spinner({
  size = 22,
  color = "#fff",
  width = 2.5,
}: {
  size?: number;
  color?: string;
  width?: number;
}) {
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.set(
      withRepeat(
        withTiming(360, { duration: 850, easing: Easing.linear }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(spin);
  }, [spin]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));
  return (
    <Animated.View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: width,
          borderColor: "rgba(255,255,255,0.22)",
          borderTopColor: color,
        },
        style,
      ]}
    />
  );
}

const ArcCircle = Animated.createAnimatedComponent(Circle);
// One stretch-and-shrink of the arc; the ring turns a little faster, so each cycle starts somewhere new.
const ARC_MS = 1300;
const TURN_MS = 1000;
const ARC_MIN = 0.06;
const ARC_MAX = 0.7;
const ARC_CYCLES = 10_000;
const easeInOut = (x: number) => {
  "worklet";
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

/** YouTube's loader: a thin rounded arc that turns while it stretches and shrinks, on the UI thread. */
export function ArcSpinner({
  size = 44,
  width = 3.5,
  color = "#fff",
}: {
  size?: number;
  width?: number;
  color?: string;
}) {
  const turn = useSharedValue(0);
  const arc = useSharedValue(0);
  useEffect(() => {
    turn.set(
      withRepeat(
        withTiming(360, { duration: TURN_MS, easing: Easing.linear }),
        -1,
        false,
      ),
    );
    // Counts cycles rather than going 0 to 1 again, so the arc carries on from where the last one ended.
    arc.set(
      withRepeat(
        withTiming(ARC_CYCLES, {
          duration: ARC_CYCLES * ARC_MS,
          easing: Easing.linear,
        }),
        -1,
        false,
      ),
    );
    return () => {
      cancelAnimation(turn);
      cancelAnimation(arc);
    };
  }, [turn, arc]);
  const r = (size - width) / 2;
  const around = 2 * Math.PI * r;
  const ring = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value}deg` }],
  }));
  // The head runs ahead for the first half, then the tail catches up, as Material's does.
  const props = useAnimatedProps(() => {
    const cycle = Math.floor(arc.value);
    const t = arc.value - cycle;
    const head = easeInOut(Math.min(1, t * 2));
    const tail = easeInOut(Math.max(0, t * 2 - 1));
    const len = ARC_MIN + (ARC_MAX - ARC_MIN) * (head - tail);
    return {
      strokeDasharray: `${len * around} ${around}`,
      strokeDashoffset: -((cycle + tail) * (ARC_MAX - ARC_MIN) * around),
    };
  });
  return (
    <Animated.View style={[{ width: size, height: size }, ring]}>
      <Svg width={size} height={size}>
        <ArcCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          fill="none"
          animatedProps={props}
        />
      </Svg>
    </Animated.View>
  );
}

const SHOW_MS = 250;
const SLOW_MS = 6000;

/**
 * "loading" once the player has been loading or buffering a moment (short blips never flash a spinner),
 * "slow" after a few seconds of it, so a slow network reads as waiting rather than frozen.
 */
export function useBusy(status: string): "no" | "loading" | "slow" {
  const busy = status === "loading" || status === "buffering";
  const [stage, setStage] = useState<"no" | "loading" | "slow">("no");
  useEffect(() => {
    if (!busy) return;
    const a = setTimeout(() => setStage("loading"), SHOW_MS);
    const b = setTimeout(() => setStage("slow"), SLOW_MS);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      setStage("no");
    };
  }, [busy]);
  return busy ? stage : "no";
}
