import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

// expo-device's own import throws on a build without it; JS sent over the air to such a build reads it this way.
const device = requireOptionalNativeModule<{ totalMemory?: number | null }>(
  "ExpoDevice",
);

const GB = 1024 ** 3;

/** Total RAM in bytes, when the build can tell. */
export const totalMemory = device?.totalMemory ?? undefined;

/**
 * An Android phone with under 4.5 GB of RAM: it gets the lighter defaults (no drifting background, fewer pictures
 * kept, lower video quality). Builds that can't read the RAM count every Android phone as one, since slow ones are
 * where Pawse struggled; iPhones never do.
 */
export const lowEnd: boolean =
  Platform.OS === "android" &&
  (totalMemory === undefined || totalMemory < 4.5 * GB);

/** Defaults that are lighter on a slow phone; a choice made in Settings still wins. */
export const motionDefaults = {
  reduceMotion: lowEnd,
  catWire: !lowEnd,
  catEpisodes: (lowEnd ? "off" : "rare") as "off" | "rare" | "often",
};
