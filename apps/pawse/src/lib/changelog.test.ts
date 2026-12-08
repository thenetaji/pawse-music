import { inlineParts, parseChangelog } from "./changelog";

describe("changelog", () => {
  it("reads releases and their items, joining wrapped lines", () => {
    const md = [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "- First thing.",
      "- Second thing",
      "  that wraps.",
      "",
      "## [1.2.0] - 2026-12-01",
      "",
      "- **Bold** start.",
      "",
      "## [1.1.0] - 2026-11-01",
      "",
    ].join("\n");
    expect(parseChangelog(md)).toEqual([
      {
        version: "Unreleased",
        date: undefined,
        items: ["First thing.", "Second thing that wraps."],
      },
      { version: "1.2.0", date: "2026-12-01", items: ["**Bold** start."] },
    ]);
  });

  it("marks bold parts and drops link targets", () => {
    expect(inlineParts("A **big** [link](https://x.y) and `code`")).toEqual([
      { text: "A ", bold: false },
      { text: "big", bold: true },
      { text: " link and code", bold: false },
    ]);
  });
});
