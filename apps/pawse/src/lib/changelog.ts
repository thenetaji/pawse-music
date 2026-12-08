export type Release = { version: string; date?: string; items: string[] };

/** Reads the "## [1.2.3] - date" sections of a Keep a Changelog file, with each "- " line as one item. */
export function parseChangelog(md: string): Release[] {
  const out: Release[] = [];
  for (const line of md.split("\n")) {
    const head = /^##\s+\[([^\]]+)\](?:\s+-\s+(\S+))?/.exec(line);
    if (head) {
      out.push({ version: head[1], date: head[2], items: [] });
      continue;
    }
    const cur = out[out.length - 1];
    if (!cur) continue;
    const bullet = /^-\s+(.*)$/.exec(line);
    if (bullet) cur.items.push(bullet[1].trim());
    else if (/^\s+\S/.test(line) && cur.items.length)
      cur.items[cur.items.length - 1] += ` ${line.trim()}`;
  }
  return out.filter((r) => r.items.length);
}

/** Splits a line into plain and **bold** parts; links keep only their text. */
export function inlineParts(text: string): { text: string; bold: boolean }[] {
  const plain = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`/g, "");
  return plain
    .split("**")
    .map((t, i) => ({ text: t, bold: i % 2 === 1 }))
    .filter((p) => p.text);
}
