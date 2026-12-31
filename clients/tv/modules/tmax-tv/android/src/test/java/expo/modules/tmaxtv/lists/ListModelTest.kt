package expo.modules.tmaxtv.lists

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ListModelTest {
  private val min = 60_000L
  private val t0 = 1_800_000_000_000L / HALF_HOUR * HALF_HOUR
  private val span = 90 * min
  private fun ch(vararg ids: String) = ids.map { RowUi(it, RowType.CHANNEL, "Canal") }
  private fun p(a: Int, b: Int) = ProgrammeUi("$a", t0 + a * min, t0 + b * min)

  @Test fun recorte() {
    assertEquals(0f to 50f, visibleSpan(-100, 50, 0, 100, 100f))
    assertEquals(50f to 50f, visibleSpan(50, 500, 0, 100, 100f))
    assertEquals(0f to 100f, visibleSpan(-1, 101, 0, 100, 100f))
    assertNull(visibleSpan(100, 200, 0, 100, 100f))
    assertNull(visibleSpan(-50, 0, 0, 100, 100f))
    assertNull(visibleSpan(0, 10, 100, 100, 100f))
    assertNull(visibleSpan(0, 10, 0, 100, 0f))
  }

  @Test fun orillas() {
    val m = ListModel()
    assertFalse(m.move(1, false))
    m.setRows("a", ch("1"))
    assertFalse(m.move(1, false))
    m.setRows("a", ch("1", "2", "3"))
    assertFalse(m.move(-1, held = true)); assertEquals("1", m.current?.id)
    assertTrue(m.move(-1, held = false)); assertEquals("3", m.current?.id)
    assertFalse(m.move(1, held = true))
    assertTrue(m.move(1, held = false)); assertEquals("1", m.current?.id)
  }

  @Test fun conservaLaSeleccion() {
    val m = ListModel()
    m.setRows("a", ch("1", "2", "3", "4"))
    m.select(2)
    m.setRows("a", ch("0", "1", "2", "3", "4")); assertEquals("3", m.current?.id) // cambió el orden
    m.setRows("a", ch("0", "1", "2", "4")); assertEquals("4", m.current?.id) // se ocultó: la más cercana
    m.setRows("a", ch("0")); assertEquals("0", m.current?.id)
    m.setRows("a", emptyList()); assertNull(m.current)
    m.setRows("a", ch("8", "9")); assertEquals("8", m.current?.id)
    m.select(1)
    m.setRows("b", ch("8", "9")); assertEquals("8", m.current?.id) // otro grupo: desde arriba
  }

  @Test fun clavesRepetidas() {
    val m = ListModel()
    m.setRows("a", ch("1", "2", "1", "3"))
    assertEquals(listOf("1", "2", "3"), m.rows.map { it.id })
    assertEquals(2, m.indexOf("3"))
  }

  @Test fun pedidosDeFoco() {
    val m = ListModel()
    m.setRows("viejo", ch("1", "2"))
    m.aim = Aim("nuevo", "7")
    assertFalse(m.applyAim()); assertEquals("1", m.current?.id) // espera a su lista
    m.setRows("nuevo", ch("6", "7", "8"))
    assertTrue(m.applyAim()); assertEquals("7", m.current?.id)
    assertFalse(m.applyAim()) // una sola vez
    m.aim = Aim("", "ya no está"); assertTrue(m.applyAim()); assertEquals("7", m.current?.id)
    m.aim = Aim("", ""); assertTrue(m.applyAim()); assertEquals("6", m.current?.id)
  }

  @Test fun recorrerLaGuia() {
    val m = ListModel()
    val now = t0 + 10 * min
    m.setRows("a", ch("1", "2"))
    assertFalse(m.right(now, span)) // sin guía
    assertFalse(m.left(now, span)) // sale a los grupos
    m.progs = mapOf("1" to listOf(p(0, 30), p(30, 60), p(60, 120)), "2" to listOf(p(0, 45), p(45, 90)))
    assertTrue(m.right(now, span)); assertEquals("30", m.progs["1"]!!.at(m.cursor)?.title); assertEquals(0L, m.shift)
    m.move(1, false); assertEquals("0", m.progs["2"]!!.at(m.cursor)?.title) // misma hora en la otra fila
    m.move(-1, false)
    m.right(now, span); assertEquals("60", m.progs["1"]!!.at(m.cursor)?.title)
    m.right(now, span); assertEquals(90 * min, m.shift) // se adelanta la guía
    m.left(now, span); assertTrue(m.cursor >= now)
    m.setRows("a", ch("1", "2")); assertTrue(m.cursor != NO_CURSOR) // llegó guía nueva: no se pierde
    repeat(5) { m.left(now, span) }
    assertEquals(NO_CURSOR, m.cursor); assertEquals(0L, m.shift)
    m.right(now, span); m.setRows("b", ch("1")); assertEquals(NO_CURSOR, m.cursor)
  }

  @Test fun desplazar() {
    val tops = IntArray(101) { it * 10 }
    assertEquals(0, scrollFor(0, 50, tops, 0, 10))
    assertEquals(0, scrollFor(0, 50, tops, 3, 10))
    assertEquals(10, scrollFor(0, 50, tops, 4, 10))
    assertEquals(950, scrollFor(0, 50, tops, 99, 10))
    assertEquals(40, scrollFor(60, 50, tops, 5, 10))
    assertEquals(484, scrollFor(0, 50, tops, 50, 10, center = true))
    assertEquals(0, scrollFor(0, 5000, tops, 99, 10))
    assertEquals(7, scrollFor(7, 0, tops, 9, 10))
  }

  @Test fun leerDatos() {
    val c = parseChannels("s:1\u001fUno\u001f7\u001fhttp://l.test/a.png\u001f1\u001es:2\u001fUno\u001f8\u001f\u001f")
    assertEquals(2, c.size); assertTrue(c[0].favorite); assertNull(c[1].logo); assertEquals("s:2", c[1].id)
    val g = parseGroups("s:x\u001fs\u001fMi lista\u001f\u001fo\u001eg:1\u001fg\u001fCine\u001f12\u001fi")
    assertEquals(RowType.SOURCE, g[0].type); assertTrue(g[0].open); assertTrue(g[1].indent); assertEquals("12", g[1].number)
    val e = parseProgrammes("a\u001f20\u001f30\u001fB\u001f10\u001f20\u001fA\u001f5\u001f5\u001fmalo\u001eb")
    assertEquals(listOf("A", "B"), e["a"]!!.map { it.title }); assertNull(e["b"])
    assertTrue(parseChannels("").isEmpty()); assertTrue(parseProgrammes("").isEmpty())
  }
}
