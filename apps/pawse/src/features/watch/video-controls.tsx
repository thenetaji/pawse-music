import type { CaptionCue, Storyboard } from "@pawse/music-core";
import LockIcon from "lucide-react-native/icons/lock";
import LockOpenIcon from "lucide-react-native/icons/lock-open";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { clock } from "../../components/video-card";
import { haptic } from "../../lib/haptics";
import {
  type LevelKind,
  levelNow,
  setLevel,
  settleLevel,
} from "../../lib/screen-levels";
import { display } from "../../lib/type";
import { CaptionOverlay } from "./captions";
import { prefetchStoryboard, StoryboardFrame } from "./storyboard";

const RED = "#FF0033";
// Controls fade after this long while the video plays.
const HIDE_MS = 3000;
const SKIP_SEC = 10;
// A second tap this soon after the first, on the same side, is a double tap.
const DOUBLE_MS = 300;
// Double tap skips only in the outer thirds; the middle just shows and hides the controls.
export const SIDE = 0.35;
// Fingers lifting just after a pinch aren't a tap.
const PINCH_GRACE_MS = 400;
// A press held longer than this is not a tap.
const TAP_MAX_MS = 600;
const SKIP_KEEP_MS = 1000;
// A drag of this share of the picture's height goes from nothing to everything.
const LEVEL_SPAN = 0.7;
// A swipe down faster than this (px/s) leaves full screen, from the middle or, on a long drag, a side.
export const LEAVE_V = 800;
// On a side a slow drag is the volume; only a swipe this share of the height or more can leave instead.
const LEAVE_SPAN = 0.3;
// A very fast flick leaves after much less.
const FLICK_V = 1500;
const FLICK_SPAN = 0.12;
// For this long after touching down, a fast swipe down is a flick under way: the level waits, so the volume doesn't dip.
const FLICK_GRACE_MS = 120;
// A sideways drag on the picture this far seeks instead of being a tap.
const SLIDE_START = 16;
// One picture's width of sideways drag moves this share of the video, within these bounds (seconds).
const SLIDE_SHARE = 0.25;
const SLIDE_MIN_SEC = 60;
const SLIDE_MAX_SEC = 300;
/** Seconds one picture's width of sideways drag moves through a video this long. */
export const slideSpan = (dur: number) =>
  Math.min(SLIDE_MAX_SEC, Math.max(SLIDE_MIN_SEC, dur * SLIDE_SHARE));

/** The playing position, outside React state: only what shows the time re-renders as it moves. */
export type Clock = {
  get: () => number;
  /** How far the video is loaded, in seconds; 0 until the player says. */
  loaded: () => number;
  set: (sec: number, loaded?: number) => void;
  subscribe: (l: () => void) => () => void;
};
export function makeClock(): Clock {
  let at = 0;
  let ahead = 0;
  const ls = new Set<() => void>();
  return {
    get: () => at,
    loaded: () => ahead,
    set: (sec, loaded) => {
      // Android reports 0 while it rebuffers; that's not the bar emptying.
      const next = loaded !== undefined && loaded > 0 ? loaded : ahead;
      if (sec === at && next === ahead) return;
      at = sec;
      ahead = next;
      for (const l of ls) l();
    },
    subscribe: (l) => {
      ls.add(l);
      return () => void ls.delete(l);
    },
  };
}
export const useClock = (c: Clock) =>
  useSyncExternalStore(c.subscribe, c.get, c.get);

