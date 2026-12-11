// Módulo nativo propio de T-Max TV (escrito para T-Max, GPL-3.0):
//  1) Página web local para agregar fuentes desde el celular (misma red Wi-Fi, con PIN).
//     Solo entrega el formulario a JavaScript; nunca muestra datos guardados.
//  2) Teclas del control leídas directamente de Android (como hacen las apps nativas de TV):
//     flechas, OK (con "mantener"), Menú, Info, CH+/CH−, números y multimedia.
//  3) Control desde el celular: la página /control manda teclas que se entregan a T-Max como si
//     vinieran del control físico: se entregan a la pantalla de T-Max (no a otras apps; con el mismo PIN).
package expo.modules.tmaxtv

import android.app.Activity
import android.graphics.Rect
import android.os.Build
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.View
import android.view.ViewGroup
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.content.Intent
import android.speech.RecognizerIntent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread
import java.io.BufferedInputStream
import java.io.BufferedReader
import android.os.Handler
import android.os.Looper
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.Reader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.GZIPInputStream
import org.tukaani.xz.XZInputStream

object TmaxKeys {
  @Volatile
  var module: TmaxTvModule? = null

  /**
   * Qué teclas se queda la app (no siguen a Android):
   * 0 = ninguna · 1 = solo OK (en la guía, para distinguir OK de "mantener OK") · 2 = flechas y OK (pantalla completa).
   */
  @Volatile
  var capture: Int = 0

  private val names: Map<Int, String> = mapOf(
    KeyEvent.KEYCODE_DPAD_UP to "up",
    KeyEvent.KEYCODE_DPAD_DOWN to "down",
    KeyEvent.KEYCODE_DPAD_LEFT to "left",
    KeyEvent.KEYCODE_DPAD_RIGHT to "right",
    KeyEvent.KEYCODE_DPAD_CENTER to "select",
    KeyEvent.KEYCODE_ENTER to "select",
    KeyEvent.KEYCODE_NUMPAD_ENTER to "select",
    KeyEvent.KEYCODE_MENU to "menu",
    KeyEvent.KEYCODE_INFO to "info",
    KeyEvent.KEYCODE_GUIDE to "guide",
    KeyEvent.KEYCODE_CHANNEL_UP to "chUp",
    KeyEvent.KEYCODE_CHANNEL_DOWN to "chDown",
    KeyEvent.KEYCODE_PAGE_UP to "chUp",
    KeyEvent.KEYCODE_PAGE_DOWN to "chDown",
    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to "playPause",
    KeyEvent.KEYCODE_MEDIA_PLAY to "play",
    KeyEvent.KEYCODE_MEDIA_PAUSE to "pause",
    KeyEvent.KEYCODE_LAST_CHANNEL to "last",
    // Atrás solo se avisa (para "mantener Atrás"); nunca se consume aquí: lo sigue manejando la app.
    KeyEvent.KEYCODE_BACK to "back",
  )

  private fun nameOf(code: Int): String? {
    if (code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) return (code - KeyEvent.KEYCODE_0).toString()
    if (code >= KeyEvent.KEYCODE_NUMPAD_0 && code <= KeyEvent.KEYCODE_NUMPAD_9) return (code - KeyEvent.KEYCODE_NUMPAD_0).toString()
    return names[code]
  }

  /**
   * Llamado desde MainActivity.dispatchKeyEvent ANTES que el resto de la app.
   * Avisa a JavaScript de cada tecla (bajar/soltar y cuántas repeticiones lleva, para "mantener OK").
   * Devuelve true si la tecla ya no debe seguir (números siempre; flechas y OK solo en pantalla completa).
   */
  fun onKey(event: KeyEvent): Boolean {
    val name = nameOf(event.keyCode) ?: return false
    val m = module ?: return false
    val action = when (event.action) {
      KeyEvent.ACTION_DOWN -> "down"
      KeyEvent.ACTION_UP -> "up"
      else -> return false
    }
    try {
      m.emitKey(name, action, event.repeatCount)
    } catch (e: Exception) {
      Log.w("TmaxTv", "No se pudo avisar la tecla", e)
      return false
    }
    if (name == "back") return false
    // 3 = OK y ← → (recorrer la programación dentro de la guía); ↑ ↓ siguen siendo de Android.
    return capture == 2 || ((capture == 1 || capture == 3) && name == "select") ||
      (capture == 3 && (name == "left" || name == "right")) || name[0].isDigit()
  }
}

