import type { VideoAnswer } from "@pawse/innertube";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Spinner } from "../../components/spinner";
import { ytv } from "../../lib/engine";
import { haptic } from "../../lib/haptics";
import { display } from "../../lib/type";
import { startSummary, useSummaries } from "./ai-summary-store";
import { Panel } from "./watch-panels";

type Exchange = { question: string; answer?: VideoAnswer; failed?: boolean };

// YouTube writes markdown: "*   " starts a bullet, ** and * mark bold and italics.
const plain = (text: string) =>
  text
    .replace(/(^|\n)\*\s+/g, "$1• ")
    .replace(/\*\*/g, "")
    .replace(/\*/g, "");

/** The answer as text with its times tappable. */
function AnswerText({
  answer,
  onSeek,
}: {
  answer: VideoAnswer;
  onSeek: (sec: number) => void;
}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [i, l] of answer.links.entries()) {
    if (l.start < at) continue;
    parts.push(plain(answer.text.slice(at, l.start)));
    parts.push(
      <Text key={i} style={styles.stamp} onPress={() => onSeek(l.sec)}>
        {answer.text.slice(l.start, l.start + l.length)}
      </Text>,
    );
    at = l.start + l.length;
  }
  parts.push(plain(answer.text.slice(at)));
  return <Text style={styles.answer}>{parts}</Text>;
}

export function SummaryPanel({
  id,
  onSeek,
  onClose,
}: {
  id: string;
  onSeek: (sec: number) => void;
  onClose: () => void;
}) {
  const job = useSummaries((s) => s[id]);
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [text, setText] = useState("");
  const scroll = useRef<ScrollView>(null);
  const asking = exchanges.some((x) => !x.answer && !x.failed);

  // The job runs in the store, so it carries on when this sheet closes.
  useEffect(() => startSummary(id), [id]);

  const ask = async (typed?: string) => {
    const question = (typed ?? text).trim();
    if (!question || asking) return;
    haptic.light();
    setText("");
    setExchanges((list) => [...list, { question }]);
    const answer = await ytv.ask(id, question).catch(() => null);
    setExchanges((list) =>
      list.map((x) =>
        x.question === question && !x.answer && !x.failed
          ? answer
            ? { ...x, answer }
            : { ...x, failed: true }
          : x,
      ),
    );
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };

  const last = [...exchanges].reverse().find((x) => x.answer)?.answer;
  const suggestions = (last ?? (job?.state === "done" ? job.answer : undefined))
    ?.suggestions;

  return (
    <Panel title="Summary" onClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          {job?.state === "done" ? (
            <>
              <AnswerText answer={job.answer} onSeek={onSeek} />
              <Text style={styles.small}>
                From YouTube. AI can make mistakes.
              </Text>
            </>
          ) : job?.state === "failed" ? (
            <Text style={styles.note}>
              YouTube has no summary for this video.
            </Text>
          ) : (
            <View style={styles.working}>
              <Spinner size={20} />
              <Text style={styles.note}>Asking YouTube</Text>
            </View>
          )}

          {exchanges.map((x, i) => (
            <View key={i} style={styles.exchange}>
              <Text style={styles.question}>{x.question}</Text>
              {x.answer ? (
                <AnswerText answer={x.answer} onSeek={onSeek} />
              ) : x.failed ? (
                <Text style={styles.note}>Couldn’t answer that.</Text>
              ) : (
                <Spinner size={16} />
              )}
            </View>
          ))}

          {suggestions?.length && !asking ? (
            <View style={styles.chips}>
              {suggestions.map((q) => (
                <Pressable key={q} onPress={() => ask(q)} style={styles.chip}>
                  <Text style={styles.chipText}>{q}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
        <View style={styles.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => ask()}
            returnKeyType="send"
            placeholder="Ask this video"
            placeholderTextColor="rgba(255,255,255,0.4)"
            selectionColor="#fff"
            maxLength={200}
            style={styles.input}
          />
          <Pressable
            onPress={() => ask()}
            disabled={!text.trim() || asking}
            style={[styles.button, (!text.trim() || asking) && styles.off]}
          >
            <Text style={styles.buttonText}>Ask</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Panel>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, paddingBottom: 24, gap: 14 },
  working: { flexDirection: "row", alignItems: "center", gap: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  chipText: { color: "#fff", fontSize: 13 },
  note: { color: "rgba(255,255,255,0.7)", fontSize: 14, lineHeight: 20 },
  small: { color: "rgba(255,255,255,0.45)", fontSize: 12 },
  exchange: { gap: 6 },
  question: { color: "#fff", fontSize: 15, ...display("800") },
  answer: { color: "rgba(255,255,255,0.9)", fontSize: 15, lineHeight: 21 },
  stamp: { color: "#3EA6FF" },
  inputRow: {
    flexDirection: "row",
    gap: 8,
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.12)",
  },
  input: {
    flex: 1,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    color: "#fff",
    fontSize: 15,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  button: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  buttonText: { color: "#000", fontSize: 14, ...display("800") },
  off: { opacity: 0.4 },
});
