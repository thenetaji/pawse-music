import type { Href } from "expo-router";
import {
  Pressable,
  type PressableStateCallbackType,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";

import { askText } from "../../components/action-sheet";
import { useLibrary } from "../../data/library";
import { push } from "../../lib/nav";
import { display } from "../../lib/type";

type Hover = PressableStateCallbackType & { hovered?: boolean };

const open = (id: string) => push(`/(library)/playlist/${id}` as Href);

function Row({
  title,
  sub,
  onPress,
}: {
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ hovered }: Hover) => [styles.row, hovered && styles.rowHover]}
    >
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {sub}
      </Text>
    </Pressable>
  );
}

/** Your playlists under the sidebar's sections, one click away, like YouTube Music. */
export function SidebarLibrary() {
  const liked = useLibrary((s) => s.liked.length);
  const mine = useLibrary((s) => s.playlists);
  const yours = useLibrary((s) => s.ytPlaylists);
  const create = () =>
    askText({
      title: "New playlist",
      placeholder: "My playlist",
      confirm: "Create",
      onSubmit: (name) => open(useLibrary.getState().createPlaylist(name)),
    });
  return (
    <View style={styles.root}>
      <Pressable
        onPress={create}
        style={({ hovered }: Hover) => [styles.new, hovered && styles.newHover]}
      >
        <Svg width={16} height={16} viewBox="0 0 24 24">
          <Path
            d="M12 5v14M5 12h14"
            stroke="#fff"
            strokeWidth={2.4}
            strokeLinecap="round"
          />
        </Svg>
        <Text style={styles.newText}>New playlist</Text>
      </Pressable>
      <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
        <Row
          title="Liked songs"
          sub={`Auto playlist · ${liked} song${liked === 1 ? "" : "s"}`}
          onPress={() => open("liked")}
        />
        {mine.map((p) => (
          <Row
            key={p.id}
            title={p.title}
            sub={`Pawse · ${p.tracks.length} song${p.tracks.length === 1 ? "" : "s"}`}
            onPress={() => open(p.id)}
          />
        ))}
        {yours.map((p) => (
          <Row
            key={p.id}
            title={p.title}
            sub={p.author ?? "YouTube"}
            onPress={() => open(p.id.replace(/^VL/, ""))}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, marginTop: 14 },
  new: {
    height: 40,
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginHorizontal: 4,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  newHover: { backgroundColor: "rgba(255,255,255,0.14)" },
  newText: { color: "#fff", fontSize: 14, ...display("700") },
  list: { flex: 1, marginTop: 12 },
  row: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  rowHover: { backgroundColor: "rgba(255,255,255,0.05)" },
  title: { color: "#fff", fontSize: 14, fontWeight: "600" },
  sub: { color: "rgba(255,255,255,0.5)", fontSize: 12.5, marginTop: 2 },
});
