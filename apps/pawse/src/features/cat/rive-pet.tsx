import {
  Fit,
  RiveView,
  useRiveBoolean,
  useRiveFile,
  useRiveTrigger,
  useViewModelInstance,
} from "@rive-app/react-native";
import { useEffect } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { runOnJS, useAnimatedReaction } from "react-native-reanimated";

import { beatFeed, useBeatFeed } from "./beat-feed";

export type RivePetProps = {
  /** A bundled .riv, `require("…/pet.riv")`. */
  source: number;
  playing: boolean;
  /** Bump to fire the love reaction (a like). */
  love: number;
  style?: StyleProp<ViewStyle>;
  /** Called when the file fails, so the caller can fall back to the drawn cat. */
  onFail?: () => void;
};

/**
 * A pet drawn by a Rive file. The file's default view model drives it: `playing` (boolean), and the
 * triggers `love` (a like) and `beat` (a bass hit). Missing properties are skipped, so any file works.
 */
export function RivePet({
  source,
  playing,
  love,
  style,
  onFail,
}: RivePetProps) {
  const { riveFile, error } = useRiveFile(source);
  const { instance } = useViewModelInstance(riveFile ?? null);
  const { setValue: setPlaying } = useRiveBoolean("playing", instance);
  const { trigger: fireLove } = useRiveTrigger("love", instance);
  const { trigger: fireBeat } = useRiveTrigger("beat", instance);

  useEffect(() => {
    if (error) onFail?.();
  }, [error, onFail]);
  useEffect(() => setPlaying(playing), [playing, setPlaying]);
  useEffect(() => {
    if (love) fireLove();
  }, [love, fireLove]);

  useBeatFeed(playing);
  useAnimatedReaction(
    () => beatFeed.onsetAt.value,
    (at, prev) => {
      if (prev !== null && at !== prev) runOnJS(fireBeat)();
    },
  );

  if (!riveFile) return null;
  return (
    <RiveView
      file={riveFile}
      dataBind={instance ?? undefined}
      autoPlay
      fit={Fit.Contain}
      style={style}
      onError={() => onFail?.()}
    />
  );
}
