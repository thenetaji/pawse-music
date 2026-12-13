import { Platform } from "react-native";

/** List rows and shelves fade in on iOS; on Android each layout animation costs frames on slower phones, so they just appear. */
export function rowEnter<T>(animation: T): T | undefined {
  return Platform.OS === "android" ? undefined : animation;
}
