import { Host, HStack, Menu, Picker, Spacer, Text } from "@expo/ui/swift-ui";
import {
  contentShape,
  frame,
  pickerStyle,
  shapes,
  tag,
} from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { haptic } from "../lib/haptics";

/**
 * A clear layer over a settings row that opens the system's pull-down menu, with a tick on the
 * current choice, like a pop-up button in iOS Settings.
 */
export function NativePick<T extends string | number>({
  value,
  options,
  onPick,
}: {
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
}) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize(e.nativeEvent.layout)}
    >
      {size ? (
        <Host style={StyleSheet.absoluteFill} colorScheme="dark">
          <Menu
            label={
              <HStack
                modifiers={[
                  frame({ width: size.width, height: size.height }),
                  contentShape(shapes.rectangle()),
                ]}
              >
                <Spacer />
              </HStack>
            }
          >
            <Picker
              selection={value}
              onSelectionChange={(v: T) => {
                haptic.tick();
                onPick(v);
              }}
              modifiers={[pickerStyle("inline")]}
            >
              {options.map(([v, label]) => (
                <Text key={String(v)} modifiers={[tag(v)]}>
                  {label}
                </Text>
              ))}
            </Picker>
          </Menu>
        </Host>
      ) : null}
    </View>
  );
}
