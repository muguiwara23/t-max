// Las listas de TV en vivo, dibujadas con Compose. Cada fila es una sola pieza que se pinta a sí misma: así, mover la
// selección solo repinta dos filas, sin volver a calcular nada. Las teclas y el foco están en TmaxListView.kt.
package expo.modules.tmaxtv.lists

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.text.TextPaint
import android.text.TextUtils
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import java.util.Calendar
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest

/** Lo que se ve en la lista. Lo cambia TmaxListView; aquí solo se lee. */
internal class ListUi {
  var kind by mutableStateOf(Kind.GUIDE)
  var style by mutableStateOf<ListStyle?>(null)
  var rows by mutableStateOf<List<RowUi>>(emptyList())
  var selected by mutableIntStateOf(0)
  /** ¿La selección del control está en esta lista? */
  var focused by mutableStateOf(false)
  /** Canal que se reproduce o grupo abierto (no es lo mismo que la selección). */
  var activeId by mutableStateOf<String?>(null)
  var progs by mutableStateOf<Map<String, List<ProgrammeUi>>>(emptyMap())
  var clock by mutableLongStateOf(System.currentTimeMillis())
  var cursor by mutableLongStateOf(NO_CURSOR)
  var shift by mutableLongStateOf(0L)
  val scroll = LazyListState()

  val windowStart: Long get() = Math.floorDiv(clock, HALF_HOUR) * HALF_HOUR + shift

  /** Alto de cada fila, en puntos (con su separación). */
  fun heightOf(r: RowUi): Float = when (kind) {
    Kind.GUIDE -> style?.rowH ?: 40f
    Kind.SIDE_CHANNELS -> 44f
    Kind.SIDE_GROUPS -> 40f
    Kind.GROUPS -> if (r.type == RowType.SOURCE) 39f else 33f
  }
  val headerH: Float get() = if (kind == Kind.GUIDE) style?.timeH ?: 0f else 0f
}

@Composable
internal fun NativeList(ui: ListUi, onVisible: (Int, Int) -> Unit, onTap: (Int, Boolean) -> Unit) {
  val style = ui.style ?: return
  val rows = ui.rows

  // Qué filas quedaron a la vista, cuando la lista se detiene un momento (para pedir la guía corta de esos canales).
  LaunchedEffect(ui) {
    snapshotFlow {
      val v = ui.scroll.layoutInfo.visibleItemsInfo
      if (v.isEmpty()) null else Triple(v.first().index, v.last().index, ui.rows)
    }.collectLatest {
      if (it != null) {
        delay(400)
        onVisible(it.first, it.second)
      }
    }
  }

  Box(Modifier.fillMaxSize().clipToBounds()) {
    LazyColumn(
      state = ui.scroll,
      modifier = Modifier.fillMaxSize().padding(top = ui.headerH.dp).pointerInput(ui) {
        // Control tipo mouse o pantalla táctil.
        fun at(y: Float) = ui.scroll.layoutInfo.visibleItemsInfo.firstOrNull { y >= it.offset && y < it.offset + it.size }?.index
        detectTapGestures(onLongPress = { p -> at(p.y)?.let { onTap(it, true) } }, onTap = { p -> at(p.y)?.let { onTap(it, false) } })
      },
    ) {
      items(count = rows.size, key = { rows[it].id }, contentType = { rows[it].type }) { i ->
        val r = rows[i]
        val h = Modifier.fillMaxWidth().height(ui.heightOf(r).dp)
        if (r.type == RowType.CHANNEL) ChannelRow(ui, style, i, r, h) else CategoryRow(ui, style, i, r, h)
      }
    }
    if (ui.kind == Kind.GUIDE) TimeBar(ui, style)
  }
}

// ---------- Filas ----------

private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
private val picture = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
private val box = RectF()

private fun Canvas.round(l: Float, t: Float, r: Float, b: Float, radius: Float, color: Int) {
  fill.color = color
  box.set(l, t, r, b)
  drawRoundRect(box, radius, radius, fill)
}

/** Texto centrado en la altura `cy`. */
private fun Canvas.line(s: String, x: Float, cy: Float, p: TextPaint, color: Int, right: Boolean = false) {
  if (s.isEmpty()) return
  p.color = color
  val m = p.fontMetrics
  drawText(s, if (right) x - p.measureText(s) else x, cy - (m.ascent + m.descent) / 2, p)
}

private fun cut(s: String, p: TextPaint, w: Float): String = if (w <= 0f) "" else TextUtils.ellipsize(s, p, w, TextUtils.TruncateAt.END).toString()

