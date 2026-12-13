package expo.modules.pawsevideocontrols

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.provider.Settings
import android.text.TextUtils
import android.view.Choreographer
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.VelocityTracker
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.video.player.VideoPlayer
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val HIDE_MS = 3000L
private const val SKIP_SEC = 10
private const val DOUBLE_MS = 300L
private const val SKIP_KEEP_MS = 1000L
private const val TAP_MAX_MS = 600L
private const val PINCH_GRACE_MS = 400L
// Double tap skips only in the outer thirds; the middle just shows and hides the controls.
private const val SIDE = 0.35f
private const val LEVEL_SPAN = 0.7f
private const val LEAVE_V = 800f
private const val LEAVE_SPAN = 0.3f
private const val FLICK_V = 1500f
private const val FLICK_SPAN = 0.12f
private const val FLICK_GRACE_MS = 120L

private const val PATH_DOWN = "M6 9l6 6 6-6"
private const val PATH_RIGHT = "M9 6l6 6-6 6"
private const val PATH_PLAY = "M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"
private const val PATH_PAUSE = "M7 5h3.2v14H7zM13.8 5H17v14h-3.2z"
private const val PATH_PREV = "M6 5h2.4v14H6zM19 5.8v12.4a.8.8 0 0 1-1.25.66L9.6 12.66a.8.8 0 0 1 0-1.32l8.15-6.2A.8.8 0 0 1 19 5.8z"
private const val PATH_NEXT = "M18 5h-2.4v14H18zM5 5.8v12.4a.8.8 0 0 0 1.25.66l8.15-6.2a.8.8 0 0 0 0-1.32l-8.15-6.2A.8.8 0 0 0 5 5.8z"
private const val PATH_FULL = "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
private const val PATH_FULL_EXIT = "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"
private const val PATH_GEAR = "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"

internal fun clock(sec: Double): String {
  val s = max(0, sec.toInt())
  val h = s / 3600
  val m = (s % 3600) / 60
  val r = s % 60
  return if (h > 0) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
}

/**
 * YouTube-style player chrome drawn natively over expo-video's view, driving the same ExoPlayer: the bar and the
 * time follow the player every frame, and taps, skips, scrubbing and the full-screen drags never wait on JS.
 * Menus (settings, chapters, captions) stay in JS and are asked for through onAction.
 */
@SuppressLint("ViewConstructor", "SetTextI18n")
class PawseVideoControlsView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), SeekBarView.Listener {

  override val shouldUseAndroidLayout = true

  private val onAction by EventDispatcher()
  private val onSeek by EventDispatcher()
  private val onShown by EventDispatcher()

  private var exo: ExoPlayer? = null
  private var fullscreen = false
  private var overhangDp = 0f
  private var fallbackDurationSec = 0.0
  private var chapters: List<Pair<Double, String>> = emptyList()
  private var highlightSec: Double? = null
  private var storyboard: StoryboardRecord? = null
  private var zoomable = false

  private var shown = true
  private var playing = false
  private var scrubbing = false
  private var scrubSec = -1
  private var shownSec = -1
  private var shownDur = -1

  private val stage = Stage(context)
  private val overlay = FrameLayout(context)
  private val topRow = LinearLayout(context)
  private val centerRow = LinearLayout(context)
  private val bottomRow = LinearLayout(context)
  private val scrubCol = LinearLayout(context)
  private val seekBar = SeekBarView(context, this)

