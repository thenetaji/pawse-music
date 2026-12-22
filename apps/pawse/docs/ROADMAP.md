# Pawse roadmap

Work top to bottom, one item at a time. Tick an item (`[x]`) in the same commit that finishes it.

## Tonight (approved 2026-12-22): video good enough to replace YouTube

- [x] 1. Sharp video pictures everywhere, and the Videos page as a recycled list.
- [x] 2. Long queue: no flicker, a swipe that doesn't fight the scroll, History in pages.
- [x] 3. Both channel logos on videos made by two channels.
- [x] 4. Video playlists with big rows, and Watch later.
- [x] 5. Home's Continue card: sharp picture, time left, ⋯ menu.
- [x] 6. Quick return to a video paused for long, and a clearer error.
- [x] 7. About's rows on the main Settings page.
- [x] 8. Library: a History strip on top, then one list with chips, coloured by the artwork. Settings opens from here only.
- [x] 9. History page with songs and videos by day, search, and All, Videos and Music chips.
- [x] 12. Menus restyled with artwork colour and grouped cards; sleep timer wheel and End of the queue.
- [x] 13. Upload or sync a playlist to YouTube by hand; a refused song no longer blocks the rest.
- [x] 14. Holding a playlist keeps it selected; Group by carries on and has a new look.
- [x] 15. Remove the wake-up alarm; shorter Experimental page.
- [x] 17. Full screen turn: one video view for both shapes, the rest of the app keeps its upright layout. Needs a check on the phone.
- [x] 18. Launch animation: the paw over the black start. The moment before the app's code runs is still black until a native build.
- [ ] 19. Next native build: the paw in the system splash (in app.json), so there is no black before the animation.
- [x] 20. Fixed the video stuck pulled down after full screen, and search stuck on its first page.
- [x] 21. Library: bigger pictures, icons for the built-in lists. Search stays in the bottom bar for now.
- [x] 22. Channel page like YouTube's.
- [ ] 16. Next native build: drop modules/pawse-alarm and NSAlarmKitUsageDescription.
- [ ] 10. Bottom bar of four: Home, Videos, Library, Search, with Explore inside Search.
- [ ] 11. Compact watch page: channel, Subscribe and icon buttons in one row.

## Tonight (approved 2026-12-15)

- [x] 1. Keep the Lock Screen activity and improve playback synchronisation after app switches, song changes and seeking.
- [x] 2. Give the cat calmer, more appropriate reactions to sad and quiet songs, using existing mood evidence.
- [x] 3. Let the screen settle before the island pet arrives, and retain its loaded animation across app switches.

## Done (v0.1.0)

- [x] Playback: background, lock screen, queue, radio refill, resume, sleep timer, normalisation (@pawse/player on @rntp/player v5).
- [x] YouTube Music catalog: home, search, album, artist, playlist, radio and lyrics (@pawse/innertube). Streams are signed out (VISIONOS chain); sign-in is used only for the feed.
- [x] JioSaavn 320 kbps as an option and as a fallback.
- [x] Now playing: artwork-colour field, the cat on the progress wire, the current lyric line, full lyrics, queue.
- [x] Dynamic Island and lock screen Live Activity with the cat (first version).
- [x] apps.yml builds the IPA and APK; v* tags publish a Release and update the SideStore source.
- [x] Fixed: dragging the progress cat crashed the app (gesture callbacks now run on the JS thread).

## Tonight (approved 2026-10-08)

### Fixes

- [x] 1. Seek by dragging the cat on device, with haptic ticks; tap anywhere on the wire to jump.
- [x] 2. Search: fix the crooked layout (field, spacing, alignment). Add result tabs, and browse/genre tiles when the field is empty.
- [x] 3. Home: infinite scroll (homeMore continuation) and pull to refresh.

### Dynamic Island cat

- [x] 4. Redesign the compact island to look as clean as the system one: art on the leading side, a small cat on the trailing side sized and centred like the system waveform, a thin progress ring. Clean up the expanded view.
- [x] 5. Album art in the island: add an ad-hoc codesign step in CI (Frameworks, appex with its entitlements, then the app) so SideStore grants the App Group. Check on device whether the art or the purple fallback shows.

### Cat

- [x] 6. Cat gestures on now playing:
  - tap: meow/bounce;
  - double-tap: like (heart);
  - long-press: purr while petted.
