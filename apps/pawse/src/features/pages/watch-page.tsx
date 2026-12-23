import type {
  FeedChip,
  VideoFeed,
  VideoSearchResults,
} from "@pawse/music-core";
import { useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { CaughtUp } from "../../components/caught-up";
import { CloseGlyph } from "../../components/glyphs";
import { useTabRoot } from "../../components/page";
import { CatState, Chip, Screen, SkeletonShelves } from "../../components/ui";
import {
  ChannelRow,
  VideoCard,
  VideoPlaylistRow,
} from "../../components/video-card";
import { subscriptionsFeed } from "../../data/channels";
import { useLibrary } from "../../data/library";
import { useVideoFilter } from "../../lib/block";
import { CUSTOM_FEED, customFeed, isCustomChip } from "../../lib/custom-feed";
import { ytv } from "../../lib/engine";
import { forYou } from "../../lib/for-you";
import { useHomeSections } from "../../lib/home-sections";
import { push } from "../../lib/nav";
import { useSessionLost } from "../../lib/session-state";
import { setSetting, useSetting } from "../../lib/settings";
import { display } from "../../lib/type";
import { useResource } from "../../lib/use-resource";
import { videoColumns } from "../../lib/video-columns";
import { useHasSubs } from "../home/home-blocks";
import { MindfulToday } from "../mindful/mindful-ui";
import { useAccent } from "../now-playing/now-palette";

/** Subscriptions, For you, your custom feed, or a topic chip by its title. */
type Feed = "home" | "subs" | (string & {});
// Signed out, YouTube sends no chips; these stand in, each its popular videos this week.
const TOPICS = [
  "Music",
  "Gaming",
  "News",
  "Podcasts",
  "Live",
  "Comedy",
  "Cooking",
  "Sports",
  "Science",
  "Tech",
];
const RETRY_MS = 3000;
type Page = {
  items: (VideoFeed | VideoSearchResults)["items"];
  continuation?: string;
  standIn?: boolean;
};

/** YouTube without the noise: a feed or your subscriptions, search, and no Shorts anywhere. */
export default function WatchPage({
  pushed,
  feed: start,
}: {
  /** Opened from Home rather than as a tab: a back button, and Home stays the tab. */
  pushed?: boolean;
  feed?: Feed;
}) {
  useTabRoot(pushed ? "home" : "watch");
  const accent = useAccent();
  const signedIn = useHasSubs();
  // YouTube's suggestions end after a page unless they're switched on in Edit Home.
  const suggest = useHomeSections().some((s) => s.id === "ytvideos" && s.on);
  const [feed, setFeed] = useState<Feed>(start ?? (signedIn ? "subs" : "home"));
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const input = useRef<TextInput>(null);

  // Signed in, the chips are YouTube's own, from the top of your feed; signed out, a fixed set of topics.
  const account = useLibrary((s) => !!s.settings.cookies);
  const sessionLost = useSessionLost();
  const forYouFeed = useResource<VideoFeed>("watch:home", () => forYou(), {
    keep: true,
  });
  const sent = forYouFeed.data?.chips ?? [];
  const chips: FeedChip[] = account
    ? sent.filter((c) => !isCustomChip(c.title))
    : TOPICS.map((t) => ({ title: t, token: "" }));
  const custom = feed === CUSTOM_FEED;
  const customToken = account
    ? sent.find((c) => isCustomChip(c.title))?.token
    : undefined;
  const ask = useSetting("customFeed", "");
  const chip = chips.find((c) => c.title === feed);

  const key = query
    ? `watch:q:${query}`
    : custom
      ? `watch:custom:${ask}`
      : `watch:${feed}`;
  const first = useResource<Page>(
    key,
    () =>
      query
        ? ytv.search(query)
        : feed === "subs"
          ? subscriptionsFeed()
          : feed === "home"
            ? forYou()
            : custom
              ? customFeed(ask, customToken)
              : chip?.token
                ? ytv.home(chip.token)
                : ytv.topic(feed),
    { keep: !query },
  );
  // Later pages belong to the first page they followed, so a refresh drops them.
  const [more, setMore] = useState<{ key: string; base?: Page } & Page>({
    key,
    items: [],
  });
  const [busy, setBusy] = useState(false);
  const retryAt = useRef(0);
  const paged = !!first.data && more.key === key && more.base === first.data;
  const extra = paged ? more : { key, items: [], continuation: undefined };
  const items = [...(first.data?.items ?? []), ...extra.items];
  const cont = paged ? extra.continuation : first.data?.continuation;
  // Subscriptions, topics and searches page to the end; suggestions stop after one page.
  const endless = feed !== "home" || suggest || !!query;

  const loadMore = () => {
    if (busy || !cont || !endless || Date.now() < retryAt.current) return;
    setBusy(true);
    const base = first.data;
    const next: Promise<Page> = query
      ? ytv.search(query, cont)
      : feed === "subs"
        ? subscriptionsFeed(cont)
        : feed === "home"
          ? forYou(cont)
          : custom
            ? customFeed(ask, customToken, cont)
            : ytv.home(cont);
    next
      .then((r) =>
        setMore({
          key,
          base,
          items: [...extra.items, ...r.items],
          continuation: r.continuation,
        }),
      )
      // The list asks again as soon as its loading rows go, so a failure waits a moment first.
      .catch(() => {
        retryAt.current = Date.now() + RETRY_MS;
      })
      .finally(() => setBusy(false));
  };

  const submit = () => {
    const v = text.trim();
    if (!v) return;
    setQuery(v);
    Keyboard.dismiss();
  };
  const clear = () => {
    setText("");
    setQuery("");
    Keyboard.dismiss();
  };

  const [width, setWidth] = useState(0);
  const cols = videoColumns(width);
  const keep = useVideoFilter();
  const seen = new Set<string>();
  const unique = items.filter(
    (x) =>
      !seen.has(x.id) && !!seen.add(x.id) && (x.type !== "video" || keep(x)),
  );

  return (
    <Screen
      title="Videos"
      bare
      back={pushed}
      tab={pushed ? undefined : "watch"}
      onRefresh={() =>
        Promise.all([
          first.reload(),
          // The chips come from the For you feed.
          account && feed !== "home" && !query
            ? forYouFeed.reload()
            : undefined,
        ])
      }
      refreshing={false}
      onEndReached={loadMore}
      rows={{
        data: first.data ? rows(unique, cols) : NO_ROWS,
        keyOf: rowKey,
        render: renderFeedRow,
        footer: !first.data ? null : busy ? (
          <SkeletonShelves count={1} />
        ) : !query && unique.length && (!endless || !cont) ? (
          <CaughtUp note="That's everything for now." />
        ) : null,
      }}
    >
      <MindfulToday />
      <View style={styles.field}>
        <Svg
          width={16}
          height={16}
          viewBox="0 0 24 24"
          fill="none"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth={2.6}
          strokeLinecap="round"
        >
          <Circle cx="11" cy="11" r="7" />
          <Path d="M20 20l-3.5-3.5" />
        </Svg>
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          onSubmitEditing={submit}
          placeholder="Search videos"
          placeholderTextColor="rgba(255,255,255,0.4)"
          returnKeyType="search"
          autoCorrect={false}
          selectionColor={accent}
          style={styles.input}
        />
        {text || query ? (
          <Pressable hitSlop={10} onPress={clear} style={styles.clear}>
            <CloseGlyph size={10} weight={3.2} color="#000" />
          </Pressable>
        ) : null}
      </View>
      {!query ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {signedIn ? (
            <Chip
              label="Subscriptions"
              on={feed === "subs"}
              accent={accent}
              onPress={() => setFeed("subs")}
            />
          ) : null}
          <Chip
            label="For you"
            on={feed === "home"}
            accent={accent}
            onPress={() => setFeed("home")}
          />
          <Chip
            label={CUSTOM_FEED}
            on={custom}
            accent={accent}
            onPress={() => setFeed(CUSTOM_FEED)}
          />
          {chips.map((c) => (
            <Chip
              key={c.title}
              label={c.title}
              on={feed === c.title}
              accent={accent}
              onPress={() => setFeed(c.title)}
            />
          ))}
        </ScrollView>
      ) : null}
      {custom && !query ? (
        <AskField key={ask} ask={ask} accent={accent} />
      ) : null}
      {query ? (
        <Text style={styles.note} numberOfLines={1}>
          Results for “{query}”
        </Text>
      ) : null}
      {account && !query && sessionLost ? (
        <Pressable onPress={() => push("/sign-in")}>
          <Text style={styles.warn}>
            YouTube signed you out, so these aren&apos;t your suggestions. Tap
            to sign in again.
          </Text>
        </Pressable>
      ) : feed === "home" && !query && first.data?.standIn ? (
        <Text style={styles.warn}>
          YouTube sent no suggestions for your account, so these are popular
          videos. Turning on watch history in your Google account usually brings
          them back.
        </Text>
      ) : null}
      <View
        style={{ height: 16 }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      />
      {first.data ? (
        unique.length ? null : (
          <CatState
            kind="empty"
            message={
              query || (custom && ask)
                ? "No videos for that."
                : custom
                  ? "Type what you want to watch, and this feed fills with it."
                  : "Nothing new to watch."
            }
          />
        )
      ) : first.error ? (
        <CatState
          kind="error"
          message={first.error.message}
          action="Try again"
          onAction={first.reload}
        />
      ) : (
        <SkeletonShelves />
      )}
    </Screen>
  );
}

const IDEAS = [
  "Space documentaries",
  "Live music sessions",
  "Street food",
  "Football highlights",
  "Tech reviews",
];

/** What the custom feed is about; a comma mixes several topics. */
function AskField({ ask, accent }: { ask: string; accent: string }) {
  const [text, setText] = useState(ask);
  const save = (v: string) => {
    setSetting("customFeed", v.trim());
    Keyboard.dismiss();
  };
  return (
    <>
      <View style={[styles.field, styles.ask]}>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => save(text)}
          placeholder="Space documentaries, lo-fi, cooking"
          placeholderTextColor="rgba(255,255,255,0.4)"
          accessibilityLabel="What your custom feed shows"
          returnKeyType="done"
          selectionColor={accent}
          style={styles.input}
        />
        {text ? (
          <Pressable
            hitSlop={10}
            accessibilityLabel="Clear"
            onPress={() => {
              setText("");
              save("");
            }}
            style={styles.clear}
          >
            <CloseGlyph size={10} weight={3.2} color="#000" />
          </Pressable>
        ) : null}
      </View>
      {ask ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {IDEAS.map((t) => (
            <Chip
              key={t}
              label={t}
              on={false}
              accent={accent}
              onPress={() => save(t)}
            />
          ))}
        </ScrollView>
      )}
    </>
  );
}

