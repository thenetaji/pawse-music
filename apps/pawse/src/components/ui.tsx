import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  type PressableProps,
  RefreshControl,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Cat, type CatColor, type CatMood } from "../features/cat/cat";
import { useDesktopSearch } from "../lib/desktop-search";
import { haptic } from "../lib/haptics";
import { onTabReselect, type Tab } from "../lib/nav";
import { useSetting } from "../lib/settings";
import { display } from "../lib/type";
import { refreshFailed } from "../lib/use-resource";
import { ChevronLeft } from "./glyphs";
import { Spinner } from "./spinner";
import { showToast } from "./toast";
import { ScrollOffset } from "./windowed";

const IOS = Platform.OS === "ios";
// How many screens before the end the next page starts loading.
const AHEAD_SCREENS = 2;

const ANDROID = Platform.OS === "android";
/** Android press ripple for flat, square-cornered surfaces; RN's ripple ignores borderRadius. */
export const RIPPLE = ANDROID ? { color: "rgba(255,255,255,0.08)" } : undefined;
const LAYER = "rgba(255,255,255,0.08)";

// A touch that turns into a scroll in this long never shows the press, so a list doesn't flicker under a scrolling finger.
const PRESS_MS = 90;
// Critically damped and clamped: it eases back to size without bouncing past it.
const SETTLE = { damping: 30, stiffness: 400, overshootClamping: true };

// Pressable that dips down and gives a light tap. One element, so layout styles (flex, padding) apply directly.
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
export function PressScale({
  children,
  style,
  onPress,
  scaleTo = 0.96,
  quiet,
  ...rest
}: Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  quiet?: boolean;
  children: ReactNode;
}) {
  const s = useSharedValue(1);
  const p = useSharedValue(0);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const layer = useAnimatedStyle(() => ({ opacity: p.value }));
  // Android: surfaces get a ripple, rounded ones a fading state layer so nothing pokes past the corners.
  const flat = ANDROID ? StyleSheet.flatten(style) : undefined;
  const surface =
    !!flat?.backgroundColor && flat.backgroundColor !== "transparent";
  const radius = surface ? flat?.borderRadius : undefined;
  return (
    <AnimatedPressable
      android_ripple={surface && !radius ? RIPPLE : undefined}
      {...rest}
      onPressIn={() => {
        clearTimeout(wait.current);
        wait.current = setTimeout(() => {
          s.set(withSpring(scaleTo, SETTLE));
          if (radius) p.set(withTiming(1, { duration: 90 }));
        }, PRESS_MS);
      }}
      onPressOut={() => {
        clearTimeout(wait.current);
        s.set(withSpring(1, SETTLE));
        if (radius) p.set(withTiming(0, { duration: 220 }));
      }}
      onPress={(e: GestureResponderEvent) => {
        if (!quiet) haptic.tick();
        onPress?.(e);
      }}
      style={[style, a]}
    >
      {radius ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: radius, backgroundColor: LAYER },
            layer,
          ]}
        />
      ) : null}
      {children}
    </AnimatedPressable>
  );
}

type ScreenRows = {
  data: readonly unknown[];
  /** Both stay the same between renders, or every row redraws. */
  keyOf: (item: never) => string;
  render: (item: never) => ReactElement;
  footer?: ReactElement | null;
};

type ScreenProps = {
  title: string;
  back?: boolean;
  right?: ReactNode;
  children: ReactNode;
  background?: ReactNode;
  onRefresh?: () => unknown;
  refreshing?: boolean;
  onEndReached?: () => void;
  bottomInset?: number;
  /** A tab's root page: tapping that tab again scrolls it to the top. */
  tab?: Tab;
  /** Long pages hand their rows over instead of drawing them as children: only the ones near the screen stay drawn. */
  rows?: ScreenRows;
  /** No big title and no bar on scroll: the page brings its own top (Watch). */
  bare?: boolean;
  /** The page draws its own title further down: Back and `right` share one row, and the bar on scroll stays. */
  inline?: boolean;
};

