import { Fragment, type ReactNode, useEffect, useState } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import { create } from "zustand";
import {
  readable,
  useAccent,
  useNowPalette,
} from "../features/now-playing/now-palette";
import { display } from "../lib/type";
import { CheckGlyph } from "./glyphs";
import {
  GrabHandle,
  ScrollTopProvider,
  SheetScrollView,
  usePullToClose,
} from "./pull-to-close";

// The sheet starts closing on the tap; the action runs a frame later so its work never holds that up.
const afterFrame = (fn: () => void) => requestAnimationFrame(() => fn());

/** An icon, or a function drawing it in the colour the row wants (white, accent, red). */

export type SheetIcon = ReactNode | ((color: string) => ReactNode);
export type SheetAction = {
  label: string;
  onPress: () => void;
  /** Rows with an icon sit left-aligned; rows without stay centred (choices, confirmations). */
  icon?: SheetIcon;
  /** A second line; the row grows and the icon gets room for a cover. */
  sub?: string;
  destructive?: boolean;
  keepOpen?: boolean;
  /** A choice in a list: a tick on the right marks the current one. */
  checked?: boolean;
  /** A choice that can't be picked now; `sub` says why. */
  disabled?: boolean;
};
/** A tile in the row under the header (Like, Download, Share...). */
export type QuickAction = {
  label: string;
  icon: SheetIcon;
  active?: boolean;
  onPress: () => void;
  keepOpen?: boolean;
  /** Reads live state (a download's progress) and overrides the fields above while the sheet is open. */
  useLive?: () => Partial<Omit<QuickAction, "useLive" | "label">> & {
    label?: string;
  };
};
type Sheet = {
  /** A small heading for a list of choices, such as "Playback speed". */
  title?: string;
  header?: ReactNode;
  quick?: QuickAction[];
  actions: SheetAction[];
  /** The sheet holds a text field: it keeps the keyboard and rides above it. */
  text?: boolean;
};

const useSheet = create<{ sheet: Sheet | null }>(() => ({ sheet: null }));
export const showSheet = (sheet: Sheet) => {
  // A keyboard left open by a search box would sit on top of the sheet's lower rows.
  if (!sheet.text) Keyboard.dismiss();
  useSheet.setState({ sheet });
};
export const hideSheet = () => useSheet.setState({ sheet: null });

// iOS presents modals in their own controller, above sibling views; a window overlay keeps the sheet on top.
const Overlay = Platform.OS === "ios" ? FullWindowOverlay : Fragment;

// A short rise and fade: quick to read, no bounce, cheap to draw.
const ENTER = FadeInDown.duration(200).easing(Easing.out(Easing.cubic));
const EXIT = FadeOutDown.duration(130);

/** Asks for a short line of text, such as a playlist name; an empty answer uses the placeholder. */
export function askText(o: {
  title: string;
  placeholder: string;
  confirm: string;
  onSubmit: (text: string) => void;
  /** Starting text, e.g. the current name when renaming. */
  initial?: string;
  /** Hands over an empty answer instead of the placeholder, e.g. to clear a description. */
  allowEmpty?: boolean;
  maxLength?: number;
  /** A number pad instead of the keyboard. */
  numeric?: boolean;
}) {
  let text = o.initial ?? "";
  const submit = () =>
    o.onSubmit(text.trim() || (o.allowEmpty ? "" : o.placeholder));
  showSheet({
    header: (
      <View>
        <Text style={styles.noteTitle}>{o.title}</Text>
        <TextInput
          autoFocus
          defaultValue={o.initial}
          selectTextOnFocus={!!o.initial}
          placeholder={o.placeholder}
          placeholderTextColor="rgba(255,255,255,0.35)"
          onChangeText={(t) => {
            text = t;
          }}
          onSubmitEditing={() => {
            hideSheet();
            submit();
          }}
          returnKeyType="done"
          maxLength={o.maxLength ?? 80}
          keyboardType={o.numeric ? "number-pad" : "default"}
          selectionColor="#fff"
          style={styles.input}
        />
      </View>
    ),
    actions: [{ label: o.confirm, onPress: submit }],
    text: true,
  });
}

/** A sheet header with a title and a short paragraph. */
export function SheetNote({ title, body }: { title: string; body: string }) {
  return (
    <View>
      <Text style={styles.noteTitle}>{title}</Text>
      <Text style={styles.noteBody}>{body}</Text>
    </View>
  );
}

