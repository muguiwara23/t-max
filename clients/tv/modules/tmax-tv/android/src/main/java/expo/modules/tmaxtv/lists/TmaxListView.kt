// Aloja una lista de TV en vivo dentro de la pantalla de React Native. Para Android es UNA sola pieza que recibe la
// selección del control: aquí se mueven las filas al momento, sin esperar a JavaScript ni buscar "la fila más cercana"
// (que es lo que hacía saltar la selección a otra columna). A JavaScript solo se le avisa dónde quedó y qué se pidió.
package expo.modules.tmaxtv.lists

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.platform.ComposeView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.Executors

@SuppressLint("ViewConstructor")
class TmaxListView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout: Boolean get() = true

  private val onAction by EventDispatcher()
  private val onVisible by EventDispatcher()
  private val onCursor by EventDispatcher()

  private val model = ListModel()
  private val ui = ListUi()
  private val main = Handler(Looper.getMainLooper())

  // Lo que va llegando de JavaScript; se aplica junto en commit().
  var kind: Kind = Kind.GUIDE
  var styleJson: String = ""
  var listId: String = ""
  var rowsData: String = ""
  var progsData: String = ""
  var activeId: String = ""
  /** Número, lista y fila (separados por \\u001f): un número nuevo = llevar ahí la selección (una sola vez). */
  var aim: String = ""

  private var usedStyle = ""
  private var usedList = ""
  private var usedRows: String? = null
  private var usedProgs: String? = null
  private var usedAim = ""
  private var rowsTurn = 0
  private var progsTurn = 0
  private var tops = IntArray(1)
  private var wantsFocusUntil = 0L
  private var aiming = false

  init {
    descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    isFocusable = false
    if (Build.VERSION.SDK_INT >= 26) defaultFocusHighlightEnabled = false
    val c = ComposeView(context)
    c.setContent { NativeList(ui, ::visible, ::tapped) }
    addView(c, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  // ---------- Datos ----------

  fun commit() {
    if (kind != ui.kind) ui.kind = kind
    if (styleJson != usedStyle && styleJson.isNotEmpty()) {
      usedStyle = styleJson
      ui.style = ListStyle(context, styleJson)
    }
    ui.activeId = activeId.ifEmpty { null }
    if (aim != usedAim) {
      val p = aim.split('\u001f', limit = 3)
      if (p.size == 3 && p[0] != usedAim.substringBefore('\u001f')) model.aim = Aim(p[1], p[2])
      usedAim = aim
    }
    if (rowsData != usedRows || listId != usedList) {
      usedRows = rowsData
      usedList = listId
      val turn = ++rowsTurn
      val data = rowsData
      val id = listId
      val parse = { if (kind == Kind.GROUPS || kind == Kind.SIDE_GROUPS) parseGroups(data) else parseChannels(data) }
      // Las listas grandes se leen aparte para no detener la pantalla; las demás, aquí mismo.
      read(data, parse) { if (turn == rowsTurn) setRows(id, it) }
    } else tryAim()
    if (progsData != usedProgs) {
      usedProgs = progsData
      val turn = ++progsTurn
      val data = progsData
      read(data, { parseProgrammes(data) }) {
        if (turn == progsTurn) {
          model.progs = it
          ui.progs = it
        }
      }
    }
  }

  private fun <T> read(data: String, parse: () -> T, done: (T) -> Unit) {
    if (data.length < 30_000) return done(parse())
    reader.execute {
      val r = parse()
      main.post { done(r) }
    }
  }

  private fun setRows(id: String, list: List<RowUi>) {
    val before = model.current?.id
    val other = id != model.listId
    model.setRows(id, list)
    val h = IntArray(model.rows.size + 1)
    val d = resources.displayMetrics.density
    for (i in model.rows.indices) h[i + 1] = h[i] + Math.round(ui.heightOf(model.rows[i]) * d)
    tops = h
    isFocusable = model.rows.isNotEmpty()
    isFocusableInTouchMode = isFocusable
    ui.rows = model.rows
    show()
    if (other) {
      scrolled = 0
      ui.scroll.requestScrollToItem(0, 0)
    }
    if (!tryAim()) {
      reveal(false)
      if (isFocused && model.current?.id != before) sendFocus(now = true)
    }
  }

  /** Pasa a la pantalla lo que diga el modelo. */
  private fun show() {
    ui.selected = model.selected
    ui.cursor = model.cursor
    ui.shift = model.shift
    // Las filas van pintadas: esto es lo que lee un lector de pantalla.
    contentDescription = model.current?.let { "${it.number} ${it.name}".trim() }
  }

  // ---------- Desplazamiento ----------

  private val viewport: Int get() = height - Math.round(ui.headerH * resources.displayMetrics.density)

  /** Desplazamiento que se acaba de pedir y que la lista todavía no aplica (null = preguntarle a ella). */
  private var scrolled: Int? = null

  /** Deja a la vista la fila elegida. Sin animación: al mantener la flecha no se acumula nada. */
  private fun reveal(center: Boolean) {
    if (viewport <= 0 || model.rows.isEmpty()) return
    val first = ui.scroll.firstVisibleItemIndex.coerceIn(0, tops.size - 1)
    val current = scrolled ?: (tops[first] + ui.scroll.firstVisibleItemScrollOffset)
    val rowPx = tops[model.selected + 1] - tops[model.selected]
    val to = scrollFor(current, viewport, tops, model.selected, if (viewport > rowPx * 4) rowPx else 0, center)
    if (to == current) return
    if (scrolled == null) post { scrolled = null }
    scrolled = to
    var i = tops.binarySearch(to)
    if (i < 0) i = -i - 2
    i = i.coerceIn(0, tops.size - 2)
    ui.scroll.requestScrollToItem(i, to - tops[i])
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    post {
      reveal(oldh == 0)
      grabFocus()
    }
  }

  // ---------- Selección ----------

  private fun tryAim(): Boolean {
    if (!model.applyAim()) return false
    show()
    reveal(true)
    wantsFocusUntil = SystemClock.uptimeMillis() + 1500
    if (isFocused) {
      wantsFocusUntil = 0
      sendFocus(now = true)
    } else grabFocus()
    return true
  }

  /** Pide la selección del control; si la vista aún no está lista, se vuelve a intentar en cuanto lo esté. */
  private fun grabFocus() {
    if (wantsFocusUntil == 0L) return
    if (SystemClock.uptimeMillis() > wantsFocusUntil) {
      wantsFocusUntil = 0
      return
    }
    if (!isAttachedToWindow || width == 0 || height == 0) return
    aiming = true
    if (requestFocus()) wantsFocusUntil = 0 else main.postDelayed(::grabFocus, 50)
    aiming = false
  }

  override fun onFocusChanged(gainFocus: Boolean, direction: Int, previouslyFocusedRect: Rect?) {
    super.onFocusChanged(gainFocus, direction, previouslyFocusedRect)
    pressed = false
    ui.focused = gainFocus
    if (!gainFocus) return
    val side = direction == View.FOCUS_RIGHT || direction == View.FOCUS_LEFT
    if (!aiming && side) {
      // Al llegar con ← o → se cae en un lugar fijo: el grupo abierto, o el primer canal.
      val to = if (kind == Kind.GUIDE) 0 else model.indexOf(ui.activeId)
      if (model.select(to)) {
        show()
        reveal(true)
      }
    }
    sendFocus(now = true)
  }

  private var lastSent = 0L
  private val sendLater = Runnable { sendFocus(now = true) }

  /** Avisa dónde quedó la selección. Al mantener la flecha se avisa unas 10 veces por segundo, no en cada fila. */
  private fun sendFocus(now: Boolean = false) {
    val t = SystemClock.uptimeMillis()
    main.removeCallbacks(sendLater)
    if (!now && t - lastSent < 90) {
      main.postDelayed(sendLater, 90 - (t - lastSent))
      return
    }
    lastSent = t
    send("focus")
  }

  private fun send(what: String) {
    val r = model.current ?: return
    onAction(mapOf("list" to model.listId, "id" to r.id, "kind" to what, "t" to model.cursor.toDouble()))
  }

  private fun sendCursor() {
    show()
    onCursor(mapOf("list" to model.listId, "t" to model.cursor.toDouble(), "shift" to model.shift.toDouble()))
  }

  private fun visible(first: Int, last: Int) {
    onVisible(mapOf("list" to model.listId, "first" to first, "last" to last))
  }

  private fun tapped(i: Int, long: Boolean) {
    model.select(i)
    show()
    aiming = true
    requestFocus()
    aiming = false
    sendFocus(now = true)
    send(if (long) "longPress" else "press")
  }

  // ---------- Teclas ----------

  private var pressed = false
  private var held = false

  private fun isOk(code: Int) = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER ||
    code == KeyEvent.KEYCODE_NUMPAD_ENTER || code == KeyEvent.KEYCODE_BUTTON_A

  /** Lo que cabe en la guía a lo ancho, en tiempo. */
  private val span: Long get() = ui.style?.let { ((width - it.chanW) / it.pxPerMin * 60_000).toLong() } ?: 0L

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    val first = event.repeatCount == 0
    if (isOk(keyCode)) {
      // OK y "mantener OK" se deciden al soltar, para que ese "soltar" no active lo que se acaba de abrir.
      if (first) {
        pressed = true
        held = false
      } else held = true
      return true
    }
    when (keyCode) {
      KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
        if (model.move(if (keyCode == KeyEvent.KEYCODE_DPAD_UP) -1 else 1, held = !first)) {
          show()
          reveal(false)
          sendFocus()
        }
        return true
      }
      KeyEvent.KEYCODE_DPAD_RIGHT -> when (kind) {
        Kind.GUIDE -> {
          if (first && model.right(System.currentTimeMillis(), span)) sendCursor()
          return true
        }
        Kind.GROUPS -> {
          if (!first) return true
          if (model.current?.type != RowType.GROUP) return super.onKeyDown(keyCode, event) // de una lista se pasa a los canales
          sendFocus(now = true)
          send("enter")
          return true
        }
        else -> return true // en pantalla completa, ← y → cambian de columna (lo hace la pantalla)
      }
      KeyEvent.KEYCODE_DPAD_LEFT -> when (kind) {
        Kind.GUIDE -> {
          if (!first) return true
          if (!model.left(System.currentTimeMillis(), span)) return super.onKeyDown(keyCode, event)
          sendCursor()
          return true
        }
        Kind.GROUPS -> return if (first) super.onKeyDown(keyCode, event) else true
        else -> return true
      }
    }
    return super.onKeyDown(keyCode, event)
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
    if (!isOk(keyCode)) return super.onKeyUp(keyCode, event)
    if (pressed) {
      pressed = false
      sendFocus(now = true)
      send(if (held) "longPress" else "press")
    }
    return true
  }

  // ---------- Reloj y ciclo de vida ----------

  private val tick = object : Runnable {
    override fun run() {
      ui.clock = System.currentTimeMillis()
      main.postDelayed(this, 30_000)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    main.removeCallbacks(tick)
    tick.run()
    post(::grabFocus)
  }

  override fun onDetachedFromWindow() {
    main.removeCallbacks(tick)
    main.removeCallbacks(sendLater)
    wantsFocusUntil = 0
    if (model.resetCursor()) show()
    super.onDetachedFromWindow()
  }

  private companion object {
    val reader = Executors.newSingleThreadExecutor { r -> Thread(r, "tmax-listas").apply { isDaemon = true } }
  }
}
