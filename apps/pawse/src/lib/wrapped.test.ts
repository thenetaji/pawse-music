import type { JournalPlay } from "../data/journal-types";
import { dedupePlays, songKey, summarise, wrappedYear } from "./wrapped";

const at = (m: number, d: number, h = 12) => new Date(2026, m, d, h).getTime();
const play = (p: Partial<JournalPlay>): JournalPlay => ({
  trackId: "v1",
  source: "youtube",
  title: "Song",
  artists: ["Artist"],
  startedAt: at(0, 1),
  listenedMs: 180_000,
  ended: "finished",
  origin: "pawse",
  ...p,
});

describe("dedupePlays", () => {
  it("drops the Takeout copy of a play Pawse reported", () => {
    const out = dedupePlays([
      play({ origin: "pawse" }),
      play({ origin: "ytm-takeout", startedAt: at(0, 1) + 60_000 }),
      play({ origin: "ytm-takeout", startedAt: at(0, 3) }),
    ]);
    expect(out.map((p) => p.origin)).toEqual(["pawse", "ytm-takeout"]);
  });

  it("lets Takeout's exact play replace a rough history one", () => {
    const out = dedupePlays([
      play({ origin: "ytm-history", startedAt: at(0, 1, 9) }),
      play({ origin: "ytm-takeout", startedAt: at(0, 1, 20) }),
    ]);
    expect(out.map((p) => p.origin)).toEqual(["ytm-takeout"]);
  });
});

describe("songKey", () => {
  it("matches a YouTube upload with Apple's title", () => {
    expect(
      songKey({
        title: "Blinding Lights (Official Video)",
        artists: ["The Weeknd"],
      }),
    ).toBe(songKey({ title: "Blinding Lights", artists: ["The Weeknd"] }));
  });
});

describe("summarise", () => {
  it("adds up a year across sources", () => {
    const w = summarise(
      [
        play({ startedAt: at(2, 1, 23) }),
        play({ startedAt: at(2, 1, 23) + 200_000 }),
        play({ startedAt: at(2, 2, 23) }),
        play({
          trackId: "",
          source: "import",
          origin: "apple-music",
          title: "Other",
          artists: ["Someone"],
          startedAt: at(5, 1, 1),
        }),
        play({ startedAt: at(2, 3), listenedMs: 5_000 }),
        play({ startedAt: new Date(2025, 11, 31).getTime() }),
      ],
      2026,
    );
    expect(w.plays).toBe(4);
    expect(Math.round(w.minutes)).toBe(12);
    expect(w.topSongs[0]).toMatchObject({ title: "Song", plays: 3 });
    expect(w.topMonth).toBe(2);
    expect(w.personality).toBe("night owl");
    expect(w.streak).toBe(3);
    expect(w.onRepeat).toMatchObject({ title: "Song", plays: 2 });
    expect(w.firstSong?.title).toBe("Song");
    expect(Math.round(w.sources["apple-music"] ?? 0)).toBe(3);
  });
});

describe("wrappedYear", () => {
  it("is open in December and the first week of January", () => {
    expect(wrappedYear(new Date(2026, 11, 3))).toBe(2026);
    expect(wrappedYear(new Date(2027, 0, 5))).toBe(2026);
    expect(wrappedYear(new Date(2026, 6, 1))).toBeUndefined();
  });
});
