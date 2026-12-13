import type { Storyboard } from "@pawse/music-core";
import type { VideoPlayer } from "expo-video";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

export type ControlAction =
  | { action: "minimize" | "settings" | "fullscreen" | "prev" | "next" }
  | { action: "cc" | "chapters" | "bestPart" }
  | { action: "autoplay"; on: boolean }
  | { action: "zoom"; fill: boolean };

export type NativeControlsProps = {
  style?: StyleProp<ViewStyle>;
  player: VideoPlayer;
  fullscreen: boolean;
  /** How far the view reaches below the picture, in dp, so a drag can start just under it. */
  overhang: number;
  /** Until the player knows the length. */
  durationSec: number;
  title?: string;
  channel?: string;
  chapters: { startSec: number; title: string }[];
  chapter?: string;
  highlight?: number;
  canPrev: boolean;
  canNext: boolean;
  autoplay: boolean;
  /** Absent when the video has no captions. */
  cc?: "on" | "off";
  zoomable: boolean;
  storyboard?: Storyboard;
  onAction: (e: NativeSyntheticEvent<ControlAction>) => void;
  /** After the controls have moved the player there themselves. */
  onSeek: (e: NativeSyntheticEvent<{ sec: number }>) => void;
  onShown: (e: NativeSyntheticEvent<{ shown: boolean }>) => void;
};
