import heatmap from "./__fixtures__/next-heatmap.json";
import {
  heatOf,
  parseComments,
  parseLockup,
  parseVideoDetail,
  parseVideoFeed,
  parseVideoSearch,
  shortCount,
} from "./parse";
import { pickVideoFormat, storyboardOf, videoLadder } from "./stream";

const run = (text: string, browseId?: string) => ({
  text,
  ...(browseId ? { navigationEndpoint: { browseEndpoint: { browseId } } } : {}),
});

it("marks a watch page as music by its channel or title only", () => {
  const page = (title: string, channel: string, badge?: string) =>
    parseVideoDetail(
      {
        contents: {
          twoColumnWatchNextResults: {
            results: {
              results: {
                contents: [
                  {
                    videoPrimaryInfoRenderer: { title: { runs: [run(title)] } },
                  },
                  {
                    videoSecondaryInfoRenderer: {
                      owner: {
                        videoOwnerRenderer: {
                          title: { runs: [run(channel)] },
                          badges: badge
                            ? [{ metadataBadgeRenderer: { style: badge } }]
                            : [],
                        },
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      },
      "mainmainmai",
    ).video.music;
  expect(page("Song", "Artist", "BADGE_STYLE_TYPE_VERIFIED_ARTIST")).toBe(true);
  expect(page("Song", "Artist - Topic")).toBe(true);
  expect(page("Song (Official Music Video)", "Label")).toBe(true);
  expect(page("Song - Film | Cast", "Sony Music India")).toBe(true);
  expect(
    page("I tried the new phone", "Tech", "BADGE_STYLE_TYPE_VERIFIED"),
  ).toBe(undefined);
});

const videoRenderer = (id: string, extra: Record<string, unknown> = {}) => ({
  videoRenderer: {
    videoId: id,
    title: { runs: [{ text: `Title ${id}` }] },
    ownerText: { runs: [run("Chan", "UC1")] },
    lengthText: { simpleText: "3:21" },
    viewCountText: { simpleText: "1,000 views" },
    publishedTimeText: { simpleText: "2 days ago" },
    thumbnail: {
      thumbnails: [{ url: "https://i.ytimg.com/a.jpg", width: 10, height: 5 }],
    },
    navigationEndpoint: { watchEndpoint: { videoId: id } },
    ...extra,
  },
});

const lockup = (id: string, contentType = "LOCKUP_CONTENT_TYPE_VIDEO") => ({
  lockupViewModel: {
    contentId: id,
    contentType,
    contentImage: {
      thumbnailViewModel: {
        image: {
          sources: [
            { url: "https://i.ytimg.com/b.jpg", width: 360, height: 202 },
          ],
        },
        overlays: [
          {
            thumbnailBottomOverlayViewModel: {
              badges: [{ thumbnailBadgeViewModel: { text: "1:02:03" } }],
            },
          },
        ],
      },
    },
    metadata: {
      lockupMetadataViewModel: {
        title: { content: `Lockup ${id}` },
        image: {
          decoratedAvatarViewModel: {
            avatar: {
              avatarViewModel: {
                image: {
                  sources: [
                    { url: "https://yt3/a.jpg", width: 68, height: 68 },
                  ],
                },
              },
            },
          },
        },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [
              {
                metadataParts: [
                  {
                    text: {
                      content: "Some Channel",
                      commandRuns: [
                        {
                          onTap: {
                            innertubeCommand: {
                              browseEndpoint: { browseId: "UC2" },
                            },
                          },
                        },
                      ],
                    },
                  },
                ],
              },
              {
                metadataParts: [
                  {
                    text: { content: "343K" },
                    accessibilityLabel: "343 thousand views",
                  },
                  { text: { content: "1mo ago" } },
                ],
              },
            ],
          },
        },
      },
    },
    rendererContext: {
      commandContext: {
        onTap: { innertubeCommand: { watchEndpoint: { videoId: id } } },
      },
    },
  },
});

const continuation = (token: string) => ({
  continuationItemRenderer: {
    continuationEndpoint: { continuationCommand: { token } },
  },
});

describe("lockupViewModel", () => {
  it("reads title, channel, duration, views and age", () => {
    const v = parseLockup(lockup("aaaaaaaaaaa").lockupViewModel);
    expect(v).toMatchObject({
      type: "video",
      id: "aaaaaaaaaaa",
      title: "Lockup aaaaaaaaaaa",
      durationSec: 3723,
      viewsText: "343K views",
      publishedText: "1mo ago",
      channel: { id: "UC2", name: "Some Channel" },
    });
    expect(v?.channel?.avatar).toHaveLength(1);
  });

  it("ignores lockups that are not videos", () => {
    expect(
      parseLockup(
        lockup("bbbbbbbbbbb", "LOCKUP_CONTENT_TYPE_PLAYLIST").lockupViewModel,
      ),
    ).toBeUndefined();
  });

  it("is found inside richItemRenderer on a feed", () => {
    const feed = parseVideoFeed({
      contents: [
        { richItemRenderer: { content: lockup("ccccccccccc") } },
        continuation("next-page"),
      ],
    });
    expect(feed.items.map((i) => i.id)).toEqual(["ccccccccccc"]);
    expect(feed.continuation).toBe("next-page");
  });

  it("keeps the topic chips over the feed, minus the selected one", () => {
    const chip = (title: string, token: string, isSelected = false) => ({
      chipCloudChipRenderer: {
        text: { runs: [{ text: title }] },
        navigationEndpoint: { continuationCommand: { token } },
        isSelected,
      },
    });
    const feed = parseVideoFeed({
      header: {
        feedFilterChipBarRenderer: {
          contents: [
            chip("All", "all", true),
            chip("Music", "t-music"),
            {
              chipViewModel: {
                text: "Gaming",
                tapCommand: {
                  innertubeCommand: {
                    continuationCommand: { token: "t-gaming" },
                  },
                },
              },
            },
          ],
        },
      },
      contents: [{ richItemRenderer: { content: lockup("ccccccccccc") } }],
    });
    expect(feed.chips).toEqual([
      { title: "Music", token: "t-music" },
      { title: "Gaming", token: "t-gaming" },
    ]);
    expect(feed.continuation).toBeUndefined();
  });
});

describe("shorts and ads", () => {
  it("drops every Shorts shape and ad slot, keeps real videos", () => {
    const json = {
      contents: [
        videoRenderer("keepkeepkee"),
        {
          reelShelfRenderer: {
            items: [{ reelItemRenderer: { videoId: "shorts00001" } }],
          },
        },
        {
          richSectionRenderer: {
            content: {
              richShelfRenderer: {
                title: { runs: [{ text: "Shorts" }] },
                contents: [videoRenderer("shorts00002")],
              },
            },
          },
        },
        {
          gridShelfViewModel: {
            contents: [{ shortsLockupViewModel: { entityId: "x" } }],
          },
        },
        videoRenderer("shorts00003", {
          navigationEndpoint: {
            reelWatchEndpoint: { videoId: "shorts00003" },
          },
        }),
        videoRenderer("shorts00004", {
          navigationEndpoint: {
            commandMetadata: {
              webCommandMetadata: { url: "/shorts/shorts00004" },
            },
          },
        }),
        videoRenderer("shorts00005", {
          thumbnailOverlays: [
            {
              thumbnailOverlayTimeStatusRenderer: {
                style: "SHORTS",
                text: { simpleText: "0:30" },
              },
            },
          ],
        }),
        videoRenderer("shorts00006", {
          title: { runs: [{ text: "funny cat #Shorts" }] },
        }),
        {
          adSlotRenderer: { fulfillmentContent: videoRenderer("adadadadad1") },
        },
        { searchPyvRenderer: { ads: [videoRenderer("adadadadad2")] } },
        videoRenderer("upcomingv01", {
          upcomingEventData: { startTime: "1" },
        }),
        {
          radioRenderer: { playlistId: "RDabc", title: { simpleText: "Mix" } },
        },
        lockup("lockupkeep1"),
      ],
    };
    const ids = parseVideoSearch(json).items.map((i) => i.id);
    expect(ids).toEqual(["keepkeepkee", "lockupkeep1"]);
  });

  it("keeps a channel result and a normal video from search", () => {
    const res = parseVideoSearch({
      contents: [
        {
          channelRenderer: {
            channelId: "UC3",
            title: { simpleText: "Lofi Girl" },
            thumbnail: {
              thumbnails: [
                { url: "//yt3.ggpht.com/c.jpg", width: 88, height: 88 },
              ],
            },
            subscriberCountText: { simpleText: "@LofiGirl" },
            videoCountText: { simpleText: "15.8M subscribers" },
          },
        },
        videoRenderer("normalvideo"),
      ],
    });
    expect(res.items[0]).toEqual({
      type: "channel",
      id: "UC3",
      name: "Lofi Girl",
      avatar: [{ url: "https://yt3.ggpht.com/c.jpg", width: 88, height: 88 }],
      subscribersText: "15.8M subscribers",
    });
    expect(res.items[1]).toMatchObject({
      type: "video",
      id: "normalvideo",
      durationSec: 201,
    });
  });
});

describe("watch page", () => {
  it("reads chapters and related videos, without the current video", () => {
    const json = {
      contents: {
        twoColumnWatchNextResults: {
          results: {
            results: {
              contents: [
                {
                  videoPrimaryInfoRenderer: {
                    title: { runs: [{ text: "Main" }] },
                    viewCount: {
                      videoViewCountRenderer: {
                        shortViewCount: { simpleText: "24M views" },
                      },
                    },
                    relativeDateText: { simpleText: "9 years ago" },
                  },
                },
                {
                  videoSecondaryInfoRenderer: {
                    owner: {
                      videoOwnerRenderer: {
                        title: { runs: [run("Owner", "UC9")] },
                        thumbnail: {
                          thumbnails: [
                            { url: "https://yt3/o.jpg", width: 48, height: 48 },
                          ],
                        },
                      },
                    },
                    attributedDescription: { content: "About it" },
                  },
                },
              ],
            },
          },
          secondaryResults: {
            secondaryResults: {
              results: [lockup("relatedvi01"), lockup("mainmainmai")],
            },
          },
        },
      },
      engagementPanels: [
        {
          engagementPanelSectionListRenderer: {
            targetId: "engagement-panel-macro-markers-description-chapters",
            content: {
              macroMarkersListRenderer: {
                contents: [
                  {
                    macroMarkersListItemRenderer: {
                      title: { simpleText: "Intro" },
                      timeDescription: { simpleText: "0:00" },
                    },
                  },
                  {
                    macroMarkersListItemRenderer: {
                      title: { simpleText: "Part two" },
                      timeDescription: { simpleText: "1:07" },
                      onTap: { watchEndpoint: { startTimeSeconds: 67 } },
                    },
                  },
                ],
              },
            },
          },
        },
      ],
    };
    const d = parseVideoDetail(json, "mainmainmai");
    expect(d.video).toMatchObject({
      title: "Main",
      viewsText: "24M views",
      channel: { id: "UC9", name: "Owner" },
    });
    expect(d.description).toBe("About it");
    expect(d.chapters).toEqual([
      { title: "Intro", startSec: 0 },
      { title: "Part two", startSec: 67 },
    ]);
    expect(d.related.map((v) => v.id)).toEqual(["relatedvi01"]);
  });
});

describe("pickVideoFormat", () => {
  const f = (itag: number, height: number, mime: string, extra = {}) => ({
    itag,
    height,
    mimeType: mime,
    bitrate: height * 1000,
    url: `https://x/${itag}`,
    ...extra,
  });
  const formats = [
    f(137, 1080, 'video/mp4; codecs="avc1.640028"'),
    f(136, 720, 'video/mp4; codecs="avc1.4d401f"'),
    f(248, 1080, 'video/webm; codecs="vp9"'),
    f(401, 2160, 'video/mp4; codecs="av01.0.12M.08"'),
    f(140, 0, 'audio/mp4; codecs="mp4a.40.2"'),
  ];

  it("takes the tallest avc1 within the limit", () => {
    expect(pickVideoFormat(formats)?.itag).toBe(137);
    expect(pickVideoFormat(formats, 720)?.itag).toBe(136);
    expect(pickVideoFormat(formats, 360)).toBeUndefined();
  });

  it("adds AV1 above 1080p only when asked, never below", () => {
    expect(pickVideoFormat(formats, 4320, false, true)?.itag).toBe(401);
    expect(pickVideoFormat(formats, 4320)?.itag).toBe(137);
    expect(pickVideoFormat(formats, 1440, false, true)?.itag).toBe(137);
    const low = f(394, 360, 'video/mp4; codecs="av01.0.00M.08"');
    expect(pickVideoFormat([low], 4320, false, true)).toBeUndefined();
    expect(videoLadder(formats, 4320, false, true).map((x) => x.itag)).toEqual([
      401, 137, 136,
    ]);
    expect(videoLadder(formats, 4320).map((x) => x.itag)).toEqual([137, 136]);
  });

  it("skips ciphered formats unless allowed", () => {
    const ciphered = [
      {
        ...f(137, 1080, 'video/mp4; codecs="avc1.640028"'),
        url: undefined,
        signatureCipher: "s=x",
      },
    ];
    expect(pickVideoFormat(ciphered)).toBeUndefined();
    expect(pickVideoFormat(ciphered, 1080, true)?.itag).toBe(137);
  });
});

describe("videoLadder", () => {
  const avc = (itag: number, height: number, fps: number, bitrate: number) => ({
    itag,
    height,
    fps,
    bitrate,
    mimeType: 'video/mp4; codecs="avc1.640028"',
    url: `https://x/${itag}`,
  });

  it("keeps one avc1 per height and frame rate, best bitrate, tallest first", () => {
    const ladder = videoLadder([
      avc(137, 1080, 30, 4000),
      avc(299, 1080, 60, 6000),
      avc(136, 720, 30, 2000),
      avc(9136, 720, 30, 2500),
      avc(160, 144, 30, 100),
      { ...avc(248, 1080, 30, 3000), mimeType: 'video/webm; codecs="vp9"' },
    ]);
    expect(ladder.map((f) => f.itag)).toEqual([299, 137, 9136, 160]);
    expect(videoLadder(ladder, 720).map((f) => f.itag)).toEqual([9136, 160]);
  });
});

describe("comments", () => {
  const entity = (key: string, id: string, extra: object = {}) => ({
    entityKey: key,
    payload: {
      commentEntityPayload: {
        properties: {
          commentId: id,
          content: { content: `text ${id}` },
          publishedTime: "2 days ago",
          replyLevel: 0,
        },
        author: {
          channelId: "UCa",
          displayName: "@a",
          avatarThumbnailUrl: "https://a",
        },
        toolbar: { likeCountNotliked: "12", replyCount: "3" },
        ...extra,
      },
    },
  });
  const page = {
    onResponseReceivedEndpoints: [
      {
        reloadContinuationItemsCommand: {
          continuationItems: [
            {
              commentsHeaderRenderer: {
                countText: { runs: [{ text: "5,207" }, { text: " Comments" }] },
              },
            },
          ],
        },
      },
      {
        reloadContinuationItemsCommand: {
          continuationItems: [
            {
              commentThreadRenderer: {
                commentViewModel: {
                  commentViewModel: { commentKey: "k1", toolbarStateKey: "s1" },
                },
                replies: {
                  commentRepliesRenderer: {
                    contents: [
                      {
                        continuationItemRenderer: {
                          continuationEndpoint: {
                            continuationCommand: { token: "R1" },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
            {
              continuationItemRenderer: {
                continuationEndpoint: {
                  continuationCommand: { token: "NEXT" },
                },
              },
            },
          ],
        },
      },
    ],
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [
          entity("k1", "c1"),
          {
            entityKey: "s1",
            payload: {
              engagementToolbarStateEntityPayload: {
                heartState: "TOOLBAR_HEART_STATE_HEARTED",
              },
            },
          },
        ],
      },
    },
  };

  it("joins the list's keys to the comment entities", () => {
    const p = parseComments(page);
    expect(p.count).toBe("5,207");
    expect(p.continuation).toBe("NEXT");
    expect(p.items).toEqual([
      {
        id: "c1",
        text: "text c1",
        author: { id: "UCa", name: "@a", avatar: "https://a" },
        published: "2 days ago",
        likes: "12",
        replies: "3",
        repliesToken: "R1",
        hearted: true,
      },
    ]);
  });

  it("reads replies, which are bare view models", () => {
    const p = parseComments({
      onResponseReceivedEndpoints: [
        {
          appendContinuationItemsAction: {
            continuationItems: [{ commentViewModel: { commentKey: "k2" } }],
          },
        },
      ],
      frameworkUpdates: {
        entityBatchUpdate: {
          mutations: [
            entity("k2", "c2", {
              properties: {
                commentId: "c2",
                content: { content: "hi" },
                replyLevel: 1,
              },
            }),
          ],
        },
      },
    });
    expect(p.items[0]).toMatchObject({ id: "c2", text: "hi", reply: true });
  });
});

describe("storyboardOf", () => {
  const spec = [
    "https://i.ytimg.com/sb/abc/storyboard3_L$L/$N.jpg?sqp=x",
    "48#27#100#10#10#0#default#rsA",
    "80#45#100#10#10#0#default#rsB",
    "160#90#100#5#5#10000#M$M#rs/C",
    "320#180#100#3#3#10000#M$M#rsD",
  ].join("|");

  it("picks the biggest frames up to 180 wide and builds the sheet url", () => {
    const sb = storyboardOf({
      storyboards: { playerStoryboardSpecRenderer: { spec } },
      videoDetails: { lengthSeconds: "1000" },
    });
    expect(sb).toMatchObject({
      width: 160,
      height: 90,
      count: 100,
      cols: 5,
      rows: 5,
      everySec: 10,
      url: "https://i.ytimg.com/sb/abc/storyboard3_L2/M{n}.jpg?sqp=x&sigh=rs%2FC",
    });
  });

  it("spreads the frames over the video when no interval is given", () => {
    const sb = storyboardOf({
      storyboards: {
        playerStoryboardSpecRenderer: {
          spec: spec.split("|").slice(0, 2).join("|"),
        },
      },
      videoDetails: { lengthSeconds: "200" },
    });
    expect(sb?.everySec).toBe(2);
  });

  it("is undefined without a spec", () => {
    expect(storyboardOf({})).toBeUndefined();
  });
});

describe("shortCount", () => {
  it("shortens raw counts the way YouTube does", () => {
    expect(shortCount("1,234,567 views")).toBe("1.2M views");
    expect(shortCount("1200000 views")).toBe("1.2M views");
    expect(shortCount("19,492,749 views")).toBe("19M views");
    expect(shortCount("2,345 watching")).toBe("2.3K watching");
  });

  it("keeps text that is already short or has no plain number", () => {
    expect(shortCount("1.2M views")).toBe("1.2M views");
    expect(shortCount("999 views")).toBe("999 views");
    expect(shortCount("No views")).toBe("No views");
  });
});

test("heatOf reads YouTube's Most replayed graph and its labelled moments", () => {
  const heat = heatOf(heatmap);
  expect(heat?.points).toHaveLength(100);
  expect(heat?.peaks).toEqual([24.57, 76.44, 155.61]);
  expect(heat?.durationSec).toBeCloseTo(273, 0);
  expect(heatOf({})).toBeUndefined();
});

it("keeps every channel of a video made by several", () => {
  const row = (id: string, name: string) => ({
    listItemViewModel: {
      title: { content: name },
      leadingAccessory: {
        avatarViewModel: {
          image: {
            sources: [{ url: `https://yt3/${id}.jpg`, width: 68, height: 68 }],
          },
        },
      },
      rendererContext: {
        commandContext: {
          onTap: { innertubeCommand: { browseEndpoint: { browseId: id } } },
        },
      },
    },
  });
  const { items } = parseVideoFeed({
    contents: [
      videoRenderer("collab00000", {
        ownerText: {
          runs: [
            {
              text: "One and Two",
              navigationEndpoint: {
                showDialogCommand: {
                  panelLoadingStrategy: {
                    inlineContent: {
                      dialogViewModel: {
                        customContent: {
                          listViewModel: {
                            listItems: [
                              row("UCone", "One"),
                              row("UCtwo", "Two"),
                            ],
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          ],
        },
      }),
    ],
  });
  expect(items[0]).toMatchObject({
    channel: {
      id: "UCone",
      name: "One and Two",
      avatar: [{ url: "https://yt3/UCone.jpg" }],
      collaborators: [{ name: "One" }, { name: "Two" }],
    },
  });
});
