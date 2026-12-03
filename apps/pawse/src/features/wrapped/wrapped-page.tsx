import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { captureRef } from "react-native-view-shot";

import { Artwork } from "../../components/artwork";
import { allPlays } from "../../data/journal";
import { haptic } from "../../lib/haptics";
import { useSetting } from "../../lib/settings";
import { playTapped } from "../../lib/tap-play";
import { display } from "../../lib/type";
import { knownSongs } from "../../data/import/known";
import { matchTracks } from "../../data/import/match";
import { bestThumbnail } from "@pawse/music-core";
import {
  type Ranked,
  summarise,
  withFound,
  type Wrapped,
} from "../../lib/wrapped";
import { archiveWrapped, readArchive } from "../../lib/wrapped-archive";
import {
  setSoundtrackMuted,
  startSoundtrack,
  stopSoundtrack,
} from "../../lib/wrapped-soundtrack";
import { Cat, type CatColor } from "../cat/cat";

const SLIDE_MS = 7000;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
// Each slide's wash over the blurred cover: two stops, deep enough for white text.
const WASH: [string, string][] = [
  ["#5b2bd9", "#12072e"],
  ["#0f8a6c", "#04221b"],
  ["#c2245a", "#2b0614"],
  ["#2457d6", "#06122e"],
  ["#d9651a", "#2e1203"],
  ["#7a2bc2", "#17062b"],
  ["#0d7f99", "#031c22"],
  ["#3d2a9e", "#0c0920"],
];
const PERSONALITY: Record<Wrapped["personality"], [string, string]> = {
  "early bird": ["an early bird", "Most of your music played before 11 am."],
  daytime: ["a daytime listener", "Afternoons were your soundtrack."],
  evening: ["an evening listener", "Your music came alive after 5 pm."],
  "night owl": ["a night owl", "Most of your music played after 10 pm."],
};
const SOURCE_NAMES: Record<string, string> = {
  pawse: "Pawse",
  "ytm-history": "your other devices",
  "ytm-takeout": "YouTube Music",
  "apple-music": "Apple Music",
};

const thumbs = (art?: string) =>
  art ? [{ url: art, width: 120, height: 120 }] : undefined;
const big = (art?: string) =>
  art?.replace(/=w\d+-h\d+[^&]*$/, "=w1200-h1200-l90-rj");
const whole = (n: number) => Math.round(n).toLocaleString();
const dateText = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: "long", day: "numeric" });
const joinNames = (a: string[]) =>
  a.length < 2
    ? a.join("")
    : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;

const asTrack = (r: Ranked) =>
  r.trackId
    ? {
        id: r.trackId,
        source: "youtube" as const,
        title: r.title,
        artists: [{ name: r.artist }],
        thumbnails: thumbs(r.art) ?? [],
      }
    : undefined;

/** Top songs from Apple's or Takeout's files, found on YouTube Music for a cover and something to play. */
async function findOnYouTube(
  songs: Ranked[],
): Promise<Map<string, { trackId: string; art?: string }>> {
  const results = await matchTracks(
    songs.map((s) => ({ title: s.title, artist: s.artist })),
    undefined,
    undefined,
    { known: knownSongs() },
  );
  const out = new Map<string, { trackId: string; art?: string }>();
  results.forEach((r, n) => {
    const t = r.track ?? (r.status === "unsure" ? r.candidates[0] : undefined);
    if (t)
      out.set(songs[n].key, {
        trackId: t.id,
        art: bestThumbnail(t.thumbnails, 120),
      });
  });
  return out;
}

