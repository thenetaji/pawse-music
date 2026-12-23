import { customFeed, isCustomChip, topicsIn } from "./custom-feed";

const mockHome = jest.fn();
const mockTopic = jest.fn();
const mockSearch = jest.fn();
jest.mock("../data/clients", () => ({
  ytv: {
    home: (...a: unknown[]) => mockHome(...a),
    topic: (...a: unknown[]) => mockTopic(...a),
    search: (...a: unknown[]) => mockSearch(...a),
  },
}));

const video = (id: string) => ({
  type: "video",
  id,
  title: id,
  durationSec: 60,
  thumbnails: [],
});
const many = Array.from({ length: 10 }, (_, i) => video(`v${i}`));

describe("customFeed", () => {
  beforeEach(() => jest.resetAllMocks());

  it("mixes the topics and pages on", async () => {
    mockTopic.mockResolvedValue({ items: many, continuation: "next" });
    const feed = await customFeed("space, lo-fi");
    expect(mockTopic).toHaveBeenCalledWith(["space", "lo-fi"]);
    expect(feed.continuation).toBe("next");
    mockHome.mockResolvedValue({ items: many });
    await customFeed("space, lo-fi", undefined, "next");
    expect(mockHome).toHaveBeenCalledWith("next");
  });

  it("searches when little is popular, and keeps paging the search", async () => {
    mockTopic.mockResolvedValue({ items: [video("a")] });
    mockSearch.mockResolvedValue({
      items: [...many, { type: "channel", id: "c" }],
      continuation: "s2",
    });
    const feed = await customFeed("tiny topic");
    expect(feed.items).toHaveLength(10);
    await customFeed("tiny topic", undefined, feed.continuation);
    expect(mockSearch).toHaveBeenLastCalledWith("tiny topic", "s2");
  });

  it("uses the feed made on YouTube until something is typed here", async () => {
    mockHome.mockResolvedValue({ items: many });
    expect((await customFeed("", "chip")).items).toHaveLength(10);
    expect(mockHome).toHaveBeenCalledWith("chip");
    expect(await customFeed(" , ")).toEqual({ items: [] });
  });
});

it("knows YouTube's chip and splits what was typed", () => {
  expect(isCustomChip("Your custom feed")).toBe(true);
  expect(isCustomChip("Music")).toBe(false);
  expect(topicsIn("space, space;\n cooking ")).toEqual(["space", "cooking"]);
});
