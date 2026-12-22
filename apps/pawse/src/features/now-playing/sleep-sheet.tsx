import { player } from "@pawse/player";
import { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { hideSheet, showSheet } from "../../components/action-sheet";
import { PressScale } from "../../components/ui";
import { haptic } from "../../lib/haptics";
import { display } from "../../lib/type";
import { Cat, type CatColor } from "../cat/cat";
import { readable, useAccent } from "./now-palette";

type SleepAt = number | "endOfTrack" | "endOfQueue" | undefined;

const QUICK = [10, 15, 30, 45, 60];
const MAX_MIN = 180;
const FIRST = 20;
const STEP_W = 58;
const MINUTES = Array.from({ length: MAX_MIN }, (_, i) => i + 1);

const start = (m: number) => {
  haptic.light();
  player.setSleepTimer(m);
  hideSheet();
};

/** The sleep timer: any number of minutes on a wheel (no keyboard), or the end of the song or the queue. */
export function showSleepSheet(sleepAt: SleepAt, color: CatColor) {
  showSheet({
    header: <SleepPicker sleepAt={sleepAt} color={color} />,
    actions: [
      {
        label: "End of this song",
        checked: sleepAt === "endOfTrack",
        onPress: () => player.setSleepTimer("endOfTrack"),
      },
      {
        label: "End of the queue",
        checked: sleepAt === "endOfQueue",
        onPress: () => player.setSleepTimer("endOfQueue"),
      },
      ...(sleepAt
        ? [
            {
              label: "Turn off",
              destructive: true,
              onPress: () => player.setSleepTimer(null),
            },
          ]
        : []),
    ],
  });
}

function SleepPicker({
  sleepAt,
  color,
}: {
  sleepAt: SleepAt;
  color: CatColor;
}) {
  const accent = readable(useAccent());
  const [w, setW] = useState(0);
  const at = useRef(FIRST);
  return (
    <View style={styles.root}>
      <Cat mood="sleep" size={56} color={color} />
      <Text style={styles.title}>Sleep timer</Text>
      {typeof sleepAt === "number" ? (
        <Text style={styles.sub}>
          {`Stops at ${new Date(sleepAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
        </Text>
      ) : null}
      <View
        style={styles.wheel}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
      >
        <View style={[styles.pick, { borderColor: accent }]} />
        {w ? (
          <Wheel
            pad={(w - STEP_W) / 2}
            onChange={(m) => {
              at.current = m;
              haptic.tick();
            }}
          />
        ) : null}
        <Text style={styles.unit}>minutes</Text>
      </View>
      <PressScale
        onPress={() => start(at.current)}
        style={[styles.start, { backgroundColor: accent }]}
      >
        <Text style={styles.startText}>Start</Text>
      </PressScale>
      <View style={styles.quick}>
        {QUICK.map((m) => (
          <PressScale key={m} onPress={() => start(m)} style={styles.chip}>
            <Text style={styles.chipText}>{m} min</Text>
          </PressScale>
        ))}
      </View>
    </View>
  );
}

// The scroll itself is native; only the number under the frame is read back.
function Wheel({
  pad,
  onChange,
}: {
  pad: number;
  onChange: (minutes: number) => void;
}) {
  const ref = useRef<ScrollView>(null);
  const last = useRef(FIRST);
  const placed = useRef(false);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={STEP_W}
      decelerationRate="fast"
      scrollEventThrottle={32}
      contentContainerStyle={{ paddingHorizontal: pad }}
      onContentSizeChange={() => {
        if (placed.current) return;
        placed.current = true;
        ref.current?.scrollTo({ x: (FIRST - 1) * STEP_W, animated: false });
      }}
      onScroll={(e) => {
        const i = Math.round(e.nativeEvent.contentOffset.x / STEP_W);
        const m = Math.min(MAX_MIN, Math.max(1, i + 1));
        if (m === last.current) return;
        last.current = m;
        onChange(m);
      }}
    >
      {MINUTES.map((m) => (
        <Text key={m} style={styles.num}>
          {m}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center" },
  title: { color: "#fff", fontSize: 20, ...display("700"), marginTop: 4 },
  sub: { color: "rgba(255,255,255,0.6)", fontSize: 14, marginTop: 3 },
  wheel: { alignSelf: "stretch", height: 78, marginTop: 12 },
  pick: {
    position: "absolute",
    alignSelf: "center",
    width: STEP_W + 6,
    height: 52,
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: 2,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  num: {
    width: STEP_W,
    height: 52,
    lineHeight: 52,
    textAlign: "center",
    color: "#fff",
    fontSize: 24,
    fontVariant: ["tabular-nums"],
    ...display("700"),
  },
  unit: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13,
    textAlign: "center",
    marginTop: 6,
  },
  start: {
    alignSelf: "stretch",
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  startText: { color: "#000", fontSize: 17, ...display("700") },
  quick: { flexDirection: "row", gap: 6, marginTop: 12, alignSelf: "stretch" },
  chip: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  chipText: { color: "#fff", fontSize: 13.5, fontWeight: "600" },
});
