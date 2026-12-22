import { createContext, type ReactNode, useContext, useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  type StyleProp,
  View,
  type ViewStyle,
} from "react-native";
import {
  type DerivedValue,
  type SharedValue,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useAppWindow } from "../lib/upright";

/** The page's scroll position, from Screen. */
export const ScrollOffset = createContext<SharedValue<number> | null>(null);
/** Where the column holding Windowed items starts in the page. */
export const WindowOrigin = createContext<DerivedValue<number> | null>(null);

// Android keeps every decoded picture of a mounted shelf in memory, so a long Home on a small phone ran to
// hundreds of MB and the system started swapping. iPhone manages its image memory itself.
const ON = Platform.OS === "android";
const AHEAD = 3;
const BEHIND = 2;

/**
 * Its children while near the screen; far above or below, an empty box of the same height, so their pictures are
 * let go and the page doesn't move.
 */
export function Windowed({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const scroll = useContext(ScrollOffset);
  const origin = useContext(WindowOrigin);
  const { height: screen } = useAppWindow();
  const top = useSharedValue(-1);
  const tall = useSharedValue(0);
  const [near, setNear] = useState(true);
  const [height, setHeight] = useState(0);
  const live = ON && !!scroll;
  useAnimatedReaction(
    () => {
      if (!live || !scroll || top.value < 0) return true;
      const at = (origin?.value ?? 0) + top.value - scroll.value;
      return at < screen * AHEAD && at + tall.value > -screen * BEHIND;
    },
    (now, before) => {
      if (now !== before) scheduleOnRN(setNear, now);
    },
  );
  if (!live) return <View style={style}>{children}</View>;
  const measure = (e: LayoutChangeEvent) => {
    const { y, height: h } = e.nativeEvent.layout;
    top.set(y);
    if (!near) return;
    tall.set(h);
    setHeight(h);
  };
  return (
    <View style={[style, !near && { height }]} onLayout={measure}>
      {near ? children : null}
    </View>
  );
}

/** Gives the Windowed items inside it their place in the page; columns can sit inside columns. */
export function WindowColumn({ children }: { children: ReactNode }) {
  const outer = useContext(WindowOrigin);
  const own = useSharedValue(0);
  const origin = useDerivedValue(() => (outer?.value ?? 0) + own.value);
  return (
    <WindowOrigin.Provider value={origin}>
      <View onLayout={(e) => own.set(e.nativeEvent.layout.y)}>{children}</View>
    </WindowOrigin.Provider>
  );
}