export type ControlsProps = {
  clock: Clock;
  /** The playing position right now; gestures read it so they needn't be rebuilt as time passes. */
  getTime: () => number;
  /** In our full-screen view: the button exits it. */
  fullscreen?: boolean;
  dur?: number;
  playing: boolean;
  chapters: { startSec: number; title: string }[];
  highlight?: number;
  onBestPart?: () => void;
  canPrev: boolean;
  canNext: boolean;
  autoplay: boolean;
  onToggle: () => void;
  onSeek: (sec: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onMinimize: () => void;
  onSettings: () => void;
  onFullscreen: () => void;
  onAutoplay: (on: boolean) => void;
  /** Captions: undefined when the video has none; the cues to show while they're on. */
  cc?: boolean;
  cues?: CaptionCue[];
  onCc?: () => void;
  /** Full screen shows what's playing at the top, like YouTube. */
  title?: string;
  channel?: string;
  /** Full screen only: pinch out fills the screen, pinch in fits the whole picture. Must be stable. */
  onZoom?: (fill: boolean) => void;
  /** Pictures to show above the time while dragging along the bar. */
  storyboard?: Storyboard;
  /** The chapter playing now, shown by the time; tapping it opens the list of chapters. */
  chapter?: string;
  /** YouTube's "Most replayed" graph, drawn over the bar while you drag along it. */
  heat?: number[];
  onChapters?: () => void;
  /** Full screen: the row under the bar (like, comments, save, speed), so none of it means leaving. */
  actions?: React.ReactNode;
  /** Full screen: touches do nothing until unlocked, for watching lying down. */
  locked?: boolean;
  onLock?: (locked: boolean) => void;
};

/** Each tap answers at once, like YouTube: it shows or hides the controls, and a quick second
 * tap on a side skips instead, putting the controls back the way they were. */
function tapGesture(o: {
  width: number;
  setShown: (f: (s: boolean) => boolean) => void;
  onTap: () => void;
  onSkip: (side: -1 | 1) => void;
  /** A pinch or a swipe is under way or just ended: its fingers aren't taps. */
  pinching: () => boolean;
}) {
  const last = { at: 0, side: 0, was: true, skipping: false };
  return Gesture.Tap()
    .runOnJS(true)
    .maxDistance(20)
    .maxDuration(TAP_MAX_MS)
    .onEnd((e, ok) => {
      if (!ok || o.pinching()) return;
      const side =
        e.x < o.width * SIDE ? -1 : e.x > o.width * (1 - SIDE) ? 1 : 0;
      const now = Date.now();
      // Once skipping, each tap on that side within a second adds 10 s more, like YouTube.
      const gap = last.skipping ? SKIP_KEEP_MS : DOUBLE_MS;
      if (side && side === last.side && now - last.at < gap) {
        const was = last.was;
        if (!last.skipping) o.setShown(() => was);
        last.at = now;
        last.skipping = true;
        o.onSkip(side);
        return;
      }
      last.at = now;
      last.side = side;
      last.skipping = false;
      o.setShown((s) => {
        last.was = s;
        return !s;
      });
      o.onTap();
    });
}

/** Full screen on a phone: a vertical drag on the left changes the brightness, on the right the volume. */
type Levels = {
  /** Where a drag starts; false when that level can't be changed. */
  begin: (side: -1 | 1) => boolean;
  /** How far the finger has gone, as a share of the picture's height (up is more). */
  move: (frac: number) => void;
  end: () => void;
  /** The drag turned out to be a swipe out of full screen: the level goes back to where it began. */
  cancel: () => void;
};

const leaves = (down: number, speed: number, height: number) =>
  (down > height * LEAVE_SPAN && speed > LEAVE_V) ||
  (down > height * FLICK_SPAN && speed > FLICK_V);

/** A sideways drag anywhere on the picture: the time moves with the finger and the video goes there on letting go. */
type Slide = {
  begin: () => void;
  /** How far the finger has gone sideways, in points. */
  move: (dx: number) => void;
  /** False when the system took the drag over: the video stays where it was. */
  end: (ok: boolean) => void;
};

/** Taps, and in full screen a pinch and the level drags beside them; the tap ignores fingers that did either.
 * A drag on a side that ends as a long or fast swipe down leaves full screen instead, as the middle does. */
function stageGesture(
  o: Omit<Parameters<typeof tapGesture>[0], "pinching"> & {
    height: number;
    onZoom?: (fill: boolean) => void;
    levels?: Levels;
    onLeave?: () => void;
    slide?: Slide;
  },
) {
  const pinch = { at: 0, on: false };
  const swipe = { at: 0, on: false, side: 0, down: 0 };
  const sliding = { at: 0, on: false };
  const taps = tapGesture({
    ...o,
    pinching: () =>
      pinch.on ||
      swipe.on ||
      sliding.on ||
      Date.now() - pinch.at < PINCH_GRACE_MS ||
      Date.now() - swipe.at < PINCH_GRACE_MS ||
      Date.now() - sliding.at < PINCH_GRACE_MS,
  });
  const { slide } = o;
  const seek = slide
    ? Gesture.Pan()
        .runOnJS(true)
        .maxPointers(1)
        .activeOffsetX([-SLIDE_START, SLIDE_START])
        .failOffsetY([-14, 14])
        .onStart(() => {
          if (pinch.on) return;
          sliding.on = true;
          slide.begin();
        })
        .onUpdate((e) => {
          if (sliding.on) slide.move(e.translationX);
        })
        .onFinalize((_e, ok) => {
          if (!sliding.on) return;
          sliding.on = false;
          sliding.at = Date.now();
          slide.end(ok);
        })
    : undefined;
  const { onZoom } = o;
  const { levels, onLeave } = o;
  // The outer thirds only: the middle is the swipe down that leaves full screen, which a side joins when it's fast.
  const drag = levels
    ? Gesture.Pan()
        .runOnJS(true)
        .maxPointers(1)
        .activeOffsetY([-12, 12])
        .failOffsetX([-24, 24])
        // A finger in the middle is the swipe down out of full screen: let that gesture have it.
        .onTouchesDown((e, manager) => {
          const x = e.allTouches[0]?.x ?? 0;
          if (x >= o.width * SIDE && x <= o.width * (1 - SIDE)) manager.fail();
        })
        .onBegin((e) => {
          swipe.down = Date.now();
          swipe.side =
            e.x < o.width * SIDE ? -1 : e.x > o.width * (1 - SIDE) ? 1 : 0;
        })
        .onStart(() => {
          if (!swipe.side || pinch.on) return;
          swipe.on = levels.begin(swipe.side as -1 | 1);
        })
        .onUpdate((e) => {
          if (!swipe.on) return;
          // The position is absolute, so skipping the first updates of a flick loses nothing.
          const flick =
            Date.now() - swipe.down < FLICK_GRACE_MS && e.velocityY > LEAVE_V;
          if (!flick) levels.move(-e.translationY / (o.height * LEVEL_SPAN));
        })
        .onFinalize((e, ok) => {
          swipe.side = 0;
          if (!swipe.on) return;
          swipe.on = false;
          swipe.at = Date.now();
          if (ok && onLeave && leaves(e.translationY, e.velocityY, o.height)) {
            levels.cancel();
            onLeave();
          } else levels.end();
        })
    : undefined;
  const moves = [drag, seek].filter((g) => g !== undefined);
  const base = moves.length ? Gesture.Simultaneous(...moves, taps) : taps;
  if (!onZoom) return base;
  const zoom = Gesture.Pinch()
    .runOnJS(true)
    .onStart(() => {
      pinch.on = true;
    })
    .onEnd((e) => {
      if (e.scale > 1.08) onZoom(true);
      else if (e.scale < 0.92) onZoom(false);
    })
    .onFinalize(() => {
      pinch.on = false;
      pinch.at = Date.now();
    });
  return Gesture.Simultaneous(zoom, base);
}

/** YouTube's player chrome: tap for controls, double-tap a side to skip 10 s, drag the red bar to seek. */
const HEAT_H = 36;

/** A soft hill over the bar, high where people replay most, like YouTube's. */
function HeatGraph({
  points,
  width,
  faint,
}: {
  points: number[];
  width: number;
  faint?: boolean;
}) {
  const step = width / Math.max(1, points.length - 1);
  const line = points
    .map(
      (v, i) =>
        `${(i * step).toFixed(1)},${(HEAT_H - v * HEAT_H * 0.9).toFixed(1)}`,
    )
    .join(" L");
  return (
    <Svg pointerEvents="none" width={width} height={HEAT_H} style={styles.heat}>
      <Path
        d={`M0,${HEAT_H} L${line} L${width},${HEAT_H} Z`}
        fill={faint ? "rgba(255,255,255,0.13)" : "rgba(255,255,255,0.22)"}
      />
    </Svg>
  );
}

export function VideoControls(p: ControlsProps) {
  const [shown, setShown] = useState(true);
  // Bumped by every touch so the hide timer starts over.
  const [poke, setPoke] = useState(0);
  const [skip, setSkip] = useState<{ side: -1 | 1; n: number }>();
  const [zoomNote, setZoomNote] = useState<string>();
  const [scrub, setScrub] = useState<number>();
  const [barW, setBarW] = useState(0);
  const [stageW, setStageW] = useState(0);
  const [stageH, setStageH] = useState(0);
  const [level, setNote] = useState<{ kind: LevelKind; pct: number }>();
  // The latest exit, for the gesture below, which is built once and must not be rebuilt as this changes.
  const exit = useRef(p.onMinimize);
  useEffect(() => {
    exit.current = p.onMinimize;
  });
  const dur = p.dur ?? 0;
  const { storyboard } = p;
  const dragging = scrub !== undefined;
  useEffect(() => {
    if (dragging && storyboard) prefetchStoryboard(storyboard);
  }, [dragging, storyboard]);

  useEffect(() => {
    if (!shown || !p.playing || scrub !== undefined) return;
    const t = setTimeout(() => setShown(false), HIDE_MS);
    return () => clearTimeout(t);
  }, [shown, p.playing, poke, scrub]);
  useEffect(() => {
    if (!level) return;
    const t = setTimeout(() => setNote(undefined), 900);
    return () => clearTimeout(t);
  }, [level]);
  useEffect(() => {
    if (!zoomNote) return;
    const t = setTimeout(() => setZoomNote(undefined), 900);
    return () => clearTimeout(t);
  }, [zoomNote]);
  useEffect(() => {
    if (!skip) return;
    const t = setTimeout(() => setSkip(undefined), SKIP_KEEP_MS);
    return () => clearTimeout(t);
  }, [skip]);

  // The chrome stays mounted and fades on the UI thread, so a tap never waits on a re-layout.
  const vis = useSharedValue(1);
  useEffect(() => {
    vis.set(withTiming(shown ? 1 : 0, { duration: shown ? 160 : 200 }));
  }, [shown, vis]);
  const fade = useAnimatedStyle(() => ({ opacity: vis.value }));
  // Every row, not just the overlay: on the web a box-none row lets its buttons take touches again.
  const live = shown ? "box-none" : "none";

  // The red bar moves on the UI thread: it glides between time updates and follows a scrub frame by frame.
  const played = useSharedValue(0);
  const loaded = useSharedValue(0);
  const scrubbing = useSharedValue(false);
  const scrubAt = useSharedValue(0);
  const scrubSec = useSharedValue(-1);
  const big = useSharedValue(0);
  const { playing } = p;
  // Follows the clock without rendering with it: only the shared value moves.
  const { clock: ticks } = p;
  useEffect(() => {
    const follow = () => {
      const f = dur ? Math.min(1, ticks.get() / dur) : 0;
      const step = (f - played.get()) * dur;
      played.set(
        playing && step > 0 && step < 1.5
          ? withTiming(f, { duration: 500, easing: Easing.linear })
          : f,
      );
      loaded.set(dur ? Math.min(1, ticks.loaded() / dur) : 0);
    };
    follow();
    return ticks.subscribe(follow);
  }, [ticks, dur, playing, played, loaded]);
  const loadedStyle = useAnimatedStyle(() => ({
    width: `${loaded.value * 100}%`,
  }));
  const fillStyle = useAnimatedStyle(() => ({
    width: `${(scrubbing.value ? scrubAt.value : played.value) * 100}%`,
  }));
  const handleStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: (scrubbing.value ? scrubAt.value : played.value) * barW - 9,
      },
      { scale: 0.67 + big.value * 0.33 },
    ],
  }));

  const touch = () => setPoke((n) => n + 1);
  const act = (fn: () => void) => () => {
    touch();
    fn();
  };

  const { onSeek, getTime } = p;
  // Phones in full screen: drag up and down on the left for brightness, on the right for volume.
  const levels = useMemo<Levels | undefined>(() => {
    if (!p.fullscreen || Platform.OS === "web") return undefined;
    const at = { kind: "volume" as LevelKind, from: 0, pct: -1 };
    return {
      begin: (side) => {
        at.kind = side < 0 ? "brightness" : "volume";
        const now = levelNow(at.kind);
        if (now === undefined) return false;
        at.from = now;
        at.pct = -1;
        return true;
      },
      move: (frac) => {
        const v = Math.max(0, Math.min(1, at.from + frac));
        setLevel(at.kind, v);
        const pct = Math.round(v * 100);
        if (pct === at.pct) return;
        at.pct = pct;
        setNote({ kind: at.kind, pct });
      },
      end: () => settleLevel(at.kind),
      cancel: () => {
        setLevel(at.kind, at.from);
        settleLevel(at.kind);
        setNote(undefined);
      },
    };
  }, [p.fullscreen]);
  // Built once per layout, never per frame: a gesture rebuilt while a finger is down drops the tap (iOS, Android).
  // Two fingers are a pinch, never taps: pinching used to read as a double tap and skip.
  const { onZoom, fullscreen } = p;
  // Where a sideways drag on the picture began and where it is now, in seconds.
  const [slideFrom, setSlideFrom] = useState<number>();
  // Shared values, not refs: the compiler forbids handing refs to a gesture built during render.
  const slideStart = useSharedValue(0);
  const slideTo = useSharedValue(0);
  const slide = useMemo<Slide | undefined>(() => {
    if (!dur || !stageW) return undefined;
    return {
      begin: () => {
        const from = getTime();
        slideStart.set(from);
        slideTo.set(from);
        setSlideFrom(from);
        setShown(true);
        scrubbing.set(true);
        scrubAt.set(from / dur);
      },
      move: (dx) => {
        const sec = Math.max(
          0,
          Math.min(dur, slideStart.get() + (dx / stageW) * slideSpan(dur)),
        );
        slideTo.set(sec);
        scrubAt.set(sec / dur);
        setScrub(Math.floor(sec));
      },
      end: (ok) => {
        scrubbing.set(false);
        if (ok) {
          played.set(slideTo.get() / dur);
          onSeek(slideTo.get());
        }
        setSlideFrom(undefined);
        setScrub(undefined);
        setPoke((n) => n + 1);
      },
    };
  }, [
    dur,
    stageW,
    getTime,
    onSeek,
    scrubbing,
    scrubAt,
    played,
    slideStart,
    slideTo,
  ]);
  const stage = useMemo(
    () =>
      stageGesture({
        width: stageW,
        height: stageH,
        levels,
        onLeave: () => {
          haptic.light();
          exit.current();
        },
        setShown,
        onTap: () => setPoke((n) => n + 1),
        onSkip: (side) => {
          onSeek(
            Math.max(0, Math.min(dur || Infinity, getTime() + side * SKIP_SEC)),
          );
          setSkip((s) => ({ side, n: s?.side === side ? s.n + 1 : 1 }));
        },
        onZoom:
          fullscreen && onZoom
            ? (fill) => {
                onZoom(fill);
                setZoomNote(fill ? "Zoomed to fill" : "Original");
              }
            : undefined,
        slide,
      }),
    [stageW, stageH, levels, dur, onSeek, getTime, fullscreen, onZoom, slide],
  );
  // A tick under the finger at each chapter start, like YouTube's scrubber.
  const marks = useMemo(
    () => p.chapters.map((c) => c.startSec).filter((s) => s > 0),
    [p.chapters],
  );
  const drag = useMemo(() => {
    const scrubTo = (sec: number) => {
      setShown(true);
      setScrub((was) => {
        if (was !== undefined && marks.some((m) => was < m !== sec < m))
          haptic.tick();
        return sec;
      });
    };
    const seekTo = (sec: number) => {
      onSeek(sec);
    };
    const done = () => {
      setScrub(undefined);
      setPoke((n) => n + 1);
    };
    const frac = (x: number) => {
      "worklet";
      return barW > 0 ? Math.max(0, Math.min(1, x / barW)) : 0;
    };
    const follow = (x: number) => {
      "worklet";
      const f = frac(x);
      scrubAt.set(f);
      const sec = Math.floor(f * dur);
      if (sec === scrubSec.get()) return;
      scrubSec.set(sec);
      scheduleOnRN(scrubTo, sec);
    };
    return Gesture.Pan()
      .maxPointers(1)
      .minDistance(0)
      .onBegin((e) => {
        scrubbing.set(true);
        big.set(withTiming(1, { duration: 120 }));
        scrubSec.set(-1);
        follow(e.x);
      })
      .onUpdate((e) => follow(e.x))
      .onEnd((e, ok) => {
        // A drag the system took over (a swipe home, a scroll) doesn't move the video.
        if (!ok) return;
        played.set(frac(e.x));
        scheduleOnRN(seekTo, frac(e.x) * dur);
      })
      .onFinalize(() => {
        scrubbing.set(false);
        big.set(withTiming(0, { duration: 160 }));
        scheduleOnRN(done);
      });
  }, [barW, dur, onSeek, marks, scrubAt, scrubSec, scrubbing, big, played]);

  // The chapter under the finger, shown in the scrub bubble only.
  const chapter =
    scrub === undefined
      ? undefined
      : p.chapters.reduce<string | undefined>(
          (cur, c) => (c.startSec <= scrub ? c.title : cur),
          undefined,
        );

  const captions = p.cues?.length ? (
    <CaptionOverlay
      cues={p.cues}
      time={getTime}
      raised={shown && !p.locked}
      large={!!p.fullscreen}
    />
  ) : null;
  if (p.locked && p.onLock) {
    const { onLock } = p;
    return <LockedStage onUnlock={() => onLock(false)}>{captions}</LockedStage>;
  }
  // Full screen spreads previous, play and next across the middle of the screen, like YouTube's.
  const spread = p.fullscreen
    ? [
        styles.centerFull,
        { gap: Math.round(Math.min(110, Math.max(48, stageW * 0.11))) },
      ]
    : undefined;
  const actionRow = !!p.fullscreen && !!(p.actions || p.onLock);

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        setStageW(e.nativeEvent.layout.width);
        setStageH(e.nativeEvent.layout.height);
      }}
    >
      <GestureDetector gesture={stage}>
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>

      {captions}

      {level ? (
        <Animated.View
          entering={FadeIn.duration(100)}
          exiting={FadeOut.duration(200)}
          pointerEvents="none"
          style={styles.levelWrap}
        >
          <View style={styles.level}>
            <Text style={styles.levelText}>
              {level.kind === "volume" ? "Volume" : "Brightness"}
            </Text>
            <View style={styles.levelTrack}>
              <View style={[styles.levelFill, { width: `${level.pct}%` }]} />
            </View>
            <Text style={styles.levelText}>{level.pct}%</Text>
          </View>
        </Animated.View>
      ) : null}

      {zoomNote ? (
        <Animated.View
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(200)}
          pointerEvents="none"
          style={styles.zoomWrap}
        >
          <Text style={styles.zoomNote}>{zoomNote}</Text>
        </Animated.View>
      ) : null}

      {skip ? (
        <Animated.View
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(200)}
          pointerEvents="none"
          style={[styles.skip, skip.side < 0 ? styles.skipL : styles.skipR]}
        >
          <Text style={styles.skipText}>
            {skip.side < 0 ? "◂◂◂" : "▸▸▸"}
            {"\n"}
            {skip.n * SKIP_SEC} seconds
          </Text>
        </Animated.View>
      ) : null}

      <Animated.View style={[styles.overlay, fade]} pointerEvents={live}>
        <View
          style={[styles.top, p.fullscreen && styles.topFull]}
          pointerEvents={live}
        >
          <Btn
            onPress={act(p.onMinimize)}
            label={p.fullscreen ? "Exit full screen" : "Minimise"}
          >
            <Glyph d="M6 9l6 6 6-6" />
          </Btn>
          <View style={{ flex: 1 }} pointerEvents="none">
            {p.title ? (
              <>
                <Text style={styles.headTitle} numberOfLines={1}>
                  {p.title}
                </Text>
                {p.channel ? (
                  <Text style={styles.headSub} numberOfLines={1}>
                    {p.channel}
                  </Text>
                ) : null}
              </>
            ) : null}
          </View>
          {/* One glass pill for the switches, like YouTube's and Material 3's players, not loose icons. */}
          <View style={styles.tools} pointerEvents={live}>
            {p.cc !== undefined && p.onCc ? (
              <Btn
                onPress={act(p.onCc)}
                label={p.cc ? "Turn captions off" : "Turn captions on"}
                slim
              >
                <View style={styles.ccBox}>
                  <Text style={styles.ccText}>CC</Text>
                  {p.cc ? <View style={styles.ccOn} /> : null}
                </View>
              </Btn>
            ) : null}
            <AutoplayToggle
              on={p.autoplay}
              onChange={(v) => {
                touch();
                p.onAutoplay(v);
              }}
            />
            <Btn onPress={act(p.onSettings)} label="Settings" slim>
              <GearGlyph />
            </Btn>
          </View>
        </View>

        {spread ? <View style={{ flex: 1 }} pointerEvents="none" /> : null}
        {scrub === undefined ? (
          <View style={[styles.center, spread]} pointerEvents={live}>
            <Btn
              onPress={act(p.onPrev)}
              label="Previous"
              disabled={!p.canPrev}
              round
            >
              <PrevGlyph />
            </Btn>
            <Btn
              onPress={act(p.onToggle)}
              label={p.playing ? "Pause" : "Play"}
              round
              big
            >
              {p.playing ? <PauseGlyph /> : <PlayGlyph />}
            </Btn>
            <Btn
              onPress={act(p.onNext)}
              label="Next"
              disabled={!p.canNext}
              round
            >
              <NextGlyph />
            </Btn>
          </View>
        ) : (
          <View style={[styles.center, spread]} pointerEvents="none">
            <View style={styles.scrubCol}>
              {storyboard ? (
                <StoryboardFrame
                  sb={storyboard}
                  sec={scrub}
                  scale={p.fullscreen ? 1.5 : 1}
                />
              ) : null}
              <View style={styles.bubble}>
                <Text style={styles.bubbleTime}>{clock(scrub) || "0:00"}</Text>
                {slideFrom !== undefined ? (
                  <Text style={styles.bubbleDelta}>
                    {delta(scrub - slideFrom)}
                  </Text>
                ) : null}
                {chapter ? (
                  <Text style={styles.bubbleChapter} numberOfLines={1}>
                    {chapter}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        )}

        <View
          style={[
            styles.bottom,
            p.fullscreen && styles.bottomFull,
            actionRow && styles.bottomOverActions,
          ]}
          pointerEvents={live}
        >
          <View style={styles.time}>
            <TimeText clock={p.clock} scrub={scrub} dur={dur} />
          </View>
          {p.highlight !== undefined && p.onBestPart ? (
            <Pressable
              onPress={act(p.onBestPart)}
              hitSlop={8}
              accessibilityLabel="Jump to the best part"
              style={[styles.time, styles.bestBtn]}
            >
              <View style={styles.bestDot} />
              <Text style={styles.timeText}>
                Best part
                <Text style={styles.bestAt}>
                  {` · ${clock(Math.floor(p.highlight))}`}
                </Text>
              </Text>
            </Pressable>
          ) : null}
          {p.chapter && p.onChapters ? (
            <Pressable
              onPress={act(p.onChapters)}
              hitSlop={8}
              accessibilityLabel="Chapters"
              style={styles.chapterBtn}
            >
              <Text style={styles.chapterBtnText} numberOfLines={1}>
                {p.chapter}
              </Text>
              <Glyph d="M9 6l6 6-6 6" />
            </Pressable>
          ) : (
            <View style={{ flex: 1 }} pointerEvents="none" />
          )}
          <Btn
            onPress={act(p.onFullscreen)}
            label={p.fullscreen ? "Exit full screen" : "Full screen"}
          >
            <Glyph
              d={
                p.fullscreen
                  ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"
                  : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
              }
            />
          </Btn>
        </View>

        {actionRow ? (
          <View
            style={styles.actionRow}
            pointerEvents={live}
            onTouchStart={touch}
          >
            {p.actions}
            {p.onLock ? (
              <FsAction
                icon={<LockIcon size={16} color="#fff" strokeWidth={2.2} />}
                label="Lock"
                onPress={act(() => {
                  setShown(false);
                  p.onLock?.(true);
                })}
              />
            ) : null}
          </View>
        ) : null}
      </Animated.View>

      {/* A thin line under the video (gone in full screen until the controls are up); with the controls
          up it grows a handle and takes a drag anywhere along it. */}
      {shown || !p.fullscreen ? (
        <GestureDetector gesture={drag}>
          <View
            style={[
              styles.barHit,
              p.fullscreen && styles.barHitFull,
              actionRow && styles.barOverActions,
            ]}
            onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
            collapsable={false}
          >
            {/* Full screen keeps the Most replayed hill over the bar while the controls are up, like YouTube's. */}
            {p.heat && barW && (dragging || p.fullscreen) ? (
              <HeatGraph points={p.heat} width={barW} faint={!dragging} />
            ) : null}
            <View style={[styles.track, shown && styles.trackOn]}>
              <Animated.View
                style={[styles.loaded, loadedStyle]}
                pointerEvents="none"
              />
              <Animated.View
                style={[styles.fill, fillStyle]}
                pointerEvents="none"
              />
              {shown && dur
                ? p.chapters
                    .filter((c) => c.startSec > 0)
                    .map((c) => (
                      <View
                        key={c.startSec}
                        style={[
                          styles.tick,
                          { left: `${(c.startSec / dur) * 100}%` },
                        ]}
                      />
                    ))
                : null}
              {shown && dur && p.highlight !== undefined ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.best,
                    { left: `${(p.highlight / dur) * 100}%` },
                  ]}
                />
              ) : null}
            </View>
            {shown ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.handle,
                  // Centred on the line, whatever the bar's height.
                  { top: (p.fullscreen ? 20 : 11) - 9 },
                  handleStyle,
                ]}
              />
            ) : null}
          </View>
        </GestureDetector>
      ) : null}
    </View>
  );
}

