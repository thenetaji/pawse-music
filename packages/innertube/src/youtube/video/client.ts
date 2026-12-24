import type {
  ChannelAbout,
  ChannelItem,
  ChannelPage,
  ChannelTabPage,
  CommentPage,
  VideoDetail,
  VideoFeed,
  VideoHistory,
  VideoItem,
  VideoSearchResults,
  VideoStream,
} from "@pawse/music-core";

import {
  defaultFetch,
  type FetchLike,
  fetchWithRetry,
  fetchWithTimeout,
  parseCookies,
  query,
} from "../../util/http";
import { answeredSignedIn, sapisidAuthorization } from "../auth";
import { getPlayer } from "../challenge/player";
import {
  ClientsConfig,
  DEFAULT_VIDEO_STREAM_CLIENTS_V2,
  defaultStreamClients,
  type StreamClient,
} from "../clients";
import { InnerTubeError, parseYtcfg } from "../music";
import type { JsSandbox, PoTokenProvider } from "../sandbox";
import { isBotAnswer, type ResolveAttempt, restingError } from "../stream";
import {
  parseChannel,
  parseChannelAbout,
  parseChannelTab,
  parseComments,
  parseHistory,
  parseSuggestionsJson,
  parseVideoDetail,
  parseVideoFeed,
  parseVideoSearch,
} from "./parse";
import { askParams, parseAnswer, type VideoAnswer } from "./ask";
import { resolveVideoStream } from "./stream";

export const WEB_ORIGIN = "https://www.youtube.com";
export const WEB_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
export const FALLBACK_WEB_CLIENT_VERSION = "2.20261020.01.00";
/** Videos tab of a channel (never Shorts). */
export const CHANNEL_VIDEOS_PARAMS = "EgZ2aWRlb3PyBgQKAjoA";
/** A channel's search tab, which takes the `query`. */
export const CHANNEL_SEARCH_PARAMS = "EgZzZWFyY2jyBgQKAloA";
/** Search filter params for one kind of result. */
export const SEARCH_TYPE_PARAMS = {
  video: "EgIQAQ==",
  channel: "EgIQAg==",
  playlist: "EgIQAw==",
} as const;
/** Search filter: videos only, uploaded this week, sorted by views. */
export const POPULAR_THIS_WEEK_PARAMS = "CAMSBAgDEAE=";
export const DEFAULT_HOME_TOPICS = [
  "documentary",
  "science explained",
  "live music session",
  "tech review",
];
const HOME_PREFIX = "home:";

const TIMEOUT_MS = 12_000;
const SEARCH_BUDGET = { ms: 7000, retries: 1 };
const BOOTSTRAP_RETRY_MS = 5 * 60_000;

export interface YouTubeVideoOptions {
  fetch?: FetchLike;
  hl?: string;
  gl?: string;
  /** The install's saved visitor id; signed out, YouTube builds the home feed for it. */
  visitorData?: string;
  /** Called when the client gets or swaps a visitor id, so the app can keep it. */
  onVisitorData?: (visitorData: string) => void;
  /** Whether a signed-out visitor's watches may be reported, which is how YouTube learns what to suggest. */
  learn?: () => boolean;
  /** After a call that sent cookies: whether YouTube took it as signed in, when its answer says. */
  onSessionAnswer?: (signedIn: boolean) => void;
  /** Cookie header for www.youtube.com when signed in; without it the feeds are signed out. */
  cookies?: () => string | undefined;
  /** True while searches should go out signed out, so they stay out of the account's search history. */
  privateSearch?: () => boolean;
  /** False plays the audio YouTube picks for `hl` (often an auto-dub) rather than the original language. */
  originalAudio?: () => boolean;
  /** Topics the signed-out home searches (YouTube's own signed-out home is empty). */
  homeTopics?: string[];
  /** Remote stream-client list for resolveStream; null (default) keeps the built-in chain. */
  clientsConfigUrl?: string | null;
  /** The sandbox solves sig/n challenges: use the web and TV clients too (DEFAULT_VIDEO_STREAM_CLIENTS_V2). */
  clientsV2?: boolean;
  /** Platform.OS, picks the built-in stream client list. */
  platform?: string;
  sandbox?: JsSandbox;
  poToken?: PoTokenProvider;
}

interface TopicSlot {
  q: string;
  /** Search continuation for this topic's next page. */
  t?: string;
}

interface WebConfig {
  clientVersion: string;
  visitorData?: string;
}

