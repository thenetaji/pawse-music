import { Canvas, Fill, Shader, Skia } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

// Four colours flowing into each other, like Apple Music's backdrop: each pixel weighs the colours by how near
// their slowly wandering centres are, over a gentle warp, with a little grain so the gradient never bands.
const effect = Skia.RuntimeEffect.Make(`
uniform float2 size;
uniform float t;
uniform float mixed;
uniform float3 a0, a1, a2, a3;
uniform float3 b0, b1, b2, b3;

float weight(float2 uv, float2 c) {
  float2 d = uv - c;
  return 1.0 / pow(0.015 + dot(d, d), 1.6);
}

half4 main(float2 p) {
  float2 uv = p / size;
  uv.y *= size.y / size.x;
  float h = size.y / size.x;
  uv.x += 0.06 * sin(uv.y * 2.6 + t * 0.45);
  uv.y += 0.06 * cos(uv.x * 2.2 - t * 0.38);
  float2 c0 = float2(0.15 + 0.18 * sin(t * 0.21), h * (0.12 + 0.08 * cos(t * 0.17)));
  float2 c1 = float2(0.88 + 0.12 * cos(t * 0.19), h * (0.32 + 0.12 * sin(t * 0.23)));
  float2 c2 = float2(0.12 + 0.14 * cos(t * 0.15), h * (0.68 + 0.1 * sin(t * 0.2)));
  float2 c3 = float2(0.82 + 0.14 * sin(t * 0.13), h * (0.92 + 0.06 * cos(t * 0.25)));
  float w0 = weight(uv, c0);
  float w1 = weight(uv, c1);
  float w2 = weight(uv, c2);
  float w3 = weight(uv, c3);
  float3 a = (a0 * w0 + a1 * w1 + a2 * w2 + a3 * w3) / (w0 + w1 + w2 + w3);
  float3 b = (b0 * w0 + b1 * w1 + b2 * w2 + b3 * w3) / (w0 + w1 + w2 + w3);
  float3 col = mix(a, b, mixed);
  float n = fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * 0.018;
  return half4(half3(col), 1.0);
}`)!;

type Rgb = [number, number, number];
const rgb = (c: string): Rgb => {
  const f = Skia.Color(c);
  return [f[0], f[1], f[2]];
};
const FADE_MS = 1100;
// Seconds of shader time per real second: playing flows, paused only breathes.
const PLAYING_SPEED = 1;
const PAUSED_SPEED = 0.35;

/** The Now Playing backdrop drawn on the GPU: the cover's four colours flowing slowly into one another. */
export function MeshField({
  colors,
  playing,
}: {
  colors: readonly string[];
  playing: boolean;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  // A new cover's colours fade in over the old ones.
  const [pair, setPair] = useState(() => ({
    from: colors.map(rgb),
    to: colors.map(rgb),
    key: colors.join(),
  }));
  if (colors.join() !== pair.key)
    setPair({
      from: pair.to,
      to: colors.map(rgb),
      key: colors.join(),
    });
  const mixed = useSharedValue(1);
  useEffect(() => {
    mixed.set(0);
    mixed.set(withTiming(1, { duration: FADE_MS }));
  }, [pair, mixed]);

  const t = useSharedValue(0);
  const speed = useSharedValue(playing ? PLAYING_SPEED : PAUSED_SPEED);
  useEffect(() => {
    speed.set(
      withTiming(playing ? PLAYING_SPEED : PAUSED_SPEED, { duration: 1200 }),
    );
  }, [playing, speed]);
  useFrameCallback((f) => {
    t.set(t.get() + ((f.timeSincePreviousFrame ?? 16) / 1000) * speed.get());
  });

  const { from, to } = pair;
  const uniforms = useDerivedValue(() => ({
    size: [Math.max(1, size.width), Math.max(1, size.height)],
    t: t.value,
    mixed: mixed.value,
    a0: from[0],
    a1: from[1],
    a2: from[2],
    a3: from[3],
    b0: to[0],
    b1: to[1],
    b2: to[2],
    b3: to[3],
  }));
  return (
    <Canvas
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize(e.nativeEvent.layout)}
      pointerEvents="none"
    >
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
