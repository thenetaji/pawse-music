import { StyleSheet, Text, View } from "react-native";

import { CHANGELOG_MD } from "../../data/changelog.generated";
import { inlineParts, parseChangelog } from "../../lib/changelog";
import { display } from "../../lib/type";

export const releases = parseChangelog(CHANGELOG_MD);

/** "Unreleased" is what the latest over-the-air update brought. */
export const releaseTitle = (version: string) =>
  version.toLowerCase() === "unreleased"
    ? "Latest update"
    : `Version ${version}`;

/** A release's changes as a bulleted list; **bold** in the changelog stays bold. */
export function ReleaseItems({
  items,
  compact,
}: {
  items: string[];
  compact?: boolean;
}) {
  return (
    <View style={compact ? styles.listTight : styles.list}>
      {items.map((item, i) => (
        <View key={i} style={[styles.bullet, compact && styles.bulletTight]}>
          <Text style={[styles.dot, compact && styles.dotSmall]}>•</Text>
          <Text style={[styles.item, compact && styles.itemSmall]}>
            {inlineParts(item).map((p, j) => (
              <Text key={j} style={p.bold ? styles.bold : undefined}>
                {p.text}
              </Text>
            ))}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12, marginTop: 4 },
  listTight: { gap: 10 },
  bullet: { flexDirection: "row", gap: 12 },
  bulletTight: { gap: 10 },
  dotSmall: { fontSize: 13, lineHeight: 19 },
  itemSmall: { fontSize: 13.5, lineHeight: 19 },
  dot: { color: "rgba(255,255,255,0.4)", fontSize: 15, lineHeight: 21 },
  item: {
    flex: 1,
    color: "rgba(255,255,255,0.82)",
    fontSize: 15,
    lineHeight: 21,
  },
  bold: { color: "#fff", ...display("700") },
});
