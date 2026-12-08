import {
  downloadStatus,
  matchesDownload,
  problemText,
  sortDownloads,
} from "./download-status";

const row = (title: string, bytes: number, addedAt: number) => ({
  track: { title, artists: [{ name: "Artist" }] },
  bytes,
  addedAt,
});

describe("download status", () => {
  it("names the reason a download failed", () => {
    expect(problemText("fetch failed: offline")).toBe("No connection");
    expect(problemText("HTTP 403")).toBe("YouTube refused this one");
    expect(problemText("ENOSPC: no space left")).toBe(
      "Not enough space on the phone",
    );
    expect(problemText(undefined)).toBe("Couldn't save");
  });

  it("says what a waiting download is waiting for", () => {
    const q = { state: "queued" as const };
    expect(downloadStatus({ ...q, waiting: "wifi" }, 0)).toBe(
      "Waiting for Wi-Fi",
    );
    expect(downloadStatus({ ...q, waiting: "offline" }, 0)).toBe(
      "Waiting for a connection",
    );
    expect(downloadStatus(q, 0)).toBe("Waiting in line");
    expect(downloadStatus({ state: "downloading" }, 0.456)).toBe("Saving 46%");
    expect(downloadStatus({ state: "error", error: "timeout" }, 0)).toBe(
      "No connection · tap to retry",
    );
  });

  it("sorts without changing the list it was given", () => {
    const list = [row("b", 5, 1), row("a", 9, 3), row("c", 1, 2)];
    expect(sortDownloads(list, "newest").map((r) => r.track.title)).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(sortDownloads(list, "title").map((r) => r.track.title)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(sortDownloads(list, "size").map((r) => r.track.title)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(list[0].track.title).toBe("b");
  });

  it("searches title, artist and album", () => {
    const e = {
      track: {
        title: "Blue",
        artists: [{ name: "Joni Mitchell" }],
        album: { title: "Court" },
      },
    };
    expect(matchesDownload(e, "joni")).toBe(true);
    expect(matchesDownload(e, "court")).toBe(true);
    expect(matchesDownload(e, "zzz")).toBe(false);
    expect(matchesDownload(e, "  ")).toBe(true);
  });
});
