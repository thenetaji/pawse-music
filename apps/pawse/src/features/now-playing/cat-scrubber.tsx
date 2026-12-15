import { useEffect, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { motionDefaults } from "../../lib/device-tier";
import { haptic } from "../../lib/haptics";
import { useSetting } from "../../lib/settings";
import { AltCat } from "../cat/alt/alt-cat";
import { useCatKind } from "../cat/alt/cat-kind";
import { Cat, type CatColor, type CatMood } from "../cat/cat";
import { BestPartChip } from "./best-chip";
import { QualityChip } from "./quality-chip";

const CAT = 50;
// The other cats are drawn a little differently, so each gets the size that stands it on the wire.
const ALT_SIZE = { lottie: 72, kitten: 58 } as const;

type Props = {
  position: number;
  duration: number;
  mood: CatMood;
  cups: [string, string];
  playing: boolean;
  trackId?: string;
  /** Where the song's most replayed part starts. */
  best?: number;
  onSeek: (sec: number) => void;
  onLike: () => void;
};

// Gesture bookkeeping lives outside React (one scrubber is on screen at a time).
const shared: {
  lastTick: number;
  purr?: ReturnType<typeof setInterval>;
} = { lastTick: -1 };
function newTick(tick: number) {
  if (tick === shared.lastTick) return false;
  shared.lastTick = tick;
  return true;
}
function startPurr() {
  clearInterval(shared.purr);
  shared.purr = setInterval(haptic.soft, 140);
}
const stopPurr = () => clearInterval(shared.purr);
// The progress line is a wire the cat sits on. Drag or tap the wire to seek; tap, double-tap or hold the cat to play.
export function CatScrubber({
  best,
  position,
  duration,
  mood,
  cups,
  playing,
  trackId,
  onSeek,
  onLike,
}: Props) {
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const [react, setReact] = useState<CatMood | null>(null);
  const showCat = useSetting("catWire", motionDefaults.catWire);
  const kind = useCatKind();
  const color = useSetting<CatColor>("catColor", "orange");
  const idle = useSetting<CatMood>("mochiIdle", "sleep");
  const lift = useSharedValue(0);

  const frac =
    duration > 0 ? Math.min(1, Math.max(0, (drag ?? position) / duration)) : 0;
  const x = frac * width;
  const catLeft = Math.min(
    Math.max(x - CAT / 2, -8),
    Math.max(0, width - CAT + 8),
  );
  const toSec = (px: number) =>
    width > 0 ? Math.min(1, Math.max(0, px / width)) * duration : 0;
  const nearCat = (px: number) =>
    showCat && Math.abs(px - (catLeft + CAT / 2)) < CAT * 0.75;

  const flash = (m: CatMood, ms: number) => {
    setReact(m);
    setTimeout(() => setReact((r) => (r === m ? null : r)), ms);
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(4)
    .hitSlop({ top: 24, bottom: 16 })
    .onStart((e) => {
      lift.set(withSpring(1, { damping: 14, stiffness: 260 }));
      haptic.light();
      setDrag(toSec(e.x));
    })
    .onUpdate((e) => {
      const s = toSec(e.x);
      const tick = Math.floor((s / Math.max(1, duration)) * 20);
      if (newTick(tick)) haptic.tick();
      setDrag(s);
    })
    .onEnd((e) => onSeek(toSec(e.x)))
    .onFinalize(() => {
      lift.set(withSpring(0, { damping: 12, stiffness: 220 }));
      setDrag(null);
    });

  const tap = Gesture.Tap()
    .runOnJS(true)
    .hitSlop({ top: 24, bottom: 16 })
    .onEnd((e) => {
      if (nearCat(e.x)) {
        haptic.light();
        flash("meow", 900);
      } else {
        haptic.tick();
        onSeek(toSec(e.x));
      }
    });

  const doubleTap = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .hitSlop({ top: 24, bottom: 16 })
    .onEnd((e) => {
      if (!nearCat(e.x)) return;
      haptic.success();
      flash("happy", 1500);
      onLike();
    });

  const hold = Gesture.LongPress()
    .runOnJS(true)
    .minDuration(350)
    .hitSlop({ top: 24, bottom: 16 })
    .onStart((e) => {
      if (!nearCat(e.x)) return;
      setReact("purr");
      startPurr();
    })
    .onFinalize(() => {
      stopPurr();
      setReact((r) => (r === "purr" ? null : r));
    });

  const gesture = Gesture.Race(pan, Gesture.Exclusive(hold, doubleTap, tap));
  // Closing the player mid-hold must not leave the purr haptic running.
  useEffect(() => stopPurr, []);

  const catStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -lift.value * 10 },
      { scale: 1 + lift.value * 0.18 },
    ],
  }));
  const shownMood: CatMood =
    drag !== null ? "curious" : (react ?? (mood === "sleep" ? idle : mood));

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.hit}
          onLayout={(e: LayoutChangeEvent) =>
            setWidth(e.nativeEvent.layout.width)
          }
        >
          <View style={styles.wire}>
            <View style={[styles.played, { width: x }]} />
            {best !== undefined && duration > 0 && width > 0 ? (
              <View
                pointerEvents="none"
                accessibilityLabel="Most replayed part"
                style={[styles.best, { left: (best / duration) * width - 3 }]}
              />
            ) : null}
          </View>
          {showCat ? (
            <Animated.View
              pointerEvents="none"
              style={[styles.cat, { left: catLeft }, catStyle]}
            >
              {kind === "mochi" ? (
                <Cat
                  mood={shownMood}
                  size={CAT}
                  cups={cups}
                  color={color}
                  live
                />
              ) : (
                <View style={styles.alt}>
                  <AltCat
                    kind={kind}
                    size={ALT_SIZE[kind]}
                    playing={playing}
                    liked={shownMood === "happy"}
                    track={trackId}
                  />
                </View>
              )}
            </Animated.View>
          ) : (
            <View pointerEvents="none" style={[styles.knob, { left: x - 7 }]} />
          )}
        </View>
      </GestureDetector>
      {/* After the wire, so a tap reaches the chip rather than seeking. */}
      <BestPartChip at={best} onSeek={onSeek} style={styles.bestAbove} />
      <View style={styles.times}>
        <Text style={[styles.time, drag !== null && styles.timeLive]}>
          {fmt(drag ?? position)}
        </Text>
        <Text style={styles.time}>
          -{fmt(Math.max(0, duration - (drag ?? position)))}
        </Text>
        <View pointerEvents="box-none" style={styles.chips}>
          <QualityChip />
        </View>
      </View>
    </View>
  );
}

function fmt(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  hit: { height: 58, justifyContent: "flex-end", paddingBottom: 6 },
  wire: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.18)",
    overflow: "hidden",
  },
  played: { height: 4, backgroundColor: "rgba(255,255,255,0.85)" },
  best: {
    position: "absolute",
    top: 0,
    width: 6,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#FF1684",
  },
  cat: { position: "absolute", bottom: 1, width: CAT, height: CAT },
  alt: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  knob: {
    position: "absolute",
    bottom: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#fff",
  },
  times: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  time: {
    color: "rgba(255,255,255,0.4)",
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  timeLive: { color: "#fff" },
  chips: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  bestAbove: { position: "absolute", top: 0, right: 0 },
});