- [x] 7. More cat moods:
  - yawn and stretch on resume;
  - livelier dance on loud or fast songs;
  - sleepy at night;
  - excited on the first play of an artist.

### App polish

- [x] 8. Tab bar: cleaner icons, tint from the song.
- [x] 9. Mini player: swipe left/right to skip, with a spring animation.
- [x] 10. Now playing:
  - swipe the art left/right to skip;
  - swipe down to close;
  - haptics on the controls.
- [x] 11. Queue: a premium redesign with an artwork header, drag to reorder, swipe to remove and smooth animations.
- [x] 12. Sign-in: a branded screen before the Google page, and a signed-in success state.
- [x] 13. Settings, in sections:
  - account;
  - playback (quality, loudness, JioSaavn);
  - downloads and storage (cache size, clear);
  - lyrics;
  - island cat on/off;
  - cat episodes on/off;
  - about.
- [x] 14. About page: version and build number, a link to the source, licences.
- [x] 15. App icon: a Pawse logo with the cat.
- [x] 16. Premium motion everywhere:
  - shared transitions;
  - springy presses;
  - haptics;
  - skeleton loaders;
  - smooth image fades.

### Features (borrowed from InnerTune / Metrolist)

- [x] 17. Offline downloads:
  - song, album or playlist;
  - auto-download on like;
  - a Downloads section in Library;
  - offline mode.
- [x] 18. Library:
  - YouTube Music liked songs and playlists, synced;
  - history;
  - sort and filter;
  - create, rename and reorder playlists;
  - import a playlist by link.
- [x] 19. Song rows: swipe for "play next" or "add to queue", and a long-press menu.
- [x] 20. Production quality:
  - skeletons, empty states and error states;
  - retry when offline;
  - an offline banner;
  - image caching;
  - fix every crash found.

### Cat and mouse (fun)

- [x] 21. In-app episodes of 10–15 s on the now-playing wire:
  - the mouse tugs the headphone cable and the cat chases it;
  - the mouse steals the music note;
  - a sleepy prank while paused.

  They play about once every few songs, never back to back, and also on a double-tap. They can be turned off in Settings.

- [x] 22. Island cameo: the mouse peeks in for a couple of frames and the cat's eyes follow it.

### Android (approved)

- [x] 23. Get the APK build green (react-native-cookies jcenter is already patched).
- [x] 24. A cat pill around the camera cutout:
  - opt-in, with the "Display over other apps" permission;
  - placed and sized from the DisplayCutout API, falling back to top centre;
  - the cat is fully animated here;
  - a one-time battery/autostart tip on Xiaomi, Oppo, Vivo and Realme.
- [x] 25. A home-screen widget with the cat, the song and controls (if time allows).
- [x] 26. Confirm minSdk and the supported ABIs. Consider per-ABI APKs to shrink the download.

### Screens (new, useful, premium)

- [x] 28. Onboarding on first launch:
  - meet and name the cat;
  - pick languages and a few favourite artists (seeds the feed);
  - optional sign-in.
- [x] 29. Home:
  - "Jump back in" from history;
  - Quick picks;
  - daily mixes from your top artists;
  - mood chips;
  - a time-of-day greeting with the cat ("Mochi is napping");
  - infinite shelves.
- [x] 30. Explore:
  - colourful moods and genres grid;
  - new releases;
  - charts by country (India and global);
  - a mood/genre page and a charts page.
- [x] 31. Search:
  - recent searches with artwork;
  - trending;
  - result tabs;
  - a top-result hero card.
- [x] 32. Library hub: Liked, Downloads, Playlists, Albums, Artists, History and Stats, with sort and filter.
- [x] 33. History screen grouped by day, with "remove from history".
- [x] 34. Stats ("Your week"): top songs, artists and minutes, a cat summary card, share as image.
- [x] 35. Downloads manager: progress, storage used, delete, download-all.
- [x] 36. Artist:
  - stretchy parallax header;
  - top songs, albums, singles, videos, similar artists;
  - follow (subscribe when signed in).
- [x] 37. Album and playlist:
  - cover-colour header;
  - edit mode for your own playlists (rename, reorder, remove);
  - download the whole list.
- [x] 38. Full-screen immersive lyrics; share a lyric card as an image.
- [x] 39. Share a song as a card image (art, title, cat) or as a link.
- [x] 40. Sleep timer sheet: the cat curls up as time runs down; the music fades out at the end.