export default function WrappedPage() {
  const { year: y } = useLocalSearchParams<{ year?: string }>();
  const year = Number(y) || new Date().getFullYear();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [w, setW] = useState<Wrapped | null>(null);
  const [i, setI] = useState(0);
  const [muted, setMuted] = useState(false);
  const card = useRef<View>(null);

  useEffect(() => {
    let live = true;
    void allPlays(
      new Date(year, 0, 1).getTime(),
      new Date(year + 1, 0, 1).getTime(),
    ).then(async (plays) => {
      // The kept copy stands in when the plays behind it are gone or thinner.
      const kept = readArchive()[year];
      const fresh = summarise(plays, year);
      const sum = kept && kept.minutes > fresh.minutes + 0.5 ? kept : fresh;
      if (!live) return;
      setW(sum);
      archiveWrapped(sum);
      const missing = sum.topSongs.filter((s) => !s.trackId || !s.art);
      if (!missing.length) return;
      const found = await findOnYouTube(missing).catch(() => undefined);
      if (!live || !found?.size) return;
      const full = withFound(sum, found);
      setW(full);
      archiveWrapped(full);
    });
    return () => {
      live = false;
    };
  }, [year]);

  // The song of the year plays under every slide, like a recap video.
  const song = w?.topSongs.find((s) => s.trackId);
  useEffect(() => {
    const t = song && asTrack(song);
    if (!t) return;
    void startSoundtrack(t);
    return () => void stopSoundtrack();
  }, [song?.trackId]); // eslint-disable-line react-hooks/exhaustive-deps

  const slides = w ? buildSlides(w, !!song && !muted) : [];
  const last = slides.length - 1;
  const go = (d: number) => setI((cur) => Math.max(0, Math.min(last, cur + d)));

  // Stories move on by themselves; holding a finger down stops the clock.
  const progress = useSharedValue(0);
  const elapsed = useRef(0);
  const since = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const run = () => {
    clearTimeout(timer.current);
    if (i >= last) {
      progress.value = 1;
      return;
    }
    const left = SLIDE_MS - elapsed.current;
    since.current = Date.now();
    progress.value = withTiming(1, { duration: left, easing: Easing.linear });
    timer.current = setTimeout(() => go(1), left);
  };
  const hold = () => {
    clearTimeout(timer.current);
    cancelAnimation(progress);
    elapsed.current += Date.now() - since.current;
  };
  const shown = useRef(0);
  useEffect(() => {
    if (!w) return;
    if (shown.current !== i) haptic.light();
    shown.current = i;
    elapsed.current = 0;
    progress.value = 0;
    run();
    return () => clearTimeout(timer.current);
  }, [i, w, last]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") router.back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const share = async () => {
    try {
      const uri = await captureRef(card, { format: "png", quality: 1 });
      await Share.share({ url: uri, message: `My ${year} on Pawse` });
    } catch {}
  };
  const toggleSound = () => {
    setMuted(!muted);
    setSoundtrackMuted(!muted);
  };

  const wide = width > 640;
  const cardW = wide ? Math.min(460, width - 40) : width;
  const cardH = wide
    ? Math.min(height - 60, 840)
    : height - insets.top - insets.bottom;
  const wash = WASH[i % WASH.length];
  const cover = big(w?.topSongs[0]?.art);

  return (
    <View style={styles.root}>
      {cover ? (
        <Image
          source={cover}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          blurRadius={60}
        />
      ) : null}
      <Animated.View
        key={`bg${i}`}
        entering={FadeIn.duration(500)}
        exiting={FadeOut.duration(500)}
        style={StyleSheet.absoluteFill}
      >
        <LinearGradient
          colors={[`${wash[0]}e6`, `${wash[1]}f5`]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {!w ? (
        <ActivityIndicator color="#fff" style={{ flex: 1 }} />
      ) : (
        <View
          style={[
            { width: cardW, height: cardH, alignSelf: "center" },
            wide ? styles.floating : { marginTop: insets.top },
          ]}
        >
          <View
            ref={card}
            collapsable={false}
            style={[styles.card, wide && styles.cardWide]}
          >
            <LinearGradient
              colors={[wash[0], wash[1]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.glow} />
            <Animated.View
              key={i}
              entering={FadeIn.duration(300)}
              style={styles.body}
            >
              {slides[i]?.body}
            </Animated.View>
            <Text style={styles.brand}>Pawse Wrapped {year}</Text>
          </View>

          {slides.length > 1 ? (
            <Pressable
              style={StyleSheet.absoluteFill}
              onPressIn={hold}
              onPressOut={run}
              onPress={(e) => go(e.nativeEvent.locationX < cardW / 3 ? -1 : 1)}
              accessibilityLabel="Next slide"
            />
          ) : null}

          <View style={styles.bars} pointerEvents="none">
            {slides.map((s, n) => (
              <Segment
                key={s.id}
                state={n < i ? "done" : n === i ? "now" : "later"}
                progress={progress}
              />
            ))}
          </View>
          <View style={styles.corner}>
            {song ? (
              <Pressable
                onPress={toggleSound}
                hitSlop={10}
                accessibilityLabel={muted ? "Sound on" : "Sound off"}
              >
                <SpeakerGlyph off={muted} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityLabel="Close"
            >
              <CloseGlyph />
            </Pressable>
          </View>

          {i === last && slides.length > 1 ? (
            <Animated.View
              entering={FadeInDown.delay(400)}
              style={styles.actions}
            >
              {Platform.OS !== "web" ? (
                <Pressable onPress={share} style={styles.btn}>
                  <Text style={styles.btnText}>Share</Text>
                </Pressable>
              ) : null}
              {song ? (
                <Pressable
                  onPress={() => {
                    const tracks = w.topSongs.flatMap((s) => asTrack(s) ?? []);
                    void stopSoundtrack().then(() =>
                      playTapped(tracks, 0, {
                        source: { type: "library", title: `Top songs ${year}` },
                      }),
                    );
                  }}
                  style={[styles.btn, styles.ghost]}
                >
                  <Text style={[styles.btnText, { color: "#fff" }]}>
                    Play your top songs
                  </Text>
                </Pressable>
              ) : null}
            </Animated.View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function Segment({
  state,
  progress,
}: {
  state: "done" | "now" | "later";
  progress: { value: number };
}) {
  const fill = useAnimatedStyle(() => ({
    width: `${(state === "done" ? 1 : state === "now" ? progress.value : 0) * 100}%`,
  }));
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.barFill, fill]} />
    </View>
  );
}

function SpeakerGlyph({ off }: { off: boolean }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path d="M4 9h4l5-4v14l-5-4H4z" fill="#fff" />
      {off ? (
        <Path
          d="M17 9l5 6M22 9l-5 6"
          stroke="#fff"
          strokeWidth={2}
          strokeLinecap="round"
        />
      ) : (
        <Path
          d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"
          stroke="#fff"
          strokeWidth={2}
          strokeLinecap="round"
        />
      )}
    </Svg>
  );
}

function CloseGlyph() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path
        d="M6 6l12 12M18 6L6 18"
        stroke="#fff"
        strokeWidth={2.2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

type Slide = { id: string; body: ReactNode };

function buildSlides(w: Wrapped, playing: boolean): Slide[] {
  if (w.minutes < 1) return [{ id: "empty", body: <Empty year={w.year} /> }];
  const s: Slide[] = [
    { id: "intro", body: <Intro year={w.year} songs={w.topSongs} /> },
    { id: "minutes", body: <Minutes w={w} /> },
  ];
  if (w.topSongs[0]) {
    s.push({
      id: "song",
      body: <TopSong song={w.topSongs[0]} playing={playing} />,
    });
    s.push({
      id: "songs",
      body: <List title="Your top songs" items={w.topSongs} />,
    });
  }
  if (w.topArtists[0]) s.push({ id: "artists", body: <Artists w={w} /> });
  s.push({ id: "months", body: <Months w={w} /> });
  s.push({ id: "habits", body: <Habits w={w} /> });
  s.push({ id: "summary", body: <Summary w={w} /> });
  return s;
}

function Kicker({ children }: { children: ReactNode }) {
  return <Text style={styles.kicker}>{children}</Text>;
}

function Mochi({ mood, size = 96 }: { mood: "sleep"; size?: number }) {
  const color = useSetting<CatColor>("catColor", "orange");
  return <Cat mood={mood} size={size} color={color} />;
}

/** A number that counts up when its slide opens. */
function CountUp({ to, style }: { to: number; style: object }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / 1600);
      setN(to * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return (
    <Text style={style} accessibilityLabel={whole(to)}>
      {whole(n)}
    </Text>
  );
}

const FAN = [
  { x: -78, r: "-11deg", y: 14 },
  { x: 78, r: "11deg", y: 14 },
  { x: 0, r: "0deg", y: 0 },
];

/** The year's top covers, fanned like a stack of records. */
function CoverFan({ songs }: { songs: Ranked[] }) {
  const arts = songs.filter((s) => s.art).slice(0, 3);
  if (!arts.length) return null;
  // The top song sits in front, in the middle.
  const order = arts.length === 3 ? [arts[1], arts[2], arts[0]] : arts;
  const spots = arts.length === 3 ? FAN : FAN.slice(2);
  return (
    <View style={styles.fan}>
      {order.map((s, n) => (
        <Animated.View
          key={s.key}
          entering={FadeInDown.delay(120 + n * 140).springify()}
          style={[
            styles.fanCover,
            {
              transform: [
                { translateX: spots[n]?.x ?? 0 },
                { translateY: spots[n]?.y ?? 0 },
                { rotate: spots[n]?.r ?? "0deg" },
              ],
            },
          ]}
        >
          <Artwork
            thumbnails={thumbs(big(s.art))}
            size={150}
            radius={14}
            seed={s.key}
          />
        </Animated.View>
      ))}
    </View>
  );
}

function Intro({ year, songs }: { year: number; songs: Ranked[] }) {
  return (
    <View style={styles.center}>
      <CoverFan songs={songs} />
      <Animated.Text
        entering={FadeInDown.delay(250).springify()}
        style={styles.year}
      >
        {year}
      </Animated.Text>
      <Animated.Text entering={FadeInDown.delay(450)} style={styles.lead}>
        Your year in music
      </Animated.Text>
      <Animated.Text entering={FadeInDown.delay(650)} style={styles.note}>
        Every song, every minute. Let’s look back.
      </Animated.Text>
    </View>
  );
}

function Minutes({ w }: { w: Wrapped }) {
  const days = w.minutes / 1440;
  return (
    <View style={styles.center}>
      <Kicker>You listened for</Kicker>
      <CountUp to={w.minutes} style={styles.huge} />
      <Text style={styles.lead}>minutes</Text>
      <Animated.Text entering={FadeInDown.delay(1600)} style={styles.note}>
        {days >= 1
          ? `That's ${days.toFixed(1)} days of music, across ${whole(w.songs)} songs.`
          : `Across ${whole(w.songs)} songs.`}
      </Animated.Text>
    </View>
  );
}

function TopSong({ song, playing }: { song: Ranked; playing: boolean }) {
  const breathe = useSharedValue(1);
  useEffect(() => {
    breathe.value = withRepeat(
      withTiming(1.035, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [breathe]);
  const art = useAnimatedStyle(() => ({
    transform: [{ scale: breathe.value }],
  }));
  return (
    <View style={styles.center}>
      <Kicker>Your song of the year</Kicker>
      <Animated.View
        entering={FadeInDown.delay(150).springify()}
        style={[styles.cover, art]}
      >
        <Artwork
          thumbnails={thumbs(big(song.art))}
          size={250}
          radius={20}
          seed={song.key}
        />
      </Animated.View>
      <Animated.Text
        entering={FadeInDown.delay(400)}
        style={styles.title}
        numberOfLines={2}
      >
        {song.title}
      </Animated.Text>
      <Animated.Text entering={FadeInDown.delay(500)} style={styles.sub}>
        {song.artist}
      </Animated.Text>
      <Animated.Text entering={FadeInDown.delay(700)} style={styles.note}>
        {whole(song.plays)} plays · {whole(song.minutes)} minutes
      </Animated.Text>
      {playing ? (
        <Animated.View entering={FadeIn.delay(900)} style={styles.pill}>
          <Bars />
          <Text style={styles.pillText}>Playing now</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Three little level bars, for "this is what you hear". */
function Bars() {
  return (
    <View style={styles.levels}>
      {[0, 1, 2].map((n) => (
        <Level key={n} delay={n * 180} />
      ))}
    </View>
  );
}

function Level({ delay }: { delay: number }) {
  const h = useSharedValue(4);
  useEffect(() => {
    const t = setTimeout(() => {
      h.value = withRepeat(withTiming(12, { duration: 420 }), -1, true);
    }, delay);
    return () => clearTimeout(t);
  }, [h, delay]);
  const s = useAnimatedStyle(() => ({ height: h.value }));
  return <Animated.View style={[styles.level, s]} />;
}

function List({ title, items }: { title: string; items: Ranked[] }) {
  return (
    <View style={styles.top}>
      <Kicker>{title}</Kicker>
      {items.map((s, n) => (
        <Animated.View
          key={s.key}
          entering={FadeInDown.delay(150 + 110 * n).springify()}
          style={styles.row}
        >
          <Text style={[styles.rank, n === 0 && styles.rankFirst]}>
            {n + 1}
          </Text>
          <Artwork
            thumbnails={thumbs(s.art)}
            size={60}
            radius={10}
            seed={s.key}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {s.title}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {s.artist}
            </Text>
          </View>
          <Text style={styles.count}>{whole(s.plays)}×</Text>
        </Animated.View>
      ))}
    </View>
  );
}

function Artists({ w }: { w: Wrapped }) {
  const [first, ...rest] = w.topArtists;
  return (
    <View style={styles.top}>
      <Kicker>Your top artist</Kicker>
      <View style={styles.artistHead}>
        <Animated.View entering={FadeInDown.delay(100).springify()}>
          <Artwork
            thumbnails={thumbs(big(first.art))}
            size={170}
            round
            seed={first.key}
          />
        </Animated.View>
        <Text style={styles.title} numberOfLines={2}>
          {first.title}
        </Text>
        <Text style={styles.note}>{whole(first.minutes)} minutes together</Text>
      </View>
      {rest.map((a, n) => (
        <Animated.View
          key={a.key}
          entering={FadeInDown.delay(500 + 100 * n)}
          style={styles.row}
        >
          <Text style={styles.rank}>{n + 2}</Text>
          <Text style={[styles.rowTitle, { flex: 1 }]} numberOfLines={1}>
            {a.title}
          </Text>
          <Text style={styles.rowSub}>{whole(a.minutes)} min</Text>
        </Animated.View>
      ))}
    </View>
  );
}

const CHART_H = 150;

function MonthBar({
  minutes,
  max,
  top,
  n,
}: {
  minutes: number;
  max: number;
  top: boolean;
  n: number;
}) {
  const h = useSharedValue(2);
  useEffect(() => {
    const t = setTimeout(
      () => {
        h.value = withTiming(Math.max(2, (minutes / max) * CHART_H), {
          duration: 700,
          easing: Easing.out(Easing.cubic),
        });
      },
      300 + n * 60,
    );
    return () => clearTimeout(t);
  }, [h, minutes, max, n]);
  const s = useAnimatedStyle(() => ({ height: h.value }));
  return (
    <View style={styles.col}>
      {top ? <Text style={styles.barValue}>{whole(minutes)}</Text> : null}
      <Animated.View style={[styles.mbar, { opacity: top ? 1 : 0.4 }, s]} />
      <Text style={[styles.month, top && { color: "#fff" }]}>
        {MONTHS[n][0]}
      </Text>
    </View>
  );
}

function Months({ w }: { w: Wrapped }) {
  const max = Math.max(...w.months, 1);
  const label = MONTHS.map((m, n) => `${m} ${whole(w.months[n])}`).join(", ");
  return (
    <View style={styles.center}>
      <Kicker>Your biggest month</Kicker>
      <Animated.Text
        entering={FadeInDown.delay(100).springify()}
        style={styles.huge}
      >
        {MONTHS[w.topMonth]}
      </Animated.Text>
      <Text style={styles.note}>
        {whole(w.months[w.topMonth])} minutes of music
      </Text>
      <View
        style={styles.chart}
        accessible
        accessibilityLabel={`Minutes each month: ${label}`}
      >
        {w.months.map((m, n) => (
          <MonthBar
            key={n}
            n={n}
            minutes={m}
            max={max}
            top={n === w.topMonth}
          />
        ))}
      </View>
    </View>
  );
}

function Habits({ w }: { w: Wrapped }) {
  const [who, why] = PERSONALITY[w.personality];
  const facts: [string, string][] = [
    [`${w.streak}`, "days in a row with music"],
    ...(w.busiestDay
      ? ([
          [
            dateText(w.busiestDay.at),
            `your biggest day: ${whole(w.busiestDay.minutes)} minutes`,
          ],
        ] as [string, string][])
      : []),
    ...(w.onRepeat
      ? ([
          [
            `${w.onRepeat.plays}×`,
            `${w.onRepeat.title} in one day, on ${dateText(w.onRepeat.at)}`,
          ],
        ] as [string, string][])
      : []),
    [whole(w.artists), "artists in your year"],
  ];
  return (
    <View style={styles.top}>
      <Kicker>How you listened</Kicker>
      <Animated.Text
        entering={FadeInDown.delay(100).springify()}
        style={[styles.title, { textAlign: "left", marginTop: 0 }]}
      >
        You’re {who}
      </Animated.Text>
      <Text style={[styles.note, { textAlign: "left" }]}>{why}</Text>
      <View style={styles.facts}>
        {facts.map(([b, s], n) => (
          <Animated.View
            key={s}
            entering={FadeInDown.delay(400 + n * 200).springify()}
          >
            <Text style={styles.factBig}>{b}</Text>
            <Text style={styles.factSmall} numberOfLines={2}>
              {s}
            </Text>
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

function Summary({ w }: { w: Wrapped }) {
  const from = Object.entries(w.sources)
    .filter(([, m]) => (m ?? 0) >= 1)
    .map(([o]) => SOURCE_NAMES[o] ?? o);
  const first = w.topSongs[0];
  return (
    <View style={[styles.top, { paddingBottom: 60 }]}>
      <View style={styles.sumHead}>
        {first ? (
          <Artwork
            thumbnails={thumbs(big(first.art))}
            size={120}
            radius={14}
            seed={first.key}
          />
        ) : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.factBig}>{whole(w.minutes)}</Text>
          <Text style={styles.factSmall}>minutes in {w.year}</Text>
          <Text style={[styles.factSmall, { marginTop: 6 }]}>
            {MONTHS[w.topMonth]} · {PERSONALITY[w.personality][0]}
          </Text>
        </View>
      </View>
      <View style={styles.split}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.kicker}>Top artists</Text>
          {w.topArtists.map((a, n) => (
            <Text key={a.key} style={styles.small} numberOfLines={1}>
              {n + 1} {a.title}
            </Text>
          ))}
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.kicker}>Top songs</Text>
          {w.topSongs.map((s, n) => (
            <Text key={s.key} style={styles.small} numberOfLines={1}>
              {n + 1} {s.title}
            </Text>
          ))}
        </View>
      </View>
      {from.length ? (
        <Text style={styles.from}>From {joinNames(from)}</Text>
      ) : null}
    </View>
  );
}

function Empty({ year }: { year: number }) {
  return (
    <View style={styles.center}>
      <Mochi mood="sleep" />
      <Text style={styles.title}>Nothing for {year} yet</Text>
      <Text style={styles.note}>
        Play some music, or bring in what you played elsewhere this year.
      </Text>
      <Pressable
        onPress={() => router.push("/import")}
        style={[styles.btn, { marginTop: 18 }]}
      >
        <Text style={styles.btnText}>Import past listening</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000", justifyContent: "center" },
  floating: {
    borderRadius: 28,
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 40,
    shadowOffset: { width: 0, height: 20 },
  },
  card: { flex: 1, overflow: "hidden" },
  cardWide: { borderRadius: 28 },
  glow: {
    position: "absolute",
    width: 460,
    height: 460,
    borderRadius: 230,
    top: -180,
    right: -180,
    backgroundColor: "rgba(255,255,255,0.09)",
  },
  body: { flex: 1, paddingHorizontal: 26, paddingTop: 64, paddingBottom: 80 },
  brand: {
    position: "absolute",
    bottom: 24,
    left: 26,
    color: "rgba(255,255,255,0.6)",
    fontSize: 12,
    ...display("800"),
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  bars: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    gap: 4,
  },
  bar: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.28)",
  },
  barFill: { height: 3, backgroundColor: "#fff" },
  corner: {
    position: "absolute",
    top: 26,
    right: 16,
    flexDirection: "row",
    gap: 18,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  top: { flex: 1, justifyContent: "center", gap: 12 },
  kicker: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 13,
    ...display("800"),
    letterSpacing: 1.4,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  year: {
    color: "#fff",
    fontSize: 104,
    ...display("900"),
    letterSpacing: -5,
    lineHeight: 110,
  },
  huge: {
    color: "#fff",
    fontSize: 72,
    ...display("900"),
    letterSpacing: -3,
    textAlign: "center",
  },
  lead: { color: "#fff", fontSize: 26, ...display("800"), marginTop: -6 },
  title: {
    color: "#fff",
    fontSize: 30,
    ...display("900"),
    letterSpacing: -0.8,
    textAlign: "center",
    marginTop: 12,
  },
  sub: { color: "rgba(255,255,255,0.85)", fontSize: 18, ...display("700") },
  note: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
    marginTop: 6,
  },
  cover: {
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
    marginVertical: 8,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 14,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  pillText: { color: "#fff", fontSize: 13, ...display("800") },
  levels: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 12 },
  level: { width: 3, borderRadius: 1.5, backgroundColor: "#fff" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rank: { width: 24, color: "#fff", fontSize: 20, ...display("900") },
  rankFirst: { fontSize: 28 },
  count: { color: "rgba(255,255,255,0.85)", fontSize: 15, ...display("800") },
  artistHead: { alignItems: "center", gap: 6, marginBottom: 18 },
  rowTitle: { color: "#fff", fontSize: 17, ...display("700") },
  rowSub: { color: "rgba(255,255,255,0.72)", fontSize: 14, marginTop: 2 },
  chart: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 2,
    height: CHART_H + 44,
    marginTop: 26,
    alignSelf: "stretch",
  },
  col: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  mbar: {
    alignSelf: "stretch",
    marginHorizontal: 3,
    backgroundColor: "#fff",
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  barValue: {
    color: "#fff",
    fontSize: 12,
    ...display("800"),
    marginBottom: 4,
  },
  month: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 12,
    ...display("700"),
    marginTop: 6,
  },
  facts: { gap: 18, marginTop: 20 },
  factBig: {
    color: "#fff",
    fontSize: 36,
    ...display("900"),
    letterSpacing: -1,
  },
  factSmall: { color: "rgba(255,255,255,0.78)", fontSize: 15 },
  sumHead: { flexDirection: "row", alignItems: "center", gap: 16 },
  split: { flexDirection: "row", gap: 18, marginTop: 22 },
  small: { color: "#fff", fontSize: 15, ...display("700") },
  fan: {
    width: 320,
    height: 190,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  fanCover: {
    position: "absolute",
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
  },
  from: { color: "rgba(255,255,255,0.65)", fontSize: 13, marginTop: 18 },
  actions: {
    position: "absolute",
    bottom: 56,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
  },
  btn: {
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 23,
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  ghost: { backgroundColor: "rgba(255,255,255,0.18)" },
  btnText: { color: "#000", fontSize: 15, ...display("800") },
});
