import { View } from "react-native";

import { KittenCat } from "./kitten-cat";

/** lottie-react-native's web build needs a package we don't ship, so the web gets the pixel kitten. */
export function LottieCat({
  size,
  playing,
  jump = false,
}: {
  size: number;
  playing: boolean;
  track?: string;
  jump?: boolean;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "flex-end",
      }}
    >
      <KittenCat size={size * 0.8} playing={playing} liked={jump} />
    </View>
  );
}
