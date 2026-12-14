import * as ScreenOrientation from "expo-screen-orientation";
import { AppState, Platform } from "react-native";

// Pawse is a portrait app; only a full-screen video turns sideways, the real way, so iPhone
// hides the status bar and home bar like it does for YouTube.
let releasing: ReturnType<typeof setTimeout> | undefined;
const lock = (o: ScreenOrientation.OrientationLock) => {
  if (Platform.OS === "web") return;
  clearTimeout(releasing);
  releasing = undefined;
  ScreenOrientation.lockAsync(o).catch(() => {});
};

export const lockPortrait = () =>
  lock(ScreenOrientation.OrientationLock.PORTRAIT_UP);
export const lockLandscape = () =>
  lock(ScreenOrientation.OrientationLock.LANDSCAPE);

/**
 * Portrait again once the screen that turned the phone has gone, unless another locks in the same moment:
 * the next video opening in full screen would otherwise flip the phone upright and straight back.
 */
export function releaseToPortrait(): void {
  if (Platform.OS === "web") return;
  clearTimeout(releasing);
  releasing = setTimeout(lockPortrait, 0);
}

/** The watch page lets the phone turn, so turning it sideways can go full screen. */
export const allowRotation = () =>
  lock(ScreenOrientation.OrientationLock.DEFAULT);

const SIDEWAYS = new Set([
  ScreenOrientation.Orientation.LANDSCAPE_LEFT,
  ScreenOrientation.Orientation.LANDSCAPE_RIGHT,
]);

/** Whether the screen is sideways right now, asked of the system rather than taken from an event. */
export async function isSideways(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    return SIDEWAYS.has(await ScreenOrientation.getOrientationAsync());
  } catch {
    return false;
  }
}

/**
 * Calls back with true when the screen turns sideways, false when it turns upright. Not while Pawse is
 * in the background: going home, or into picture in picture, turns the screen without the phone turning.
 */
export function onTurn(cb: (sideways: boolean) => void): () => void {
  if (Platform.OS === "web") return () => {};
  const sub = ScreenOrientation.addOrientationChangeListener((e) => {
    if (AppState.currentState !== "active") return;
    cb(SIDEWAYS.has(e.orientationInfo.orientation));
  });
  return () => ScreenOrientation.removeOrientationChangeListener(sub);
}

export type Pose = "upright" | "sideways";

const sensors = () => import("expo-sensors").catch(() => undefined);
// How long the phone has to stay one way before it counts, so a wobble on the way isn't a turn.
const HOLD_MS = 300;
const SAMPLE_MS = 100;
const G = 9.81;

/** Upright or sideways from gravity (m/s² on the phone's own axes); lying flat or halfway between is neither. */
export function poseOf(x: number, y: number): Pose | undefined {
  const ax = Math.abs(x) / G;
  const ay = Math.abs(y) / G;
  if (ay > 0.75 && ax < 0.45) return "upright";
  if (ax > 0.75 && ay < 0.45) return "sideways";
  return undefined;
}

/**
 * Calls back each time the phone itself settles upright or sideways, whatever the screen shows. Quiet in the
 * background, and unsure again on coming back: the phone may have turned while Pawse wasn't looking.
 */
export function onPose(cb: (pose: Pose) => void): () => void {
  if (Platform.OS === "web") return () => {};
  let live = true;
  let sub: { remove: () => void } | undefined;
  let seen: Pose | undefined;
  let since = 0;
  let told: Pose | undefined;
  const app = AppState.addEventListener("change", (s) => {
    if (s === "active") return;
    seen = undefined;
    told = undefined;
  });
  void sensors().then((m) => {
    if (!live || !m) return;
    m.DeviceMotion.setUpdateInterval(SAMPLE_MS);
    sub = m.DeviceMotion.addListener((e) => {
      if (AppState.currentState !== "active") return;
      const g = e.accelerationIncludingGravity;
      if (!g) return;
      const pose = poseOf(g.x, g.y);
      if (pose !== seen) {
        seen = pose;
        since = Date.now();
        return;
      }
      if (!pose || pose === told || Date.now() - since < HOLD_MS) return;
      told = pose;
      cb(pose);
    });
  });
  return () => {
    live = false;
    sub?.remove();
    app.remove();
  };
}

/** Calls back once, when the phone is held upright; at once on a phone that can't tell how it's held. */
export function whenUpright(cb: () => void): () => void {
  if (Platform.OS === "web") return () => {};
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    off();
    cb();
  };
  const off = onPose((p) => p === "upright" && finish());
  void sensors()
    .then((m) => m?.DeviceMotion.isAvailableAsync() ?? false)
    .catch(() => false)
    .then((ok) => !ok && finish());
  return () => {
    done = true;
    off();
  };
}
