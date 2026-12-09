import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAccent } from "../features/now-playing/now-palette";
import { appVersion } from "../lib/app-version";
import {
  ReleaseItems,
  releases,
  releaseTitle,
} from "../features/whats-new/release-notes";
import { display } from "../lib/type";

export default function Changelog() {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: 60 }}
    >
      <View style={styles.head}>
        <Text style={styles.h1}>What’s new</Text>
        <Pressable hitSlop={10} onPress={() => router.back()}>
          <Text style={styles.done}>Done</Text>
        </Pressable>
      </View>
      {releases.map((r) => (
        <View key={r.version} style={styles.release}>
          <View style={styles.titleRow}>
            <Text style={styles.version}>{releaseTitle(r.version)}</Text>
            {r.version === appVersion ? (
              <Text style={[styles.tag, { color: accent }]}>Installed</Text>
            ) : null}
          </View>
          {r.date ? <Text style={styles.date}>{r.date}</Text> : null}
          <ReleaseItems items={r.items} />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
  },
  h1: { color: "#fff", fontSize: 34, ...display("800"), letterSpacing: -0.8 },
  done: { color: "#fff", fontSize: 17, fontWeight: "600" },
  release: { paddingHorizontal: 24, marginTop: 32 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  version: { color: "#fff", fontSize: 20, ...display("800") },
  tag: { fontSize: 13, ...display("700") },
  date: { color: "rgba(255,255,255,0.45)", fontSize: 13, marginTop: 2 },
});