class TmaxTvModule : Module() {
  private var voicePromise: Promise? = null
  private val VOICE_REQ = 7311
  @Volatile private var server: ServerSocket? = null
  @Volatile private var page: String = ""
  @Volatile private var pin: String = ""
  @Volatile private var remotePage: String = ""
  // Celulares vinculados como control: el PIN se pide UNA vez y luego basta esta clave (la guarda la app).
  @Volatile private var remoteTokens: Set<String> = emptySet()
  // Respaldo para el celular: la app lo prepara cuando el celular lo pide y aquí espera a que lo descargue.
  @Volatile private var backupJson: String? = null
  private var fails = 0
  private var lockUntil = 0L

  fun emitKey(key: String, action: String, repeat: Int) {
    sendEvent("onKey", mapOf("key" to key, "action" to action, "repeat" to repeat))
  }

  override fun definition() = ModuleDefinition {
    Name("TmaxTv")
    Events("onKey", "onPhoneForm", "onCont")

    OnCreate {
      TmaxKeys.module = this@TmaxTvModule
      // "Abrir al encender": mientras T-Max esté vivo, también al despertar la pantalla.
      appContext.reactContext?.applicationContext?.let { TmaxBoot.watchScreen(it) }
    }

    // ---- Pantalla de inicio de Android TV (1.12.0 o más nuevo; ver TmaxHome.kt) ----
    Function("watchNextUpsert") { json: String ->
      val ctx = appContext.reactContext ?: return@Function false
      TmaxWatchNext.upsert(ctx, json)
    }
    Function("watchNextRemove") { id: String ->
      val ctx = appContext.reactContext ?: return@Function false
      TmaxWatchNext.remove(ctx, id)
    }
    Function("watchNextClear") {
      val ctx = appContext.reactContext ?: return@Function false
      TmaxWatchNext.clear(ctx)
    }
    /** Título que se eligió en "Continuar viendo" del launcher al abrir T-Max (una sola vez). */
    Function("takeLaunchCont") {
      val act = appContext.currentActivity ?: return@Function null
      val k = act.intent?.getStringExtra(TmaxWatchNext.EXTRA_CONT)
      if (k != null) act.intent?.removeExtra(TmaxWatchNext.EXTRA_CONT)
      k
    }
    // Con T-Max ya abierto, elegir un título en el launcher llega aquí.
    OnNewIntent { intent ->
      val k = intent.getStringExtra(TmaxWatchNext.EXTRA_CONT)
      if (k != null) {
        intent.removeExtra(TmaxWatchNext.EXTRA_CONT)
        sendEvent("onCont", mapOf("key" to k))
      }
    }

    Function("setBootLaunch") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function false
      TmaxBoot.setEnabled(ctx, on)
      true
    }
    Function("bootLaunchAllowed") {
      val ctx = appContext.reactContext ?: return@Function false
      TmaxBoot.allowed(ctx)
    }
    Function("openOverlaySettings") {
      val ctx = appContext.reactContext ?: return@Function false
      TmaxBoot.openOverlaySettings(ctx)
    }

