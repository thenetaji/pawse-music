import type { Track } from "@pawse/music-core";

import {
  BackupError,
  makeBackup,
  mergeBackup,
  parseBackup,
} from "./backup-format";
import {
  DEFAULT_SETTINGS,
  type LibraryData,
  mergeLikes,
  parsePlaylistId,
} from "./library-model";

const t = (id: string): Track => ({
  id,
  source: "youtube",
  title: id,
  artists: [{ name: "A" }],
  thumbnails: [],
});
const lib = (p: Partial<LibraryData> = {}): LibraryData => ({
  liked: [],
  playlists: [],
  history: [],
  settings: DEFAULT_SETTINGS,
  recentSearches: [],
  savedAlbums: [],
  followedArtists: [],
  ytPlaylists: [],
  likedRemoteIds: [],
  syncedAt: 0,
  disliked: [],
  ...p,
});

describe("backup", () => {
  it("round-trips without cookies and merges without duplicates", () => {
    const mine = lib({
      liked: [t("a")],
      settings: {
        ...DEFAULT_SETTINGS,
        cookies: "SAPISID=x",
        accountName: "me",
      },
      history: [{ track: t("a"), at: 1 }],
    });
    const file = JSON.parse(JSON.stringify(makeBackup(mine)));
    expect(file.settings.cookies).toBeUndefined();
    expect(file.settings.accountName).toBeUndefined();
    const other = parseBackup({
      ...file,
      liked: [t("a"), t("b")],
      history: [
        { track: t("a"), at: 1 },
        { track: t("b"), at: 2 },
      ],
      playlists: [
        { id: "p", title: "P", tracks: [t("b")], createdAt: 1, updatedAt: 1 },
      ],
      settings: { ...file.settings, quality: "saver", catColor: "pink" },
    });
    const { data, added } = mergeBackup(mine, other);
    expect(added).toEqual({ liked: 1, playlists: 1, plays: 1 });
    expect(data.liked?.map((x) => x.id)).toEqual(["a", "b"]);
    expect(data.history?.map((x) => x.at)).toEqual([2, 1]);
    expect(data.settings).toMatchObject({
      cookies: "SAPISID=x",
      quality: "saver",
      catColor: "orange",
    });
  });

  it("rejects foreign files and drops malformed rows", () => {
    expect(() => parseBackup({ liked: [] })).toThrow(BackupError);
    expect(() => parseBackup({ format: "pawse.library", version: 99 })).toThrow(
      /newer/,
    );
    const b = parseBackup({
      format: "pawse.library",
      version: 1,
      liked: [t("ok"), { id: 5 }, { ...t("bad"), source: "spotify" }, null],
      history: [{ track: t("x") }, { track: { nope: 1 }, at: 3 }],
    });
    expect(b.liked.map((x) => x.id)).toEqual(["ok"]);
    expect(b.history).toEqual([]);
  });

  it("reads backups exported before the rename and writes the new format", () => {
    const b = parseBackup({
      format: "flow.library",
      version: 1,
      liked: [t("old")],
    });
    expect(b.format).toBe("pawse.library");
    expect(b.liked.map((x) => x.id)).toEqual(["old"]);
    expect(() => parseBackup({ format: "other.library", version: 1 })).toThrow(
      BackupError,
    );
  });

  it("keeps what a sorted playlist follows and drops a bad link", () => {
    const good = {
      id: "p",
      title: "Liked · Chill",
      tracks: [t("a")],
      createdAt: 1,
      updatedAt: 1,
      sortedFrom: { sourceId: "liked", by: "mood", group: "chill" },
    };
    const parsed = parseBackup({
      ...JSON.parse(JSON.stringify(makeBackup(lib()))),
      playlists: [
        good,
        { ...good, id: "q", sortedFrom: { ...good.sortedFrom, by: "year" } },
      ],
    });
    expect(parsed.playlists[0].sortedFrom).toEqual(good.sortedFrom);
    expect(parsed.playlists[1].sortedFrom).toBeUndefined();
  });
});

describe("library model", () => {
  it("parses playlist links and ids", () => {
    for (const [input, id] of [
      [
        "https://music.youtube.com/playlist?list=PLabc_DEF-123",
        "PLabc_DEF-123",
      ],
      ["https://www.youtube.com/watch?v=xyz&list=OLAK5uy_k1", "OLAK5uy_k1"],
      ["https://music.youtube.com/browse/VLPLabc", "PLabc"],
      ["VLRDCLAK5uy_x", "RDCLAK5uy_x"],
      ["list=PLq", "PLq"],
      ["PLq", "PLq"],
    ])
      expect(parsePlaylistId(input)).toBe(id);
    expect(parsePlaylistId("hello")).toBeUndefined();
  });

  it("merges likes: local order kept, new remote likes on top, remote unlikes dropped", () => {
    const merged = mergeLikes(
      [t("new"), t("a"), t("gone")],
      [t("b"), t("a")],
      ["a", "gone"],
    );
    expect(merged.map((x) => x.id)).toEqual(["b", "new", "a"]);
  });

  it("does not reorder likes the phone already has when YouTube lists them differently", () => {
    const merged = mergeLikes(
      [t("c"), t("b"), t("a")],
      [t("a"), t("c"), t("b")],
      ["a", "b", "c"],
    );
    expect(merged.map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("repairs a shuffled list once by taking YouTube's order, keeping likes made only here on top", () => {
    const merged = mergeLikes(
      [t("a"), t("mine"), t("c"), t("b")],
      [t("b"), t("c"), t("a")],
      ["a", "b", "c"],
      true,
    );
    expect(merged.map((x) => x.id)).toEqual(["mine", "b", "c", "a"]);
  });

  it("takes YouTube's order on the first sync", () => {
    const merged = mergeLikes([], [t("b"), t("a")], []);
    expect(merged.map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("keeps likes when YouTube's list suddenly misses many of them", () => {
    const many = Array.from({ length: 20 }, (_, i) => t(`x${i}`));
    const merged = mergeLikes(
      [...many, t("a")],
      [t("a")],
      [...many.map((x) => x.id), "a"],
    );
    expect(merged).toHaveLength(21);
  });
});