private fun Canvas.logo(b: Bitmap?, x: Float, cy: Float, w: Float, h: Float) {
  if (b == null || b.isRecycled) return
  val k = minOf(w / b.width, h / b.height)
  val bw = b.width * k / 2
  val bh = b.height * k / 2
  box.set(x + w / 2 - bw, cy - bh, x + w / 2 + bw, cy + bh)
  drawBitmap(b, null, box, picture)
}

private val cal: Calendar = Calendar.getInstance()
private fun hhmm(ms: Long): String {
  cal.timeInMillis = ms
  val h = cal.get(Calendar.HOUR_OF_DAY)
  val m = cal.get(Calendar.MINUTE)
  return "${if (h < 10) "0" else ""}$h:${if (m < 10) "0" else ""}$m"
}

/** Canal: en la guía (con su programación al lado) o en la lista de pantalla completa (con lo que pasa ahora debajo). */
@Composable
private fun ChannelRow(ui: ListUi, s: ListStyle, index: Int, row: RowUi, modifier: Modifier) {
  val lw = s.px(30f)
  val lh = s.px(22f)
  val logo by rememberLogo(row.logo, lw.toInt(), lh.toInt())
  // Solo avisa a esta fila cuando ELLA gana o pierde la selección.
  val sel by remember(index) { derivedStateOf { ui.focused && ui.selected == index } }
  val on by remember(row.id) { derivedStateOf { ui.activeId == row.id } }

  if (ui.kind == Kind.SIDE_CHANNELS) {
    Spacer(modifier.drawWithCache {
      val h = size.height - s.px(2f)
      val x = s.px(8f + 30f + 8f) + lw + s.px(8f)
      val w = size.width - x - s.px(8f)
      val name = cut(row.name, s.labelBold, w)
      val p = ui.progs[row.id]?.at(ui.clock)
      val prog = cut(if (p != null) "${hhmm(p.startMs)} · ${p.title}" else "Sin guía", s.caption, w)
      onDrawBehind {
        drawIntoCanvas {
          val c = it.nativeCanvas
          val f = sel
          if (f) c.round(0f, 0f, size.width, h, s.px(8f), s.accent)
          c.line(row.number, s.px(38f), h / 2, s.caption, if (f) s.onAccent else s.text2, right = true)
          c.logo(logo, s.px(46f), h / 2, lw, lh)
          c.line(name, x, h / 2 - s.px(7f), s.labelBold, if (f) s.onAccent else if (on) s.accent else s.text)
          c.line(prog, x, h / 2 + s.px(8f), s.caption, if (f) s.onAccent else s.text2)
        }
      }
    })
    return
  }

  Spacer(modifier.drawWithCache {
    val top = s.px(2f)
    val bottom = size.height - s.px(2f)
    val cellW = s.chanW - s.px(4f)
    val x = s.px(28f + 6f) + lw + s.px(6f)
    val name = cut(if (row.favorite) "★ ${row.name}" else row.name, s.label, cellW - x - s.px(6f))
    val cells = programmeCells(ui, s, row, size.width - s.chanW)
    onDrawBehind {
      drawIntoCanvas {
        val c = it.nativeCanvas
        val f = sel
        val cy = size.height / 2
        c.round(0f, top, cellW, bottom, s.px(8f), if (f) s.accent else if (on) s.raised else s.panel)
        c.line(row.number, s.px(28f), cy, s.caption, if (f) s.onAccent else s.text2, right = true)
        c.logo(logo, s.px(34f), cy, lw, lh)
        c.line(name, x, cy, s.label, if (f) s.onAccent else if (on) s.accent else s.text)
        c.programmes(cells, s, s.chanW, top, bottom, f, if (f) ui.cursor else NO_CURSOR)
      }
    }
  })
}