### Premium details everywhere

- [x] 41. Tab bar:
  - hides on scroll down and returns on scroll up (iOS 26 minimize; custom on Android);
  - mini player accessory with swipe to skip.
- [x] 42. Large titles that collapse into a blurred header on scroll; stretchy headers on pull.
- [ ] 43. (Later: needs native shared transitions) Shared-element feel: the mini player art grows into the full player art; cards zoom into their pages.
- [ ] 44. (Later: action sheet for now) Native context menus with previews on long-press (songs, albums, playlists).
- [x] 45. Haptics on every meaningful touch; springy press states; reduce-motion respected.
- [x] 46. Cat personality in every state:
  - pull to refresh: the cat bats a yarn ball;
  - loading: a paw-print skeleton;
  - offline: the cat asleep in a box;
  - error: the cat knocked something over;
  - empty library: the cat waiting.
- [ ] 47. Smooth image loading (blur-up placeholders); no layout jumps.

### Settings (full list)

- [x] 48. Account:
  - sign in/out and the account name;
  - sync likes to YouTube;
  - send plays to history;
  - import your YouTube Music library.
- [x] 49. Playback:
  - audio quality (high, normal, data saver);
  - prefer JioSaavn 320 kbps;
  - same loudness for every song;
  - keep playing radio when the queue ends;
  - resume where you left off;
  - preload the next song;
  - pause when headphones disconnect;
  - sleep timer fade-out.
- [x] 50. Downloads and storage:
  - download quality;
  - Wi-Fi only;
  - auto-download liked songs;
  - storage used;
  - cache size limit;
  - clear cache;
  - clear downloads.
- [x] 51. Lyrics:
  - show the live lyric line on now playing;
  - source order;
  - text size;
  - romanised lyrics for Hindi (later).
- [x] 52. Appearance:
  - accent from artwork or a fixed colour;
  - AMOLED pure black;
  - now-playing background (colour field, blur, black);
  - alternative app icons;
  - reduce motion.
- [x] 53. Cat:
  - name;
  - the cat on the progress wire;
  - the cat in the island;
  - episode frequency (off, rare, often);
  - meow sounds;
  - cat colour (orange, black, white, grey).
- [x] 54. Content: feed language and region, explicit filter.
- [x] 55. Privacy: pause history, clear search history, clear play history.
- [x] 56. Backup: export and import your library (likes, playlists, history) as a file.
- [x] 57. Android: the island pill on/off, position offset, battery tip.
- [x] 58. About:
  - version and build;
  - check for updates (GitHub Release / SideStore source);
  - report a bug (opens a GitHub issue);
  - source code;
  - licences.

### Review before shipping

- [x] 59. Fresh-context review after the build work: a code review (Opus reviewer) of the diff for bugs, and a design review of screenshots of every screen against "premium". Fix the findings, then re-verify (typecheck, lint, tests, web screenshots, iOS CI build).

### Release

- [x] 27. After item 59: tag the 0.1.x releases, watch the iOS and Android jobs, fix failures, then send the summary.

## v0.2.0 (approved 2026-10-08)

- [x] 60. Full-bleed Now Playing artwork; HD frames for music videos.
- [x] 61. Real song length (iOS misreads YouTube audio length); end songs on time.
- [x] 62. Robustness: request timeouts and one retry, saved Home/Explore copies, double-tap guard, crash retry screen, diagnostics log.
- [x] 63. Sign out clears the Google session; session kept in Keychain / Keystore.
- [x] 64. Lower ban risk: library sync at most every few hours, only from Library.
- [x] 65. For you on Home, built on the phone (works signed out); onboarding suggests popular artists.
- [x] 66. New Library: tiles, Made for you smart playlists, search, filters, sorting.
- [x] 67. Songs kept for offline (auto cache with a space limit, least played evicted first).
- [x] 68. Quality per network (Wi-Fi / mobile data) and Data saver (smaller images).
- [x] 69. Downloads and offline options moved from Settings to Library → Downloads.
- [x] 70. Import: YouTube Music account copy, Google Takeout, Apple Music data, iTunes/Music export, CSV, with match review.
- [x] 71. Cat-and-mouse episode in the compact Dynamic Island.
- [x] 72. Release notes from CHANGELOG.md; update prompt shows highlights.

## v0.3.0 (approved 2026-10-09)

