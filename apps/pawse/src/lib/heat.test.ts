import { bestFromHeat } from "./heat";

// Opening spike, a fade, then a hump that climbs from 40 % and peaks at 60 % of a 200 s song.
const hump = Array.from({ length: 100 }, (_, i) =>
  i === 0 ? 1 : i < 40 ? 0.4 : i <= 60 ? 0.4 + (i - 40) * 0.025 : 0.3,
);

test("bestFromHeat takes the label that leads into the peak, not one elsewhere", () => {
  const heat = { points: hump, peaks: [1, 30, 84, 150], durationSec: 200 };
  expect(bestFromHeat(heat, 200)).toBe(84);
});

test("bestFromHeat finds the climb itself when no label leads into the peak", () => {
  const at = bestFromHeat({ points: hump, peaks: [], durationSec: 200 }, 200);
  expect(at).toBeGreaterThan(100);
  expect(at).toBeLessThanOrEqual(120);
});

test("bestFromHeat gives nothing for a graph that only fades, whatever its labels", () => {
  const fade = Array.from({ length: 100 }, (_, i) =>
    i === 0 ? 1 : 0.7 - i * 0.006,
  );
  expect(
    bestFromHeat({ points: fade, peaks: [2, 165], durationSec: 243 }, 243),
  ).toBeUndefined();
  expect(bestFromHeat(undefined, 200)).toBeUndefined();
});

test("bestFromHeat falls back to the graph's own length", () => {
  expect(bestFromHeat({ points: hump, peaks: [84], durationSec: 200 })).toBe(
    84,
  );
});