    // ---- Búsqueda por voz: la app de voz del sistema escucha y devuelve el texto (1.12.0 o más nuevo) ----
    AsyncFunction("voiceSearch") { prompt: String, promise: Promise ->
      val act = appContext.currentActivity
      if (act == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-MX")
        putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      }
      if (i.resolveActivity(act.packageManager) == null) {
        promise.reject("NO_VOICE", "Esta TV no tiene una app de voz disponible", null)
        return@AsyncFunction
      }
      voicePromise?.resolve(null)
      voicePromise = promise
      try {
        act.startActivityForResult(i, VOICE_REQ)
      } catch (e: Exception) {
        voicePromise = null
        promise.reject("NO_VOICE", e.message ?: "No se pudo abrir la voz", e)
      }
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    OnActivityResult { _, payload ->
      if (payload.requestCode != VOICE_REQ) return@OnActivityResult
      val p = voicePromise ?: return@OnActivityResult
      voicePromise = null
      val text = payload.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
      p.resolve(text)
    }
    OnDestroy {
      TmaxKeys.module = null
      stopServer()
    }

    Function("localIp") { localIp() }

    // ---- Guía XMLTV: descarga a un archivo y lectura por partes (descomprime .gz y .xz al leer) ----
    AsyncFunction("epgDownload") { url: String, headers: Map<String, String>, timeoutMs: Int ->
      epgDownload(url, headers, timeoutMs)
    }
    Function("epgOpen") { path: String -> epgOpen(path) }
    AsyncFunction("epgRead") { id: Int, max: Int -> epgRead(id, max) }
    Function("epgClose") { id: Int ->
      readers.remove(id)?.close()
      Unit
    }

    Function("startServer") { port: Int, pinCode: String, html: String ->
      pin = pinCode
      page = html
      if (server == null) startServer(port)
      server != null
    }

    Function("setPage") { html: String -> page = html }

    Function("setRemotePage") { html: String -> remotePage = html }

    Function("setRemoteTokens") { tokens: List<String> -> remoteTokens = tokens.toSet() }

    Function("setBackup") { json: String -> backupJson = json }

    Function("stopServer") { stopServer() }

    Function("setCapture") { mode: Int -> TmaxKeys.capture = mode }

    // ---- Cuadros automáticos (AFR): la pantalla cambia a la frecuencia del video (24/25/30/50/60 Hz) ----
    Function("displayModes") {
      val act = appContext.currentActivity ?: return@Function emptyList<String>()
      @Suppress("DEPRECATION")
      val d = act.windowManager.defaultDisplay
      d.supportedModes.map { "${it.physicalWidth}x${it.physicalHeight}@${"%.3f".format(it.refreshRate)}" }
    }

    Function("setFrameRate") { fps: Double ->
      val act = appContext.currentActivity ?: return@Function false
      act.runOnUiThread {
        try {
          @Suppress("DEPRECATION")
          val d = act.windowManager.defaultDisplay
          val cur = d.mode
          val lp = act.window.attributes
          var target = 0
          if (fps > 1) {
            // Misma resolución; frecuencia que sea múltiplo exacto de los cuadros del video (24→24/48/120…).
            var bestK = Int.MAX_VALUE
            for (m in d.supportedModes) {
              if (m.physicalWidth != cur.physicalWidth || m.physicalHeight != cur.physicalHeight) continue
              val ratio = m.refreshRate / fps
              val k = Math.round(ratio).toInt()
              if (k < 1 || Math.abs(ratio - k) > 0.01) continue
              if (k < bestK) {
                bestK = k
                target = m.modeId
              }
            }
          }
          if (lp.preferredDisplayModeId != target) {
            lp.preferredDisplayModeId = target
            act.window.attributes = lp
          }
        } catch (e: Exception) {
          Log.w("TmaxTv", "AFR: ${e.message}")
        }
      }
      true
    }

    // ---- Grabaciones ----
    /** Carpetas donde se puede grabar: la memoria de la TV y cada memoria USB conectada. */
    Function("recStorages") {
      val ctx = appContext.reactContext ?: return@Function emptyList<Map<String, Any>>()
      ctx.getExternalFilesDirs("grabaciones").filterNotNull().map { dir ->
        dir.mkdirs()
        mapOf(
          "path" to dir.absolutePath,
          "removable" to (try { android.os.Environment.isExternalStorageRemovable(dir) } catch (_: Exception) { false }),
          "free" to dir.usableSpace.toDouble(),
          "total" to dir.totalSpace.toDouble(),
        )
      }
    }

    /** Audio por software: se aplica a los reproductores que se creen después (ver parche de expo-video). */
    Function("setAudioSoftware") { on: Boolean -> System.setProperty("tmax.audio.sw", if (on) "1" else "0") }

    Function("recStart") { id: String, url: String, headers: Map<String, String>, path: String -> TmaxRecorder.start(id, url, headers, path) }

    Function("recStop") { id: String -> TmaxRecorder.stop(id) }

    Function("recInfo") { id: String -> TmaxRecorder.info(id) }

    Function("recForget") { id: String -> TmaxRecorder.forget(id) }

    Function("deleteFile") { path: String ->
      val ctx = appContext.reactContext ?: return@Function false
      // Solo archivos dentro de las carpetas de grabaciones de la app.
      val f = File(path).canonicalFile
      val ok = ctx.getExternalFilesDirs("grabaciones").filterNotNull().any { f.path.startsWith(it.canonicalPath + File.separator) }
      ok && f.delete()
    }

    // ---- Subtítulos con estilo propio (1.10.0 o más nuevo; ver TmaxSubs.kt) ----
    Function("setSubStyle") { json: String -> TmaxSubs.applyStyle(SubStyle.parse(json)) }

    /** Retraso de los subtítulos en ms (0 a 10 000; solo hacia adelante). 1.12.0 o más nuevo. */
    Function("setSubDelay") { ms: Double -> TmaxSubs.delayMs = ms.toLong().coerceIn(0L, 10000L) }

    /** Pone la capa de subtítulos de T-Max sobre los reproductores que haya en pantalla. */
    Function("subsAttach") {
      val act = appContext.currentActivity ?: return@Function false
      act.runOnUiThread { TmaxSubs.attach(act.window?.decorView) }
      true
    }

    /** Fuentes que agregó la persona (nombres de archivo). */
    Function("subFonts") {
      val ctx = appContext.reactContext ?: return@Function emptyList<String>()
      val names: List<String> = TmaxSubs.fontsDir(ctx).listFiles()?.filter { it.isFile }?.map { it.name }?.sorted() ?: emptyList<String>()
      names
    }

    Function("deleteSubFont") { name: String ->
      val ctx = appContext.reactContext ?: return@Function false
      val f = File(TmaxSubs.fontsDir(ctx), File(name).name)
      Handler(Looper.getMainLooper()).post { TmaxSubs.forgetFont(f.name) }
      f.isFile && f.delete()
    }

    /** Vista previa de Ajustes → Subtítulos (dibuja con el mismo pintor que el reproductor). */
    View(TmaxSubPreview::class) {
      Prop("styleJson") { view: TmaxSubPreview, json: String -> view.style = SubStyle.parse(json) }
      Prop("text") { view: TmaxSubPreview, text: String -> view.text = text }
    }
  }

