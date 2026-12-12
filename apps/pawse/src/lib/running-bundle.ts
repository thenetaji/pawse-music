import * as Updates from "expo-updates";

/** Which JS the app runs: the bundle inside the build, or an over-the-air update (id prefix and publish time). */
export function runningBundle(): string {
  try {
    if (Updates.isEmbeddedLaunch || !Updates.updateId) return "built-in JS";
    const at = Updates.createdAt?.toISOString().slice(0, 16).replace("T", " ");
    return `update ${Updates.updateId.slice(0, 8)}${at ? ` (${at} UTC)` : ""}`;
  } catch {
    return "JS unknown";
  }
}