const IOS = Platform.OS === "ios";
const HAIR = StyleSheet.hairlineWidth;
const RED = "#FF5A6A";
const drawIcon = (icon: SheetIcon, color: string) =>
  typeof icon === "function" ? icon(color) : icon;

// Solid, not a live blur, so it opens at once; a little of the artwork's colour ties it to the page behind.
const BASE = [28, 28, 30];
const TINT = 0.3;
function surfaceOf(color: string) {
  const c = color.startsWith("#")
    ? [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16))
    : (color.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  if (c.length < 3) return `rgb(${BASE.join(",")})`;
  return `rgb(${BASE.map((b, i) => Math.round(b * (1 - TINT) + c[i] * TINT)).join(",")})`;
}

/** Rides above the keyboard. iPhone moves it in one native animation; reading the keyboard's place every frame lagged. */
function useIosLift(on: boolean, inset: number) {
  const up = useSharedValue(0);
  useEffect(() => {
    if (!on) return;
    const move = (to: number, ms: number) =>
      up.set(withTiming(to, { duration: ms || 250, easing: KEYBOARD }));
    const show = Keyboard.addListener("keyboardWillShow", (e) =>
      move(Math.max(0, e.endCoordinates.height - inset), e.duration),
    );
    const hide = Keyboard.addListener("keyboardWillHide", (e) =>
      move(0, e.duration),
    );
    return () => {
      show.remove();
      hide.remove();
      up.set(0);
    };
  }, [on, inset, up]);
  return useAnimatedStyle(() => ({ transform: [{ translateY: -up.get() }] }));
}
function useFrameLift(on: boolean, inset: number) {
  const keyboard = useAnimatedKeyboard();
  return useAnimatedStyle(() => ({
    transform: [
      { translateY: on ? -Math.max(0, keyboard.height.value - inset) : 0 },
    ],
  }));
}
const KEYBOARD = Easing.bezier(0.38, 0.7, 0.125, 1);
const useLift = Platform.OS === "ios" ? useIosLift : useFrameLift;

/** Red choices get a card of their own under the rest, as iOS groups them. */
function groupsOf(actions: SheetAction[]) {
  const out: SheetAction[][] = [];
  for (const a of actions) {
    const last = out[out.length - 1];
    if (last && !!last[0].destructive === !!a.destructive) last.push(a);
    else out.push([a]);
  }
  return out;
}

const RIPPLE = { color: "rgba(255,255,255,0.12)" };

/** One line of a card: icon or cover, label, and a tick on the current choice. */
function ActionRow({
  a,
  first,
  accent,
}: {
  a: SheetAction;
  first: boolean;
  accent: string;
}) {
  const color = a.destructive ? RED : "#fff";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: a.checked, disabled: a.disabled }}
      disabled={a.disabled}
      android_ripple={RIPPLE}
      onPress={() => {
        if (!a.keepOpen) hideSheet();
        afterFrame(a.onPress);
      }}
      style={({ pressed }) => [
        styles.row,
        a.disabled && styles.dimmed,
        pressed && IOS && styles.pressed,
      ]}
    >
      {a.icon ? (
        <View style={a.sub !== undefined ? styles.cover : styles.icon}>
          {drawIcon(a.icon, color)}
        </View>
      ) : null}
      {/* The separator starts after the icon, as in iOS lists. */}
      <View style={[styles.rowBody, !first && styles.sep]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color }]} numberOfLines={1}>
            {a.label}
          </Text>
          {a.sub ? (
            <Text style={styles.rowSub} numberOfLines={a.icon ? 1 : 2}>
              {a.sub}
            </Text>
          ) : null}
        </View>
        {a.checked ? (
          <CheckGlyph size={20} color={accent} weight={2.8} />
        ) : null}
      </View>
    </Pressable>
  );
}

/** A yes or no under a question: a full button, not a line in a list. */
function ActionButton({ a, accent }: { a: SheetAction; accent: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={a.disabled}
      onPress={() => {
        if (!a.keepOpen) hideSheet();
        afterFrame(a.onPress);
      }}
      style={({ pressed }) => [
        styles.button,
        a.destructive ? styles.buttonRed : { backgroundColor: accent },
        (pressed || a.disabled) && { opacity: 0.6 },
      ]}
    >
      <Text style={[styles.buttonText, a.destructive && { color: RED }]}>
        {a.label}
      </Text>
    </Pressable>
  );
}

