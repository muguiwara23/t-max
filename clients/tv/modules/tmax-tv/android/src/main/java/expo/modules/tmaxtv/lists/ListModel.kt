// Listas nativas de T-Max TV: qué filas hay, cuál está elegida y qué programa de la guía se recorre.
// Sin Android ni Compose a propósito: así se prueba en cualquier computadora (ver src/test).
package expo.modules.tmaxtv.lists

const val HALF_HOUR = 30 * 60_000L
const val NO_CURSOR = -1L
private const val MINUTE = 60_000L

enum class Kind { GUIDE, GROUPS, SIDE_GROUPS, SIDE_CHANNELS }

enum class RowType { CHANNEL, GROUP, SOURCE }

/** Una fila, solo con lo que se ve. Nada de enlaces ni contraseñas. */
data class RowUi(
  val id: String,
  val type: RowType,
  val name: String,
  /** Número del canal o cuántos canales tiene el grupo. */
  val number: String = "",
  val logo: String? = null,
  val favorite: Boolean = false,
  val open: Boolean = false,
  val indent: Boolean = false,
)

data class ProgrammeUi(val title: String, val startMs: Long, val endMs: Long)

/** A dónde llevar la selección. `listId` vacío = la lista que esté; `id` vacío = la primera fila. */
data class Aim(val listId: String, val id: String)

/** Parte visible de un programa: posición y ancho en píxeles, o null si no se ve. */
fun visibleSpan(start: Long, end: Long, windowStart: Long, windowEnd: Long, widthPx: Float): Pair<Float, Float>? {
  if (windowEnd <= windowStart || widthPx <= 0f) return null
  val left = maxOf(start, windowStart)
  val right = minOf(end, windowEnd)
  if (right <= left) return null
  val scale = widthPx.toDouble() / (windowEnd - windowStart)
  return ((left - windowStart) * scale).toFloat() to ((right - left) * scale).toFloat()
}

fun List<ProgrammeUi>.at(t: Long): ProgrammeUi? = firstOrNull { it.startMs <= t && it.endMs > t }

/**
 * Cuánto desplazar la lista para que se vea la fila `row` (tops = dónde empieza cada fila, con el total al final).
 * `center` = si no se ve completa, se pone un poco arriba del centro en lugar de en la orilla.
 */
fun scrollFor(current: Int, viewport: Int, tops: IntArray, row: Int, margin: Int, center: Boolean = false): Int {
  val total = tops.last()
  if (viewport <= 0 || row !in 0 until tops.size - 1) return current
  val top = tops[row]
  val bottom = tops[row + 1]
  val to = when {
    center && (top < current || bottom > current + viewport) -> top - ((viewport - (bottom - top)) * 0.4f).toInt()
    top - margin < current -> top - margin
    bottom + margin > current + viewport -> bottom + margin - viewport
    else -> current
  }
  return to.coerceIn(0, maxOf(0, total - viewport))
}

class ListModel {
  var listId: String = ""
    private set
  var rows: List<RowUi> = emptyList()
    private set
  var progs: Map<String, List<ProgrammeUi>> = emptyMap()
  var selected: Int = 0
    private set
  /** Hora del programa que se recorre en la guía (NO_CURSOR = no se está recorriendo). */
  var cursor: Long = NO_CURSOR
    private set
  /** Cuánto se adelantó la guía respecto a la media hora actual. */
  var shift: Long = 0L
    private set
  var aim: Aim? = null

  private var index: Map<String, Int> = emptyMap()

  val current: RowUi? get() = rows.getOrNull(selected)
  fun indexOf(id: String?): Int = if (id == null) -1 else index[id] ?: -1

  /** Filas nuevas. Si es la misma lista, la selección sigue en su fila (o en la más cercana si ya no está). */
  fun setRows(id: String, list: List<RowUi>) {
    val before = current?.id
    val same = id == listId
    // Una clave repetida haría fallar la lista: se queda la primera.
    val seen = HashMap<String, Int>(list.size * 2)
    val clean = ArrayList<RowUi>(list.size)
    for (r in list) if (seen.putIfAbsent(r.id, clean.size) == null) clean.add(r)
    rows = clean
    index = seen
    listId = id
    selected = when {
      clean.isEmpty() -> 0
      same -> indexOf(before).takeIf { it >= 0 } ?: selected.coerceIn(0, clean.size - 1)
      else -> 0
    }
    if (!same) resetCursor()
  }

  fun select(i: Int): Boolean {
    if (i !in rows.indices || i == selected) return false
    selected = i
    return true
  }

