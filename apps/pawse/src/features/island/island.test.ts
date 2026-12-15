import { getProgress, onPlayerEvent, usePlayerStore } from "@pawse/player";
import { AppState } from "react-native";

import { PawseActivity } from "../../../modules/pawse-activity";
import { startIslandController } from "./island";

jest.mock("@pawse/music-core", () => ({ artistLine: () => "Artist", bestThumbnail: () => undefined }));
jest.mock("@pawse/player", () => ({
  usePlayerStore: require("zustand/vanilla").createStore(() => ({})),
  getProgress: jest.fn(),
  onPlayerEvent: jest.fn(() => jest.fn()),
  player: { next: jest.fn(), previous: jest.fn(), toggle: jest.fn() },
}));
jest.mock("../../../modules/pawse-activity", () => ({
  PawseActivity: {
    available: true,
    isSupported: () => true,
    start: jest.fn(async () => true),
    update: jest.fn(async () => true),
    end: jest.fn(async () => undefined),
    setArtwork: jest.fn(async () => null),
    onAction: jest.fn(() => jest.fn()),
  },
}));
jest.mock("../../data/library", () => ({
  useLibrary: {
    getState: () => ({ settings: { pawseIsland: true }, isLiked: () => false, isDisliked: () => false }),
    subscribe: () => jest.fn(),
  },
}));
jest.mock("../../lib/artwork", () => ({ prepareArtwork: async () => null }));
jest.mock("../../lib/settings", () => ({ getSetting: (_key: string, fallback: unknown) => fallback }));
jest.mock("../../lib/vibe", () => ({ songVibe: () => "groove" }));
jest.mock("../cat/island-peek", () => ({ islandPet: () => null }));
jest.mock("../now-playing/now-palette", () => ({
  readable: (color: string) => color,
  useNowPalette: { getState: () => ({ palette: { accent: "#FFFFFF" } }), subscribe: () => jest.fn() },
}));
jest.mock("./glow", () => ({ moodGlow: () => null }));

const track = (id: string) => ({ id, title: id, artists: [], durationSec: 300 });
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
let stop: (() => void) | undefined;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-12-15T12:00:00Z"));
  jest.clearAllMocks();
  jest.spyOn(AppState, "addEventListener").mockReturnValue({ remove: jest.fn() });
  usePlayerStore.setState({ tracks: [track("one"), track("two")], index: 0, status: "playing", repeat: "off", radio: false } as never);
  jest.mocked(getProgress).mockReturnValue({ position: 100, duration: 300, buffered: 300 });
});

afterEach(() => {
  stop?.();
  stop = undefined;
  jest.useRealTimers();
});

it("keeps the actual position when the controller starts during a song", async () => {
  stop = startIslandController();
  await flush();
  const state = jest.mocked(PawseActivity.start).mock.calls[0][0];
  expect(state.start).toBe(Date.now() - 100_000);
  expect(state.end).toBe(Date.now() + 200_000);
});

it("uses a forward seek immediately, even during a song handoff", async () => {
  stop = startIslandController();
  await flush();
  usePlayerStore.setState({ index: 1 });
  await flush();
  jest.mocked(getProgress).mockReturnValue({ position: 180, duration: 300, buffered: 300 });
  const seek = jest.mocked(onPlayerEvent).mock.calls.find(([name]) => name === "seeked")?.[1];
  seek?.();
  await jest.advanceTimersByTimeAsync(400);
  const state = jest.mocked(PawseActivity.update).mock.calls.at(-1)?.[0];
  expect(state?.start).toBe(Date.now() - 180_000);
});

it("guards old progress only briefly after a song change", async () => {
  stop = startIslandController();
  await flush();
  usePlayerStore.setState({ index: 1 });
  await flush();
  const first = jest.mocked(PawseActivity.update).mock.calls.at(-1)?.[0];
  expect(first?.title).toBe("two");
  expect(first?.start).toBe(Date.now() - 1000);
  jest.mocked(getProgress).mockReturnValue({ position: 25, duration: 300, buffered: 300 });
  await jest.advanceTimersByTimeAsync(4000);
  expect(jest.mocked(PawseActivity.update).mock.calls.at(-1)?.[0].start).toBe(Date.now() - 25_000);
});

it("refreshes the last position before backgrounding and again on return", async () => {
  stop = startIslandController();
  await flush();
  const change = jest.mocked(AppState.addEventListener).mock.calls[0][1];
  jest.mocked(getProgress).mockReturnValue({ position: 150, duration: 300, buffered: 300 });
  change("background");
  await flush();
  expect(jest.mocked(PawseActivity.update).mock.calls.at(-1)?.[0].start).toBe(Date.now() - 150_000);
  const count = jest.mocked(PawseActivity.update).mock.calls.length;
  change("active");
  await flush();
  expect(jest.mocked(PawseActivity.update).mock.calls.length).toBeGreaterThan(count);
});

it("periodically resends an unchanged timeline instead of deduplicating forever", async () => {
  jest.mocked(getProgress).mockImplementation(() => ({ position: 100 + (Date.now() - Date.parse("2026-12-15T12:00:00Z")) / 1000, duration: 300, buffered: 300 }));
  stop = startIslandController();
  await flush();
  await jest.advanceTimersByTimeAsync(5000);
  jest.mocked(PawseActivity.update).mockClear();
  await jest.advanceTimersByTimeAsync(55_000);
  expect(PawseActivity.update).toHaveBeenCalled();
});