  private val minimizeBtn = button(PATH_DOWN, 22f, false, "Minimise") { act { onAction(mapOf("action" to "minimize")) } }
  private val titleText = label(16f, Color.WHITE, bold = true)
  private val channelText = label(13f, 0xCCFFFFFF.toInt(), bold = false)
  private val ccBox = FrameLayout(context)
  private val ccUnderline = View(context)
  private val autoplaySwitch = Switch(context)
  private var settingAutoplay = false
  private val settingsBtn = button(PATH_GEAR, 22f, false, "Settings", stroke = 2f) { act { onAction(mapOf("action" to "settings")) } }
  private val prevBtn = roundButton(PATH_PREV, 24f, 48f, "Previous") { act { onAction(mapOf("action" to "prev")) } }
  private val playGlyph = GlyphView(context, PATH_PLAY, 34f, fill = true)
  private val playBtn = roundBox(playGlyph, 64f, "Play") { act { toggle() } }
  private val nextBtn = roundButton(PATH_NEXT, 24f, 48f, "Next") { act { onAction(mapOf("action" to "next")) } }
  private val timeText = label(12.5f, Color.WHITE, bold = true).apply { fontFeatureSettings = "tnum" }
  private val timePill = pill(timeText)
  private val bestPill = LinearLayout(context)
  private val chapterBtn = LinearLayout(context)
  private val chapterText = label(12.5f, 0xE6FFFFFF.toInt(), bold = true)
  private val spacer = View(context)
  private val fullGlyph = GlyphView(context, PATH_FULL, 22f, fill = false)
  private val fullBtn = box(fullGlyph, 40f, "Full screen") { act { onAction(mapOf("action" to "fullscreen")) } }
  private val storyboardView = StoryboardView(context)
  private val bubbleTime = label(18f, Color.WHITE, bold = true).apply { fontFeatureSettings = "tnum" }
  private val bubbleChapter = label(12.5f, 0xCCFFFFFF.toInt(), bold = false)
  private val bubble = LinearLayout(context)

  private val skipNote = label(13f, Color.WHITE, bold = true)
  private var skipSide = 0
  private var skipCount = 0
  private val levelBox = LinearLayout(context)
  private val levelName = label(12.5f, Color.WHITE, bold = true)
  private val levelFill = View(context)
  private val levelPct = label(12.5f, Color.WHITE, bold = true).apply { fontFeatureSettings = "tnum" }
  private val zoomNote = label(14f, Color.WHITE, bold = true)

  private val hideRunnable = Runnable { setShown(false) }
  private val skipGone = Runnable { skipNote.visibility = GONE; skipCount = 0; skipSide = 0 }
  private val levelGone = Runnable { levelBox.visibility = GONE }
  private val zoomGone = Runnable { zoomNote.visibility = GONE }

  private val listener = object : Player.Listener {
    override fun onIsPlayingChanged(isPlaying: Boolean) {
      playing = isPlaying
      showPlaying()
      scheduleHide()
    }

    override fun onPlaybackStateChanged(playbackState: Int) = showPlaying()
  }