// Below this many rows the sheet draws in one go; a long list draws its rows a frame after the panel appears.
const DEFER_ROWS = 6;
const ROW_H = 52;

const noLive = () => ({});

function QuickTile({ q: base, accent }: { q: QuickAction; accent: string }) {
  const q = { ...base, ...(base.useLive ?? noLive)() };
  const tint = q.active ? accent : "#fff";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={q.label}
      accessibilityState={{ selected: !!q.active }}
      onPress={() => {
        if (!q.keepOpen) hideSheet();
        afterFrame(q.onPress);
      }}
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
    >
      {q.active ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.tileWash,
            { backgroundColor: accent },
          ]}
        />
      ) : null}
      {drawIcon(q.icon, tint)}
      <Text style={[styles.tileLabel, { color: tint }]} numberOfLines={1}>
        {q.label}
      </Text>
    </Pressable>
  );
}

// One app-wide action sheet: an opaque rounded panel over a dimmed screen.
export function ActionSheetHost() {
  const sheet = useSheet((s) => s.sheet);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // The album's colour can be too dark to read on the dark sheet.
  const accent = readable(useAccent());
  const surface = surfaceOf(useNowPalette((p) => p.palette.colors[0]));
  // Rides above the keyboard when the sheet asks for text.
  const textSheet = !!sheet?.text;
  const lift = useLift(textSheet, insets.bottom);
  const pull = usePullToClose(hideSheet);
  const { reset } = pull;
  // A sheet that was pulled away leaves the host offset; the next one starts in place.
  useEffect(reset, [sheet, reset]);
  // The panel and its tiles appear on the tap; the long list of rows is drawn right after, so the tap never waits on it.
  const [rowsFor, setRowsFor] = useState<Sheet | null>(null);
  useEffect(() => {
    if (!sheet) return;
    let live = true;
    const outer = requestAnimationFrame(() =>
      requestAnimationFrame(() => live && setRowsFor(sheet)),
    );
    return () => {
      live = false;
      cancelAnimationFrame(outer);
    };
  }, [sheet]);
  if (!sheet) return null;
  const deferred = sheet.actions.length >= DEFER_ROWS && rowsFor !== sheet;
  // Wide windows (desktop) get a centred panel instead of one stretched edge to edge.
  const side = width > 700 ? (width - 440) / 2 : 8;
  const quick = sheet.quick ?? [];
  const top = !!sheet.header || !!sheet.title || quick.length > 0;
  const asks =
    !!sheet.header &&
    sheet.actions.length <= 2 &&
    sheet.actions.every((a) => !a.icon && !a.sub && a.checked === undefined);
  // Leaves room for the header and tiles; longer lists scroll.
  const rowsMax = Math.min(
    520,
    Math.max(200, height - insets.top - insets.bottom - 300),
  );
  return (
    <Overlay>
      {/* On iOS the overlay is its own window, outside the app's gesture root. */}
      <GestureHandlerRootView
        style={StyleSheet.absoluteFill}
        pointerEvents="box-none"
      >
        <Animated.View
          entering={FadeIn.duration(140)}
          exiting={FadeOut.duration(120)}
          style={[StyleSheet.absoluteFill, styles.dim]}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={hideSheet} />
        </Animated.View>
        <Animated.View
          style={[
            styles.wrap,
            { left: side, right: side },
            width > 700 && styles.wrapWide,
            lift,
          ]}
        >
          <GestureDetector gesture={pull.pan}>
            <Animated.View style={pull.style} onLayout={pull.onLayout}>
              <Animated.View
                entering={ENTER}
                exiting={EXIT}
                style={[styles.stack, { paddingBottom: insets.bottom + 8 }]}
              >
                <ScrollTopProvider value={pull.scrollY}>
                  <View style={[styles.panel, { backgroundColor: surface }]}>
                    <View style={styles.handle}>
                      <GrabHandle />
                    </View>
                    {top ? (
                      <View style={styles.top}>
                        {sheet.title ? (
                          <Text style={styles.title}>{sheet.title}</Text>
                        ) : null}
                        {sheet.header ? (
                          <View style={styles.header}>{sheet.header}</View>
                        ) : null}
                        {quick.length ? (
                          <View
                            style={[
                              styles.quick,
                              !sheet.header && { paddingTop: 12 },
                            ]}
                          >
                            {quick.map((q) => (
                              <QuickTile key={q.label} q={q} accent={accent} />
                            ))}
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                    <SheetScrollView style={{ maxHeight: rowsMax }}>
                      {deferred ? (
                        <View
                          style={{
                            height: Math.min(
                              rowsMax,
                              sheet.actions.length * ROW_H,
                            ),
                          }}
                        />
                      ) : null}
                      {deferred ? null : asks ? (
                        <View style={styles.buttons}>
                          {sheet.actions.map((a) => (
                            <ActionButton key={a.label} a={a} accent={accent} />
                          ))}
                        </View>
                      ) : (
                        groupsOf(sheet.actions).map((g) => (
                          <View key={g[0].label} style={styles.card}>
                            {g.map((a, i) => (
                              <ActionRow
                                key={a.label}
                                a={a}
                                first={i === 0}
                                accent={accent}
                              />
                            ))}
                          </View>
                        ))
                      )}
                    </SheetScrollView>
                  </View>
                </ScrollTopProvider>
              </Animated.View>
            </Animated.View>
          </GestureDetector>
        </Animated.View>
      </GestureHandlerRootView>
    </Overlay>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: "rgba(0,0,0,0.45)" },
  wrap: { position: "absolute", bottom: 0 },
  stack: { gap: 8 },
  handle: { paddingBottom: 4 },
  wrapWide: { bottom: 24 },
  noteTitle: {
    color: "#fff",
    fontSize: 19,
    letterSpacing: -0.3,
    ...display("700"),
  },
  noteBody: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 15,
    lineHeight: 21,
    marginTop: 5,
  },
  input: {
    marginTop: 14,
    height: 50,
    borderRadius: 16,
    borderCurve: "continuous",
    paddingHorizontal: 16,
    color: "#fff",
    fontSize: 17,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  // No Cancel button under it: a swipe down or a tap outside closes the sheet, as iOS and Android sheets do.
  panel: {
    borderRadius: 36,
    borderCurve: "continuous",
    overflow: "hidden",
    paddingBottom: 12,
    borderWidth: HAIR,
    borderColor: "rgba(255,255,255,0.16)",
  },
  top: { paddingBottom: 14 },
  header: { paddingHorizontal: 20, paddingTop: 14 },
  title: {
    color: "#fff",
    fontSize: 19,
    letterSpacing: -0.3,
    paddingTop: 14,
    paddingHorizontal: 20,
    ...display("700"),
  },
  card: {
    marginHorizontal: 12,
    marginBottom: 10,
    borderRadius: 24,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.075)",
  },
  row: { minHeight: ROW_H, flexDirection: "row", alignItems: "stretch" },
  rowBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginLeft: 16,
    paddingRight: 16,
    paddingVertical: 8,
  },
  icon: {
    width: 24,
    marginLeft: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  // At least a square cover; a video's picture is wider.
  cover: {
    minWidth: 42,
    minHeight: 42,
    marginLeft: 12,
    marginRight: -4,
    marginVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: IOS ? 17 : 16,
    letterSpacing: IOS ? -0.3 : 0,
    fontWeight: IOS ? "400" : "500",
  },
  rowSub: { color: "rgba(255,255,255,0.55)", fontSize: 13.5, marginTop: 2 },
  sep: { borderTopWidth: HAIR, borderTopColor: "rgba(255,255,255,0.14)" },
  pressed: { backgroundColor: "rgba(255,255,255,0.1)" },
  dimmed: { opacity: 0.4 },
  buttons: { gap: 10, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  button: {
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonRed: { backgroundColor: "rgba(255,90,106,0.18)" },
  buttonText: { color: "#000", fontSize: 17, ...display("700") },
  quick: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 16,
  },
  tile: {
    flex: 1,
    height: 72,
    borderRadius: 22,
    borderCurve: "continuous",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 4,
    backgroundColor: "rgba(255,255,255,0.09)",
  },
  tilePressed: { backgroundColor: "rgba(255,255,255,0.16)" },
  tileWash: { opacity: 0.2 },
  tileLabel: { fontSize: 12, fontWeight: "500" },
});
