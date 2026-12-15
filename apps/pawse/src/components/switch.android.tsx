import { Host, Switch as M3Switch } from "@expo/ui/jetpack-compose";
import type { SwitchProps } from "react-native";

/** Android gets the Material 3 switch, which React Native's own doesn't draw. */
export function Switch({
  value,
  onValueChange,
  disabled,
  trackColor,
  thumbColor,
  style,
}: SwitchProps) {
  return (
    <Host matchContents style={[{ alignSelf: "center" }, style]}>
      <M3Switch
        value={!!value}
        enabled={!disabled}
        onCheckedChange={(v) => onValueChange?.(v)}
        colors={{
          checkedTrackColor: trackColor?.true ?? undefined,
          checkedThumbColor: thumbColor ?? "#fff",
          checkedBorderColor: trackColor?.true ?? undefined,
          uncheckedTrackColor: trackColor?.false ?? "rgba(255,255,255,0.2)",
          uncheckedThumbColor: "rgba(255,255,255,0.75)",
          uncheckedBorderColor: "rgba(255,255,255,0.35)",
        }}
      />
    </Host>
  );
}
