import { bestFromHeat } from "./heat";

const points = Array.from({ length: 100 }, (_, i) =>
  i === 0 ? 1 : i === 50 ? 0.9 : i === 20 ? 0.6 : 0.2,
);

test("bestFromHeat takes the labelled moment in the hottest slice, never the opening", () => {
  expect(
    bestFromHeat({ points, peaks: [1, 41, 101], durationSec: 200 }, 200),
  ).toBe(101);
  expect(
    bestFromHeat({ points, peaks: [1], durationSec: 200 }, 200),
  ).toBeUndefined();
  expect(bestFromHeat(undefined, 200)).toBeUndefined();
});

test("bestFromHeat falls back to the graph's own length", () => {
  expect(bestFromHeat({ points, peaks: [41, 101], durationSec: 200 })).toBe(
    101,
  );
});
