import { Pressable, StyleSheet, Text, View } from "react-native";
import { styles as rows } from "../../components/settings-rows";
import { haptic } from "../../lib/haptics";
import { setSetting, useSetting } from "../../lib/settings";
import { useAccent } from "../now-playing/now-palette";

export const ISLAND_STYLE_OPTIONS = [
  ["classic", "Classic", "Sound bars and a ring that fills as the song plays"],
  ["time", "Time left", "Sound bars and the time left, counting down"],
  ["paws", "Paw steps", "Four paw prints that light up through the song"],
  ["vinyl", "Vinyl", "A small record whose edge fills as it plays"],
  ["bar", "Glow bar", "The time left over a short glowing bar"],
  ["tail", "Tail clock", "Your pet's tail curls around it as the song plays"],
  ["count", "Countdown", "Just the time left, big and in the song's colour"],
] as const;

type Id = (typeof ISLAND_STYLE_OPTIONS)[number][0];

export function IslandStylePicker() {
  const saved = useSetting<string>("islandStyle", "classic");
  // Styles that were retired show Classic.
  const value: Id = ISLAND_STYLE_OPTIONS.some(([id]) => id === saved)
    ? (saved as Id)
    : "classic";
  const accent = useAccent();
  return (
    <>
      {ISLAND_STYLE_OPTIONS.map(([id, title, about]) => (
        <Pressable
          key={id}
          onPress={() => {
            haptic.tick();
            setSetting("islandStyle", id);
          }}
          style={({ pressed }) => [s.row, pressed && rows.pressed]}
        >
          <Preview id={id} accent={accent} />
          <View style={s.text}>
            <Text style={rows.label}>{title}</Text>
            <Text style={s.about}>{about}</Text>
          </View>
          <View
            style={[
              s.dot,
              value === id && { backgroundColor: accent, borderColor: accent },
            ]}
          />
        </Pressable>
      ))}
    </>
  );
}

// The compact island as it looks with music playing: the artwork at the left, the style at the right.
function Preview({ id, accent }: { id: Id; accent: string }) {
  return (
    <View style={s.card}>
      <View style={[s.art, { borderColor: accent }]} />
      <View style={s.right}>
        <Trailing id={id} accent={accent} />
      </View>
    </View>
  );
}

function Trailing({ id, accent }: { id: Id; accent: string }) {
  const color = { color: accent };
  switch (id) {
    case "time":
      return (
        <>
          <Bars accent={accent} />
          <Text style={[s.small, color]}>2:14</Text>
        </>
      );
    case "paws":
      return (
        <View style={s.paws}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={[
                s.paw,
                { marginTop: i % 2 ? 0 : 5 },
                { backgroundColor: i < 2 ? accent : "rgba(255,255,255,0.2)" },
              ]}
            />
          ))}
        </View>
      );
    case "vinyl":
      return (
        <View
          style={[s.disc, { borderTopColor: accent, borderRightColor: accent }]}
        >
          <View style={[s.label, { backgroundColor: accent }]} />
        </View>
      );
    case "bar":
      return (
        <View style={s.barBox}>
          <Text style={[s.tiny, color]}>2:14</Text>
          <View style={s.track}>
            <View style={[s.fill, { backgroundColor: accent }]} />
          </View>
        </View>
      );
    case "tail":
      return (
        <View
          style={[
            s.tail,
            {
              borderTopColor: accent,
              borderRightColor: accent,
              borderBottomColor: accent,
            },
          ]}
        >
          <View style={[s.head, { backgroundColor: accent }]} />
        </View>
      );
    case "count":
      return <Text style={[s.big, color]}>2:14</Text>;
    default:
      return (
        <>
          <Bars accent={accent} />
          <View style={[s.ring, { borderColor: accent }]} />
        </>
      );
  }
}

function Bars({ accent }: { accent: string }) {
  return (
    <View style={s.bars}>
      {[5, 9, 6].map((h, i) => (
        <View key={i} style={[s.bar, { height: h, backgroundColor: accent }]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  text: { flex: 1, gap: 2 },
  about: { color: "rgba(255,255,255,0.5)", fontSize: 13, lineHeight: 17 },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.25)",
  },
  card: {
    width: 84,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#000",
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  art: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  right: { flexDirection: "row", alignItems: "center", gap: 4 },
  bars: { flexDirection: "row", alignItems: "center", gap: 1.5 },
  bar: { width: 2, borderRadius: 1 },
  ring: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  small: { fontSize: 9, fontWeight: "600", fontVariant: ["tabular-nums"] },
  tiny: { fontSize: 7, fontWeight: "600", fontVariant: ["tabular-nums"] },
  big: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  paws: { flexDirection: "row", gap: 2, height: 14 },
  paw: { width: 5, height: 5, borderRadius: 2.5 },
  disc: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.15)",
    backgroundColor: "#1a1a1a",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { width: 6, height: 6, borderRadius: 3 },
  barBox: { alignItems: "flex-end", gap: 2 },
  track: {
    width: 26,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  fill: { width: "55%", height: 3, borderRadius: 2 },
  tail: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  head: { width: 7, height: 7, borderRadius: 3.5 },
});