const KNOB_TRAVEL = 15;

/** Autoplay as YouTube draws it: the knob slides across and shows play when on, pause when off. */
function AutoplayToggle({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.set(withTiming(on ? 1 : 0, { duration: 180 }));
  }, [on, at]);
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: -3 + at.value * KNOB_TRAVEL }],
  }));
  return (
    <Pressable
      onPress={() => {
        haptic.light();
        onChange(!on);
      }}
      hitSlop={6}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={on ? "Autoplay is on" : "Autoplay is off"}
      style={styles.autoHit}
    >
      <View
        style={[
          styles.autoTrack,
          {
            backgroundColor: on
              ? "rgba(255,255,255,0.75)"
              : "rgba(255,255,255,0.3)",
          },
        ]}
      >
        <Animated.View
          style={[
            styles.autoKnob,
            { backgroundColor: on ? "#fff" : "#6f6f6f" },
            knob,
          ]}
        >
          <Svg width={11} height={11} viewBox="0 0 24 24">
            <Path
              d={
                on ? "M8 5.5v13l10.5-6.5z" : "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"
              }
              fill={on ? "#0f0f0f" : "#fff"}
            />
          </Svg>
        </Animated.View>
      </View>
    </Pressable>
  );
}

const delta = (sec: number) =>
  `${sec < 0 ? "−" : "+"}${clock(Math.abs(Math.round(sec))) || "0:00"}`;

