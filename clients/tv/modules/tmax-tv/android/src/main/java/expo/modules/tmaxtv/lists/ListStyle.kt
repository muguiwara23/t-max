// Medidas, colores y letras de las listas. Vienen del tema de la app (tvTheme.ts), para que se vean igual que siempre.
package expo.modules.tmaxtv.lists

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.TextPaint
import com.facebook.react.common.assets.ReactFontManager
import org.json.JSONObject

class ListStyle(ctx: Context, json: String) {
  private val j = JSONObject(json)
  val density: Float = ctx.resources.displayMetrics.density

  /** Puntos de la app → píxeles. */
  fun px(dp: Float): Float = dp * density
  private fun num(k: String): Float = j.getDouble(k).toFloat()
  private fun color(k: String): Int = Color.parseColor(j.getString(k))

  val rowH = num("rowH")
  val chanW = px(num("chanW"))
  val timeH = num("timeH")
  /** Píxeles por minuto en la guía. */
  val pxPerMin = px(num("pxPerMin"))

  val accent = color("accent")
  val onAccent = color("onAccent")
  val panel = color("panel")
  val raised = color("raised")
  val text = color("text")
  val text2 = color("textSecondary")
  val text3 = color("textTertiary")

  private fun paint(family: String, size: String): TextPaint = TextPaint(TextPaint.ANTI_ALIAS_FLAG or TextPaint.SUBPIXEL_TEXT_FLAG).apply {
    typeface = try {
      ReactFontManager.getInstance().getTypeface(family, Typeface.NORMAL, ctxAssets)
    } catch (_: Exception) {
      Typeface.DEFAULT
    }
    textSize = px(num(size))
  }
  private val ctxAssets = ctx.assets

  val label = paint("Manrope_600SemiBold", "label")
  val labelBold = paint("Manrope_700Bold", "label")
  val caption = paint("Manrope_500Medium", "caption")
  val captionStrong = paint("Manrope_600SemiBold", "caption")
}
