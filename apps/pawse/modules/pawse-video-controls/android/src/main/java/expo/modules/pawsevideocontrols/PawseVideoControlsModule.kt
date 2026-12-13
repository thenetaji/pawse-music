package expo.modules.pawsevideocontrols

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.video.player.VideoPlayer

class StoryboardRecord : Record {
  @Field var url: String = ""
  @Field var width: Int = 0
  @Field var height: Int = 0
  @Field var count: Int = 0
  @Field var cols: Int = 1
  @Field var rows: Int = 1
  @Field var everySec: Double = 1.0
}

class ChapterRecord : Record {
  @Field var startSec: Double = 0.0
  @Field var title: String = ""
}

class PawseVideoControlsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PawseVideoControls")

    View(PawseVideoControlsView::class) {
      Events("onAction", "onSeek", "onShown")

      Prop("player") { view: PawseVideoControlsView, player: VideoPlayer? -> view.setVideoPlayer(player) }
      Prop("fullscreen") { view: PawseVideoControlsView, on: Boolean -> view.setFullscreen(on) }
      Prop("overhang") { view: PawseVideoControlsView, dp: Double -> view.setOverhang(dp.toFloat()) }
      Prop("durationSec") { view: PawseVideoControlsView, sec: Double -> view.setFallbackDuration(sec) }
      Prop("title") { view: PawseVideoControlsView, text: String? -> view.setTitle(text) }
      Prop("channel") { view: PawseVideoControlsView, text: String? -> view.setChannel(text) }
      Prop("chapters") { view: PawseVideoControlsView, list: List<ChapterRecord> -> view.setChapters(list.map { it.startSec to it.title }) }
      Prop("chapter") { view: PawseVideoControlsView, text: String? -> view.setChapter(text) }
      Prop("highlight") { view: PawseVideoControlsView, sec: Double? -> view.setHighlight(sec) }
      Prop("canPrev") { view: PawseVideoControlsView, on: Boolean -> view.setCanPrev(on) }
      Prop("canNext") { view: PawseVideoControlsView, on: Boolean -> view.setCanNext(on) }
      Prop("autoplay") { view: PawseVideoControlsView, on: Boolean -> view.setAutoplay(on) }
      // "on", "off", or absent when the video has no captions.
      Prop("cc") { view: PawseVideoControlsView, state: String? -> view.setCc(state) }
      Prop("zoomable") { view: PawseVideoControlsView, on: Boolean -> view.setZoomable(on) }
      Prop("storyboard") { view: PawseVideoControlsView, sb: StoryboardRecord? -> view.setStoryboard(sb) }
    }
  }
}