// Large title that collapses into a blurred bar as you scroll; the tab bar hides itself on iOS 26.
export function Screen({
  title,
  back,
  right,
  children,
  background,
  onRefresh,
  refreshing,
  onEndReached,
  bottomInset = 150,
  tab,
  bare,
  inline,
  rows,
}: ScreenProps) {
  const desk = useDesktopSearch((s) => s.active);
  const insets = useSafeAreaInsets();
  const scroller = useRef<Animated.ScrollView>(null);
  const lister = useRef<Animated.FlatList<unknown>>(null);
  const toTop = () => {
    scroller.current?.scrollTo({ y: 0, animated: true });
    lister.current?.scrollToOffset({ offset: 0, animated: true });
  };
  const y = useSharedValue(0);
  // The spinner stays until the reload lands (or a moment, for pages that reload without telling).
  const [pulling, setPulling] = useState(false);
  const pull = () => {
    if (!onRefresh || pulling) return;
    setPulling(true);
    void Promise.all([
      Promise.resolve(onRefresh()).catch((e: unknown) =>
        e instanceof Error ? e : new Error(String(e)),
      ),
      new Promise((r) => setTimeout(r, 700)),
    ])
      .then(([result]) => {
        if (refreshFailed(result)) {
          showToast("Couldn't refresh. Showing what you had.", { bad: true });
          return;
        }
        haptic.light();
        toTop();
      })
      .finally(() => setPulling(false));
  };
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
      };
    }, []),
  );
  // Tapping the tab you're on goes to the top, and from the top it refreshes, like YouTube.
  const onReselect = useEffectEvent((t: Tab) => {
    if (t !== tab || !focused.current) return;
    if (y.get() > 4) toTop();
    else pull();
  });
  useEffect(
    () => (tab ? onTabReselect((t) => onReselect(t)) : undefined),
    [tab],
  );
  // The page height the next page was last asked for at, so one approach to the end asks once.
  const askedAt = useSharedValue(0);
  const pages = !!onEndReached && !rows;
  const more = () => onEndReached?.();
  const onScroll = useAnimatedScrollHandler((e) => {
    y.set(e.contentOffset.y);
    if (!pages) return;
    const tall = e.contentSize.height;
    const seen = e.layoutMeasurement.height;
    if (
      e.contentOffset.y > 0 &&
      tall - e.contentOffset.y - seen < seen * AHEAD_SCREENS &&
      askedAt.get() !== tall
    ) {
      askedAt.set(tall);
      scheduleOnRN(more);
    }
  });
  // iOS hides its own pull spinner under the top fade, so ours shows below the clock instead:
  // it grows in as you pull and keeps turning until the new page lands.
  const pullHint = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [-70, -16], [1, 0], "clamp"),
    transform: [{ scale: interpolate(y.value, [-70, -16], [1, 0.5], "clamp") }],
  }));
  const busy = pulling || !!refreshing;
  const big = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, 50], [1, 0], "clamp"),
    transform: [
      { scale: interpolate(y.value, [-120, 0], [1.12, 1], "clamp") },
      { translateY: interpolate(y.value, [-120, 0], [10, 0], "clamp") },
    ],
  }));
  const refresh = onRefresh ? (
    <RefreshControl
      tintColor={IOS ? "transparent" : "#fff"}
      refreshing={!!refreshing || pulling}
      onRefresh={pull}
    />
  ) : undefined;
  const padding = { paddingBottom: insets.bottom + bottomInset };
  const backButton =
    back && !desk ? (
      <Pressable
        hitSlop={12}
        onPress={() => router.back()}
        style={({ pressed }) => [
          styles.back,
          ANDROID && pressed && styles.backPressed,
        ]}
      >
        <ChevronLeft size={20} weight={2.6} />
      </Pressable>
    ) : null;
  const top = (
    <>
      {/* Absolutely placed at the top of the content, so it scrolls with the page. */}
      {background}
      <View style={{ height: insets.top + 8 }} />
      {inline ? (
        <View style={styles.inlineRow}>
          {backButton ?? <View />}
          {right}
        </View>
      ) : (
        backButton
      )}
      {bare || inline ? null : (
        <View style={styles.titleRow}>
          <Animated.Text style={[styles.h1, big]} numberOfLines={1}>
            {title}
          </Animated.Text>
          {right}
        </View>
      )}
      <ScrollOffset.Provider value={y}>{children}</ScrollOffset.Provider>
    </>
  );
  // Pages also load on letting go near the end, in case the last try failed.
  const atEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const n = e.nativeEvent;
    if (
      n.contentOffset.y + n.layoutMeasurement.height >
      n.contentSize.height - 800
    )
      onEndReached?.();
  };
  return (
    <View style={styles.flex}>
      {/* The scroll view comes first: iOS's tap-the-tab-again scroll to top only looks down each first child. */}
      {rows ? (
        <Animated.FlatList
          ref={lister}
          data={rows.data}
          keyExtractor={rows.keyOf as (item: unknown) => string}
          renderItem={({ item }) => rows.render(item as never)}
          ListHeaderComponent={<View>{top}</View>}
          ListFooterComponent={rows.footer}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onEndReached={onEndReached}
          onEndReachedThreshold={AHEAD_SCREENS}
          onMomentumScrollEnd={atEnd}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={7}
          removeClippedSubviews={ANDROID}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          refreshControl={refresh}
          contentContainerStyle={padding}
        />
      ) : (
        <Animated.ScrollView
          ref={scroller}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={atEnd}
          onScrollEndDrag={atEnd}
          refreshControl={refresh}
          contentContainerStyle={padding}
        >
          {top}
        </Animated.ScrollView>
      )}
      {/* No bar: the page scrolls under the clock, with a fade to keep it readable. */}
      <LinearGradient
        pointerEvents="none"
        colors={["#000", "rgba(0,0,0,0.6)", "rgba(0,0,0,0)"]}
        style={[styles.bar, { height: insets.top + 14 }]}
      />
      {IOS && onRefresh ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.pull, { top: insets.top + 6 }, !busy && pullHint]}
        >
          <View style={styles.pullBubble}>
            <Spinner size={18} width={2.2} />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