  /** ↑ ↓. En la orilla da la vuelta, pero no si la tecla sigue apretada: se queda ahí. */
  fun move(step: Int, held: Boolean): Boolean {
    if (rows.size < 2) return false
    val to = selected + step
    return select(if (to in rows.indices) to else if (held) return false else if (to < 0) rows.size - 1 else 0)
  }

  /** Lleva la selección a donde se pidió. false = todavía no se puede (faltan las filas de esa lista). */
  fun applyAim(): Boolean {
    val a = aim ?: return false
    if (rows.isEmpty() || (a.listId.isNotEmpty() && a.listId != listId)) return false
    aim = null
    if (a.id.isEmpty()) selected = 0 else indexOf(a.id).let { if (it >= 0) selected = it }
    return true
  }

  // ---------- Recorrer la programación (→ ←) ----------

  fun windowStart(now: Long): Long = Math.floorDiv(now, HALF_HOUR) * HALF_HOUR + shift

  private val currentProgs: List<ProgrammeUi> get() = current?.let { progs[it.id] } ?: emptyList()

  private fun moveTo(t: Long, now: Long, span: Long) {
    cursor = t
    val start = windowStart(now)
    if (t > start + span - 20 * MINUTE || t < start) {
      shift = maxOf(0L, Math.floorDiv(t - 30 * MINUTE, HALF_HOUR) * HALF_HOUR - (start - shift))
    }
  }

  /** → sobre un canal. false = no tiene guía que recorrer. */
  fun right(now: Long, span: Long): Boolean {
    val ps = currentProgs
    if (ps.isEmpty()) return false
    val from = if (cursor == NO_CURSOR) now else cursor
    moveTo((ps.at(from)?.endMs ?: (from + 30 * MINUTE)) + 1000, now, span)
    return true
  }

  /** ← sobre un canal. false = ya estaba en el canal: toca salir a los grupos. */
  fun left(now: Long, span: Long): Boolean {
    if (cursor == NO_CURSOR) return false
    // Donde no hay programa (un hueco, o guía que aún no llega) se regresa de media en media hora.
    val start = currentProgs.at(cursor)?.startMs ?: (cursor - 30 * MINUTE)
    if (start <= now) resetCursor() else moveTo(maxOf(now, start - 1000), now, span)
    return true
  }

  fun resetCursor(): Boolean {
    val was = cursor != NO_CURSOR || shift != 0L
    cursor = NO_CURSOR
    shift = 0L
    return was
  }
}

// ---------- Lo que manda JavaScript: un solo texto por lista (mucho más barato que miles de objetos) ----------

private const val FIELD = '\u001f'
private const val RECORD = '\u001e'

/** Canales: id, nombre, número, logo, favorito. */
fun parseChannels(data: String): List<RowUi> = records(data) { f ->
  RowUi(f[0], RowType.CHANNEL, f.at(1), f.at(2), f.at(3).ifEmpty { null }, f.at(4) == "1")
}

/** Grupos y listas: id, tipo (s = lista, g = grupo), nombre, cuántos, marcas (o = abierta, i = con sangría). */
fun parseGroups(data: String): List<RowUi> = records(data) { f ->
  RowUi(f[0], if (f.at(1) == "s") RowType.SOURCE else RowType.GROUP, f.at(2), f.at(3), open = 'o' in f.at(4), indent = 'i' in f.at(4))
}

/** Programación: canal y luego inicio, fin y título de cada programa. */
fun parseProgrammes(data: String): Map<String, List<ProgrammeUi>> {
  val out = HashMap<String, List<ProgrammeUi>>()
  if (data.isEmpty()) return out
  for (rec in data.split(RECORD)) {
    val f = rec.split(FIELD)
    val list = ArrayList<ProgrammeUi>((f.size - 1) / 3)
    var i = 1
    while (i + 2 < f.size) {
      val s = f[i].toLongOrNull()
      val e = f[i + 1].toLongOrNull()
      if (s != null && e != null && e > s) list.add(ProgrammeUi(f[i + 2], s, e))
      i += 3
    }
    if (f[0].isNotEmpty() && list.isNotEmpty()) out[f[0]] = list.sortedBy { it.startMs }
  }
  return out
}

private fun List<String>.at(i: Int): String = getOrElse(i) { "" }
private inline fun records(data: String, make: (List<String>) -> RowUi): List<RowUi> =
  if (data.isEmpty()) emptyList() else data.split(RECORD).mapNotNull { r -> r.split(FIELD).takeIf { it[0].isNotEmpty() }?.let(make) }
