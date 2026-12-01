#if canImport(PawseAlarm)
import AppIntents
import Foundation

// Siri and the Shortcuts app. Each intent opens Pawse and leaves its request for JS, which takes it
// (PawseActivity.takeSiriRequest) when the app comes to the front, whether or not it was running.
enum PawseSiriRequest {
  static let key = "pawse.siri.request"

  static func leave(_ action: String, query: String? = nil) {
    var request: [String: Any] = ["action": action, "at": Date().timeIntervalSince1970]
    if let query { request["query"] = query }
    UserDefaults.standard.set(request, forKey: key)
  }
}

@available(iOS 17.0, *)
struct PawsePlayLikedIntent: AppIntent {
  static let title: LocalizedStringResource = "Play Liked Songs"
  static let openAppWhenRun = true

  func perform() async throws -> some IntentResult {
    PawseSiriRequest.leave("liked")
    return .result()
  }
}

@available(iOS 17.0, *)
struct PawseShuffleLikedIntent: AppIntent {
  static let title: LocalizedStringResource = "Shuffle Liked Songs"
  static let openAppWhenRun = true

  func perform() async throws -> some IntentResult {
    PawseSiriRequest.leave("shuffle")
    return .result()
  }
}

@available(iOS 17.0, *)
struct PawsePlaySongIntent: AppIntent {
  static let title: LocalizedStringResource = "Play a Song"
  static let openAppWhenRun = true

  @Parameter(title: "Song", requestValueDialog: "What should Pawse play?")
  var song: String

  func perform() async throws -> some IntentResult {
    PawseSiriRequest.leave("search", query: song)
    return .result()
  }
}

@available(iOS 17.0, *)
struct PawseShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: PawsePlaySongIntent(),
      phrases: ["Play a song in \(.applicationName)", "Play something in \(.applicationName)"],
      shortTitle: "Play a Song",
      systemImageName: "music.magnifyingglass")
    AppShortcut(
      intent: PawsePlayLikedIntent(),
      phrases: ["Play my liked songs in \(.applicationName)", "Play my likes in \(.applicationName)"],
      shortTitle: "Liked Songs",
      systemImageName: "heart")
    AppShortcut(
      intent: PawseShuffleLikedIntent(),
      phrases: ["Shuffle my liked songs in \(.applicationName)", "Shuffle \(.applicationName)"],
      shortTitle: "Shuffle Liked",
      systemImageName: "shuffle")
    AppShortcut(
      intent: PawseLikeIntent(),
      phrases: ["Like this song in \(.applicationName)", "I like this song in \(.applicationName)"],
      shortTitle: "Like Song",
      systemImageName: "heart.fill")
  }
}
#endif
