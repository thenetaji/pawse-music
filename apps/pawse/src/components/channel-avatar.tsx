import { bestThumbnail, type VideoItem } from "@pawse/music-core";
import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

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
  const pic = (avatar: Channel["avatar"], px: number, style?: object) => (
    <Image
      source={avatar && bestThumbnail(avatar, 88)}
      style={[
        styles.pic,
        { width: px, height: px, borderRadius: px / 2 },
        style,
      ]}
    />
  );
  if (!a || !b) return pic(channel.avatar, size);
  const small = Math.round(size * 0.7);
  return (
    <View style={{ width: size, height: size }}>
      {pic(a.avatar, small)}
      {pic(b.avatar, small, styles.second)}
    </View>
  );
}

const styles = StyleSheet.create({
  pic: { backgroundColor: "#222" },
  second: {
    position: "absolute",
    right: 0,
    bottom: 0,
    borderWidth: 1.5,
    borderColor: "#000",
  },
});
