// YouTube-style video controls drawn natively over expo-video on Android. Null where the build doesn't have them,
// so JS sent over the air to an older app keeps the JS controls.
import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import { Platform } from "react-native";

import type { NativeControlsProps } from "./types";

export type { ControlAction, NativeControlsProps } from "./types";

export const NativeVideoControls: ComponentType<NativeControlsProps> | null =
  Platform.OS === "android" &&
  requireOptionalNativeModule("PawseVideoControls") != null
    ? requireNativeView<NativeControlsProps>("PawseVideoControls")
    : null;