- [x] 73. Lyrics only from the right song (validated sources, cleaned titles), plus Lyrics+ word-synced lyrics and Unison.
- [x] 74. Automatic streaming quality per network; Low on mobile data replaces the data saver switch.
- [x] 75. Song covers for music videos; square, bar-free system artwork (lock screen, island, Android notification).
- [x] 76. Live Activity: stale date, slim lock-screen companion, no stuck updates.
- [x] 77. Queue swipes with a commit threshold, cancel and Undo.
- [x] 78. Edge-to-edge full-screen artwork.
- [x] 79. More frequent mouse episodes at the far end of the wire; island mouse on most songs.
- [x] 80. Shared CI caches through main.
- [ ] 81. Android: songs skipping, and the pill (waiting for a screenshot and diagnostics).

## Your listening, kept and wrapped (approved 2026-10-10)

The goal: a yearly Wrapped and a monthly recap, like YouTube Music Recap and Apple Music Replay, built from data that is never lost.

### Step 1: collect (next release)

- [ ] 82. Listening journal: every play kept forever on the device (song, artists, album, when it started, how long it played, finished or skipped, and the playlist, album, radio or search it came from), plus likes with times. About 2 MB a year. Pause listening history stops it.
- [ ] 83. Backups carry the journal; restoring merges it without duplicates.

### Step 2: keep it safe (next release)

- [ ] 84. Automatic backup once a day to a folder you pick (iCloud Drive, Google Drive or Files), plus one dated copy per week. No Pawse server.
- [ ] 85. Past plays: import YouTube Music history from Google Takeout and Apple Music play activity from privacy.apple.com, so Wrapped covers the years before Pawse.

### Step 3: Wrapped (later)

- [ ] 86. Yearly Wrapped each December: story cards for minutes listened, top songs, artists and albums, peak hour and day, longest streak, new artists found, mood mix, and the cat's personality from how you listen.
- [ ] 87. Monthly recap at the start of each month: a short version of the same cards.
- [ ] 88. Every card can be shared as an image (reuse the share card).
- [ ] 89. "Your story so far": the same view for any date range, from Library.

## Tonight (approved 2026-10-29)

Everything asked for on 2026-10-29, in the user's words where it helps. Tick each one in the commit that finishes it. One branch (`feat/feeds-search-moods`), everything ships as one update (v1.13.0): tests once at the end, a CI test build, then the release.

### Bugs

- [x] 90. Black screen in the video player: pause a video, the controls show, and the picture behind them goes black. It should keep the paused frame. Defensive fix in (redraw the paused frame when the video view is re-attached, light gradient scrim, Live Text off); needs a check on the phone. Then (screenshot, 2026-10-30): the dark band was the controls' scrim and the round button was iOS Live Text on the paused frame; the scrim is now much lighter and Live Text is off.
- [x] 91. Videos that won't play ("says can't play, maybe because the video is private, but Pawse doesn't say"): show YouTube's real reason (private, removed, region-locked, members-only) with Next, and Retry only where it can help.
- [x] 92. Can't remove songs from a playlist. Fix it for Pawse playlists and YouTube playlists: swipe, the long-press menu, Undo.
- [x] 93. Pull-to-refresh doesn't bring anything new on Home and every other feed. Refresh skips caches, keeps the old content until the new arrives; Home and Videos refresh by themselves after 30+ min away.
- [x] 94. "New from your channels" is stuck on old videos. Fetch each channel's latest uploads on refresh and on return, with the new dot right.
- [x] 95. The video bounces up and down "like a dance" while scrolling. Keep it still as the page scrolls under it, like YouTube; no press springs while scrolling.

- [x] 95a. The DeArrow mark (title or thumbnail changed) looked like the Download button. Now a pen over a line.
- [x] 95b. Views showed as a raw number (1200000). Now short like YouTube: 1.2M views.

### Feeds

- [x] 96. For you feels the same and suggestions are few. First test whether YouTube personalises a lasting anonymous visitor ID (no account); if it does, let YouTube build Home, For you and Up next, with a "Let YouTube learn from what I watch" setting. If it doesn't, make Pawse's own For you richer and different on every refresh. Status 2026-10-29: Pawse's own For you rebuilt (taste, your channels, varied topics, unseen first). The anonymous-ID test couldn't run from the build machine (YouTube bot-checks its IP); needs a home connection or a residential proxy. Then tested through a residential proxy: YouTube does fill a signed-out visitor's Home after reported watches (0 → 22 videos, about a quarter from the niche). Built: one anonymous visitor per install, "Let YouTube learn from what I watch" (on) and "Reset YouTube recommendations".
- [x] 97. Leave videos that can't play out of feeds before they're tapped.

