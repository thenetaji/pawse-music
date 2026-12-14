import {
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";

import { clock } from "../../components/video-card";
import { haptic } from "../../lib/haptics";
import { chipStyles } from "./quality-chip";

/** "● Best part · 0:48": jumps to the song's most replayed part, the pink mark on the wire. */
export function BestPartChip({
  at,
  onSeek,
  style,
}: {
  at?: number;
  onSeek: (sec: number) => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (at === undefined) return null;
  return (
    <Pressable
      onPress={() => {
        haptic.light();
        onSeek(at);
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={`Jump to the best part, at ${clock(Math.floor(at))}`}
      style={[chipStyles.pill, style]}
    >
      <View style={styles.dot} />
      <Text style={chipStyles.label}>Best part · {clock(Math.floor(at))}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#FF1684" },
});
