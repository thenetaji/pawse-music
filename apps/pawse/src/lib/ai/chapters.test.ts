import { chaptersFromAnswer, mergeChapters } from "./chapters";

test("chapters are read from the times YouTube links in its answer", () => {
  const text =
    "Here are the chapters:\n*   0:00 - **Intro**\n*   (5:10) Setting up the rig.\n*   8:00: Costs\n*   12:30 – Wrap up";
  const link = (stamp: string, sec: number) => ({
    start: text.indexOf(stamp),
    length: stamp.length,
    sec,
  });
  const answer = {
    text,
    links: [
      link("0:00", 0),
      link("5:10", 310),
      link("8:00", 480),
      link("12:30", 750),
    ],
    suggestions: [],
  };
  expect(chaptersFromAnswer(answer, 1500)).toEqual([
    { startSec: 0, title: "Intro" },
    { startSec: 310, title: "Setting up the rig" },
    { startSec: 480, title: "Costs" },
    { startSec: 750, title: "Wrap up" },
  ]);
});

test("merged chapters start at zero and are spaced out", () => {
  const out = mergeChapters(
    [
      { startSec: 400, title: "B" },
      { startSec: 30, title: "A" },
      { startSec: 450, title: "Too close" },
      { startSec: 900, title: "C" },
      { startSec: 1300, title: "C" },
      { startSec: 1800, title: "D" },
    ],
    2400,
  );
  expect(out).toEqual([
    { startSec: 0, title: "A" },
    { startSec: 400, title: "B" },
    { startSec: 900, title: "C" },
    { startSec: 1800, title: "D" },
  ]);
});

test("fewer than three chapters are not shown", () => {
  expect(
    mergeChapters(
      [
        { startSec: 0, title: "A" },
        { startSec: 600, title: "B" },
      ],
      1500,
    ),
  ).toEqual([]);
});
