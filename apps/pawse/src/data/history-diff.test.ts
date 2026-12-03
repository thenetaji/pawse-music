import { playedSince } from "./history-diff";

describe("playedSince", () => {
  it("has nothing new on the first read", () => {
    expect(playedSince(["a", "b"], [])).toEqual([]);
  });

  it("finds songs played on top of the old list", () => {
    expect(playedSince(["x", "y", "a", "b", "c"], ["a", "b", "c"])).toEqual([
      0, 1,
    ]);
  });

  it("counts an old song played again", () => {
    // b was played again, so it moved to the top; a is where the old list resumes.
    expect(playedSince(["b", "a", "c"], ["a", "b", "c"])).toEqual([0]);
  });

  it("counts the old top song played again", () => {
    expect(playedSince(["x", "a", "b", "c"], ["a", "b", "c"])).toEqual([0]);
    expect(playedSince(["a", "x", "b", "c"], ["a", "b", "c"])).toEqual([0, 1]);
  });

  it("sees nothing when nothing changed", () => {
    expect(playedSince(["a", "b"], ["a", "b"])).toEqual([]);
  });
});
