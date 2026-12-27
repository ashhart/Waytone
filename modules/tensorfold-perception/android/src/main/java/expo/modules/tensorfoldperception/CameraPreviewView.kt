package expo.modules.tensorfoldperception

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.media.Image
import android.os.SystemClock
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.max

// Read the same YUV frames as perception. The camera owns Image until the callback returns.
class CameraPreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var controller: ArcorePerceptionController? = null
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private var frame: Bitmap? = null
  private var rotation = 0
  private val busy = AtomicBoolean(false)
  private var lastFrame = 0L
  @Volatile private var generation = 0
  @Volatile var outlines = false
  var zoom = 1f
    set(value) { field = value.coerceIn(1f, 4f); invalidate() }

  init {
    setWillNotDraw(false)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  fun bind(value: ArcorePerceptionController?) {
    controller?.clearPreview(this)
    controller = value
    reset()
    if (isAttachedToWindow) value?.setPreview(this)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    controller?.setPreview(this)
  }

  override fun onDetachedFromWindow() {
    controller?.clearPreview(this)
    reset()
    super.onDetachedFromWindow()
  }

  private fun reset() {
    generation++
    frame = null
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val source = frame ?: return
    val swap = rotation == 90 || rotation == 270
    val imageWidth = if (swap) source.height else source.width
    val imageHeight = if (swap) source.width else source.height
    val scale = zoom * max(width.toFloat() / imageWidth, height.toFloat() / imageHeight)
    canvas.save()
    canvas.translate(width / 2f, height / 2f)
    canvas.rotate(rotation.toFloat())
    canvas.scale(scale, scale)
    canvas.drawBitmap(source, -source.width / 2f, -source.height / 2f, paint)
    canvas.restore()
  }

  fun offer(image: Image, degrees: Int) {
    val now = SystemClock.elapsedRealtime()
    if (now - lastFrame < 90 || !busy.compareAndSet(false, true)) return
    lastFrame = now
    val ticket = generation
    val edges = outlines
    val width = image.width
    val height = image.height
    try {
      val planes = image.planes.map { Plane(it) }
      renderer.execute {
        try {
          if (ticket != generation) return@execute
          val bitmap = render(planes, width, height, edges)
          post {
            if (generation == ticket && isAttachedToWindow && controller != null) {
              rotation = degrees
              frame = bitmap
              invalidate()
            }
          }
        } finally {
          busy.set(false)
        }
      }
    } catch (_: RuntimeException) {
      // A camera transition may invalidate this frame. Keep the sensor loop independent.
      busy.set(false)
    }
  }

  private class Plane(plane: Image.Plane) {
    val row = plane.rowStride
    val stride = plane.pixelStride
    val bytes = plane.buffer.duplicate().let { source -> ByteArray(source.remaining()).also { source.get(it) } }
    operator fun get(x: Int, y: Int) = bytes[y * row + x * stride].toInt() and 255
  }

  private fun render(planes: List<Plane>, width: Int, height: Int, outlines: Boolean): Bitmap {
    val sample = max(1, (max(width, height) + 1279) / 1280)
    val w = width / sample
    val h = height / sample
    val colors = IntArray(w * h)
    val (luma, blue, red) = planes
    val edges = if (outlines) BooleanArray(w * h) else null
    for (y in 0 until h) for (x in 0 until w) {
      val sx = x * sample
      val sy = y * sample
      val light = (luma[sx, sy] - 16).coerceAtLeast(0) * 298
      val u = blue[sx / 2, sy / 2] - 128
      val v = red[sx / 2, sy / 2] - 128
      colors[y * w + x] = Color.rgb(
        ((light + 409 * v + 128) shr 8).coerceIn(0, 255),
        ((light - 100 * u - 208 * v + 128) shr 8).coerceIn(0, 255),
        ((light + 516 * u + 128) shr 8).coerceIn(0, 255)
      )
      if (edges != null && x in 1 until w - 1 && y in 1 until h - 1) {
        val delta = abs(luma[sx + sample, sy] - luma[sx - sample, sy]) +
          abs(luma[sx, sy + sample] - luma[sx, sy - sample])
        edges[y * w + x] = delta >= 64
      }
    }
    if (edges != null) {
      for (radius in listOf(3, 1)) {
        val color = if (radius == 3) Color.BLACK else Color.YELLOW
        for (y in radius until h - radius) for (x in radius until w - radius) {
          if (!edges[y * w + x]) continue
          for (dy in -radius..radius) {
            val center = (y + dy) * w + x
            colors.fill(color, center - radius, center + radius + 1)
          }
        }
      }
    }
    return Bitmap.createBitmap(colors, w, h, Bitmap.Config.ARGB_8888)
  }

  companion object {
    private val renderer = Executors.newSingleThreadExecutor()
  }
}