const hasSapisid = (c: string | undefined) => {
  if (!c) return false;
  const m = parseCookies(c);
  return !!(m.SAPISID || m["__Secure-3PAPISID"] || m["__Secure-1PAPISID"]);
};

/** The www.youtube.com catalog (WEB client) for YouTube mode: videos and channels, never Shorts. */
/** Your spot in a video, as YouTube's history keeps it. */
export interface WatchReport {
  /** Watched from `from` to `to` seconds; the first call also adds the video to your history. */
  progress(from: number, to: number, playing: boolean): Promise<void>;
}

const CPN_ALPHABET =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_";
const cpn = () =>
  Array.from(
    { length: 16 },
    () => CPN_ALPHABET[Math.floor(Math.random() * 64)],
  ).join("");

/** The id a browser keeps in its VISITOR_INFO1_LIVE cookie: the first field of the visitorData protobuf. */
function visitorCookieId(visitorData: string | undefined): string | undefined {
  if (!visitorData) return undefined;
  try {
    const b64 = decodeURIComponent(visitorData)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="));
    // Field 1, length-delimited: tag 0x0a, a one-byte length, then the id.
    if (bin.charCodeAt(0) !== 0x0a) return undefined;
    const id = bin.slice(2, 2 + bin.charCodeAt(1));
    return /^[\w-]{6,32}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

const MIN = 60_000;
/** How long a client that got a bot check sits out, so later videos skip straight to one that plays. */
const BENCH_MS = 15 * MIN;
/** No stream asks after a resolve ends on a bot check: asking again only deepens the flag. Longer each time in a row. */
const REST_MS = [5 * MIN, 15 * MIN, 30 * MIN];
/** How often a bot check may be answered with a new session, which is all a rest can be cut short for. */
const NEW_SESSION_MS = MIN;

export class YouTubeVideo {
  hl: string;
  gl: string;
  /** Per-client attempts of the last resolveStream(), for diagnostics. */
  lastResolveAttempts: ResolveAttempt[] = [];

  private readonly f: FetchLike;
  private readonly cookies?: () => string | undefined;
  private readonly clients: ClientsConfig;
  private readonly opts: YouTubeVideoOptions;
  private web?: WebConfig;
  private webPending?: Promise<WebConfig>;
  private webFailedAt = 0;
  private visitorData?: string;
  private readonly benched = new Map<string, number>();
  private restUntil = 0;
  private rests = 0;
  private newSessionAt = 0;
  private newSession = false;
  private readonly channels = new Map<string, ChannelItem>();

  constructor(options: YouTubeVideoOptions = {}) {
    this.opts = options;
    this.f = options.fetch ?? defaultFetch;
    this.hl = options.hl ?? "en";
    this.gl = options.gl ?? "US";
    this.cookies = options.cookies;
    this.visitorData = options.visitorData;
    this.clients = new ClientsConfig(
      this.f,
      options.clientsConfigUrl ?? null,
      options.clientsV2
        ? DEFAULT_VIDEO_STREAM_CLIENTS_V2
        : defaultStreamClients(options.platform),
    );
  }

  isSignedIn(): boolean {
    return hasSapisid(this.cookies?.());
  }

  /** Preloads ytcfg so the first call is fast. */
  async warmup(): Promise<void> {
    await this.config();
  }

  private acceptLanguage() {
    return this.hl === "en" ? "en-US,en;q=0.9" : `${this.hl},en;q=0.8`;
  }

  private async config(): Promise<WebConfig> {
    if (this.web) return this.web;
    if (this.webFailedAt && Date.now() - this.webFailedAt < BOOTSTRAP_RETRY_MS)
      return this.fallback();
    this.webPending ??= this.bootstrap().finally(() => {
      this.webPending = undefined;
    });
    return this.webPending;
  }

  private fallback(): WebConfig {
    return {
      clientVersion: FALLBACK_WEB_CLIENT_VERSION,
      visitorData: this.visitorData,
    };
  }

  private async bootstrap(): Promise<WebConfig> {
    try {
      const res = await fetchWithRetry(
        this.f,
        `${WEB_ORIGIN}/`,
        {
          headers: {
            "User-Agent": WEB_UA,
            "Accept-Language": this.acceptLanguage(),
            Cookie: this.signedOutCookie(this.visitorData),
          },
          credentials: "omit",
        },
        TIMEOUT_MS,
      );
      const cfg = parseYtcfg(await res.text());
      if (!cfg.clientVersion) throw new Error("ytcfg missing");
      this.setVisitor(this.visitorData ?? cfg.visitorData);
      this.web = {
        clientVersion: cfg.clientVersion,
        visitorData: this.visitorData,
      };
      return this.web;
    } catch {
      this.webFailedAt = Date.now();
      return this.fallback();
    }
  }

  private signedOutCookie(visitorData: string | undefined) {
    const id = visitorCookieId(visitorData);
    return id ? `SOCS=CAI; VISITOR_INFO1_LIVE=${id}` : "SOCS=CAI";
  }

  private setVisitor(visitorData: string | undefined) {
    if (!visitorData || visitorData === this.visitorData) return;
    this.visitorData = visitorData;
    if (this.web) this.web = { ...this.web, visitorData };
    this.opts.onVisitorData?.(visitorData);
  }

  setLocale(hl: string, gl: string): void {
    if (hl !== this.hl) {
      this.web = undefined;
      this.webFailedAt = 0;
    }
    this.hl = hl;
    this.gl = gl;
  }

  /** Drops this visitor; the next request gets a new one. */
  resetVisitor(): void {
    this.visitorData = undefined;
    this.web = undefined;
    this.webFailedAt = 0;
  }

  private headers(
    cfg: WebConfig,
    cookie: string | undefined,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      "User-Agent": WEB_UA,
      "Accept-Language": this.acceptLanguage(),
      Origin: WEB_ORIGIN,
      Referer: `${WEB_ORIGIN}/`,
      "X-YouTube-Client-Name": "1",
      "X-YouTube-Client-Version": cfg.clientVersion,
    };
    if (cfg.visitorData) headers["X-Goog-Visitor-Id"] = cfg.visitorData;
    if (hasSapisid(cookie)) {
      headers.Cookie = cookie as string;
      headers["X-Goog-AuthUser"] = "0";
      headers["X-Origin"] = WEB_ORIGIN;
      const auth = sapisidAuthorization(cookie as string, WEB_ORIGIN);
      if (auth) headers.Authorization = auth;
    } else headers.Cookie = this.signedOutCookie(cfg.visitorData);
    return headers;
  }

  /** POST to a WEB endpoint, signed in when cookies hold a SAPISID. */
  async call(
    endpoint: string,
    body: Record<string, unknown>,
    signedOut = false,
    budget?: { ms: number; retries: number },
  ): Promise<any> {
    const cfg = await this.config();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...this.headers(cfg, signedOut ? undefined : this.cookies?.()),
    };
    const res = await fetchWithRetry(
      this.f,
      `${WEB_ORIGIN}/youtubei/v1/${endpoint}?prettyPrint=false`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          context: {
            client: {
              clientName: "WEB",
              clientVersion: cfg.clientVersion,
              hl: this.hl,
              gl: this.gl,
              ...(cfg.visitorData ? { visitorData: cfg.visitorData } : {}),
              userAgent: WEB_UA,
              platform: "DESKTOP",
              originalUrl: `${WEB_ORIGIN}/`,
            },
            user: { lockedSafetyMode: false },
          },
          ...body,
        }),
        credentials: "omit",
      },
      budget?.ms ?? TIMEOUT_MS,
      // A signed-in call is never repeated.
      headers.Authorization ? 0 : (budget?.retries ?? 1),
    );
    if (!res.ok)
      throw new InnerTubeError(
        res.status,
        `InnerTube ${endpoint} HTTP ${res.status}`,
      );
    const json = await res.json();
    const vd = json?.responseContext?.visitorData;
    if (!this.visitorData && typeof vd === "string" && vd) this.setVisitor(vd);
    if (headers.Authorization) {
      const answer = answeredSignedIn(json);
      if (answer !== undefined) this.opts.onSessionAnswer?.(answer);
    }
    return json;
  }

  /** Recommended videos; with no feed to show (signed out) it is popular videos across `homeTopics`. */
  async home(continuation?: string): Promise<VideoFeed> {
    if (continuation?.startsWith(HOME_PREFIX))
      return this.topicsHome(
        JSON.parse(continuation.slice(HOME_PREFIX.length)) as TopicSlot[],
      );
    const topics = (this.opts.homeTopics ?? DEFAULT_HOME_TOPICS).map((q) => ({
      q,
    }));
    // Signed out, YouTube still builds a feed for a visitor whose watches it knows (an empty one for a new visitor).
    if (!continuation && !this.isSignedIn() && !this.opts.learn?.())
      return this.topicsHome(topics);
    const feed = parseVideoFeed(
      await this.call(
        "browse",
        continuation ? { continuation } : { browseId: "FEwhat_to_watch" },
      ),
    );
    if (continuation || feed.items.length) return feed;
    const popular = await this.topicsHome(topics);
    return this.isSignedIn() ? { ...popular, standIn: true } : popular;
  }

  /** Popular videos this week on one topic, or several mixed; `home` loads the next page. */
  async topic(q: string | string[]): Promise<VideoFeed> {
    return this.topicsHome([q].flat().map((t) => ({ q: t })));
  }

  /** One popular-this-week search per topic, interleaved; YouTube serves signed-out visitors no home feed. */
  private async topicsHome(slots: TopicSlot[]): Promise<VideoFeed> {
    let failure: unknown;
    const pages = await Promise.all(
      slots.map(async (slot) => {
        try {
          return parseVideoSearch(
            await this.call(
              "search",
              slot.t
                ? { continuation: slot.t }
                : { query: slot.q, params: POPULAR_THIS_WEEK_PARAMS },
            ),
          );
        } catch (e) {
          failure ??= e;
          return undefined;
        }
      }),
    );
    if (failure && pages.every((p) => !p)) throw failure;
    const lists = pages.map((p) =>
      (p?.items ?? []).filter((i): i is VideoItem => i.type === "video"),
    );
    const items: VideoItem[] = [];
    const seen = new Set<string>();
    for (let i = 0; lists.some((l) => i < l.length); i++)
      for (const l of lists) {
        const v = l[i];
        if (v && !seen.has(v.id)) {
          seen.add(v.id);
          items.push(v);
        }
      }
    const next = slots.flatMap((slot, i) => {
      const t = pages[i]?.continuation;
      return t ? [{ q: slot.q, t }] : [];
    });
    return {
      items,
      ...(next.length
        ? { continuation: HOME_PREFIX + JSON.stringify(next) }
        : {}),
    };
  }

  /** Uploads from subscribed channels; needs a signed-in session. */
  async subscriptions(continuation?: string): Promise<VideoFeed> {
    if (!this.isSignedIn())
      throw new Error("Sign in to YouTube to see your subscriptions");
    return parseVideoFeed(
      await this.call(
        "browse",
        continuation ? { continuation } : { browseId: "FEsubscriptions" },
      ),
    );
  }

  /** A playlist's videos with their views and age; Watch later ("WL") needs a signed-in session. */
  async playlist(id: string, continuation?: string): Promise<VideoFeed> {
    return parseVideoFeed(
      await this.call(
        "browse",
        continuation
          ? { continuation }
          : { browseId: id.startsWith("VL") ? id : `VL${id}` },
      ),
    );
  }

  /** Your watch history, newest first, each video with how far you got; needs a signed-in session. */
  async history(continuation?: string): Promise<VideoHistory> {
    if (!this.isSignedIn())
      throw new Error("Sign in to YouTube to see your history");
    return parseHistory(
      await this.call(
        "browse",
        continuation ? { continuation } : { browseId: "FEhistory" },
      ),
    );
  }

  /** Puts a video in your watch history and keeps your spot there, as YouTube's web player does
   * (the same stats pings yt-dlp's mark-watched sends). Signed out, it is this visitor's history, if `learn` allows.
   * Undefined otherwise, or when YouTube gives no stats links. */
  async watchReport(videoId: string): Promise<WatchReport | undefined> {
    if (!this.isSignedIn() && !this.opts.learn?.()) return undefined;
    // Without the web player's signature timestamp YouTube answers "The page needs to be reloaded".
    const { sts } = await getPlayer(this.f);
    const player = await this.call("player", {
      videoId,
      racyCheckOk: true,
      contentCheckOk: true,
      playbackContext: {
        contentPlaybackContext: {
          html5Preference: "HTML5_PREF_WANTS",
          signatureTimestamp: sts,
        },
      },
    });
    const tracking = player?.playbackTracking;
    const playback: string | undefined =
      tracking?.videostatsPlaybackUrl?.baseUrl;
    const watchtime: string | undefined =
      tracking?.videostatsWatchtimeUrl?.baseUrl;
    if (!playback || !watchtime) return undefined;
    const len = Number(player?.videoDetails?.lengthSeconds) || 0;
    const id = cpn();
    const ping = async (
      url: string,
      extra: Record<string, string | number>,
    ) => {
      const cfg = await this.config();
      const res = await fetchWithTimeout(
        this.f,
        `${url}${url.includes("?") ? "&" : "?"}${query({
          ver: 2,
          c: "WEB",
          cver: cfg.clientVersion,
          cpn: id,
          el: "detailpage",
          len: len.toFixed(3),
          ...extra,
        })}`,
        { headers: this.headers(cfg, this.cookies?.()), credentials: "omit" },
        TIMEOUT_MS,
      );
      if (!res.ok)
        throw new InnerTubeError(res.status, `stats HTTP ${res.status}`);
    };
    let started = false;
    return {
      progress: async (from, to, playing) => {
        const st = Math.max(0, Math.min(from, to)).toFixed(3);
        const et = Math.max(0, to).toFixed(3);
        if (!started) {
          await ping(playback, { cmt: st });
          started = true;
        }
        await ping(watchtime, {
          st,
          et,
          cmt: et,
          state: playing ? "playing" : "paused",
        });
      },
    };
  }

  /** Sends one of an item's feedback tokens ("Not interested", "Don't recommend channel") to the account. */
  async feedback(token: string): Promise<void> {
    await this.call("feedback", { feedbackTokens: [token] });
  }

  /** Videos, channels and playlists; Shorts, ads and mixes are dropped. `type` keeps only one kind. */
  async search(
    q: string,
    continuation?: string,
    type?: keyof typeof SEARCH_TYPE_PARAMS,
  ): Promise<VideoSearchResults> {
    const body = continuation
      ? { continuation }
      : { query: q, ...(type ? { params: SEARCH_TYPE_PARAMS[type] } : {}) };
    const quiet = this.opts.privateSearch?.();
    // As the account when there is one, for YouTube's own ranking; if that fails, signed out once.
    // Each try is capped so a slow connection shows results or an error, not a minute of placeholders.
    try {
      return parseVideoSearch(
        await this.call("search", body, quiet, SEARCH_BUDGET),
      );
    } catch (e) {
      if (quiet || !this.isSignedIn()) throw e;
      return parseVideoSearch(
        await this.call("search", body, true, {
          ...SEARCH_BUDGET,
          retries: 0,
        }),
      );
    }
  }

  /** A channel's Videos tab (never Shorts). */
  async channel(id: string, continuation?: string): Promise<ChannelPage> {
    const json = await this.call(
      "browse",
      continuation
        ? { continuation }
        : { browseId: id, params: CHANNEL_VIDEOS_PARAMS },
    );
    const page = parseChannel(json, id, this.channels.get(id));
    if (page.channel.name) this.channels.set(id, page.channel);
    return page;
  }

  /**
   * A channel tab by its `params`, a sorted list of it by a sort's `continuation` or `params`, or a search inside
   * the channel (`query` with the search tab's params).
   */
  async channelTab(
    id: string,
    o: { params?: string; continuation?: string; query?: string },
  ): Promise<ChannelTabPage> {
    const ask = async (continuation?: string) =>
      parseChannelTab(
        await this.call(
          "browse",
          continuation
            ? { continuation }
            : {
                browseId: id,
                params: o.params ?? CHANNEL_VIDEOS_PARAMS,
                ...(o.query ? { query: o.query } : {}),
              },
        ),
      );
    let page = await ask(o.continuation);
    // Some tabs (Releases) send an empty first page that only holds the token for the real one.
    for (
      let i = 0;
      i < 2 && !page.items.length && !page.sections && page.continuation;
      i++
    )
      page = await ask(page.continuation);
    return page;
  }

  async channelAbout(token: string): Promise<ChannelAbout> {
    return parseChannelAbout(
      await this.call("browse", { continuation: token }),
    );
  }

  /** Title, channel, description, chapters and related videos of a watch page. */
  async video(id: string): Promise<VideoDetail> {
    return parseVideoDetail(
      await this.call("next", { videoId: id, racyCheckOk: true }),
      id,
    );
  }

  /** YouTube's own AI answer about a video, the one behind its Ask button. Signed in only; null otherwise. */
  async ask(videoId: string, question: string): Promise<VideoAnswer | null> {
    if (!hasSapisid(this.cookies?.())) return null;
    return parseAnswer(
      await this.call("get_panel", {
        panelId: "PAyouchat",
        params: askParams(videoId, question),
      }),
    );
  }

  /** A page of comments (or replies) from a token on the watch page or a previous page. */
  async comments(token: string): Promise<CommentPage> {
    return parseComments(await this.call("next", { continuation: token }));
  }

  async suggestions(q: string): Promise<string[]> {
    if (!q.trim()) return [];
    const url = `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&xhr=t&hl=${encodeURIComponent(this.hl)}&gl=${encodeURIComponent(this.gl)}&q=${encodeURIComponent(q)}`;
    const ask = (cookie?: string) =>
      fetchWithRetry(
        this.f,
        url,
        {
          headers: {
            "User-Agent": WEB_UA,
            "Accept-Language": this.acceptLanguage(),
            ...(cookie ? { Cookie: cookie } : {}),
          },
          credentials: "omit",
        },
        TIMEOUT_MS,
      );
    // Signed in, YouTube tailors them to the account; if that fails, ask again signed out.
    const cookie = this.opts.privateSearch?.() ? undefined : this.cookies?.();
    let res = await ask(hasSapisid(cookie) ? cookie : undefined).catch(
      () => undefined,
    );
    if (!res?.ok && hasSapisid(cookie)) res = await ask();
    if (!res?.ok)
      throw new InnerTubeError(
        res?.status ?? 0,
        `suggestions HTTP ${res?.status ?? "failed"}`,
      );
    return parseSuggestionsJson(await res.text());
  }

  /** H.264 video plus AAC audio from one signed-out stream client. */
  async resolveStream(
    videoId: string,
    options: {
      maxHeight?: number;
      verify?: boolean;
      audioTrack?: string;
      /** Also offer AV1 above 1080p, for a player that decodes it in hardware. */
      av1?: boolean;
    } = {},
  ): Promise<VideoStream> {
    this.lastResolveAttempts = [];
    if (this.isResting()) throw restingError();
    const fresh = this.newSession;
    this.newSession = false;
    const cfg = await this.config();
    const clients = await this.clients.get();
    const now = Date.now();
    for (const [via, until] of this.benched)
      if (until <= now) this.benched.delete(via);
    const run = (list: StreamClient[], exclude: string[]) =>
      resolveVideoStream(
        videoId,
        {
          fetch: this.f,
          clients: list,
          hl: this.hl,
          gl: this.gl,
          // Without one YouTube hands out a new visitor; the saved one keeps the feed it learned.
          visitorData: fresh
            ? undefined
            : (cfg.visitorData ?? this.visitorData),
          verify: options.verify ?? true,
          maxHeight: options.maxHeight,
          audioTrack: options.audioTrack,
          originalAudio: this.opts.originalAudio?.() ?? true,
          av1: options.av1,
          sandbox: this.opts.sandbox,
          poToken: this.opts.poToken,
          exclude,
          onBot: (via) => this.benched.set(via, Date.now() + BENCH_MS),
        },
        this.lastResolveAttempts,
      );
    try {
      const stream = await run(clients, [...this.benched.keys()]).catch(
        (e: unknown) => {
          // The chain stops on a second bot check, but web_music and the TV client are often refused while VISIONOS plays.
          const plain = isBotAnswer(e) && this.untriedPlainClient(clients);
          if (!plain) throw e;
          return run([plain], []);
        },
      );
      this.rests = 0;
      return stream;
    } catch (e) {
      if (isBotAnswer(e) && !this.rests && this.startNewSession())
        return this.resolveStream(videoId, options);
      // The next video resolving in the background can hit the same check: it counts once.
      if (isBotAnswer(e) && !this.isResting()) {
        this.restUntil =
          Date.now() + REST_MS[Math.min(this.rests, REST_MS.length - 1)];
        this.rests += 1;
        this.benched.clear();
      }
      throw e;
    }
  }

  /**
   * Ends a bot check's rest and makes the next stream ask as a new visitor with a new PO token. At most once a
   * minute, since asking again and again only deepens the flag; false when it's too soon.
   */
  startNewSession(): boolean {
    if (Date.now() - this.newSessionAt < NEW_SESSION_MS) return false;
    this.newSessionAt = Date.now();
    this.restUntil = 0;
    this.benched.clear();
    this.newSession = true;
    this.opts.poToken?.reportRejected?.();
    return true;
  }

  /** True while video streams wait out a bot check. */
  isResting(): boolean {
    return Date.now() < this.restUntil;
  }

  private untriedPlainClient(
    clients: StreamClient[],
  ): StreamClient | undefined {
    const tried = new Set(this.lastResolveAttempts.map((a) => a.client));
    return clients.find(
      (c) =>
        !c.needs?.length &&
        !tried.has(c.name) &&
        !this.benched.has(`youtube:${c.name}`),
    );
  }
}
