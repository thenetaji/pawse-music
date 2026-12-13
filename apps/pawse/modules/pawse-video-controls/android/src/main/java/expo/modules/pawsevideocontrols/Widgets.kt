package expo.modules.pawsevideocontrols

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.MotionEvent
import android.view.View
import androidx.core.graphics.PathParser
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

internal const val RED = 0xFFFF0033.toInt()
internal const val PINK = 0xFFFF1684.toInt()

internal fun View.dp(v: Float): Float = v * resources.displayMetrics.density

/** One icon from a 24×24 SVG path, filled or stroked in white, centred in its box. */
internal class GlyphView(
  context: Context,
  pathData: String,
  private val sizeDp: Float,
  private val fill: Boolean,
  strokeDp: Float = 2.4f,
) : View(context) {
  private var source: Path = PathParser.createPathFromPathData(pathData)
  private val drawn = Path()
  private val matrix = Matrix()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    style = if (fill) Paint.Style.FILL else Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val stroke = strokeDp

  fun setPath(pathData: String) {
    source = PathParser.createPathFromPathData(pathData)
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val size = dp(sizeDp)
    val scale = size / 24f
    matrix.reset()
    matrix.setScale(scale, scale)
    matrix.postTranslate((width - size) / 2f, (height - size) / 2f)
    source.transform(matrix, drawn)
    paint.strokeWidth = stroke * scale
    canvas.drawPath(drawn, paint)
  }
}

/**
 * YouTube's red bar: a thin line under the video while the controls are hidden, a thicker one with ticks and a
 * handle while they show. It draws whatever position it was last given, so the caller feeds it every frame.
 */
@SuppressLint("ViewConstructor")
internal class SeekBarView(context: Context, private val listener: Listener) : View(context) {
  interface Listener {
    fun onScrubStart()
    fun onScrubMove(fraction: Float)
    fun onScrubEnd(fraction: Float, committed: Boolean)
  }

  var played = 0f
    set(v) { if (field != v) { field = v; invalidate() } }
  var loaded = 0f
    set(v) { if (field != v) { field = v; invalidate() } }
  var on = true
    set(v) { if (field != v) { field = v; invalidate() } }
  /** Chapter starts and the best part, as shares of the video. */
  var ticks: FloatArray = FloatArray(0)
    set(v) { field = v; invalidate() }
  var highlight: Float? = null
    set(v) { field = v; invalidate() }
  /** Where the line sits inside the view, from the top. */
  var lineY = 0f
    set(v) { field = v; invalidate() }
  var inset = 0f
    set(v) { field = v; invalidate() }

  private var scrubbing = false
  private var scrubAt = 0f
  private var grow = 0f
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()

  private fun fractionAt(x: Float): Float {
    val w = width - inset * 2
    return if (w <= 0f) 0f else min(1f, max(0f, (x - inset) / w))
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: MotionEvent): Boolean {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        scrubbing = true
        scrubAt = fractionAt(e.x)
        animateGrow(1f)
        listener.onScrubStart()
        listener.onScrubMove(scrubAt)
      }
      MotionEvent.ACTION_MOVE -> if (scrubbing) {
        scrubAt = fractionAt(e.x)
        invalidate()
        listener.onScrubMove(scrubAt)
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> if (scrubbing) {
        scrubbing = false
        val f = fractionAt(e.x)
        if (e.actionMasked == MotionEvent.ACTION_UP) played = f
        animateGrow(0f)
        listener.onScrubEnd(f, e.actionMasked == MotionEvent.ACTION_UP)
      }
    }
    return true
  }

  private var growAnim: ValueAnimator? = null

  private fun animateGrow(to: Float) {
    growAnim?.cancel()
    val from = grow
    growAnim = ValueAnimator.ofFloat(from, to).setDuration(if (to > from) 120 else 160).apply {
      addUpdateListener { grow = it.animatedValue as Float; invalidate() }
      start()
    }
  }

  override fun onDraw(canvas: Canvas) {
    val left = inset
    val w = width - inset * 2
    if (w <= 0f) return
    val h = dp(if (on) 3f else 2f)
    val top = lineY - h / 2f
    paint.color = 0x40FFFFFF
    rect.set(left, top, left + w, top + h)
    canvas.drawRect(rect, paint)
    paint.color = 0x66FFFFFF
    rect.set(left, top, left + w * loaded, top + h)
    canvas.drawRect(rect, paint)
    val at = if (scrubbing) scrubAt else played
    paint.color = RED
    rect.set(left, top, left + w * at, top + h)
    canvas.drawRect(rect, paint)
    if (!on) return
    paint.color = 0xB3000000.toInt()
    for (t in ticks) {
      val x = left + w * t
      rect.set(x, top, x + dp(2f), top + h)
      canvas.drawRect(rect, paint)
    }
    highlight?.let {
      paint.color = PINK
      val x = left + w * it
      rect.set(x - dp(3f), top, x + dp(3f), top + h)
      canvas.drawRoundRect(rect, dp(1f), dp(1f), paint)
    }
    paint.color = RED
    canvas.drawCircle(left + w * at, lineY, dp(9f) * (0.67f + grow * 0.33f), paint)
  }
}

