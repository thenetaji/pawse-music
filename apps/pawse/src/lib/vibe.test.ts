import { clearlySad, songVibe } from "./vibe";

const t = (title: string, album?: string) => ({
  id: "x",
  source: "youtube" as const,
  title,
  artists: [{ name: "A" }],
  album: album ? { id: "a", title: album } : undefined,
  thumbnails: [],
});

describe("songVibe", () => {
  it("reads clear words in the title", () => {
    expect(songVibe(t("Blinding Lights (Ultra Slowed)"))).toBe("vibe");
    expect(songVibe(t("Starboy (Phonk Remix)"))).toBe("hype");
    expect(songVibe(t("Tum Hi Ho", "Aashiqui 2 - Dil"))).toBe("love");
    expect(songVibe(t("Someone Like You (Sad Version)"))).toBe("sad");
  });
  it("prefers the mood the queue came from", () => {
    expect(songVibe(t("Levitating"), "Workout")).toBe("hype");
    expect(songVibe(t("Levitating"), "Chill")).toBe("vibe");
  });
  it("keeps plain songs grooving", () => {
    expect(songVibe(t("Blinding Lights"))).toBe("groove");
    expect(songVibe(t("Shape of You"), "Quick picks")).toBe("groove");
  });
});

describe("song-specific emotion evidence", () => {
  it("keeps sad songs sad in a workout or party queue", () => {
    expect(songVibe(t("Someone Like You (Sad Version)"), "Workout")).toBe("sad");
    expect(songVibe(t("Goodbye (Dance Remix)"), "Party")).toBe("sad");
  });

  it("uses cached recording tags even when the title has no mood words", () => {
    expect(songVibe(t("Someone Like You"), "Workout", { tags: ["pop", "melancholic"] })).toBe("sad");
    expect(songVibe(t("Song"), "Party", { tags: ["ambient"] })).toBe("vibe");
  });

  it("does not mistake energy or a love album for a song's emotion", () => {
    expect(songVibe(t("Song", "Love Songs"), "Workout", { tags: ["sad", "dance"] })).toBe("sad");
    expect(songVibe(t("Song"), undefined, { tags: ["pop", "rock"] })).toBe("groove");
  });

  it("uses cached mood-list membership before a broad queue label", () => {
    expect(songVibe(t("Song"), "Workout", { lists: ["sad"] })).toBe("sad");
    expect(songVibe(t("Song"), undefined, { lists: ["chill"] })).toBe("vibe");
  });
});

it("takes a sad playlist as a hint, not as a clearly sad song", () => {
  expect(clearlySad(t("Song"), { lists: ["sad"] })).toBe(false);
  expect(clearlySad(t("Song"), { tags: ["melancholic"] })).toBe(true);
  expect(clearlySad(t("Someone Like You (Sad Version)"))).toBe(true);
});
