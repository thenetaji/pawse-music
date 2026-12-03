import { strToU8, zipSync } from "fflate";

import {
  filesFromZip,
  isZip,
  LIBRARY_FILE,
  PAST_PLAYS_FILE,
  pickPastPlaysFile,
} from "./unzip";

const csv = "Song Name,Event Start Timestamp\nA,2026-01-01T00:00:00Z\n";

describe("filesFromZip", () => {
  it("finds Apple's Play Activity inside the zip inside the zip", () => {
    const inner = zipSync({
      "Apple_Media_Services/Apple Music Activity/Apple Music Play Activity.csv":
        strToU8(csv),
      "Apple_Media_Services/Apple Music Activity/Apple Music - Play History Daily Tracks.csv":
        strToU8("x"),
      "Apple_Media_Services/.DS_Store": strToU8("junk"),
    });
    const outer = zipSync({
      "Apple Media Services information/Apple_Media_Services.zip": inner,
      "__MACOSX/._Apple_Media_Services.zip": strToU8("junk"),
    });
    expect(isZip(outer)).toBe(true);
    const files = filesFromZip(outer, (p) => PAST_PLAYS_FILE.apple.test(p));
    expect(files.map((f) => f.name)).toEqual(["Apple Music Play Activity.csv"]);
    expect(new TextDecoder().decode(files[0].bytes)).toBe(csv);
  });

  it("prefers Takeout's JSON history over the HTML one", () => {
    const zip = zipSync({
      "Takeout/YouTube and YouTube Music/history/watch-history.html":
        strToU8("<html></html>"),
      "Takeout/YouTube and YouTube Music/history/watch-history.json":
        strToU8("[]"),
    });
    const hit = pickPastPlaysFile(
      filesFromZip(zip, (p) => PAST_PLAYS_FILE.youtube.test(p)),
      "youtube",
    );
    expect(hit?.name).toBe("watch-history.json");
  });

  it("reads only library files from a full Takeout", () => {
    const zip = zipSync({
      "Takeout/YouTube and YouTube Music/playlists/Road trip-videos.csv":
        strToU8("Video ID\nabc\n"),
      "Takeout/YouTube and YouTube Music/music (library and uploads)/music library songs.csv":
        strToU8("Video ID\nabc\n"),
      "Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv":
        strToU8("Channel Id\n"),
      "Takeout/archive_browser.html": strToU8("<html>"),
    });
    const names = filesFromZip(zip, (p) => LIBRARY_FILE.test(p))
      .map((f) => f.name)
      .sort();
    expect(names).toEqual(["Road trip-videos.csv", "music library songs.csv"]);
  });
});