/** Storyboard sheets, fetched off the main thread and kept for the session. */
internal object Sheets {
  private val cache = object : LruCache<String, Bitmap>(16 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap) = value.byteCount
  }
  private val pending = HashSet<String>()
  private val io = Executors.newFixedThreadPool(2)
  private val main = Handler(Looper.getMainLooper())

  fun get(url: String): Bitmap? = cache.get(url)

  fun fetch(url: String, done: () -> Unit) {
    if (cache.get(url) != null || !pending.add(url)) return
    io.execute {
      val bmp = try {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 8000
        c.readTimeout = 8000
        c.inputStream.use { BitmapFactory.decodeStream(it) }
      } catch (_: Exception) {
        null
      }
      main.post {
        pending.remove(url)
        if (bmp != null) cache.put(url, bmp)
        done()
      }
    }
  }
}

/** The picture YouTube has for a moment: one frame cut out of its storyboard sheet. */
internal class StoryboardView(context: Context) : View(context) {
  private var sb: StoryboardRecord? = null
  private var sec = 0.0
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val src = Rect()
  private val dst = RectF()
  private val clip = Path()

  private fun sheetUrl(sb: StoryboardRecord, n: Int) = sb.url.replace("{n}", n.toString())

  fun set(sb: StoryboardRecord?, sec: Double) {
    this.sb = sb
    this.sec = sec
    invalidate()
  }

  fun prefetch(sb: StoryboardRecord) {
    val per = max(1, sb.cols * sb.rows)
    val sheets = (sb.count + per - 1) / per
    for (n in 0 until sheets) Sheets.fetch(sheetUrl(sb, n)) { invalidate() }
  }

  override fun onDraw(canvas: Canvas) {
    val sb = sb ?: return
    val r = dp(8f)
    clip.reset()
    dst.set(0f, 0f, width.toFloat(), height.toFloat())
    clip.addRoundRect(dst, r, r, Path.Direction.CW)
    canvas.save()
    canvas.clipPath(clip)
    canvas.drawColor(0xFF111111.toInt())
    val per = max(1, sb.cols * sb.rows)
    val i = min(sb.count - 1, max(0, (sec / sb.everySec).toInt()))
    val url = sheetUrl(sb, i / per)
    val sheet = Sheets.get(url)
    if (sheet == null) {
      Sheets.fetch(url) { invalidate() }
    } else {
      val at = i % per
      // The sheet may come back at another size than the frames were described at.
      val fw = sheet.width / sb.cols
      val fh = sheet.height / sb.rows
      val x = (at % sb.cols) * fw
      val y = (at / sb.cols) * fh
      src.set(x, y, x + fw, y + fh)
      canvas.drawBitmap(sheet, src, dst, paint)
    }
    canvas.restore()
  }
}
