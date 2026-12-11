package expo.modules.tmaxtv

// Subtítulos con estilo propio (T-Max TV).
//
// ExoPlayer (Media3) dibuja los subtítulos con el estilo de Android (tamaño fijo y la letra del sistema) y no
// permite cosas como la "sombra suave". Aquí T-Max los dibuja por su cuenta: una capa encima del video lee las
// frases que el reproductor tiene en pantalla (Player.getCurrentCues, API pública de Media3) y las pinta con el
// estilo elegido en Ajustes. La capa original de ExoPlayer se esconde mientras la nuestra está puesta.
// Los subtítulos de imagen (PGS, DVB) se pintan como imagen, en la posición que traen.
//
// Medidas (todas en proporción a la altura del video, para que se vean igual en cualquier TV):
//  · letra: Chico 4.5 %, Normal 5.5 %, Grande 6.5 %, Muy grande 7.5 % (≈ 8 % de alto de línea en Normal);
//  · contorno: letra ÷ 22 hacia afuera; sombra suave: difuminado de media letra;
//  · posición desde abajo: Más abajo 4 %, Normal 8 %, Más arriba 14 %.

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.StaticLayout
import android.text.TextPaint
import android.text.style.AbsoluteSizeSpan
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.TypefaceSpan
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.media3.common.text.Cue
import androidx.media3.ui.PlayerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

/** Estilo elegido en Ajustes. */
data class SubStyle(
  val size: Float = 0.055f,
  val font: String = "medium",
  val color: Int = Color.WHITE,
  val bg: String = "outline",
  val opacity: Float = 0.75f,
  val bottom: Float = 0.08f,
) {
  companion object {
    fun parse(json: String): SubStyle = try {
      val o = JSONObject(json)
      val d = SubStyle()
      SubStyle(
        size = o.optDouble("size", d.size.toDouble()).toFloat().coerceIn(0.02f, 0.12f),
        font = o.optString("font", d.font),
        color = try { Color.parseColor(o.optString("color", "#FFFFFF")) } catch (_: Exception) { Color.WHITE },
        bg = o.optString("bg", d.bg),
        opacity = o.optDouble("opacity", d.opacity.toDouble()).toFloat().coerceIn(0f, 1f),
        bottom = o.optDouble("bottom", d.bottom.toDouble()).toFloat().coerceIn(0f, 0.4f),
      )
    } catch (_: Exception) {
      SubStyle()
    }
  }
}

object TmaxSubs {
  @Volatile var style = SubStyle()
  /** Retraso de los subtítulos en ms (solo hacia adelante: ExoPlayer no entrega el texto antes de tiempo). */
  @Volatile var delayMs: Long = 0L
  private val overlays = mutableListOf<WeakReference<SubOverlay>>()
  private val faces = HashMap<String, Typeface>()

  /** Carpeta de las fuentes que agrega la persona (desde el celular). */
  fun fontsDir(ctx: Context): File = File(ctx.filesDir, "fonts").apply { mkdirs() }

  fun typeface(ctx: Context, font: String): Typeface {
    faces[font]?.let { return it }
    val tf = try {
      when (font) {
        "medium" -> Typeface.createFromAsset(ctx.assets, "fonts/NotoSans-Medium.ttf")
        "semibold" -> Typeface.createFromAsset(ctx.assets, "fonts/NotoSans-SemiBold.ttf")
        "system" -> Typeface.DEFAULT
        else -> {
          val f = File(fontsDir(ctx), font)
          if (f.isFile) Typeface.createFromFile(f) else Typeface.DEFAULT
        }
      }
    } catch (e: Exception) {
      Log.w("TmaxTv", "fuente de subtítulos: ${e.message}")
      Typeface.DEFAULT
    }
    faces[font] = tf
    return tf
  }

  fun forgetFont(name: String) {
    faces.remove(name)
  }

  fun applyStyle(s: SubStyle) {
    style = s
    Handler(Looper.getMainLooper()).post {
      overlays.removeAll { it.get() == null }
      overlays.forEach { it.get()?.restyle() }
    }
  }

  /** Busca los reproductores de Media3 en pantalla y les pone la capa de subtítulos de T-Max (una sola vez). */
  fun attach(root: View?) {
    if (root == null) return
    val found = ArrayList<PlayerView>()
    collect(root, found)
    for (pv in found) {
      val frame = pv.overlayFrameLayout ?: continue
      var has = false
      for (i in 0 until frame.childCount) if (frame.getChildAt(i) is SubOverlay) has = true
      if (has) continue
      val ov = SubOverlay(pv.context, pv)
      frame.addView(ov, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
      overlays.add(WeakReference(ov))
    }
  }

  private fun collect(v: View, out: MutableList<PlayerView>) {
    if (v is PlayerView) out.add(v)
    if (v is ViewGroup) for (i in 0 until v.childCount) collect(v.getChildAt(i), out)
  }
}

/** Pinta frases con el estilo elegido (lo usan la capa del reproductor y la vista previa de Ajustes). */
object SubPainter {
  private val fill = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
  private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)