  /** Guarda una fuente que llegó desde el celular (en base64). Devuelve el nombre o null si no es una fuente. */
  private fun saveFont(rawName: String, b64: String): String? {
    val ctx = appContext.reactContext ?: return null
    val base = File(rawName).name.replace(Regex("[^A-Za-z0-9 ._-]"), "_").take(60)
    val ext = base.substringAfterLast('.', "").lowercase()
    if (ext != "ttf" && ext != "otf") return null
    val bytes = try {
      android.util.Base64.decode(b64.substringAfter("base64,"), android.util.Base64.DEFAULT)
    } catch (_: Exception) {
      return null
    }
    // Solo fuentes de verdad: TrueType (00 01 00 00 / "true") u OpenType ("OTTO").
    if (bytes.size < 12) return null
    val magic = String(bytes, 0, 4, Charsets.ISO_8859_1)
    val tt = bytes[0].toInt() == 0 && bytes[1].toInt() == 1 && bytes[2].toInt() == 0 && bytes[3].toInt() == 0
    if (!tt && magic != "OTTO" && magic != "true") return null
    val f = File(TmaxSubs.fontsDir(ctx), base)
    f.writeBytes(bytes)
    Handler(Looper.getMainLooper()).post { TmaxSubs.forgetFont(f.name) }
    return f.name
  }

