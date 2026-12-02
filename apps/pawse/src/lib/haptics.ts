import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const on = Platform.OS !== "web";
const impact = (style: Haptics.ImpactFeedbackStyle) =>
  on && void Haptics.impactAsync(style);
// Taps feel soft and rounded rather than clicky; only an error gets the stronger pattern.
export const haptic = {
  tick: () => on && void Haptics.selectionAsync(),
  light: () => impact(Haptics.ImpactFeedbackStyle.Soft),
  medium: () => impact(Haptics.ImpactFeedbackStyle.Light),
  soft: () => impact(Haptics.ImpactFeedbackStyle.Soft),
  success: () => impact(Haptics.ImpactFeedbackStyle.Soft),
  error: () =>
    on &&
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
};