### Search and watch page

- [x] 98. Search redesign ("search looks trash"), learned from YouTube and YouTube Music screenshots: suggestions while typing, recent searches you can remove, filter chips (All, Songs, Videos, Albums, Artists, Playlists, Channels), a top result card, tidy rows, endless results.
- [x] 98a. Signed in, search (and its suggestions) uses the account for YouTube and YouTube Music, "because otherwise it's too lame". Falls back to signed out if the account fails; incognito stays signed out; streams stay signed out.
- [x] 99. Watch page like YouTube: title, channel row with Subscribe, a row of action pills, a description card that expands, a comments preview, a clean Up next. Done: tappable links, "No comments yet", fuller description sheet, the collapsed description card under the pills.

### Video player

- [x] 100. Controls as smooth as YouTube's: tap fades the controls, double-tap ±10 s with the ripple, hold for 2×, a scrubber that grows with a time bubble, chapter marks and previews, animations on the UI thread, no spinner flash on short buffers.
- [x] 100a. The player's menus are "too basic" (quality and the rest). A YouTube-style settings sheet: Quality (Auto, Higher picture, Data saver, Advanced with every resolution and fps, plus what's playing now), Speed (presets and a fine slider), Captions (languages, auto-translate, style), Audio track, Sleep timer, Loop, Stable volume. Each opens as its own smooth page in the sheet with a back arrow, and shows its current value on the first page.
- [x] 101. Faster video start: get the next video ready in the background, and show its thumbnail until the first frame.
- [x] 102. Full-screen gestures: volume on the right, brightness on the left, pinch to fill, swipe down to leave.
- [x] 103. A chapters list to jump through, and Play next / Add to queue for videos.

- [x] 103a. (Approved: "yes, where it works".) "Why not above 1080p?" Pawse plays H.264 only, and YouTube stops H.264 at 1080p; 1440p and 4K exist only as VP9 (WebM) and AV1 (MP4). Add 1440p/4K in AV1 where the device decodes it in hardware (iPhone 15 Pro and newer, recent Android phones, Macs and PCs), and VP9 on Android and desktop. Older iPhones stay at 1080p.

### Channel page

- [x] 103b. A channel page has no controls. Add YouTube's tabs and sorting: Home, Videos (Latest, Popular, Oldest), Live, Playlists, Podcasts/Releases where the channel has them, search inside the channel, and About.

### Add-ons from open-source projects (approved 2026-10-29)

- [x] 103c. SponsorBlock extras: "Jump to the best part" (highlight) and crowd-made chapters for videos that have none.
- [x] 103d. Original titles and audio: stop YouTube's auto-translated titles and auto-dubbed audio; always the original (idea from the open-source YouTube Anti-Translate extension).
- [x] 103e. Scrobbling to Last.fm and/or ListenBrainz, off until signed in there; respects incognito.
- [x] 103f. Lyrics romanisation: Hindi, Punjabi, Japanese, Korean and others also in Latin letters.
- [x] 103f2. Give back to them, not only read from them, with one anonymous random ID per install (no account): send your like/dislike to Return YouTube Dislike (its registration puzzle included), suggest a better title or thumbnail frame to DeArrow and vote on others, mark sponsor/intro/outro/highlight segments for SponsorBlock and vote skipped segments up or down. Off in incognito; one switch in Settings.
- [x] 103g. Discord status on desktop: show what's playing. Built on Discord's local IPC (no library), app "Pawse" 1565595692137971722; off by default, never in incognito.
- [ ] 103h. "What's this song?": recognise a song playing nearby and open it in Pawse. Check the service's terms first (SongRec uses Shazam's unofficial API).

### Dynamic Island

- [x] 105a. Remove the cat's mood line ("Kitty is in love with this one") from the island and the lock screen; it was also cut off at the bottom. With like/dislike off, the island now ends at the progress bar.
- [x] 105b. A Dynamic Island that's "very unique" with the cat. Picked: Mochi sits on the progress wire and moves along it; the live lyric line; a glow in the song's colour that shifts with its mood; the cat (not a time ring) on the right. No mood text. Then (user): keep every design as an island style to pick in Settings instead of deleting any: Classic, Cat on the wire (default), Lyrics, Paw controls, Minimal; the mood line only as an opt-in that never clips.

