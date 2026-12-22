import "../global.css";

import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ReducedMotionConfig, ReduceMotion } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ActionSheetHost } from "../components/action-sheet";
import { ToastHost } from "../components/toast";
import { startAutoBackup } from "../data/auto-backup";
import { startJournalRecorder } from "../data/journal-recorder";
import { useLibrary } from "../data/library";
import { startScrobbler } from "../data/scrobbler";
import { startSortKeeper } from "../data/sorted-playlists";
import { IslandPeek, startIslandPeeks } from "../features/cat/island-peek";
import { startMochi } from "../features/cat/mochi";
import { LaunchScreen } from "../features/launch/launch-screen";
import { startAndroidPill } from "../features/island/android-pill";
import { startIslandController } from "../features/island/island";
import { MindfulCard } from "../features/mindful/mindful-card";
import { startMindfulTracker } from "../features/mindful/tracker";
import { NowPaletteSync } from "../features/now-playing/now-palette";
import { startListSpotRecorder } from "../features/playback/list-spot-recorder";
import { startNowPlayingGuard } from "../features/playback/now-playing-guard";
import { startResumeController } from "../features/playback/resume-after-interruption";
import { startShakeShuffle } from "../features/playback/shake-shuffle";
import { startWatchKeepAwake } from "../features/watch/keep-awake";
import { retireAlarm } from "../lib/retire-alarm";
import { UprightInsets } from "../lib/upright";
import { WatchHost } from "../features/watch/watch-host";
import { maybeShowWhatsNew } from "../features/whats-new/whats-new";
import { startSharingRatings } from "../lib/contribute";
import { motionDefaults } from "../lib/device-tier";
import { startDiscordStatus } from "../lib/discord-status";
import { startEngine } from "../lib/engine";
import { startFreshFeeds } from "../lib/fresh-feeds";
import { startSharedSongs } from "../lib/open-shared";
import { lockPortrait } from "../lib/orientation";
import { getSetting, useSetting } from "../lib/settings";
import { startSiri } from "../lib/siri";
import { mark, reportStartup } from "../lib/startup-timing";
import { checkOnLaunch } from "../lib/updates";
import { startWrappedArchive } from "../lib/wrapped-archive";
import { startYouTubeHistory } from "../lib/youtube-history";
import { YouTubeSandboxHost } from "../lib/youtube-sandbox";

mark("layout");

const LATER_MS = 2500;

export { ErrorScreen as ErrorBoundary } from "../components/error-screen";

const modal = {
  presentation: "modal" as const,
  contentStyle: { backgroundColor: "#000" },
};

