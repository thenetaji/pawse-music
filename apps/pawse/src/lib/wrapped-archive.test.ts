import type { Wrapped } from "./wrapped";
import {
  archivedYears,
  archiveWrapped,
  mergeArchive,
  readArchive,
} from "./wrapped-archive";

const mockStore = new Map<string, string>();
jest.mock("../data/storage", () => ({
  kv: {
    getItem: (k: string) => mockStore.get(k) ?? null,
    setItem: (k: string, v: string) => void mockStore.set(k, v),
  },
}));
jest.mock("../data/journal", () => ({ allPlays: jest.fn(async () => []) }));

const wrapped = (year: number, minutes: number, art = 0): Wrapped =>
  ({
    year,
    minutes,
    topSongs: Array.from({ length: 5 }, (_, i) => ({
      key: `s${i}`,
      title: `S${i}`,
      artist: "A",
      plays: 1,
      minutes: 1,
      ...(i < art ? { art: "https://x" } : {}),
    })),
  }) as unknown as Wrapped;

beforeEach(() => mockStore.clear());

it("keeps the fuller copy of a year and never lets a thinner one replace it", () => {
  archiveWrapped(wrapped(2025, 900));
  archiveWrapped(wrapped(2025, 10));
  expect(readArchive()[2025].minutes).toBe(900);
  archiveWrapped(wrapped(2025, 950));
  expect(readArchive()[2025].minutes).toBe(950);
});

it("takes the copy with covers when the minutes match", () => {
  archiveWrapped(wrapped(2026, 500, 0));
  archiveWrapped(wrapped(2026, 500, 3));
  archiveWrapped(wrapped(2026, 500, 1));
  expect(readArchive()[2026].topSongs.filter((s) => s.art)).toHaveLength(3);
});

it("merges a backup's years, newest first", () => {
  archiveWrapped(wrapped(2026, 500));
  expect(
    mergeArchive({
      "2024": wrapped(2024, 300),
      "2026": wrapped(2026, 100),
      bad: {} as Wrapped,
    }),
  ).toBe(1);
  expect(archivedYears()).toEqual([2026, 2024]);
  expect(readArchive()[2026].minutes).toBe(500);
});