### Music player

- [x] 104. A smoother Now playing: 60 fps between the mini and full player, art that follows the finger, no stutter while lyrics or colours load.
- [x] 105. Gapless playback within albums, and crossfade only between unrelated songs.

### Mood sorting (if time allows, otherwise next)

- [x] 106. Moods for "random, but sometimes 90s, sometimes chill, sometimes loud, sometimes modern": chips for 90s & retro, Chill, Loud and Modern, plus Smooth shuffle that drifts between moods slowly. Pick from your own songs and new finds, with a slider. Music only.
- [x] 107. Labels from album years and MusicBrainz, YouTube Music's own mood playlists, your listening sessions, and Last.fm tags when a key is added. Custom moods: undecided ("idk"); suggested later from your patterns.
- [ ] 108. Part 2, undecided: analyse the audio (Essentia) for real energy and mood. Where it runs is still to choose: phone, desktop app or a shared server.

### Experimental graduates

- [x] 108a. The old Experimental features are now regular settings: Song and Video switch and Show dislikes under Home and videos, Skip non-music parts under Playback. The Experimental page is gone until the AI features bring it back.

### Also in this release (approved 2026-10-29: "release all as one update")

Audio quality:

- [x] 109. An equaliser with AutoEq: pick your headphones or earbuds from AutoEq's open-source list (4,000+ models) and get their correction curve; presets and a simple band EQ besides.
- [x] 110. The best audio format per device: Opus 160 kbps on Android and desktop where it beats AAC 128; AAC on iPhone (256 kbps when signed in with Premium).
- [x] 111. Crossfeed for headphones (bs2b), so hard-panned old stereo is easier on the ears. Off by default.
- [x] 112. Trim silence at the start and end of songs.

YouTube:

- [x] 113. Mindful mode: today's watch time, an optional daily limit, and Mochi falling asleep when you pass it.

Lyrics:

- ~~114. Lyrics meaning: line-by-line translation.~~ Dropped by the user on 2026-10-29 ("no lyrics translation needed").

