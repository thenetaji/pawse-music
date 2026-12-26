import { bestThumbnail, type VideoItem } from "@pawse/music-core";
import { Image } from "expo-image";
import { StyleSheet, Text, View } from "react-native";

import { minimizeWatch, useWatch } from "../features/watch/store";
import { go } from "../lib/nav";
import { showSheet } from "./action-sheet";

type Channel = NonNullable<VideoItem["channel"]>;

/** A channel page opens under the video, so a full-screen video shrinks out of the way first. */
export const openChannel = (id: string) => {
  const w = useWatch.getState();
  if (w.id && w.mode === "full") minimizeWatch();
  go(`/channel/${id}`);
};

/** The channel's page, or a list to pick from when several channels posted the video together. */
export function openChannels(channel?: Channel) {
  const list = channel?.collaborators;
  if (!list) {
    if (channel?.id) openChannel(channel.id);
    return;
  }
  showSheet({
    title: "Channels",
    actions: list.map((c) => ({
      label: c.name,
      icon: <ChannelAvatar channel={c} size={22} />,
      onPress: () => openChannel(c.id),
    })),
  });
}

/** The channel's picture; two overlapping ones for a video posted together. */
export function ChannelAvatar({
  channel,
  size,
}: {
  channel: Channel;
  size: number;
}) {
  const [a, b] = channel.collaborators ?? [];
  const pic = (c: { name: string } & Channel, px: number, style?: object) => {
    const box = [
      styles.pic,
      { width: px, height: px, borderRadius: px / 2 },
      style,
    ];
    return c.avatar?.length ? (
      <Image source={bestThumbnail(c.avatar, 88)} style={box} />
    ) : (
      // Some results come without a picture; the initial still gives you something to tap.
      <View style={[box, styles.blank]}>
        <Text style={[styles.initial, { fontSize: px * 0.45 }]}>
          {c.name.trim().charAt(0).toUpperCase()}
        </Text>
      </View>
    );
  };
  if (!a || !b) return pic(channel, size);
  const small = Math.round(size * 0.7);
  return (
    <View style={{ width: size, height: size }}>
      {pic(a, small)}
      {pic(b, small, styles.second)}
    </View>
  );
}

const styles = StyleSheet.create({
  pic: { backgroundColor: "#222" },
  blank: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#33313a",
  },
  initial: { color: "#fff", fontWeight: "700" },
  second: {
    position: "absolute",
    right: 0,
    bottom: 0,
    borderWidth: 1.5,
    borderColor: "#000",
  },
});