  private val frame = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      tick()
      if (isAttachedToWindow && exo != null) Choreographer.getInstance().postFrameCallback(this)
    }
  }
  private var ticking = false

  init {
    addView(stage, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    stage.clipChildren = false
    buildOverlay()
    buildNotes()
    stage.addView(seekBar)
    layoutForMode()
    showPlaying()
  }

  // region props

  fun setVideoPlayer(player: VideoPlayer?) {
    val next = player?.player
    if (next === exo) return
    exo?.removeListener(listener)
    exo = next
    next?.addListener(listener)
    playing = next?.isPlaying == true
    showPlaying()
    startTicking()
  }

  fun setFullscreen(on: Boolean) {
    if (on == fullscreen) return
    if (!on) releaseBrightness()
    fullscreen = on
    layoutForMode()
  }

  fun setOverhang(dp: Float) {
    overhangDp = dp
    layoutForMode()
  }

  fun setFallbackDuration(sec: Double) {
    fallbackDurationSec = sec
  }

  fun setTitle(text: String?) {
    titleText.text = text ?: ""
    titleText.visibility = if (text.isNullOrEmpty()) GONE else VISIBLE
  }

  fun setChannel(text: String?) {
    channelText.text = text ?: ""
    channelText.visibility = if (text.isNullOrEmpty()) GONE else VISIBLE
  }

  fun setChapters(list: List<Pair<Double, String>>) {
    chapters = list
    refreshMarks()
  }

  fun setChapter(text: String?) {
    chapterText.text = text ?: ""
    val on = !text.isNullOrEmpty()
    chapterBtn.visibility = if (on) VISIBLE else GONE
    spacer.visibility = if (on) GONE else VISIBLE
  }

  fun setHighlight(sec: Double?) {
    highlightSec = sec
    bestPill.visibility = if (sec != null) VISIBLE else GONE
    refreshMarks()
  }

  fun setCanPrev(on: Boolean) = enable(prevBtn, on)

  fun setCanNext(on: Boolean) = enable(nextBtn, on)

  fun setAutoplay(on: Boolean) {
    settingAutoplay = true
    autoplaySwitch.isChecked = on
    settingAutoplay = false
  }

  fun setCc(state: String?) {
    ccBox.visibility = if (state == null) GONE else VISIBLE
    ccUnderline.visibility = if (state == "on") VISIBLE else GONE
    ccBox.contentDescription = if (state == "on") "Turn captions off" else "Turn captions on"
  }

  fun setZoomable(on: Boolean) {
    zoomable = on
  }

  fun setStoryboard(sb: StoryboardRecord?) {
    storyboard = sb
  }

  // endregion

  // region layout

  private fun buildOverlay() {
    stage.addView(overlay, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))

    topRow.orientation = LinearLayout.HORIZONTAL
    topRow.gravity = Gravity.CENTER_VERTICAL
    topRow.addView(minimizeBtn, LinearLayout.LayoutParams(px(40f), px(40f)))
    val head = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    head.addView(titleText)
    head.addView(channelText)
    titleText.visibility = GONE
    channelText.visibility = GONE
    topRow.addView(head, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = px(6f) })

    val ccLabel = label(10.5f, Color.WHITE, bold = true).apply {
      text = "CC"
      gravity = Gravity.CENTER
      setPadding(px(3f), 0, px(3f), 0)
      background = GradientDrawable().apply {
        cornerRadius = dp(4f)
        setStroke(px(1.6f), Color.WHITE)
      }
      minWidth = px(26f)
      setShadowLayer(0f, 0f, 0f, 0)
    }
    ccBox.addView(ccLabel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, px(20f), Gravity.CENTER))
    ccUnderline.background = GradientDrawable().apply { cornerRadius = dp(2f); setColor(RED) }
    ccBox.addView(ccUnderline, FrameLayout.LayoutParams(px(22f), px(2.5f), Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM).apply { bottomMargin = px(4f) })
    ccBox.setOnClickListener { act { onAction(mapOf("action" to "cc")) } }
    ccBox.visibility = GONE
    topRow.addView(ccBox, LinearLayout.LayoutParams(px(40f), px(40f)))

    autoplaySwitch.scaleX = 0.8f
    autoplaySwitch.scaleY = 0.8f
    autoplaySwitch.contentDescription = "Autoplay"
    autoplaySwitch.setOnCheckedChangeListener { _, on ->
      if (settingAutoplay) return@setOnCheckedChangeListener
      poke()
      onAction(mapOf("action" to "autoplay", "on" to on))
    }
    topRow.addView(autoplaySwitch, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
      marginStart = px(4f)
      marginEnd = px(4f)
    })
    topRow.addView(settingsBtn, LinearLayout.LayoutParams(px(40f), px(40f)))
    overlay.addView(topRow, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))

    centerRow.orientation = LinearLayout.HORIZONTAL
    centerRow.gravity = Gravity.CENTER
    centerRow.addView(prevBtn, LinearLayout.LayoutParams(px(48f), px(48f)))
    centerRow.addView(playBtn, LinearLayout.LayoutParams(px(64f), px(64f)).apply { marginStart = px(34f); marginEnd = px(34f) })
    centerRow.addView(nextBtn, LinearLayout.LayoutParams(px(48f), px(48f)))
    overlay.addView(centerRow, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))

    scrubCol.orientation = LinearLayout.VERTICAL
    scrubCol.gravity = Gravity.CENTER_HORIZONTAL
    scrubCol.addView(storyboardView, LinearLayout.LayoutParams(px(160f), px(90f)).apply { bottomMargin = px(8f) })
    bubble.orientation = LinearLayout.VERTICAL
    bubble.gravity = Gravity.CENTER_HORIZONTAL
    bubble.setPadding(px(14f), px(8f), px(14f), px(8f))
    bubble.background = rounded(0x99000000.toInt(), 12f)
    bubble.addView(bubbleTime)
    bubbleChapter.maxLines = 1
    bubbleChapter.ellipsize = TextUtils.TruncateAt.END
    bubble.addView(bubbleChapter)
    scrubCol.addView(bubble)
    scrubCol.visibility = GONE
    overlay.addView(scrubCol, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))

    bottomRow.orientation = LinearLayout.HORIZONTAL
    bottomRow.gravity = Gravity.CENTER_VERTICAL
    bottomRow.addView(timePill, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, px(26f)))
    bestPill.orientation = LinearLayout.HORIZONTAL
    bestPill.gravity = Gravity.CENTER_VERTICAL
    bestPill.setPadding(px(10f), 0, px(10f), 0)
    bestPill.background = rounded(0x80000000.toInt(), 13f)
    bestPill.addView(View(context).apply { background = rounded(PINK, 3f) }, LinearLayout.LayoutParams(px(6f), px(6f)).apply { marginEnd = px(6f) })
    bestPill.addView(label(12.5f, Color.WHITE, bold = true).apply { text = "Best part" })
    bestPill.contentDescription = "Jump to the best part"
    bestPill.setOnClickListener { act { onAction(mapOf("action" to "bestPart")) } }
    bestPill.visibility = GONE
    bottomRow.addView(bestPill, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, px(26f)).apply { marginStart = px(8f) })
    chapterBtn.orientation = LinearLayout.HORIZONTAL
    chapterBtn.gravity = Gravity.CENTER_VERTICAL
    chapterText.maxLines = 1
    chapterText.ellipsize = TextUtils.TruncateAt.END
    chapterBtn.addView(chapterText, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { weight = 0f; width = LinearLayout.LayoutParams.WRAP_CONTENT })
    chapterBtn.addView(GlyphView(context, PATH_RIGHT, 22f, fill = false), LinearLayout.LayoutParams(px(22f), px(22f)))
    chapterBtn.contentDescription = "Chapters"
    chapterBtn.setOnClickListener { act { onAction(mapOf("action" to "chapters")) } }
    chapterBtn.visibility = GONE
    bottomRow.addView(chapterBtn, LinearLayout.LayoutParams(0, px(40f), 1f).apply { marginStart = px(8f) })
    bottomRow.addView(spacer, LinearLayout.LayoutParams(0, 1, 1f))
    bottomRow.addView(fullBtn, LinearLayout.LayoutParams(px(40f), px(40f)))
    overlay.addView(bottomRow, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
  }

  private fun buildNotes() {
    skipNote.gravity = Gravity.CENTER
    skipNote.setLineSpacing(0f, 1.2f)
    skipNote.visibility = GONE
    stage.addView(skipNote, 0, FrameLayout.LayoutParams(0, FrameLayout.LayoutParams.MATCH_PARENT))

    levelBox.orientation = LinearLayout.HORIZONTAL
    levelBox.gravity = Gravity.CENTER_VERTICAL
    levelBox.setPadding(px(14f), 0, px(14f), 0)
    levelBox.background = rounded(0x99000000.toInt(), 16f)
    levelBox.addView(levelName)
    val track = FrameLayout(context).apply { background = rounded(0x4DFFFFFF, 2f) }
    levelFill.background = rounded(Color.WHITE, 2f)
    track.addView(levelFill, FrameLayout.LayoutParams(0, FrameLayout.LayoutParams.MATCH_PARENT))
    levelBox.addView(track, LinearLayout.LayoutParams(px(110f), px(4f)).apply { marginStart = px(10f); marginEnd = px(10f) })
    levelBox.addView(levelPct)
    levelBox.visibility = GONE
    stage.addView(levelBox, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, px(32f), Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = px(24f) })

    zoomNote.setPadding(px(14f), px(7f), px(14f), px(7f))
    zoomNote.background = rounded(0x99000000.toInt(), 16f)
    zoomNote.visibility = GONE
    stage.addView(zoomNote, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
  }

  /** Full screen moves the rows in from the edges and lifts the bar off the bottom, like YouTube's. */
  private fun layoutForMode() {
    val overhang = if (fullscreen) 0 else px(overhangDp)
    (overlay.layoutParams as FrameLayout.LayoutParams).bottomMargin = overhang
    if (fullscreen) {
      topRow.setPadding(px(10f), px(12f), px(10f), 0)
      bottomRow.setPadding(px(14f), 0, px(14f), px(46f))
    } else {
      topRow.setPadding(px(6f), px(6f), px(6f), 0)
      bottomRow.setPadding(px(10f), 0, px(10f), px(12f))
    }
    fullGlyph.setPath(if (fullscreen) PATH_FULL_EXIT else PATH_FULL)
    fullBtn.contentDescription = if (fullscreen) "Exit full screen" else "Full screen"
    minimizeBtn.contentDescription = if (fullscreen) "Exit full screen" else "Minimise"
    val barH = px(if (fullscreen) 40f else 22f)
    seekBar.layoutParams = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, barH, Gravity.BOTTOM).apply {
      bottomMargin = if (fullscreen) px(10f) else 0
    }
    seekBar.inset = if (fullscreen) dp(16f) else 0f
    // The line sits on the video's bottom edge; the touch area reaches below it into the overhang.
    seekBar.lineY = if (fullscreen) barH / 2f else (barH - overhang).toFloat().coerceAtLeast(barH / 2f)
    val sb = storyboard
    val scale = if (fullscreen) 1.5f else 1f
    if (sb != null) storyboardView.layoutParams = (storyboardView.layoutParams as LinearLayout.LayoutParams).apply {
      width = px(sb.width * scale)
      height = px(sb.height * scale)
    }
    applyShown(animate = false)
    requestLayout()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    (skipNote.layoutParams as FrameLayout.LayoutParams).width = (w * 0.38f).toInt()
    skipNote.requestLayout()
  }

  // endregion

  // region player

  private fun durationSec(): Double {
    val d = exo?.duration ?: C.TIME_UNSET
    return if (d != C.TIME_UNSET && d > 0) d / 1000.0 else fallbackDurationSec
  }

  private fun nowSec(): Double = (exo?.currentPosition ?: 0L) / 1000.0

  private fun startTicking() {
    if (ticking || exo == null || !isAttachedToWindow) return
    ticking = true
    Choreographer.getInstance().postFrameCallback(frame)
  }

  /** Every frame: the bar and the time follow the player itself, not the half-second JS clock. */
  private fun tick() {
    val p = exo
    if (p == null) {
      ticking = false
      return
    }
    val dur = durationSec()
    if (dur <= 0) return
    if (!scrubbing) seekBar.played = min(1f, (p.currentPosition / 1000.0 / dur).toFloat())
    val loaded = p.bufferedPosition
    if (loaded > 0) seekBar.loaded = min(1f, (loaded / 1000.0 / dur).toFloat())
    val sec = if (scrubbing) scrubSec else nowSec().toInt()
    val d = dur.toInt()
    if (sec != shownSec || d != shownDur) {
      shownSec = sec
      shownDur = d
      timeText.text = "${clock(sec.toDouble())} / ${clock(dur)}"
      refreshMarks()
    }
  }

  private fun refreshMarks() {
    val dur = durationSec()
    if (dur <= 0) return
    seekBar.ticks = chapters.map { it.first }.filter { it > 0 }.map { (it / dur).toFloat() }.toFloatArray()
    seekBar.highlight = highlightSec?.let { (it / dur).toFloat() }
  }

  private fun showPlaying() {
    val p = exo
    val on = p?.isPlaying == true || (p?.playWhenReady == true && p.playbackState == Player.STATE_BUFFERING)
    playGlyph.setPath(if (on) PATH_PAUSE else PATH_PLAY)
    playBtn.contentDescription = if (on) "Pause" else "Play"
  }

  private fun toggle() {
    val p = exo ?: return
    if (p.isPlaying || (p.playWhenReady && p.playbackState == Player.STATE_BUFFERING)) {
      p.pause()
    } else {
      if (p.playbackState == Player.STATE_ENDED) p.seekTo(0)
      p.play()
    }
    showPlaying()
  }

  private fun seekTo(sec: Double) {
    val p = exo ?: return
    val dur = durationSec()
    val to = if (dur > 0) min(dur, max(0.0, sec)) else max(0.0, sec)
    // At the end the video has stopped; moving back means watching again.
    val over = p.playbackState == Player.STATE_ENDED
    p.seekTo((to * 1000).toLong())
    if (over) p.play()
    onSeek(mapOf("sec" to to))
  }

  // endregion

  // region shown

  private fun setShown(on: Boolean) {
    if (on == shown) {
      scheduleHide()
      return
    }
    shown = on
    applyShown(animate = true)
    onShown(mapOf("shown" to on))
    scheduleHide()
  }

  private fun applyShown(animate: Boolean) {
    overlay.animate().cancel()
    if (shown) {
      overlay.visibility = VISIBLE
      if (animate) overlay.animate().alpha(1f).setDuration(160).start() else overlay.alpha = 1f
    } else if (animate) {
      overlay.animate().alpha(0f).setDuration(200).withEndAction { if (!shown) overlay.visibility = INVISIBLE }.start()
    } else {
      overlay.alpha = 0f
      overlay.visibility = INVISIBLE
    }
    seekBar.on = shown
    // A thin line under the video stays; in full screen the bar goes with the rest.
    seekBar.visibility = if (shown || !fullscreen) VISIBLE else INVISIBLE
  }

  private fun scheduleHide() {
    removeCallbacks(hideRunnable)
    if (shown && playing && !scrubbing) postDelayed(hideRunnable, HIDE_MS)
  }

  /** Any touch starts the hide timer over. */
  private fun poke() = scheduleHide()

  private inline fun act(fn: () -> Unit) {
    poke()
    fn()
  }

  // endregion

  // region scrub

  override fun onScrubStart() {
    scrubbing = true
    scrubSec = -1
    setShown(true)
    removeCallbacks(hideRunnable)
    storyboard?.let { storyboardView.prefetch(it) }
    storyboardView.visibility = if (storyboard != null) VISIBLE else GONE
    centerRow.visibility = GONE
    scrubCol.visibility = VISIBLE
  }

  override fun onScrubMove(fraction: Float) {
    val dur = durationSec()
    val sec = floor(fraction * dur).toInt()
    if (sec == scrubSec) return
    val was = scrubSec
    scrubSec = sec
    // A tick under the finger at each chapter start, like YouTube's scrubber.
    if (was >= 0 && chapters.any { (start, _) -> start > 0 && (was < start) != (sec < start) }) {
      performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
    }
    bubbleTime.text = clock(sec.toDouble())
    val chapter = chapters.lastOrNull { it.first <= sec }?.second
    bubbleChapter.text = chapter ?: ""
    bubbleChapter.visibility = if (chapter.isNullOrEmpty()) GONE else VISIBLE
    storyboardView.set(storyboard, sec.toDouble())
  }

  override fun onScrubEnd(fraction: Float, committed: Boolean) {
    // A drag the system took over (a swipe home, a scroll) doesn't move the video.
    if (committed) seekTo(fraction * durationSec())
    scrubbing = false
    scrubCol.visibility = GONE
    centerRow.visibility = VISIBLE
    scheduleHide()
  }

  // endregion

  // region notes

  private fun skip(side: Int) {
    seekTo(nowSec() + side * SKIP_SEC)
    skipCount = if (side == skipSide && skipNote.visibility == VISIBLE) skipCount + 1 else 1
    skipSide = side
    skipNote.text = "${if (side < 0) "◂◂◂" else "▸▸▸"}\n${skipCount * SKIP_SEC} seconds"
    val r = dp(999f)
    skipNote.background = GradientDrawable().apply {
      setColor(0x1FFFFFFF)
      cornerRadii = if (side < 0) floatArrayOf(0f, 0f, r, r, r, r, 0f, 0f) else floatArrayOf(r, r, 0f, 0f, 0f, 0f, r, r)
    }
    (skipNote.layoutParams as FrameLayout.LayoutParams).gravity = if (side < 0) Gravity.START else Gravity.END
    skipNote.visibility = VISIBLE
    skipNote.requestLayout()
    removeCallbacks(skipGone)
    postDelayed(skipGone, SKIP_KEEP_MS)
  }

  private fun note(text: String) {
    zoomNote.text = text
    zoomNote.visibility = VISIBLE
    removeCallbacks(zoomGone)
    postDelayed(zoomGone, 900)
  }

  // endregion

  // region levels

  private enum class Level { BRIGHTNESS, VOLUME }

  private var level = Level.VOLUME
  private var levelFrom = 0f
  private var levelPctShown = -1
  private var brightnessSet = false

  private val audio get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private fun levelNow(kind: Level): Float? = when (kind) {
    Level.VOLUME -> {
      val maxV = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      if (maxV > 0) audio.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() / maxV else null
    }
    Level.BRIGHTNESS -> {
      val window = appContext.currentActivity?.window ?: return null
      val own = window.attributes.screenBrightness
      if (own >= 0f) own else try {
        Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f
      } catch (_: Exception) {
        0.5f
      }
    }
  }

  private fun setLevel(kind: Level, v: Float) {
    when (kind) {
      Level.VOLUME -> {
        val maxV = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (v * maxV).roundToInt(), 0)
      }
      Level.BRIGHTNESS -> {
        val window = appContext.currentActivity?.window ?: return
        val attrs = window.attributes
        attrs.screenBrightness = max(0.01f, v)
        window.attributes = attrs
        brightnessSet = true
      }
    }
    val pct = (v * 100).roundToInt()
    if (pct == levelPctShown) return
    levelPctShown = pct
    levelName.text = if (kind == Level.VOLUME) "Volume" else "Brightness"
    levelPct.text = "$pct%"
    (levelFill.layoutParams as FrameLayout.LayoutParams).width = (px(110f) * v).toInt()
    levelFill.requestLayout()
    levelBox.visibility = VISIBLE
    removeCallbacks(levelGone)
    postDelayed(levelGone, 900)
  }

  /** Leaving full screen gives the screen its own brightness back; the volume stays where it was put. */
  private fun releaseBrightness() {
    if (!brightnessSet) return
    brightnessSet = false
    val window = appContext.currentActivity?.window ?: return
    val attrs = window.attributes
    attrs.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    window.attributes = attrs
  }

  // endregion

  // region gestures

  /** Taps anywhere; in full screen a pinch, and drags on the left for brightness, on the right for volume. */
  private inner class Stage(context: Context) : FrameLayout(context) {
    private var downX = 0f
    private var downY = 0f
    private var downAt = 0L
    private var travelled = false
    private var lastTapAt = 0L
    private var lastSide = 0
    private var lastWas = true
    private var skipping = false
    private var pinchOn = false
    private var pinchAt = 0L
    private var pinchScale = 1f
    private var swipeOn = false
    private var swipeDone = false
    private var swipeAt = 0L
    private var velocity: VelocityTracker? = null

    private val scale = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
      override fun onScaleBegin(d: ScaleGestureDetector): Boolean {
        if (!fullscreen || !zoomable) return false
        pinchOn = true
        pinchScale = 1f
        return true
      }

      override fun onScale(d: ScaleGestureDetector): Boolean {
        pinchScale *= d.scaleFactor
        return true
      }

      override fun onScaleEnd(d: ScaleGestureDetector) {
        if (pinchScale > 1.08f) zoom(true) else if (pinchScale < 0.92f) zoom(false)
        pinchOn = false
        pinchAt = System.currentTimeMillis()
      }
    })

    private fun sideOf(x: Float): Int = when {
      x < width * SIDE -> -1
      x > width * (1 - SIDE) -> 1
      else -> 0
    }

    private fun busy(): Boolean {
      val now = System.currentTimeMillis()
      return pinchOn || swipeOn || now - pinchAt < PINCH_GRACE_MS || now - swipeAt < PINCH_GRACE_MS
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
      scale.onTouchEvent(e)
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          downX = e.x
          downY = e.y
          downAt = System.currentTimeMillis()
          travelled = false
          swipeOn = false
          swipeDone = false
          velocity?.recycle()
          velocity = VelocityTracker.obtain().also { it.addMovement(e) }
        }
        MotionEvent.ACTION_POINTER_DOWN -> travelled = true
        MotionEvent.ACTION_MOVE -> {
          velocity?.addMovement(e)
          val dx = e.x - downX
          val dy = e.y - downY
          if (abs(dx) > dp(20f) || abs(dy) > dp(20f)) travelled = true
          if (fullscreen && !pinchOn && e.pointerCount == 1) drag(dx, dy)
        }
        MotionEvent.ACTION_UP -> {
          velocity?.addMovement(e)
          if (swipeOn) endDrag(e.y - downY) else if (!travelled && System.currentTimeMillis() - downAt < TAP_MAX_MS && !busy()) tap(e.x)
          velocity?.recycle()
          velocity = null
        }
        MotionEvent.ACTION_CANCEL -> {
          if (swipeOn) {
            swipeOn = false
            swipeAt = System.currentTimeMillis()
            setLevel(level, levelFrom)
          }
          velocity?.recycle()
          velocity = null
        }
      }
      return true
    }

    private fun speedY(): Float {
      val v = velocity ?: return 0f
      v.computeCurrentVelocity(1000)
      return v.yVelocity / resources.displayMetrics.density
    }

    private fun drag(dx: Float, dy: Float) {
      if (!swipeOn && !swipeDone) {
        if (abs(dx) > dp(24f)) {
          swipeDone = true
          return
        }
        if (abs(dy) < dp(12f)) return
        swipeDone = true
        val side = sideOf(downX)
        if (side == 0) return
        val kind = if (side < 0) Level.BRIGHTNESS else Level.VOLUME
        val now = levelNow(kind) ?: return
        level = kind
        levelFrom = now
        levelPctShown = -1
        swipeOn = true
      }
      if (!swipeOn) return
      // A fast swipe down just after touching down is a flick out of full screen under way: the level waits.
      val flick = System.currentTimeMillis() - downAt < FLICK_GRACE_MS && speedY() > LEAVE_V
      if (!flick) setLevel(level, min(1f, max(0f, levelFrom - dy / (height * LEVEL_SPAN))))
    }

    private fun endDrag(dy: Float) {
      swipeOn = false
      swipeAt = System.currentTimeMillis()
      val downDp = dy / resources.displayMetrics.density
      val heightDp = height / resources.displayMetrics.density
      val speed = speedY()
      val leaves = (downDp > heightDp * LEAVE_SPAN && speed > LEAVE_V) || (downDp > heightDp * FLICK_SPAN && speed > FLICK_V)
      if (leaves) {
        setLevel(level, levelFrom)
        levelBox.visibility = GONE
        performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
        onAction(mapOf("action" to "minimize"))
      }
    }

    /** Each tap answers at once: it shows or hides the controls, and a quick second tap on a side skips instead. */
    private fun tap(x: Float) {
      val side = sideOf(x)
      val now = System.currentTimeMillis()
      // Once skipping, each tap on that side within a second adds 10 s more, like YouTube.
      val gap = if (skipping) SKIP_KEEP_MS else DOUBLE_MS
      if (side != 0 && side == lastSide && now - lastTapAt < gap) {
        if (!skipping) setShown(lastWas)
        lastTapAt = now
        skipping = true
        skip(side)
        return
      }
      lastTapAt = now
      lastSide = side
      skipping = false
      lastWas = shown
      setShown(!shown)
    }

    private fun zoom(fill: Boolean) {
      onAction(mapOf("action" to "zoom", "fill" to fill))
      note(if (fill) "Zoomed to fill" else "Original")
    }
  }

  // endregion

  // region lifecycle

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    startTicking()
    scheduleHide()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    Choreographer.getInstance().removeFrameCallback(frame)
    ticking = false
    removeCallbacks(hideRunnable)
    exo?.removeListener(listener)
    exo = null
    releaseBrightness()
  }

  // endregion

  // region view helpers

  private fun px(v: Float): Int = (v * resources.displayMetrics.density).roundToInt()

  private fun rounded(color: Int, radiusDp: Float) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radiusDp)
  }

  private fun label(sizeSp: Float, color: Int, bold: Boolean) = TextView(context).apply {
    textSize = sizeSp
    setTextColor(color)
    typeface = Typeface.create(Typeface.DEFAULT, if (bold) Typeface.BOLD else Typeface.NORMAL)
    includeFontPadding = false
    maxLines = 1
    ellipsize = TextUtils.TruncateAt.END
    // No scrim over the picture, so text carries its own shadow to stay readable on bright frames.
    setShadowLayer(dp(4f), 0f, dp(1f), 0x99000000.toInt())
  }

  private fun pill(text: TextView) = FrameLayout(context).apply {
    background = rounded(0x80000000.toInt(), 13f)
    setPadding(px(10f), 0, px(10f), 0)
    text.setShadowLayer(0f, 0f, 0f, 0)
    addView(text, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL))
  }

  private fun box(content: View, sizeDp: Float, description: String, onClick: () -> Unit) = FrameLayout(context).apply {
    contentDescription = description
    addView(content, FrameLayout.LayoutParams(px(sizeDp), px(sizeDp), Gravity.CENTER))
    setOnClickListener { onClick() }
  }

  private fun button(path: String, glyphDp: Float, fill: Boolean, description: String, stroke: Float = 2.4f, onClick: () -> Unit) =
    box(GlyphView(context, path, glyphDp, fill, stroke), 40f, description, onClick)

  private fun roundBox(content: View, sizeDp: Float, description: String, onClick: () -> Unit) =
    box(content, sizeDp, description, onClick).apply { background = rounded(0x59000000, sizeDp / 2f) }

  private fun roundButton(path: String, glyphDp: Float, sizeDp: Float, description: String, onClick: () -> Unit) =
    roundBox(GlyphView(context, path, glyphDp, fill = true), sizeDp, description, onClick)

  private fun enable(v: View, on: Boolean) {
    v.isEnabled = on
    v.alpha = if (on) 1f else 0.35f
  }

  // endregion
}