  /** Quita del texto los colores, fondos, tamaños y letras que trae el archivo (sí deja cursivas y negritas). */
  fun clean(text: CharSequence): CharSequence {
    val sb = SpannableStringBuilder(text)
    for (cls in listOf(ForegroundColorSpan::class.java, BackgroundColorSpan::class.java, AbsoluteSizeSpan::class.java,
      RelativeSizeSpan::class.java, TypefaceSpan::class.java)) {
      for (sp in sb.getSpans(0, sb.length, cls)) sb.removeSpan(sp)
    }
    return sb
  }

  fun draw(c: Canvas, w: Int, h: Int, text: CharSequence, s: SubStyle, tf: Typeface) {
    if (text.isEmpty() || w <= 0 || h <= 0) return
    val size = h * s.size
    fill.typeface = tf
    fill.textSize = size
    fill.style = Paint.Style.FILL
    fill.color = s.color
    val maxW = (w * 0.86f).toInt().coerceAtLeast(1)
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, fill, maxW)
      .setAlignment(Layout.Alignment.ALIGN_CENTER)
      .setLineSpacing(0f, 1.08f)
      .setIncludePad(false)
      .build()
    val x = (w - maxW) / 2f
    val y = h - h * s.bottom - layout.height
    c.save()
    c.translate(x, y)
    val alpha = (s.opacity * 255).toInt().coerceIn(0, 255)
    when (s.bg) {
      "box" -> {
        bgPaint.maskFilter = null
        bgPaint.color = Color.argb(alpha, 0, 0, 0)
        val pad = size * 0.3f
        val r = size * 0.15f
        for (i in 0 until layout.lineCount) {
          val l = layout.getLineLeft(i)
          val rt = layout.getLineRight(i)
          if (rt - l < 1f) continue
          c.drawRoundRect(RectF(l - pad, layout.getLineTop(i).toFloat(), rt + pad, layout.getLineBottom(i).toFloat()), r, r, bgPaint)
        }
      }
      "soft" -> {
        // Una mancha oscura detrás de todo el bloque, con las orillas difuminadas (sin recuadro duro).
        var l = Float.MAX_VALUE
        var rt = 0f
        for (i in 0 until layout.lineCount) {
          if (layout.getLineRight(i) - layout.getLineLeft(i) < 1f) continue
          l = minOf(l, layout.getLineLeft(i))
          rt = maxOf(rt, layout.getLineRight(i))
        }
        if (rt > l) {
          val pad = size * 0.35f
          bgPaint.color = Color.argb(alpha, 0, 0, 0)
          bgPaint.maskFilter = BlurMaskFilter(size * 0.5f, BlurMaskFilter.Blur.NORMAL)
          c.drawRoundRect(RectF(l - pad, -pad * 0.5f, rt + pad, layout.height + pad * 0.5f), size, size, bgPaint)
          bgPaint.maskFilter = null
        }
      }
    }
    if (s.bg == "outline") {
      // Primero el contorno negro (un trazo grueso por fuera de la letra) y encima la letra.
      fill.style = Paint.Style.STROKE
      fill.strokeJoin = Paint.Join.ROUND
      fill.strokeWidth = size / 11f
      fill.color = Color.BLACK
      layout.draw(c)
      fill.style = Paint.Style.FILL
      fill.color = s.color
    }
    layout.draw(c)
    c.restore()
  }
}

/**
 * Capa encima del video. Cada 100 ms pregunta al reproductor qué frases hay en pantalla (siempre en el hilo
 * principal, como pide Media3) y solo se vuelve a dibujar si cambiaron.
 */
@SuppressLint("ViewConstructor")
class SubOverlay(context: Context, private val pv: PlayerView) : View(context) {
  private var cues: List<Cue> = emptyList()
  // Retraso: se guardan los cambios de texto con su posición y se muestran `delayMs` después.
  private class Snap(val pos: Long, val cues: List<Cue>)
  private val history = ArrayDeque<Snap>()
  private var lastPos = -1L
  private var lastRaw: List<Cue> = emptyList()
  private val tick = object : Runnable {
    override fun run() {
      poll()
      if (isAttachedToWindow) postDelayed(this, 100)
    }
  }

