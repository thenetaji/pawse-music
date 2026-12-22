import type { Lyrics } from "@pawse/music-core";
import { player, usePlayerState, usePlayerStore } from "@pawse/player";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  type PressableStateCallbackType,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { TrackRow } from "../../components/track-row";
import { display } from "../../lib/type";
import { LyricsView } from "./lyrics-view";

type Hover = PressableStateCallbackType & { hovered?: boolean };
type Tab = "next" | "lyrics";

/** The desktop player's right side, like YouTube Music's: Up next and Lyrics as tabs. */
export function SidePanel({
  lyrics,
  lyricsLoading,
  onSeek,
  onShareLyric,
}: {
  lyrics?: Lyrics | null;
  lyricsLoading: boolean;
  onSeek: (sec: number) => void;
  onShareLyric?: Parameters<typeof LyricsView>[0]["onShare"];
}) {
  const [tab, setTab] = useState<Tab>(lyrics ? "lyrics" : "next");
  return (
    <View style={styles.root}>
      <View style={styles.tabs}>
        {(
          [
            ["next", "Up next"],
            ["lyrics", "Lyrics"],
          ] as const
        ).map(([k, label]) => (
          <Pressable
            key={k}
            onPress={() => setTab(k)}
            style={({ hovered }: Hover) => [
              styles.tab,
              tab === k && styles.tabOn,
              hovered && tab !== k && styles.tabHover,
            ]}
          >
            <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.body}>
        {tab === "lyrics" ? (
          <LyricsView
            lyrics={lyrics}
            loading={lyricsLoading}
            onSeek={onSeek}
            onShare={onShareLyric}
          />
        ) : (
          <UpNext />
        )}
      </View>
    </View>
  );
}

function UpNext() {
  const { queue, index, source } = usePlayerState();
  const keys = usePlayerStore((s) => s.keys);
  const rest = queue.slice(index + 1);
  return (
    <FlatList
      data={rest}
      keyExtractor={(_, i) => keys[index + 1 + i]}
      ListHeaderComponent={
        source?.title ? (
          <Text style={styles.from} numberOfLines={1}>
            Playing from {source.title}
          </Text>
        ) : null
      }
      ListEmptyComponent={
        <Text style={styles.empty}>
          Nothing after this song. Autoplay adds similar songs when it&apos;s
          on.
        </Text>
      }
      renderItem={({ item, index: i }) => (
        <TrackRow
          track={item}
          swipeable={false}
          onPress={() => player.skipTo(index + 1 + i)}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.12)",
  },
  tab: {
    flex: 1,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  tabOn: { borderBottomColor: "#fff" },
  tabHover: { backgroundColor: "rgba(255,255,255,0.04)" },
  tabText: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 13.5,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    ...display("700"),
  },
  tabTextOn: { color: "#fff" },
  body: { flex: 1, minHeight: 0, paddingTop: 10 },
  from: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 13,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  empty: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 14,
    padding: 20,
    textAlign: "center",
  },
});