export default function RootLayout() {
  const reduce = useSetting("reduceMotion", motionDefaults.reduceMotion);
  // Phones draw the paw first and the app one frame later, so it shows before the slow part, not after it.
  const [started, setStarted] = useState(Platform.OS === "web");
  useEffect(() => {
    void startEngine();
    const stopIsland = startIslandController();
    const stopPill = startAndroidPill();
    const stopResume = startResumeController();
    // Android has no start-up lock; keep every screen upright until a video goes full screen.
    lockPortrait();
    const stopGuard = startNowPlayingGuard();
    const stopJournal = startJournalRecorder();
    const stopScrobbler = startScrobbler();
    void retireAlarm();
    const stopShared = startSharedSongs();
    const stopSiri = startSiri();
    // Nothing on the first screen waits for these, so they start once it has had the phone to itself.
    const later: (() => void)[] = [];
    const laterTimer = setTimeout(() => {
      later.push(
        startListSpotRecorder(),
        startFreshFeeds(),
        startYouTubeHistory(),
        startWrappedArchive(),
        startAutoBackup(),
        startDiscordStatus(),
        startSharingRatings(),
        startMindfulTracker(),
        startMochi(),
        startShakeShuffle(),
        startSortKeeper(),
        startIslandPeeks(),
        startWatchKeepAwake(),
      );
    }, LATER_MS);
    // Offline, Home may never load; the launch line still gets written.
    const reportTimer = setTimeout(reportStartup, 20_000);
    // First launch: meet the cat once the persisted library has loaded.
    const onboard = () => {
      mark("library");
      maybeShowWhatsNew();
      if (!getSetting("onboarded", false))
        setTimeout(() => router.push("/onboarding"), 300);
      else void checkOnLaunch();
    };
    if (useLibrary.persist.hasHydrated()) onboard();
    const unsub = useLibrary.persist.onFinishHydration(onboard);
    return () => {
      clearTimeout(laterTimer);
      clearTimeout(reportTimer);
      for (const stop of later) stop?.();
      stopIsland();
      stopPill?.();
      stopResume();
      stopGuard();
      stopJournal();
      stopScrobbler();
      stopShared();
      stopSiri();
      unsub();
    };
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: "#000" }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <ReducedMotionConfig
          mode={reduce ? ReduceMotion.Always : ReduceMotion.System}
        />
        <NowPaletteSync />
        <View style={{ flex: 1 }}>
          {started ? (
            <>
              <UprightInsets>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: "#000" },
                  }}
                >
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen
                    name="now-playing"
                    options={{ ...modal, gestureEnabled: true }}
                  />
                  <Stack.Screen name="queue" options={modal} />
                  {/* Links only: it hands the video to the watch overlay and steps aside. */}
                  <Stack.Screen
                    name="video/[id]"
                    options={{
                      presentation: "transparentModal",
                      animation: "none",
                    }}
                  />
                  <Stack.Screen name="settings" options={modal} />
                  <Stack.Screen name="settings/playback" options={modal} />
                  <Stack.Screen name="settings/lyrics" options={modal} />
                  <Stack.Screen name="settings/videos" options={modal} />
                  <Stack.Screen name="settings/look" options={modal} />
                  <Stack.Screen name="settings/library" options={modal} />
                  <Stack.Screen name="settings/backup" options={modal} />
                  <Stack.Screen name="settings/privacy" options={modal} />
                  <Stack.Screen name="settings/accounts" options={modal} />
                  <Stack.Screen name="about" options={modal} />
                  <Stack.Screen name="changelog" options={modal} />
                  <Stack.Screen name="equaliser" options={modal} />
                  <Stack.Screen name="blocked" options={modal} />
                  <Stack.Screen name="experimental" options={modal} />
                  <Stack.Screen name="edit-home" options={modal} />
                  <Stack.Screen name="focus" options={modal} />
                  <Stack.Screen name="mochi" options={modal} />
                  {/* The iOS share extension links here to bring Pawse forward. */}
                  <Stack.Screen
                    name="shared"
                    options={{
                      presentation: "transparentModal",
                      animation: "none",
                    }}
                  />
                  <Stack.Screen name="sign-in" options={modal} />
                  <Stack.Screen name="import" options={modal} />
                  <Stack.Screen name="downloads" options={modal} />
                  <Stack.Screen name="share-card" options={modal} />
                  <Stack.Screen
                    name="wrapped"
                    options={{
                      presentation: "fullScreenModal",
                      animation: "fade",
                      contentStyle: { backgroundColor: "#000" },
                    }}
                  />
                  <Stack.Screen
                    name="onboarding"
                    options={{
                      presentation: "fullScreenModal",
                      gestureEnabled: false,
                      contentStyle: { backgroundColor: "#000" },
                    }}
                  />
                </Stack>
              </UprightInsets>
              <WatchHost />
              <MindfulCard />
              <ActionSheetHost />
              <IslandPeek />
              <ToastHost />
              <YouTubeSandboxHost />
            </>
          ) : null}
          {Platform.OS === "web" ? null : (
            <LaunchScreen
              onShown={() => requestAnimationFrame(() => setStarted(true))}
            />
          )}
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
