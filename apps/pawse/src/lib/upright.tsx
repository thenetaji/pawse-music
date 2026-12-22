import { type ReactNode, useState, useSyncExternalStore } from "react";
import { Dimensions, Platform, type ScaledSize } from "react-native";
import {
  type EdgeInsets,
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

// Only a full screen video turns the phone. Everything under it keeps its upright size and insets
// meanwhile: laying the whole app out again twice per turn is what made the turn stutter.
type Size = Pick<ScaledSize, "width" | "height">;

const isPhone = (d: Size) =>
  Platform.OS !== "web" && Math.min(d.width, d.height) < 600;

function sidewaysNow(): boolean {
  const win = Dimensions.get("window");
  if (!isPhone(win) || win.width <= win.height) return false;
  // Half of a split Android screen is wide too, without the phone being turned.
  const screen = Dimensions.get("screen");
  return Platform.OS === "ios" || screen.width > screen.height;
}

let kept: Size | undefined;
function uprightSize(): Size {
  const win = Dimensions.get("window");
  const next = !sidewaysNow()
    ? win
    : (kept ?? { width: win.height, height: win.width });
  if (kept?.width !== next.width || kept.height !== next.height)
    kept = { width: next.width, height: next.height };
  return kept;
}

function subscribe(cb: () => void) {
  const sub = Dimensions.addEventListener("change", cb);
  return () => sub.remove();
}

/** The window's size, as it is upright: a phone turned sideways for a video doesn't change it. */
export const useAppWindow = (): Size =>
  useSyncExternalStore(subscribe, uprightSize, uprightSize);

/** Whether a phone's screen is sideways. Always false on tablets, computers and the web. */
export const useSideways = (): boolean =>
  useSyncExternalStore(subscribe, sidewaysNow, () => false);

const same = (a: EdgeInsets, b: EdgeInsets) =>
  a.top === b.top &&
  a.right === b.right &&
  a.bottom === b.bottom &&
  a.left === b.left;

/** The safe area as it is upright. The insets and the size change at different moments, so both are checked. */
export function useUprightInsets(): EdgeInsets {
  const live = useSafeAreaInsets();
  const sideways = useSideways();
  const phone = isPhone(useAppWindow());
  const [steady, setSteady] = useState(live);
  const upright = !sideways && !(phone && (live.left > 0 || live.right > 0));
  if (upright && !same(steady, live)) setSteady(live);
  return steady;
}

export function UprightInsets({ children }: { children: ReactNode }) {
  return (
    <SafeAreaInsetsContext.Provider value={useUprightInsets()}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}
