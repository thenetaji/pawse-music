import { ScrollView, StyleSheet, Text, View } from "react-native";

import { CheckGlyph, PlaylistGlyph } from "../../components/glyphs";
import { Chip, PressScale } from "../../components/ui";
import { GROUP_BYS, type GroupBy } from "../../data/library-model";
import type { Section } from "../../data/sort-groups";
import type { SortJob } from "../../data/sort-jobs";
import { count } from "../../lib/plural";
import { display } from "../../lib/type";
import { PlayGlyph } from "../now-playing/icons";

const LABELS: Record<GroupBy, string> = {
  mood: "By mood",
  era: "By era",
  language: "By language",
};

export function GroupByBar({
  by,
  accent,
  job,
  incognito,
  onChange,
  onStop,
  onResume,
}: {
  by: GroupBy | undefined;
  accent: string;
  job: SortJob | undefined;
  incognito: boolean;
  onChange: (by: GroupBy | undefined) => void;
  onStop: () => void;
  onResume: () => void;
}) {
  const choices: [GroupBy | undefined, string][] = [
    [undefined, "All songs"],
    ...GROUP_BYS.map((g): [GroupBy, string] => [g, LABELS[g]]),
  ];
  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.bleed}
        contentContainerStyle={styles.chips}
      >
        {choices.map(([id, label]) => (
          <Chip
            key={label}
            label={label}
            on={id === by}
            accent="#fff"
            onPress={() => onChange(id)}
          />
        ))}
      </ScrollView>
      {by ? (
        <Progress
          job={job}
          accent={accent}
          incognito={incognito}
          onStop={onStop}
          onResume={onResume}
        />
      ) : null}
    </View>
  );
}

function Progress({
  job,
  accent,
  incognito,
  onStop,
  onResume,
}: {
  job: SortJob | undefined;
  accent: string;
  incognito: boolean;
  onStop: () => void;
  onResume: () => void;
}) {
  if (!job || job.state === "done") return null;
  if (job.state === "paused" && incognito)
    return (
      <Text style={styles.note}>
        Incognito is on, so Pawse sorts with what it already knows.
      </Text>
    );
  const working = job.state !== "paused";
  const at = job.state === "queued" ? 0 : job.done / Math.max(1, job.total);
  return (
    <View style={styles.progress}>
      <View style={styles.progressRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.note}>
            {job.state === "queued"
              ? "Waiting for another list to finish"
              : `${working ? "Sorting" : "Paused"} · ${job.done} of ${job.total}`}
          </Text>
          <Text style={styles.hint}>
            {working
              ? "Goes on while you use Pawse or music plays."
              : "Picks up where it stopped."}
          </Text>
        </View>
        <PressScale
          hitSlop={8}
          onPress={working ? onStop : onResume}
          style={styles.action}
        >
          <Text style={styles.actionText}>{working ? "Stop" : "Resume"}</Text>
        </PressScale>
      </View>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            { width: `${Math.round(at * 100)}%`, backgroundColor: accent },
          ]}
        />
      </View>
    </View>
  );
}

export function SectionHead({
  section,
  saved,
  onPlay,
  onSave,
}: {
  section: Section;
  saved: boolean;
  onPlay: () => void;
  onSave: () => void;
}) {
  return (
    <View style={styles.head}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.headTitle} numberOfLines={1}>
          {section.label}
        </Text>
        <Text style={styles.headCount}>
          {count(section.tracks.length, "song")}
        </Text>
      </View>
      <PressScale
        onPress={onSave}
        accessibilityLabel={
          saved ? `Update the ${section.label} playlist` : "Save as playlist"
        }
        style={styles.headBtn}
      >
        {saved ? (
          <CheckGlyph size={18} weight={2.4} color="#fff" />
        ) : (
          <PlaylistGlyph size={18} weight={2.2} color="#fff" />
        )}
      </PressScale>
      <PressScale
        onPress={onPlay}
        accessibilityLabel={`Play ${section.label}, smooth`}
        style={[styles.headBtn, styles.headPlay]}
      >
        <PlayGlyph size={16} color="#000" />
      </PressScale>
    </View>
  );
}

const styles = StyleSheet.create({
  // Runs to the screen's edges, past the header's padding.
  bleed: { marginHorizontal: -20 },
  chips: { gap: 8, paddingHorizontal: 20 },
  progress: {
    marginTop: 12,
    padding: 14,
    gap: 12,
    borderRadius: 18,
    borderCurve: "continuous",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  note: { color: "#fff", fontSize: 14.5, fontWeight: "600" },
  hint: { color: "rgba(255,255,255,0.6)", fontSize: 13, marginTop: 2 },
  action: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 17,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  actionText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  track: {
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  fill: { height: 3, borderRadius: 2 },
  wrap: { alignSelf: "stretch", marginTop: 14 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 22,
    paddingBottom: 6,
  },
  headTitle: {
    color: "#fff",
    fontSize: 20,
    ...display("800"),
    letterSpacing: -0.3,
  },
  headCount: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 1,
  },
  headBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  headPlay: { backgroundColor: "#fff" },
});
