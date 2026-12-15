import {
  Fit,
  RiveView,
  useRiveBoolean,
  useRiveColor,
  useRiveFile,
  useRiveTrigger,
  useViewModelInstance,
} from "@rive-app/react-native";
import { useEffect } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { runOnJS, useAnimatedReaction } from "react-native-reanimated";

import { beatFeed, useBeatFeed } from "./beat-feed";

type Instance = ReturnType<typeof useViewModelInstance>["instance"];

export type RivePetProps = {
  /** A bundled .riv, `require("…/pet.riv")`. */
  source: number;
  playing: boolean;
  /** Keep the loaded file while suspending rendering and beat callbacks offscreen. */
  active?: boolean;
  /** Out from behind the island (the file's `shown`); defaults to true. */
  shown?: boolean;
  /** Bump to fire the love reaction (a like). */
  love: number;
  /** Bump to fire the pet reaction (a tap). */
  pet?: number;
  /** "#RRGGBB" or "#AARRGGBB" per colour property of the file's view model. */
  colors?: Record<string, string>;
  style?: StyleProp<ViewStyle>;
  /** Called when the file fails, so the caller can fall back to the drawn cat. */
  onFail?: () => void;
  /** Called once the file and its data are loaded, so the caller can hide its stand-in. */
  onReady?: () => void;
};

/**
 * A pet drawn by a Rive file. The file's default view model drives it: `playing` and `shown`
 * (booleans), the triggers `love`, `pet` and `beat`, and any colours. Missing properties are skipped.
 */
export function RivePet({
  source,
  playing,
  active = true,
  shown = true,
  love,
  pet = 0,
  colors,
  style,
  onFail,
  onReady,
}: RivePetProps) {
  const { riveFile, error } = useRiveFile(source);
  const { instance } = useViewModelInstance(riveFile ?? null);
  const { setValue: setPlaying } = useRiveBoolean("playing", instance);
  const { setValue: setShown } = useRiveBoolean("shown", instance);
  const { trigger: fireLove } = useRiveTrigger("love", instance);
  const { trigger: firePet } = useRiveTrigger("pet", instance);
  const { trigger: fireBeat } = useRiveTrigger("beat", instance);

  useEffect(() => {
    if (error) onFail?.();
  }, [error, onFail]);
  useEffect(() => {
    if (riveFile && instance) onReady?.();
  }, [riveFile, instance, onReady]);
  useEffect(() => setPlaying(playing && active), [playing, active, setPlaying]);
  useEffect(() => setShown(shown), [shown, setShown]);
  useEffect(() => {
    if (love) fireLove();
  }, [love, fireLove]);
  useEffect(() => {
    if (pet) firePet();
  }, [pet, firePet]);

  useBeatFeed(playing && active);
  useAnimatedReaction(
    () => beatFeed.onsetAt.value,
    (at, prev) => {
      if (active && playing && prev !== null && at !== prev) runOnJS(fireBeat)();
    },
    [playing, active],
  );

  if (!riveFile) return null;
  return (
    <>
      {colors
        ? Object.entries(colors).map(([name, value]) => (
            <Colour key={name} name={name} value={value} instance={instance} />
          ))
        : null}
      <RiveView
        file={riveFile}
        dataBind={instance ?? undefined}
        autoPlay
        paused={!active}
        frameRate={30}
        fit={Fit.Contain}
        style={style}
        onError={() => onFail?.()}
      />
    </>
  );
}

function Colour({
  name,
  value,
  instance,
}: {
  name: string;
  value: string;
  instance: Instance;
}) {
  const { setValue } = useRiveColor(name, instance);
  useEffect(() => {
    if (instance) setValue(value);
  }, [instance, value, setValue]);
  return null;
}