export function SectionTitle({
  title,
  kicker,
  onMore,
}: {
  title: string;
  kicker?: string;
  onMore?: () => void;
}) {
  return (
    <Pressable disabled={!onMore} onPress={onMore} style={styles.section}>
      {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
      <Text style={styles.sectionTitle} numberOfLines={1}>
        {title}
        {onMore ? <Text style={styles.chev}> ›</Text> : null}
      </Text>
    </Pressable>
  );
}

// Shimmering placeholder block.
export function Skeleton({
  w,
  h,
  r = 8,
  style,
}: {
  w: number | `${number}%`;
  h: number;
  r?: number;
  style?: ViewStyle;
}) {
  const t = useSharedValue(0.4);
  useEffect(() => {
    t.set(
      withRepeat(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        -1,
        true,
      ),
    );
  }, [t]);
  const a = useAnimatedStyle(() => ({ opacity: 0.35 + t.value * 0.35 }));
  return (
    <Animated.View
      style={[
        {
          width: w,
          height: h,
          borderRadius: r,
          backgroundColor: "rgba(255,255,255,0.1)",
        },
        a,
        style,
      ]}
    />
  );
}

export function SkeletonShelves({ count = 3 }: { count?: number }) {
  return (
    <View>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ marginTop: 28 }}>
          <Skeleton
            w={160}
            h={20}
            style={{ marginLeft: 20, marginBottom: 12 }}
          />
          <View
            style={{ flexDirection: "row", gap: 14, paddingHorizontal: 20 }}
          >
            {[0, 1, 2].map((j) => (
              <View key={j}>
                <Skeleton w={152} h={152} r={10} />
                <Skeleton w={110} h={12} style={{ marginTop: 10 }} />
                <Skeleton w={80} h={10} style={{ marginTop: 6 }} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function SkeletonRows({ count = 8 }: { count?: number }) {
  return (
    <View style={{ paddingTop: 8 }}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 13,
            paddingHorizontal: 20,
            paddingVertical: 7,
          }}
        >
          <Skeleton w={50} h={50} r={7} />
          <View style={{ flex: 1 }}>
            <Skeleton w="70%" h={13} />
            <Skeleton w="45%" h={11} style={{ marginTop: 7 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

const STATES: Record<string, { mood: CatMood; title: string }> = {
  empty: { mood: "idle", title: "Nothing here yet" },
  offline: { mood: "sleep", title: "You're offline" },
  error: { mood: "curious", title: "Something went sideways" },
  loading: { mood: "groove", title: "" },
};

// The cat fills every empty, offline and error state.
export function CatState({
  kind,
  message,
  action,
  onAction,
}: {
  kind: keyof typeof STATES;
  message?: string;
  action?: string;
  onAction?: () => void;
}) {
  const color = useSetting<CatColor>("catColor", "orange");
  const s = STATES[kind];
  return (
    <View style={styles.state}>
      <Cat mood={s.mood} size={96} color={color} />
      {s.title ? <Text style={styles.stateTitle}>{s.title}</Text> : null}
      {message ? <Text style={styles.stateMsg}>{message}</Text> : null}
      {action && onAction ? (
        <PressScale onPress={onAction} style={styles.stateBtn}>
          <Text style={styles.stateBtnText}>{action}</Text>
        </PressScale>
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  on,
  accent,
  onPress,
  square,
}: {
  label: string;
  on?: boolean;
  accent: string;
  onPress: () => void;
  /** YouTube's filter buttons: slightly rounded and filled, not a pill. */
  square?: boolean;
}) {
  return (
    <PressScale
      onPress={onPress}
      hitSlop={ANDROID ? { top: 7, bottom: 7 } : undefined}
      style={[
        styles.chip,
        square && styles.chipSquare,
        on ? { backgroundColor: accent, borderColor: accent } : {},
      ]}
    >
      <Text style={[styles.chipText, on ? { color: "#000" } : {}]}>
        {label}
      </Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#000" },
  back: {
    marginLeft: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  backPressed: { backgroundColor: "rgba(255,255,255,0.2)" },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 16,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    marginTop: 8,
  },
  h1: {
    color: "#fff",
    fontSize: 34,
    ...display("800"),
    letterSpacing: -0.8,
    flexShrink: 1,
    transformOrigin: "left",
  },
  pull: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pullBubble: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(40,40,46,0.92)",
  },
  bar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    overflow: "hidden",
  },
  section: { paddingHorizontal: 20, marginTop: 28, marginBottom: 10 },
  kicker: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 12,
    ...display("700"),
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  sectionTitle: {
    color: "#fff",
    fontSize: 22,
    ...display("800"),
    letterSpacing: -0.4,
  },
  chev: { color: "rgba(255,255,255,0.4)", fontWeight: "600" },
  state: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 50,
    paddingHorizontal: 30,
  },
  stateTitle: { color: "#fff", fontSize: 19, ...display("700"), marginTop: 14 },
  stateMsg: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 15,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 21,
  },
  stateBtn: {
    marginTop: 16,
    paddingHorizontal: 20,
    height: 42,
    borderRadius: 21,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  stateBtnText: { color: "#fff", fontSize: 15, ...display("700") },
  chipSquare: {
    borderRadius: 8,
    borderColor: "transparent",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.14)",
  },
  chipText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "600",
    ...Platform.select({
      android: {
        includeFontPadding: false,
        textAlignVertical: "center" as const,
      },
    }),
  },
});
