import { type PoTokenProvider, WebPoTokenProvider } from "@pawse/innertube";
import { Platform } from "react-native";

import { logEvent } from "./diagnostics";
import { appFetch } from "./net";
import { youtubeSandbox } from "./youtube-sandbox";

const minter =
  youtubeSandbox &&
  new WebPoTokenProvider({
    fetch: appFetch,
    sandbox: youtubeSandbox,
    // BotGuard failures name their cause in the diagnostics log.
    log: (m) => logEvent("potoken", m),
  });

/**
 * Android: a song never waits for BotGuard to start, which takes seconds on slower phones. The first ask starts it in
 * the background and answers "no token", so that song moves on to a client that needs none.
 */
function withoutWaiting(p: WebPoTokenProvider): PoTokenProvider {
  return {
    visitorData: () => {
      if (p.ready()) return p.visitorData();
      void p.visitorData().catch(() => {});
      return Promise.resolve(undefined);
    },
    mint: (binding) =>
      p.ready() ? p.mint(binding) : Promise.resolve(undefined),
    reportRejected: () => p.reportRejected(),
  };
}

/** BotGuard PO tokens minted in the same hidden page as the sig/n solver; undefined where there is no sandbox. */
export const poTokenProvider: PoTokenProvider | undefined =
  minter && (Platform.OS === "android" ? withoutWaiting(minter) : minter);

const PREWARM_DELAY_MS = 1200;

/**
 * Starts BotGuard once, shortly after launch, so the first song does not pay the cold mint. Not on Android: there
 * the hidden page and BotGuard cost seconds of CPU and a browser process at launch on slower phones, so they start
 * when a song first asks for a token.
 */
let warmed = false;
export function prewarmPoToken(): void {
  if (warmed || !poTokenProvider || Platform.OS === "android") return;
  warmed = true;
  setTimeout(
    () => void poTokenProvider.visitorData().catch(() => {}),
    PREWARM_DELAY_MS,
  );
}
