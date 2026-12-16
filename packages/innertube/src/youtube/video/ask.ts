// YouTube's "Ask" panel (PAyouchat): the same request its suggested-question chips send.

export interface VideoAnswer {
  /** The answer as YouTube writes it: markdown bullets and times in brackets. */
  text: string;
  /** Spans of `text` that jump to a moment in the video. */
  links: { start: number; length: number; sec: number }[];
  /** Follow-up questions YouTube suggests. */
  suggestions: string[];
}

const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};

const field = (no: number, value: number | string | number[]): number[] => {
  if (typeof value === "number") return [...varint(no << 3), ...varint(value)];
  const bytes =
    typeof value === "string" ? [...new TextEncoder().encode(value)] : value;
  return [...varint((no << 3) | 2), ...varint(bytes.length), ...bytes];
};

const base64url = (bytes: number[]): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

export function askParams(videoId: string, question: string): string {
  const conversation = Math.floor(Math.random() * 2 ** 31);
  return base64url(
    field(162, [
      ...field(1, 1),
      ...field(2, videoId),
      ...field(3, question),
      ...field(5, [...field(1, conversation), ...field(2, 0), ...field(5, 4)]),
      ...field(10, ""),
    ]),
  );
}

function* walk(node: unknown, key: string): Generator<any> {
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node)) {
    if (k === key) yield v;
    yield* walk(v, key);
  }
}

/** The first answer in a get_panel reply, or null when YouTube sent none (signed out, or it failed). */
export function parseAnswer(json: unknown): VideoAnswer | null {
  for (const item of walk(json, "youChatItemViewModel")) {
    const text = item?.text?.content;
    if (typeof text !== "string" || !text.trim()) continue;
    // A failed request still answers, with this line and no times.
    if (/^Something went wrong/i.test(text.trim())) return null;
    const links = (item.text.commandRuns ?? []).flatMap((r: any) => {
      const sec = r?.onTap?.innertubeCommand?.watchEndpoint?.startTimeSeconds;
      return typeof r?.startIndex === "number" && typeof r?.length === "number"
        ? [{ start: r.startIndex, length: r.length, sec: sec ?? 0 }]
        : [];
    });
    const suggestions = [...walk(json, "chipData")]
      .flat()
      .map((c: any) => c?.text?.content)
      .filter((t): t is string => typeof t === "string");
    return { text, links, suggestions };
  }
  return null;
}