  private val readers = ConcurrentHashMap<Int, Reader>()
  private val nextReader = AtomicInteger(1)

  /** Baja la guía tal cual (comprimida o no) a la caché de la app. Sigue redirecciones (también http→https). */
  private fun epgDownload(url: String, headers: Map<String, String>, timeoutMs: Int): String {
    val ctx = appContext.reactContext ?: throw IllegalStateException("La app no está lista")
    val out = File(ctx.cacheDir, "epg-download.bin")
    var current = url
    for (hop in 0 until 6) {
      val conn = URL(current).openConnection() as HttpURLConnection
      conn.instanceFollowRedirects = false
      conn.connectTimeout = 20000
      conn.readTimeout = timeoutMs
      for ((k, v) in headers) conn.setRequestProperty(k, v)
      conn.setRequestProperty("Accept-Encoding", "gzip")
      val code = conn.responseCode
      if (code in 300..399) {
        val loc = conn.getHeaderField("Location") ?: throw IllegalStateException("Redirección sin destino")
        current = URL(URL(current), loc).toString()
        conn.disconnect()
        continue
      }
      if (code !in 200..299) {
        conn.disconnect()
        throw IllegalStateException("HTTP $code")
      }
      conn.inputStream.use { input -> FileOutputStream(out).use { o -> input.copyTo(o, 64 * 1024) } }
      conn.disconnect()
      return out.absolutePath
    }
    throw IllegalStateException("Demasiadas redirecciones")
  }

  /** Abre la guía descargada; detecta gzip/xz por sus primeros bytes. Devuelve un número para leerla. */
  private fun epgOpen(path: String): Int {
    val raw = BufferedInputStream(FileInputStream(File(path)), 64 * 1024)
    raw.mark(8)
    val m = ByteArray(6)
    val n = raw.read(m)
    raw.reset()
    val gz = n >= 2 && m[0] == 0x1F.toByte() && m[1] == 0x8B.toByte()
    val xz = n >= 6 && m[0] == 0xFD.toByte() && m[1] == 0x37.toByte() && m[2] == 0x7A.toByte() &&
      m[3] == 0x58.toByte() && m[4] == 0x5A.toByte() && m[5] == 0x00.toByte()
    val stream: InputStream = when {
      gz -> GZIPInputStream(raw, 64 * 1024)
      xz -> XZInputStream(raw)
      else -> raw
    }
    val id = nextReader.getAndIncrement()
    readers[id] = BufferedReader(InputStreamReader(stream, Charsets.UTF_8), 64 * 1024)
    return id
  }

  /** Siguiente parte de la guía (hasta `max` caracteres); null al terminar. */
  private fun epgRead(id: Int, max: Int): String? {
    val r = readers[id] ?: return null
    val buf = CharArray(max)
    val n = r.read(buf, 0, max)
    return if (n <= 0) null else String(buf, 0, n)
  }