type Item = (VideoFeed | VideoSearchResults)["items"][number];
type FeedRow = { items: Item[]; cols: number };

const NO_ROWS: FeedRow[] = [];
const rowKey = (row: FeedRow) => row.items.map((x) => x.id).join();
const renderFeedRow = (row: FeedRow) => <FeedRowView {...row} />;

function FeedRowView({ items, cols }: FeedRow) {
  return (
    <View style={cols > 1 ? styles.gridRow : undefined}>
      {items.map((x) =>
        x.type === "channel" ? (
          <ChannelRow key={x.id} channel={x} />
        ) : x.type === "playlist" ? (
          <VideoPlaylistRow key={x.id} list={x} />
        ) : (
          <VideoCard key={x.id} video={x} tile={cols > 1} />
        ),
      )}
      {cols > 1 && items.length < cols && items[0].type === "video"
        ? Array.from({ length: cols - items.length }, (_, k) => (
            <View key={k} style={{ flex: 1 }} />
          ))
        : null}
    </View>
  );
}

/** Groups the feed into grid rows; a channel always gets a row of its own. */
function rows(items: Item[], cols: number): FeedRow[] {
  return grouped(items, cols).map((row) => ({ items: row, cols }));
}
function grouped(items: Item[], cols: number): Item[][] {
  if (cols === 1) return items.map((x) => [x]);
  const out: Item[][] = [];
  let row: Item[] = [];
  for (const x of items) {
    if (x.type !== "video") {
      if (row.length) out.push(row);
      out.push([x]);
      row = [];
      continue;
    }
    row.push(x);
    if (row.length === cols) {
      out.push(row);
      row = [];
    }
  }
  if (row.length) out.push(row);
  return out;
}

const styles = StyleSheet.create({
  gridRow: { flexDirection: "row", gap: 16, paddingHorizontal: 16 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 4,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  ask: { marginTop: 14 },
  input: { flex: 1, color: "#fff", fontSize: 16, height: 40 },
  clear: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  chips: { gap: 8, paddingHorizontal: 16, paddingTop: 14 },
  warn: {
    color: "#FF9F43",
    fontSize: 13,
    lineHeight: 18,
    marginHorizontal: 16,
    marginTop: 14,
  },
  note: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 13,
    marginHorizontal: 16,
    marginTop: 14,
    ...display("700"),
  },
});
