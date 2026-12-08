// Copies the newest entries of CHANGELOG.md into the app, so "What's new" works offline.
// Run by `pnpm ota` and before a tagged build.
import { readFileSync, writeFileSync } from "node:fs";

const KEEP = 25;
const root = new URL("../", import.meta.url);
const md = readFileSync(new URL("CHANGELOG.md", root), "utf8");
const heads = [...md.matchAll(/^## \[/gm)].map((m) => m.index);
const end = heads[KEEP] ?? md.length;
const body = md.slice(heads[0] ?? 0, end).trimEnd() + "\n";
writeFileSync(
  new URL("src/data/changelog.generated.ts", root),
  `// Written by scripts/changelog.mjs from CHANGELOG.md; do not edit.\nexport const CHANGELOG_MD = ${JSON.stringify(body)};\n`,
);