  init {
    restyle()
  }

  fun restyle() {
    // El difuminado de la "sombra suave" necesita dibujo por software; lo demás va por la tarjeta gráfica.
    setLayerType(if (TmaxSubs.style.bg == "soft") LAYER_TYPE_SOFTWARE else LAYER_TYPE_NONE, null)
    invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    removeCallbacks(tick)
    post(tick)
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(tick)
    pv.subtitleView?.visibility = VISIBLE
    super.onDetachedFromWindow()
  }

  private fun poll() {
    // Se esconde la capa de ExoPlayer (la nuestra la reemplaza). Se revisa siempre por si alguien la vuelve a mostrar.
    pv.subtitleView?.let { if (it.visibility != INVISIBLE) it.visibility = INVISIBLE }
    val p = pv.player
    val raw = try {
      p?.currentCues?.cues ?: emptyList()
    } catch (_: Exception) {
      emptyList()
    }
    val delay = TmaxSubs.delayMs
    val now: List<Cue> = if (delay <= 0L || p == null) {
      history.clear()
      lastPos = -1L
      lastRaw = raw
      raw
    } else {
      val pos = try { p.currentPosition } catch (_: Exception) { 0L }
      // Se adelantó o regresó el video: lo guardado ya no sirve.
      if (lastPos >= 0L && (pos < lastPos - 1500L || pos > lastPos + 5000L)) history.clear()
      lastPos = pos
      if (history.isEmpty() || raw != lastRaw) {
        history.addLast(Snap(pos, ArrayList(raw)))
        lastRaw = raw
      }
      val target = pos - delay
      while (history.size > 1 && history[1].pos <= target) history.removeFirst()
      val first = history.firstOrNull()
      if (first != null && first.pos <= target) first.cues else emptyList()
    }
    if (now != cues) {
      cues = ArrayList(now)
      invalidate()
    }
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    if (cues.isEmpty()) return
    val w = width
    val h = height
    val text = SpannableStringBuilder()
    for (cue in cues) {
      val bmp = cue.bitmap
      if (bmp != null) {
        drawBitmapCue(canvas, cue, w, h)
        continue
      }
      val t = cue.text ?: continue
      if (t.isBlank()) continue
      if (text.isNotEmpty()) text.append('\n')
      text.append(SubPainter.clean(t))
    }
    if (text.isNotEmpty()) SubPainter.draw(canvas, w, h, text, TmaxSubs.style, TmaxSubs.typeface(context, TmaxSubs.style.font))
  }

  private fun drawBitmapCue(c: Canvas, cue: Cue, w: Int, h: Int) {
    val bmp = cue.bitmap ?: return
    val bw = (if (cue.size != Cue.DIMEN_UNSET) cue.size else 0.5f) * w
    val bh = if (cue.bitmapHeight != Cue.DIMEN_UNSET) cue.bitmapHeight * h else bw * bmp.height / bmp.width.coerceAtLeast(1)
    val px = (if (cue.position != Cue.DIMEN_UNSET) cue.position else 0.5f) * w
    val left = when (cue.positionAnchor) {
      Cue.ANCHOR_TYPE_END -> px - bw
      Cue.ANCHOR_TYPE_MIDDLE -> px - bw / 2
      else -> px
    }
    val ly = if (cue.line != Cue.DIMEN_UNSET && cue.lineType == Cue.LINE_TYPE_FRACTION) cue.line * h else h * 0.9f
    val top = when (cue.lineAnchor) {
      Cue.ANCHOR_TYPE_END -> ly - bh
      Cue.ANCHOR_TYPE_MIDDLE -> ly - bh / 2
      else -> ly
    }
    c.drawBitmap(bmp, null, RectF(left, top, left + bw, top + bh), null)
  }
}

/** Vista previa de Ajustes: el mismo pintor sobre una escena de ejemplo. */
class TmaxSubPreview(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var style = SubStyle()
    set(v) {
      field = v
      setLayerType(if (v.bg == "soft") LAYER_TYPE_SOFTWARE else LAYER_TYPE_NONE, null)
      invalidate()
    }
  var text: String = "Así se verán tus subtítulos\nen las películas y series."
    set(v) {
      field = v
      invalidate()
    }

  init {
    setWillNotDraw(false)
  }

  override fun dispatchDraw(canvas: Canvas) {
    super.dispatchDraw(canvas)
    SubPainter.draw(canvas, width, height, text, style, TmaxSubs.typeface(context, style.font))
  }
}
