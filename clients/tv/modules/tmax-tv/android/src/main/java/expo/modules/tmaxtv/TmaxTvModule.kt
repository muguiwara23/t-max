// Módulo nativo propio de T-Max TV (escrito para T-Max, GPL-3.0):
//  1) Página web local para agregar fuentes desde el celular (misma red Wi-Fi, con PIN).
//     Solo entrega el formulario a JavaScript; nunca muestra datos guardados.
//  2) Teclas numéricas del control (React Native TV no las envía): para ir a un canal por número.
package expo.modules.tmaxtv

import android.util.Log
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

object TmaxKeys {
  @Volatile
  var module: TmaxTvModule? = null

  /** Llamado desde MainActivity.onKeyDown. Devuelve true si la tecla se usó. */
  fun digit(d: Int): Boolean {
    val m = module ?: return false
    m.emitDigit(d)
    return true
  }
}

class TmaxTvModule : Module() {
  @Volatile private var server: ServerSocket? = null
  @Volatile private var page: String = ""
  @Volatile private var pin: String = ""
  private var fails = 0
  private var lockUntil = 0L

  fun emitDigit(d: Int) {
    sendEvent("onDigit", mapOf("digit" to d))
  }

  override fun definition() = ModuleDefinition {
    Name("TmaxTv")
    Events("onDigit", "onPhoneForm")

    OnCreate { TmaxKeys.module = this@TmaxTvModule }
    OnDestroy {
      TmaxKeys.module = null
      stopServer()
    }

    Function("localIp") { localIp() }

    Function("startServer") { port: Int, pinCode: String, html: String ->
      pin = pinCode
      page = html
      if (server == null) startServer(port)
      server != null
    }

    Function("setPage") { html: String -> page = html }

    Function("stopServer") { stopServer() }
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
            s.accept().use { handle(it) }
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
    var length = 0
    while (true) {
      val h = readLine(input)
      if (h.isEmpty()) break
      if (h.lowercase().startsWith("content-length:")) length = h.substringAfter(":").trim().toIntOrNull() ?: 0
    }
    if (method == "POST" && path == "/add") {
      val body = ByteArray(length.coerceIn(0, 32768))
      var read = 0
      while (read < body.size) {
        val n = input.read(body, read, body.size - read)
        if (n < 0) break
        read += n
      }
      val form = parseForm(String(body, 0, read, Charsets.UTF_8))
      respond(sock, 200, render(accept(form)))
    } else if (method == "GET" && path == "/") {
      respond(sock, 200, render(""))
    } else {
      respond(sock, 404, render(""))
    }
  }

  private fun accept(form: Map<String, String>): String {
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

  private fun respond(sock: Socket, code: Int, html: String) {
    val bytes = html.toByteArray(Charsets.UTF_8)
    val status = if (code == 200) "200 OK" else "404 Not Found"
    val head = "HTTP/1.1 $status\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    val out = sock.getOutputStream()
    out.write(head.toByteArray(Charsets.US_ASCII))
    out.write(bytes)
    out.flush()
  }
}