/** One button in full screen's row under the bar. */
export function FsAction({
  icon,
  label,
  onPress,
  hint,
}: {
  icon: React.ReactNode;
  label?: string;
  onPress: () => void;
  /** Read out instead of the label, for a button that shows only a count. */
  hint?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      style={({ pressed }) => [styles.fsAction, pressed && styles.fsActionOn]}
    >
      {icon}
      {label ? <Text style={styles.fsActionText}>{label}</Text> : null}
    </Pressable>
  );
}

const LOCK_HINT_MS = 2500;

/** Locked full screen: touches do nothing; a tap shows the lock for a moment, and tapping that unlocks. */
function LockedStage({
  onUnlock,
  children,
}: {
  onUnlock: () => void;
  children?: React.ReactNode;
}) {
  const [hint, setHint] = useState(true);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), LOCK_HINT_MS);
    return () => clearTimeout(t);
  }, [hint]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => setHint((h) => !h)}
        accessibilityLabel="Screen locked"
      />
      {children}
      {hint ? (
        <Animated.View
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(200)}
          style={styles.lockWrap}
          pointerEvents="box-none"
        >
          <Pressable
            onPress={() => {
              haptic.light();
              onUnlock();
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Unlock the screen"
            style={styles.lockBtn}
          >
            <LockOpenIcon size={18} color="#fff" strokeWidth={2.2} />
            <Text style={styles.lockText}>Tap to unlock</Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** The one piece of the controls that follows the clock; it re-renders alone, the rest stays put. */
function TimeText({
  clock: ticks,
  scrub,
  dur,
}: {
  clock: Clock;
  scrub?: number;
  dur: number;
}) {
  const at = useClock(ticks);
  return (
    <Text style={styles.timeText}>
      {clock(scrub ?? at) || "0:00"}
      {dur ? ` / ${clock(dur)}` : ""}
    </Text>
  );
}

function Btn({
  children,
  onPress,
  label,
  disabled,
  round,
  big,
  slim,
}: {
  children: React.ReactNode;
  onPress: () => void;
  label: string;
  disabled?: boolean;
  round?: boolean;
  big?: boolean;
  /** Inside the glass pill: narrower, so the pill stays compact. */
  slim?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityLabel={label}
      style={[
        styles.btn,
        round && styles.round,
        big && styles.big,
        slim && styles.slim,
        disabled && { opacity: 0.35 },
      ]}
    >
      {children}
    </Pressable>
  );
}

const Glyph = ({ d }: { d: string }) => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
    <Path
      d={d}
      stroke="#fff"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

const PlayGlyph = () => (
  <Svg width={34} height={34} viewBox="0 0 24 24">
    <Path
      d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"
      fill="#fff"
    />
  </Svg>
);
const PauseGlyph = () => (
  <Svg width={32} height={32} viewBox="0 0 24 24">
    <Path d="M7 5h3.2v14H7zM13.8 5H17v14h-3.2z" fill="#fff" />
  </Svg>
);
const PrevGlyph = () => (
  <Svg width={24} height={24} viewBox="0 0 24 24">
    <Path
      d="M6 5h2.4v14H6zM19 5.8v12.4a.8.8 0 0 1-1.25.66L9.6 12.66a.8.8 0 0 1 0-1.32l8.15-6.2A.8.8 0 0 1 19 5.8z"
      fill="#fff"
    />
  </Svg>
);
const NextGlyph = () => (
  <Svg width={24} height={24} viewBox="0 0 24 24">
    <Path
      d="M18 5h-2.4v14H18zM5 5.8v12.4a.8.8 0 0 0 1.25.66l8.15-6.2a.8.8 0 0 0 0-1.32l-8.15-6.2A.8.8 0 0 0 5 5.8z"
      fill="#fff"
    />
  </Svg>
);
const GearGlyph = () => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
      stroke="#fff"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

// No scrim over the picture, so text carries its own shadow to stay readable on bright frames.
const SHADOW = {
  textShadowColor: "rgba(0,0,0,0.6)",
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 4,
};

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 6,
    paddingTop: 6,
  },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    height: 40,
    paddingHorizontal: 4,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.42)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.12)",
  },
  slim: { width: 38 },
  autoHit: {
    height: 40,
    paddingHorizontal: 6,
    justifyContent: "center",
  },
  // YouTube's autoplay switch: a short track, and a knob that carries play or pause.
  autoTrack: {
    width: 36,
    height: 14,
    borderRadius: 7,
    justifyContent: "center",
  },
  autoKnob: {
    position: "absolute",
    left: 0,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  ccBox: {
    minWidth: 26,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.6,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  ccText: { color: "#fff", fontSize: 10.5, ...display("800") },
  // YouTube's red line under CC while captions are on.
  ccOn: {
    position: "absolute",
    left: 2,
    right: 2,
    bottom: -6,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: RED,
  },
  headTitle: { color: "#fff", fontSize: 16, ...SHADOW, ...display("700") },
  headSub: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 13,
    marginTop: 1,
    ...SHADOW,
  },
  // Rows stacked, never overlapping, so each button gets its own touches on every platform.
  center: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 34,
  },
  // Centred on the whole screen, not on the room left between the top and bottom rows.
  centerFull: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  bottom: {
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
  },
  btn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  big: { width: 64, height: 64, borderRadius: 32 },
  time: {
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  bestBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginLeft: 8,
  },
  bestDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#ff1684" },
  bestAt: { color: "rgba(255,255,255,0.7)" },
  timeText: {
    color: "#fff",
    fontSize: 12.5,
    fontVariant: ["tabular-nums"],
    ...display("700"),
  },
  scrubCol: { alignItems: "center", gap: 8 },
  chapterBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 8,
  },
  chapterBtnText: {
    flexShrink: 1,
    color: "rgba(255,255,255,0.9)",
    ...SHADOW,
    fontSize: 12.5,
    ...display("700"),
  },
  bubble: {
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.6)",
    maxWidth: "70%",
  },
  bubbleTime: {
    color: "#fff",
    fontSize: 18,
    fontVariant: ["tabular-nums"],
    ...display("800"),
  },
  bubbleDelta: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 12.5,
    fontVariant: ["tabular-nums"],
    marginTop: 1,
    ...display("700"),
  },
  bubbleChapter: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12.5,
    marginTop: 2,
  },
  skip: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "38%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  skipL: { left: 0, borderTopRightRadius: 999, borderBottomRightRadius: 999 },
  skipR: { right: 0, borderTopLeftRadius: 999, borderBottomLeftRadius: 999 },
  skipText: {
    color: "#fff",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    ...display("700"),
  },
  levelWrap: {
    position: "absolute",
    top: 24,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  level: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  levelText: {
    color: "#fff",
    fontSize: 12.5,
    fontVariant: ["tabular-nums"],
    ...display("700"),
  },
  levelTrack: {
    width: 110,
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  levelFill: { height: "100%", backgroundColor: "#fff" },
  zoomWrap: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  zoomNote: {
    color: "#fff",
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.6)",
    ...display("700"),
  },
  // Straddles the video's bottom edge, so a drag can start just under the picture too.
  heat: { position: "absolute", left: 0, bottom: "50%" },
  barHit: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: -11,
    height: 22,
    justifyContent: "center",
  },
  // Full screen, like YouTube: the bar sits above the bottom edge with room to grab it, the time
  // and buttons above it.
  barHitFull: { left: 16, right: 16, bottom: 10, height: 40 },
  bottomFull: { paddingBottom: 46, paddingHorizontal: 14 },
  // With the row of actions under the bar, the bar and the time move up over it.
  bottomOverActions: { paddingBottom: 86 },
  barOverActions: { bottom: 50 },
  actionRow: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 10,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  fsAction: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    borderRadius: 17,
    // Grey, not see-through black: the pills sit over the black beside the picture as often as over it.
    backgroundColor: "rgba(38,38,38,0.78)",
  },
  fsActionOn: { backgroundColor: "rgba(255,255,255,0.2)" },
  fsActionText: {
    color: "#fff",
    fontSize: 13,
    fontVariant: ["tabular-nums"],
    ...display("700"),
  },
  lockWrap: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 28,
    justifyContent: "center",
  },
  lockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: "rgba(38,38,38,0.85)",
  },
  lockText: { color: "#fff", fontSize: 13.5, ...display("700") },
  topFull: { paddingTop: 12, paddingHorizontal: 10 },
  track: {
    height: 2,
    backgroundColor: "rgba(255,255,255,0.25)",
  },
  trackOn: { height: 3 },
  // The part already downloaded, under the red, like YouTube's lighter line.
  loaded: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(255,255,255,0.4)",
  },
  fill: { height: "100%", backgroundColor: RED },
  tick: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: "rgba(0,0,0,0.7)",
  },
  best: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 6,
    marginLeft: -3,
    borderRadius: 1,
    backgroundColor: "#ff1684",
  },
  handle: {
    position: "absolute",
    left: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: RED,
  },
});
