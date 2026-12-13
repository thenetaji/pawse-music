import { useState } from "react";
import { StyleSheet } from "react-native";

import {
  type ControlAction,
  NativeVideoControls,
} from "../../../modules/pawse-video-controls";
import type { SurfaceRef } from "../video/watch-player";
import { CaptionOverlay } from "./captions";
import type { ControlsProps } from "./video-controls";

// The bar straddles the picture's bottom edge, so a drag can start just under the video too.
const OVERHANG = 11;

export const hasNativeControls = NativeVideoControls != null;

/** The same controls as VideoControls, drawn by the native view on the player itself; captions stay in JS. */
export function NativeControls({
  surface,
  ...p
}: ControlsProps & { surface: SurfaceRef }) {
  const [shown, setShown] = useState(true);
  if (!NativeVideoControls) return null;
  const act = ({ nativeEvent: e }: { nativeEvent: ControlAction }) => {
    switch (e.action) {
      case "minimize":
        return p.onMinimize();
      case "settings":
        return p.onSettings();
      case "fullscreen":
        return p.onFullscreen();
      case "prev":
        return p.onPrev();
      case "next":
        return p.onNext();
      case "cc":
        return p.onCc?.();
      case "chapters":
        return p.onChapters?.();
      case "bestPart":
        return p.onBestPart?.();
      case "autoplay":
        return p.onAutoplay(e.on);
      case "zoom":
        return p.onZoom?.(e.fill);
    }
  };
  return (
    <>
      {p.cues?.length ? (
        <CaptionOverlay
          cues={p.cues}
          time={p.getTime}
          raised={shown}
          large={!!p.fullscreen}
        />
      ) : null}
      <NativeVideoControls
        style={[styles.fill, !p.fullscreen && { bottom: -OVERHANG }]}
        player={surface}
        fullscreen={!!p.fullscreen}
        overhang={OVERHANG}
        durationSec={p.dur ?? 0}
        title={p.title}
        channel={p.channel}
        chapters={p.chapters}
        chapter={p.chapter}
        highlight={p.highlight}
        canPrev={p.canPrev}
        canNext={p.canNext}
        autoplay={p.autoplay}
        cc={p.cc === undefined ? undefined : p.cc ? "on" : "off"}
        zoomable={!!p.onZoom}
        storyboard={p.storyboard}
        onAction={act}
        // The view has already moved the player; the clock catches up now rather than at the next tick.
        onSeek={(e) => p.clock.set(e.nativeEvent.sec)}
        onShown={(e) => setShown(e.nativeEvent.shown)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
});