  private fun localIp(): String {
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) {
        if (!ni.isUp || ni.isLoopback) continue
        for (addr in ni.inetAddresses) {
          if (addr is Inet4Address && !addr.isLoopbackAddress) return addr.hostAddress ?: ""
        }
      }
    } catch (e: Exception) {
      Log.w("TmaxTv", "localIp: ${e.message}")
    }
    return ""
  }

  private fun startServer(port: Int) {
    try {
      val s = ServerSocket(port)
      server = s
      thread(name = "tmax-web", isDaemon = true) {
        while (!s.isClosed) {
          try {
            // Cada conexión en su propio hilo: la pausa en vivo (/ts) mantiene abierta la suya mucho rato.
            val c = s.accept()
            thread(name = "tmax-web-c", isDaemon = true) {
              try {
                c.use { handle(it) }
              } catch (e: Exception) {
                Log.w("TmaxTv", "web: ${e.message}")
              }
            }
          } catch (e: Exception) {
            if (!s.isClosed) Log.w("TmaxTv", "web: ${e.message}")
          }
        }
      }
    } catch (e: Exception) {
      Log.w("TmaxTv", "No se pudo abrir el puerto $port: ${e.message}")
      server = null
    }
  }

  private fun stopServer() {
    try { server?.close() } catch (_: Exception) {}
    server = null
  }

  private fun readLine(input: InputStream): String {
    val out = ByteArrayOutputStream()
    while (true) {
      val b = input.read()
      if (b < 0 || b == '\n'.code) break
      if (b != '\r'.code) out.write(b)
      if (out.size() > 8192) break
    }
    return out.toString("UTF-8")
  }

  private fun handle(sock: Socket) {
    sock.soTimeout = 6000
    val input = sock.getInputStream()
    val first = readLine(input)
    val parts = first.split(" ")
    if (parts.size < 2) return
    val method = parts[0].uppercase()
    val path = parts[1].substringBefore("?")
    val query = parseForm(parts[1].substringAfter("?", ""))
    var length = 0
    while (true) {
      val h = readLine(input)
      if (h.isEmpty()) break
      if (h.lowercase().startsWith("content-length:")) length = h.substringAfter(":").trim().toIntOrNull() ?: 0
    }
    if (method == "GET" && path == "/ts") {
      // Pausa en vivo: lo que se va grabando se entrega al reproductor como un canal en vivo, desde `from`.
      // Solo para la propia TV (127.0.0.1).
      if (!sock.inetAddress.isLoopbackAddress) {
        respond(sock, 404, "No encontrado")
      } else {
        val id = query["id"] ?: ""
        val from = query["from"]?.toLongOrNull() ?: 0L
        val out = sock.getOutputStream()
        out.write("HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".toByteArray())
        sock.soTimeout = 0
        TmaxRecorder.stream(id, from, out)
      }
    } else if (method == "POST" && path == "/backup") {
      // Respaldo (solo celulares vinculados): la app lo arma y el celular lo recoge en /backup.json.
      val form = parseForm(readBody(input, length))
      if ((form["t"] ?: "") !in remoteTokens) {
        respond(sock, 200, "pair", "text/plain")
      } else {
        backupJson = null
        sendEvent("onPhoneForm", mapOf("action" to "backup"))
        respond(sock, 200, "ok", "text/plain")
      }
    } else if (method == "GET" && path == "/backup.json") {
      if ((query["t"] ?: "") !in remoteTokens) {
        respond(sock, 200, "pair", "text/plain")
      } else {
        val j = backupJson
        if (j == null) respond(sock, 200, "wait", "text/plain")
        else {
          backupJson = null
          respond(sock, 200, j, "application/json")
        }
      }
    } else if (method == "POST" && path == "/restore") {
      // El archivo de respaldo llega tal cual en el cuerpo (hasta 20 MB); la clave va en la dirección.
      if ((query["t"] ?: "") !in remoteTokens) {
        respond(sock, 200, "pair", "text/plain")
      } else {
        sock.soTimeout = 30000
        val body = readBody(input, length, 20_000_000)
        sendEvent("onPhoneForm", mapOf("action" to "restore", "data" to body))
        respond(sock, 200, "ok", "text/plain")
      }
    } else if (method == "POST" && path == "/font") {
      // Fuente para los subtítulos, elegida en el celular (llega en base64, hasta ~15 MB de fuente).
      if ((query["t"] ?: "") !in remoteTokens) {
        respond(sock, 200, "pair", "text/plain")
      } else {
        sock.soTimeout = 30000
        val name = saveFont(query["name"] ?: "", readBody(input, length, 20_000_000))
        if (name != null) sendEvent("onPhoneForm", mapOf("action" to "font", "name" to name))
        respond(sock, 200, if (name != null) "ok" else "bad", "text/plain")
      }
    } else if (method == "POST" && path == "/add") {
      respond(sock, 200, render(accept(parseForm(readBody(input, length)))))
    } else if (method == "POST" && path == "/key") {
      respond(sock, 200, remoteKey(parseForm(readBody(input, length))), "text/plain")
    } else if (method == "POST" && path == "/pair") {
      val form = parseForm(readBody(input, length))
      if (checkPin(form) != null) {
        respond(sock, 200, if (System.currentTimeMillis() < lockUntil) "lock" else "pin", "text/plain")
      } else {
        val bytes = ByteArray(16)
        java.security.SecureRandom().nextBytes(bytes)
        val token = bytes.joinToString("") { "%02x".format(it) }
        remoteTokens = remoteTokens + token
        sendEvent("onPhoneForm", mapOf("action" to "pair", "token" to token))
        respond(sock, 200, "ok:$token", "text/plain")
      }
    } else if (method == "POST" && path == "/text") {
      val form = parseForm(readBody(input, length))
      val ok = (form["t"] ?: "") in remoteTokens
      if (ok) sendEvent("onPhoneForm", mapOf("action" to "text", "text" to (form["text"] ?: "")))
      respond(sock, 200, if (ok) "ok" else "pair", "text/plain")
    } else if (method == "GET" && path == "/control") {
      respond(sock, 200, remotePage.ifEmpty { render("") })
    } else if (method == "GET" && path == "/") {
      respond(sock, 200, render(""))
    } else {
      respond(sock, 404, render(""))
    }
  }

  private fun readBody(input: InputStream, length: Int, max: Int = 32768): String {
    val body = ByteArray(length.coerceIn(0, max))
    var read = 0
    while (read < body.size) {
      val n = input.read(body, read, body.size - read)
      if (n < 0) break
      read += n
    }
    return String(body, 0, read, Charsets.UTF_8)
  }

  /** null = PIN correcto; si no, un texto con el problema (5 fallos = bloqueo de un minuto). */
  private fun checkPin(form: Map<String, String>): String? {
    val now = System.currentTimeMillis()
    if (now < lockUntil) return "<p class=err>Demasiados intentos con PIN incorrecto. Espera un minuto.</p>"
    if ((form["pin"] ?: "") != pin) {
      fails++
      if (fails >= 5) {
        fails = 0
        lockUntil = now + 60_000
      }
      return "<p class=err>El PIN no coincide con el que se ve en la TV.</p>"
    }
    fails = 0
    return null
  }

  private val remoteKeys = mapOf(
    "up" to KeyEvent.KEYCODE_DPAD_UP,
    "down" to KeyEvent.KEYCODE_DPAD_DOWN,
    "left" to KeyEvent.KEYCODE_DPAD_LEFT,
    "right" to KeyEvent.KEYCODE_DPAD_RIGHT,
    "ok" to KeyEvent.KEYCODE_DPAD_CENTER,
    "back" to KeyEvent.KEYCODE_BACK,
    "menu" to KeyEvent.KEYCODE_MENU,
    "info" to KeyEvent.KEYCODE_INFO,
    "chUp" to KeyEvent.KEYCODE_CHANNEL_UP,
    "chDown" to KeyEvent.KEYCODE_CHANNEL_DOWN,
    "playPause" to KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
  )

  /** Una tecla desde el celular: se entrega a la pantalla de T-Max igual que una del control. */
  private fun remoteKey(form: Map<String, String>): String {
    // Con la clave del celular vinculado (no cuenta como intento de PIN: un celular viejo no bloquea nada).
    if ((form["t"] ?: "") !in remoteTokens) return "pair"
    val k = form["k"] ?: ""
    val code = remoteKeys[k] ?: (if (k.length == 1 && k[0].isDigit()) KeyEvent.KEYCODE_0 + (k[0] - '0') else null) ?: return "tecla"
    val hold = form["hold"] == "1"
    // Antes se inyectaba con Instrumentation, pero en esta TV no movía nada. Ahora la tecla se entrega
    // directo a la pantalla de T-Max (como hace Android con las del control): primero a la app, y si
    // nadie usa una flecha, se mueve la selección igual que Android (con la API pública de vistas).
    val act = appContext.currentActivity ?: return "app"
    val t = SystemClock.uptimeMillis()
    val src = InputDevice.SOURCE_DPAD
    val down = KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, src)
    val used = onUi(act) { act.dispatchKeyEvent(down) } ?: return "app"
    if (hold) {
      // "Mantener" = la misma tecla repetida, como cuando se deja presionado el botón del control.
      Thread.sleep(500)
      val rep = KeyEvent(t, SystemClock.uptimeMillis(), KeyEvent.ACTION_DOWN, code, 1, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, KeyEvent.FLAG_LONG_PRESS, src)
      onUi(act) { act.dispatchKeyEvent(rep) }
    }
    val up = KeyEvent(t, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, code, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, src)
    onUi(act) {
      act.dispatchKeyEvent(up)
      val dir = when (code) {
        KeyEvent.KEYCODE_DPAD_UP -> View.FOCUS_UP
        KeyEvent.KEYCODE_DPAD_DOWN -> View.FOCUS_DOWN
        KeyEvent.KEYCODE_DPAD_LEFT -> View.FOCUS_LEFT
        KeyEvent.KEYCODE_DPAD_RIGHT -> View.FOCUS_RIGHT
        else -> 0
      }
      if (dir != 0 && !used) moveFocus(act, dir)
    }
    return "ok"
  }

  /** Corre algo en el hilo de la pantalla y espera el resultado (máximo 2 s). */
  private fun <R> onUi(act: Activity, f: () -> R): R? {
    val done = CountDownLatch(1)
    var out: R? = null
    act.runOnUiThread {
      try {
        out = f()
      } catch (e: Exception) {
        Log.w("TmaxTv", "tecla desde el celular: ${e.message}")
      } finally {
        done.countDown()
      }
    }
    done.await(2, TimeUnit.SECONDS)
    return out
  }

  /** Lo mismo que hace Android con una flecha que nadie usó: buscar la vista vecina y darle la selección. */
  private fun moveFocus(act: Activity, dir: Int) {
    val root = act.window?.decorView ?: return
    val cur = root.findFocus()
    if (cur == null) {
      if (Build.VERSION.SDK_INT >= 26) root.restoreDefaultFocus()
      return
    }
    val next = cur.focusSearch(dir) ?: return
    if (next === cur) return
    val r = Rect()
    cur.getFocusedRect(r)
    if (root is ViewGroup) {
      try {
        root.offsetDescendantRectToMyCoords(cur, r)
        root.offsetRectIntoDescendantCoords(next, r)
      } catch (_: Exception) {
        next.requestFocus(dir)
        return
      }
    }
    next.requestFocus(dir, r)
  }

  private fun accept(form: Map<String, String>): String {
    checkPin(form)?.let { return it }
    sendEvent("onPhoneForm", form)
    return "<p class=ok>Recibido. Revisa la TV: ahí verás si la fuente se agregó bien.</p>"
  }

  private fun render(msg: String): String = page.replace("{{MSG}}", msg)

  private fun parseForm(body: String): Map<String, String> {
    val out = HashMap<String, String>()
    for (pair in body.split("&")) {
      val i = pair.indexOf('=')
      if (i <= 0) continue
      try {
        out[URLDecoder.decode(pair.substring(0, i), "UTF-8")] = URLDecoder.decode(pair.substring(i + 1), "UTF-8").trim()
      } catch (_: Exception) {}
    }
    return out
  }

  private fun respond(sock: Socket, code: Int, html: String, type: String = "text/html") {
    val bytes = html.toByteArray(Charsets.UTF_8)
    val status = if (code == 200) "200 OK" else "404 Not Found"
    val head = "HTTP/1.1 $status\r\nContent-Type: $type; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    val out = sock.getOutputStream()
    out.write(head.toByteArray(Charsets.US_ASCII))
    out.write(bytes)
    out.flush()
  }
}
