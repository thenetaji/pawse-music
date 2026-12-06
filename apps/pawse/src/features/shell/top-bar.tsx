import { usePlayerState } from "@pawse/player";
import { router, useIsFocused, usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  type PressableStateCallbackType,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import {
  setDesktopSearchText,
  useDesktopSearch,
} from "../../lib/desktop-search";
import { useSetting } from "../../lib/settings";
import { Cat, type CatColor } from "../cat/cat";

type Hover = PressableStateCallbackType & { hovered?: boolean };

const history = () =>
  typeof window === "undefined" ? undefined : window.history;

function Chevron({ dir }: { dir: -1 | 1 }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
        stroke="#fff"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Back, forward and one search field over every desktop page, like YouTube Music. */
export function TopBar() {
  const path = usePathname();
  const onSearch = path === "/search";
  const text = useDesktopSearch((s) => s.text);
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  // Settings and other modals cover this bar, so their pages must draw their own back button.
  const visible = useIsFocused();
  useEffect(() => {
    if (!visible) return;
    useDesktopSearch.setState({ active: true });
    return () => useDesktopSearch.setState({ active: false });
  }, [visible]);
  // Ctrl/Cmd+F and "/" land here.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") ||
        (e.key === "/" && !typing)
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const toSearch = () => {
    if (!onSearch) router.navigate("/search");
  };
  return (
    <View style={styles.bar}>
      <View style={styles.arrows}>
        <Pressable
          accessibilityLabel="Back"
          onPress={() => history()?.back()}
          style={({ hovered }: Hover) => [
            styles.arrow,
            hovered && styles.arrowHover,
          ]}
        >
          <Chevron dir={-1} />
        </Pressable>
        <Pressable
          accessibilityLabel="Forward"
          onPress={() => history()?.forward()}
          style={({ hovered }: Hover) => [
            styles.arrow,
            hovered && styles.arrowHover,
          ]}
        >
          <Chevron dir={1} />
        </Pressable>
      </View>
      <Pressable
        onPress={() => input.current?.focus()}
        style={[styles.field, focused && styles.fieldOn]}
      >
        <Svg
          width={18}
          height={18}
          viewBox="0 0 24 24"
          fill="none"
          stroke="rgba(255,255,255,0.6)"
          strokeWidth={2.4}
          strokeLinecap="round"
        >
          <Circle cx="11" cy="11" r="7" />
          <Path d="M20 20l-3.5-3.5" />
        </Svg>
        <TextInput
          ref={input}
          value={text}
          onChangeText={(t) => {
            setDesktopSearchText(t);
            toSearch();
          }}
          onFocus={() => {
            setFocused(true);
            toSearch();
          }}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => {
            toSearch();
            useDesktopSearch.setState((s) => ({ submitted: s.submitted + 1 }));
          }}
          onKeyPress={(e) => {
            if (e.nativeEvent.key === "Escape") {
              setDesktopSearchText("");
              input.current?.blur();
            }
          }}
          placeholder="Search songs, artists, albums, videos"
          placeholderTextColor="rgba(255,255,255,0.45)"
          style={styles.input}
          selectionColor="#fff"
          autoCorrect={false}
          autoCapitalize="none"
        />
        {text ? (
          <Pressable
            accessibilityLabel="Clear"
            onPress={() => {
              setDesktopSearchText("");
              input.current?.focus();
            }}
            style={styles.clear}
          >
            <Svg width={12} height={12} viewBox="0 0 24 24">
              <Path
                d="M6 6l12 12M18 6L6 18"
                stroke="rgba(255,255,255,0.8)"
                strokeWidth={3}
                strokeLinecap="round"
              />
            </Svg>
          </Pressable>
        ) : null}
      </Pressable>
      <TopBarCat />
    </View>
  );
}

// The cat sits in the corner: it dances while music plays and naps otherwise.
function TopBarCat() {
  const { status } = usePlayerState();
  const color = useSetting<CatColor>("catColor", "orange");
  return (
    <View style={styles.cat} pointerEvents="none">
      <Cat
        mood={status === "playing" ? "groove" : "sleep"}
        size={52}
        color={color}
        live
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 64,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    gap: 16,
  },
  arrows: { flexDirection: "row", gap: 8, width: 84 },
  cat: {
    width: 84,
    height: 52,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  arrowHover: { backgroundColor: "rgba(255,255,255,0.14)" },
  field: {
    flex: 1,
    maxWidth: 600,
    marginHorizontal: "auto",
    height: 42,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    backgroundColor: "rgba(255,255,255,0.07)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  fieldOn: {
    backgroundColor: "rgba(255,255,255,0.11)",
    borderColor: "rgba(255,255,255,0.32)",
  },
  input: {
    flex: 1,
    color: "#fff",
    fontSize: 15,
    height: "100%",
    // The browser's own focus ring would sit inside ours.
    outlineStyle: "none",
  } as object,
  clear: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
});