/** Lista (se abre y se cierra) o grupo de canales. */
@Composable
private fun CategoryRow(ui: ListUi, s: ListStyle, index: Int, row: RowUi, modifier: Modifier) {
  val sel by remember(index) { derivedStateOf { ui.focused && ui.selected == index } }
  val on by remember(row.id) { derivedStateOf { ui.activeId == row.id } }
  val side = ui.kind == Kind.SIDE_GROUPS
  Spacer(modifier.drawWithCache {
    val source = row.type == RowType.SOURCE
    val top = if (source && !side) s.px(6f) else 0f
    val bottom = size.height - s.px(if (side) 2f else 1f)
    val pad = s.px(10f)
    val left = if (row.indent) s.px(if (side) 18f else 14f) else pad
    val tail = if (source) s.px(14f) else s.caption.measureText(row.number)
    val font = if (source) s.labelBold else s.label
    val name = cut(row.name, font, size.width - left - pad - tail - s.px(6f))
    // La flecha de los íconos de la app: ⌄ abierta, › cerrada.
    val k = s.px(14f) / 24f
    val arrow = Path()
    if (source) {
      if (row.open) { arrow.moveTo(6 * k, 9 * k); arrow.lineTo(12 * k, 15 * k); arrow.lineTo(18 * k, 9 * k) }
      else { arrow.moveTo(9 * k, 6 * k); arrow.lineTo(15 * k, 12 * k); arrow.lineTo(9 * k, 18 * k) }
      arrow.offset(size.width - pad - s.px(14f), (top + bottom) / 2 - s.px(7f))
    }
    onDrawBehind {
      drawIntoCanvas {
        val c = it.nativeCanvas
        val f = sel
        val cy = (top + bottom) / 2
        if (f || on) c.round(0f, top, size.width, bottom, s.px(8f), if (f) s.accent else s.raised)
        c.line(name, left, cy, font, if (f) s.onAccent else s.text)
        if (source) {
          stroke.color = if (f) s.onAccent else s.text2
          stroke.strokeWidth = 1.8f * k
          stroke.strokeCap = Paint.Cap.ROUND
          stroke.strokeJoin = Paint.Join.ROUND
          c.drawPath(arrow, stroke)
        } else c.line(row.number, size.width - pad, cy, s.caption, if (f) s.onAccent else s.text3, right = true)
      }
    }
  })
}

// ---------- Programación ----------

private class Cell(val left: Float, val right: Float, val title: String, val text: String, val live: Boolean, val from: Long, val to: Long)

/** Los programas de un canal que caen en la ventana de la guía, ya medidos. null = el canal no tiene guía. */
private fun programmeCells(ui: ListUi, s: ListStyle, row: RowUi, w: Float): List<Cell>? {
  val ps = ui.progs[row.id] ?: return null
  val start = ui.windowStart
  val end = start + (w / s.pxPerMin * 60_000).toLong()
  val now = ui.clock
  return ps.mapNotNull { p ->
    val (l, sw) = visibleSpan(p.startMs, p.endMs, start, end, w) ?: return@mapNotNull null
    if (sw < s.px(6f)) return@mapNotNull null
    val live = p.startMs <= now && p.endMs > now
    val right = l + sw - s.px(3f)
    Cell(l, right, p.title, cut(p.title, if (live) s.captionStrong else s.caption, right - l - s.px(12f)), live, p.startMs, p.endMs)
  }
}

private fun Canvas.programmes(cells: List<Cell>?, s: ListStyle, x0: Float, top: Float, bottom: Float, focused: Boolean, cursor: Long) {
  val cy = (top + bottom) / 2
  val edge = s.px(1.5f)
  fun frame(l: Float, r: Float) {
    stroke.color = s.accent
    stroke.strokeWidth = edge
    box.set(l + edge / 2, top + edge / 2, r - edge / 2, bottom - edge / 2)
    drawRoundRect(box, s.px(3f), s.px(3f), stroke)
  }
  if (cells == null) {
    val r = width - s.px(4f)
    round(x0, top, r, bottom, s.px(3f), s.panel)
    if (focused && cursor == NO_CURSOR) frame(x0, r)
    line("Sin información", x0 + s.px(6f), cy, s.caption, s.text3)
    return
  }
  for (c in cells) {
    val picked = focused && if (cursor == NO_CURSOR) c.live else c.from <= cursor && c.to > cursor
    val l = x0 + c.left
    val r = x0 + c.right
    round(l, top, r, bottom, s.px(3f), if (c.live) s.raised else s.panel)
    if (picked) frame(l, r)
    val font = if (c.live || picked) s.captionStrong else s.caption
    line(if (picked && !c.live) cut(c.title, font, c.right - c.left - s.px(12f)) else c.text, l + s.px(6f), cy, font, if (c.live || picked) s.text else s.text2)
  }
}

/** Las horas de arriba y la raya de "ahora", con la misma ventana que las filas. */
@Composable
private fun TimeBar(ui: ListUi, s: ListStyle) {
  Spacer(Modifier.fillMaxSize().drawBehind {
    drawIntoCanvas {
      val c = it.nativeCanvas
      val start = ui.windowStart
      val w = size.width - s.chanW
      var t = start
      while ((t - start) / 60_000f * s.pxPerMin < w) {
        c.line(hhmm(t), s.chanW + (t - start) / 60_000f * s.pxPerMin + s.px(4f), s.px(7f), s.caption, s.text2)
        t += HALF_HOUR
      }
      val x = s.chanW + (ui.clock - start) / 60_000f * s.pxPerMin
      if (x > s.chanW && ui.rows.isNotEmpty()) {
        fill.color = s.accent
        fill.alpha = 204
        c.drawRect(x, s.px(s.timeH - 4f), x + s.px(2f), size.height, fill)
        fill.alpha = 255
      }
    }
  })
}
