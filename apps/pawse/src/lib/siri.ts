import type { Track } from "@pawse/music-core";
import { player } from "@pawse/player";
import { AppState } from "react-native";

import { PawseActivity, type SiriRequest } from "../../modules/pawse-activity";
import { showToast } from "../components/toast";
import { useLibrary } from "../data/library";
import { startEngine, yt } from "./engine";
import { tracksIn } from "./open-shared";
import { autoplayOn } from "./settings";

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function playLiked(shuffle: boolean) {
  const liked = useLibrary.getState().liked;
  if (!liked.length) return showToast("You haven't liked any songs yet");
  await startEngine();
  await player.play(shuffle ? shuffled(liked) : liked, 0, {
    source: { type: "library", title: "Liked songs" },
  });
}

async function playSearch(query: string) {
  showToast(`Looking for ${query}`);
  let track: Track | undefined;
  try {
    track = tracksIn(await yt.search(query, "songs"))[0];
  } catch {
    return showToast("Couldn't search. Check your connection.", { bad: true });
  }
  if (!track) return showToast(`Couldn't find ${query}`, { bad: true });
  await startEngine();
  await player.play([track], 0, {
    radio: autoplayOn(),
    source: { type: "search", title: query },
  });
  showToast(`Playing ${track.title}`, { thumbnails: track.thumbnails });
}

function handle(r: SiriRequest) {
  if (r.action === "liked") return void playLiked(false);
  if (r.action === "shuffle") return void playLiked(true);
  if (r.action === "search" && r.query?.trim())
    return void playSearch(r.query.trim());
}

/** Call once at start: acts on what Siri or a shortcut asked for, at launch or when Pawse comes to the front. */
export function startSiri(): () => void {
  const check = () => {
    const r = PawseActivity.takeSiriRequest();
    if (!r) return;
    // Liked songs are on the phone; wait for them to load on a cold start.
    if (useLibrary.persist.hasHydrated()) return handle(r);
    const stop = useLibrary.persist.onFinishHydration(() => {
      stop();
      handle(r);
    });
  };
  check();
  const sub = AppState.addEventListener("change", (state) => {
    if (state === "active") check();
  });
  return () => sub.remove();
}