AI, under Settings → Experimental (on-device only: Apple's Foundation Models on iOS 26 with Apple Intelligence, Gemini Nano on Android where available; hidden where not supported):

- [x] 115. Video summary and "Ask this video", from its captions.
- [x] 116. AI DJ: describe a vibe ("rainy 90s Bollywood but upbeat") and get a mix through the mood engine.
- [x] 117. Auto chapters for long videos without chapters.
- [x] 118. Spot sponsor reads from captions when SponsorBlock has nothing.

Random fun:

- [x] 119. Wake up to a song with Mochi (AlarmKit on iOS 26, the alarm manager on Android).
- [x] 120. Mochi grows with you: listening streaks unlock headphones, hats and moods.
- [x] 121. Sleep fade: the sleep timer lowers the volume slowly and Mochi curls up.
- [x] 122. A visualiser that reacts to the beat (Skia).

Not now: music-fan extras (radio, setlists, credits, concerts, LRCLIB syncing, listen together) and karaoke mode.

- [ ] 122a. On-device AI on Android (Gemini Nano). Pulled from 1.13.0: ML Kit GenAI 1.0.0-beta4 brings Kotlin 2.3's standard library, which breaks React Native's Kotlin build. Android 7 stays supported until it's back.

### After 1.13.0 (from the user's phone, 2026-10-30)

- [x] 123. Dynamic Island: the bottom gets cut off in every style (the times under the bar go under the edge).
- [x] 124. Too much explaining text in Settings: each section's note now sits behind an ⓘ that opens it.
- [x] 125. The visualiser "doesn't look good": redesign it or take it out.
- [x] 126. For you: the first video (or the first two) never changes between refreshes.
- [x] 127. AI summary: very slow, no timestamps, and going back restarts it. Keep working in the background, keep the result, show times you can tap.
- [x] 128. Equaliser screen: too little margin at the sides.
- [x] 129. Settings is "bloating": group it into pages (Playback and sound, Lyrics, Videos and YouTube, Look and Mochi, Library and downloads, Privacy, Connected accounts, Alarm, Experimental, About) with a search box on top.
- [x] 130. Turn the good things on by default: Show dislikes, Smooth shuffle, skip silence.
- [x] 132. Show what a setting does (user: "I turn on the equaliser and don't hear or see any change"): an EQ curve that moves with presets, hold to hear without it, "applied to this song / not on this song" with the reason, an EQ mark on Now playing; elsewhere a one-line hint under each toggle, a first-time toast saying where to see it, and small previews.
- [x] 133. Pull down to close on every sheet.
- [x] 134. A "What's new in 1.13" card on first open after the update: the biggest new things, each with a Try it button.
- [x] 135. "Send diagnostics" in About: bundles the recent app log so problems can be fixed exactly.
- [x] 136. More equaliser presets to choose from (Pop, Rock, Hip-hop, Electronic, Jazz, Classical, Acoustic, Less bass, Less treble, Small speakers, Podcasts), each saying what it does.
- [x] 131. Premium songs: "Highest quality source" on by default (JioSaavn 320 kbps only when the match is near-certain, else YouTube); a quality badge on Now playing with a details sheet; sharp ~1200 px artwork on Now playing, lock screen and island; the next songs ready before you skip.

### How we work

- Borrow from open-source players where it saves time (Metrolist, InnerTune, OuterTune, LibreTube, NewPipe, FreeTube for ideas, YouTube.js), credited in NOTICE.md. Never Grayjay.
- Few agents at a time (no more than four), no test runs until the end.

## Later

- Lyrics in the Dynamic Island and the Live Activity. Left out of v1 on purpose.
- Video mode (music videos), with a careful lock-screen handoff (react-native-video takes over Now Playing; see RNTP #2679).
- StandBy view, and lock-screen widgets on iOS.
- yt-dlp fallback on the VPS for when on-device stream clients fail (YouTube bot-checks datacenter IPs).
- Local files.
- CarPlay. It needs the entitlement, so a paid Apple account.
- [x] 137. The Dynamic Island was "cooked": iOS adds its own music bubble next to Pawse's, splitting the island in two. iOS's own player is now the default; Pawse's cat island is an opt-in in Settings → Look and Mochi.
- [x] 138. Edit your YouTube playlists in Pawse: rename, description, privacy, reorder, remove and delete; the Smooth shuffle wave explains itself.
- [x] 140. Full screen: a quick swipe down leaves it from anywhere, slow drags on the sides still set volume and brightness. Videos buffer further ahead and the bar shows the buffered part, like YouTube.
- [x] 141. Dynamic Island trimmed to what looks right: Classic and Time left. The cat, mouse, wire, lyrics and paw styles and their images are gone from the island.
- [x] 139. Sort a playlist or Liked songs by mood, era or language: sections you can play, save any as a playlist, and saved ones keep filling themselves.
- [x] 142. Now playing gestures: hold then slide for volume, Reels-style skip as an option, double-tap the cover sides for 10 s and the middle to like, shake to shuffle (off by default).
- [x] 145. Music videos skipped instrumental parts as "non-music": only intros, outros and parts the community is sure of are skipped now, and each part skips once.
- [x] 143. The visualiser moved as one block: each bar now follows its own part of the sound (16 bands, each scaled to its own range), with a gentle fallback when a song can't be measured.
- [x] 144. Opus on iPhone: YouTube's better Opus audio, repackaged on the phone (no re-encoding), with AAC as the fallback. You can also pick the audio format yourself (Best available, Opus, AAC, JioSaavn 320) from the quality chip, and the chip says what you are hearing in plain words.
- [x] 146. Mochi dances part by part to the music and sleeps when paused; Settings can swap in a Lottie cat or a pixel kitten.
- [x] 147. A song that won't load: fail over within seconds when nothing arrives, wait on a slow but working connection, give up after ~20 s with a message instead of a silent minute; fix the doubled song length on iPhone.
- [x] 148. The dancing cat is the default on Now playing; it settles into sleep smoothly when you pause and mixes up its moves.
- [x] 149. The dancing cat looked shaky and unnatural with the added sway and shuffled moves: back to the original dance, keeping the smooth fade into sleep.
- [x] 150. Songs stopped at the end: the next one was a cached copy that had been cleared, and the player sat idle with no error. Now it re-fetches the song.
- [x] 151. Different dance per song: eleven free hand-drawn cats from LottieFiles, crossfaded on each new song.
- [x] 152. A cat for each player gesture (volume, double-tap skip, like, shake to shuffle) and an animated cat beside Settings on Home.
- [x] 153. The buffering spinner is the "Cat mark loading" cat.
- [x] 154. A volume bar on Now playing, quiet until touched, with the party cat riding the knob.
- [x] 155. No haptics on video pause, skip or seek.
- [x] 156. Smoother queue and Now playing: cat animations only redraw when their props change; queue rows keep their identity when the playing song moves.

- [x] 157. Songs stuck at -0:00: the end guard compared the native length with the real one, but the native player now reports the real one. It now watches the position, and also moves on when the player stops on the last second.
- [x] 158. Videos failed with "Sign in to confirm you're not a bot": after two refusals Pawse now tries a VISIONOS client, benches the refused clients for 15 min, and rests 5/15/30 min when every client is refused, with a plain message.

## Tonight (approved 2026-11-03)

- [x] 1. Next video in full screen went landscape → portrait → landscape: the portrait lock and status bar wait a moment and are skipped when the next video's full screen takes over; how full screen was entered carries over.
- [x] 2. Swipe down to leave full screen didn't work: the level drag gives up the middle of the picture.
- [ ] 3. Player smoothness in general: needs on-device profiling (beyond the flip fix).
- [x] 4. Channel page: YouTube-style underlined tabs instead of chips; sorts stay as chips under them.
- [x] 5. Speeds above 2× (to 3×), − / + steps and 1.0–3.0 presets, like YouTube's speed sheet.
- [ ] 6. Player menu tidier, YouTube-style: waiting on what feels hard to use.
- [x] 7. Search stuck: 7 s budget per try, signed-out fallback without a retry.
- [x] 8. Search not like YouTube: a short music name inside a longer query no longer switches to the music layout.

## Tonight (approved 2026-11-06)

- [x] 1. Share a song from Shazam to Pawse on Android: Pawse reads the title, artist and length from the link, finds it on YouTube Music and plays it from the start, with a "Wrong song?" way out.
- [ ] 2. The same share on iOS: a share extension saves the link in the App Group and opens Pawse through the responder chain, which Apple doesn't support; if that fails the song plays when Pawse is next opened. Tick after testing on an iPhone through SideStore.
- [x] 3. Feed looks signed out while signed in: YouTube's answers are now checked, and Home and Videos say when it has signed you out or sent no suggestions.
- [x] 4. Videos For you keeps YouTube's ranking instead of shuffling its top ten; what opened the last refreshes only steps a little way down.
- [x] 5. Signed in, YouTube Music's own first shelves lead For you on Home, in place of Pawse's Quick picks.
- [x] 6. Changing region or language now reaches the YouTube video feed without a restart.
- [x] 7. Desktop thumbnails too big: tiles stay about 300 px and more fit across, on Videos, Home and channel pages; search results become rows on wide screens.
- [x] 8. Desktop: Play, Shuffle and the like stop at 200 px instead of filling the page (search top result, albums, artists); channel banners stay short; short song lists spread evenly across columns.
- [x] 9. Albums with music videos offered "Watch" and opened the video player; albums always play.
- [x] 10. Desktop pictures could stay blank after loading: expo-image's fade is off on web and desktop.

## Tonight (approved 2026-12-01)

1. [x] First song after opening the app keeps loading while Next and Previous play at once (1.16.1: the stuck song is loaded again).
2. [x] No press-and-hold 2× on videos (1.16.1).
3. [x] 3× video skips frames and sound: speeds stop at 2× (1.16.1).
4. [x] Queue chips: Shuffle cut off, "Smooth" and "∞" unclear (1.16.1: Shuffle, Autoplay, Repeat, Sleep; Smooth shuffle stays in Settings → Playback).
5. [ ] Video playback doesn't feel as smooth as YouTube's: waiting on a screen recording to see which part.
6. [x] Play a song a set number of times (2, 3, 5 or any) and a custom sleep timer (1.16.1).
7. [x] Siri: play a song, play or shuffle liked songs, like this song (1.16.1).
8. [x] Over-the-air updates with EAS Update (1.16.1). JS-only changes: `pnpm ota "message"` from apps/pawse. Native changes (modules/, targets/, plugins/, patches, native packages) need `runtimeVersion` bumped in app.json and a tagged build.
