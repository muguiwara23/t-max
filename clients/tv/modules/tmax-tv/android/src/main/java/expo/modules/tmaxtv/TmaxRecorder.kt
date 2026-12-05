// Grabador de T-Max TV: copia el flujo del canal tal como llega (sin recodificar) a un archivo .ts.
//  - Flujo continuo (MPEG-TS por HTTP): se copian los bytes; si el servidor corta, se reconecta.
//  - HLS (.m3u8): se lee la lista cada pocos segundos y se van pegando los segmentos nuevos.
//    Las listas cifradas (EXT-X-KEY) no se graban.
// Cada grabación corre en su propio hilo mientras la app está abierta. El archivo se abre en modo
// "agregar", así que si la app se cerró y vuelve a abrir dentro del horario, sigue en el mismo archivo.
package expo.modules.tmaxtv

import android.util.Log
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

object TmaxRecorder {
  class Job(val id: String, val file: File) {
    @Volatile var stop = false
    @Volatile var state = "recording" // recording | done | failed
    @Volatile var error: String? = null
    @Volatile var reconnects = 0
  }

  private val jobs = ConcurrentHashMap<String, Job>()

  fun start(id: String, url: String, headers: Map<String, String>, path: String): Boolean {
    jobs[id]?.let { if (it.state == "recording") return true }
    val file = File(path)
    file.parentFile?.mkdirs()
    val job = Job(id, file)
    jobs[id] = job
    thread(name = "tmax-rec-$id", isDaemon = true) {
      try {
        FileOutputStream(file, true).use { out -> run(job, url, headers, out) }
        if (job.state == "recording") job.state = "done"
      } catch (e: Exception) {
        Log.w("TmaxRec", "grabación $id", e)
        job.state = "failed"
        job.error = e.message ?: e.javaClass.simpleName
      }
    }
    return true
  }

  fun stop(id: String) {
    jobs[id]?.stop = true
  }

  fun info(id: String): Map<String, Any?> {
    val j = jobs[id] ?: return mapOf("state" to "none")
    return mapOf("state" to j.state, "bytes" to j.file.length().toDouble(), "error" to j.error, "reconnects" to j.reconnects)
  }

  fun forget(id: String) {
    jobs[id]?.let { if (it.state != "recording") jobs.remove(id) }
  }

  /**
   * Entrega el archivo que se está grabando desde el byte `from` (alineado a paquetes TS de 188 bytes) y
   * sigue esperando lo nuevo mientras la grabación siga. Lo usa la pausa en vivo.
   */
  fun stream(id: String, from: Long, out: java.io.OutputStream) {
    val j = jobs[id] ?: return
    java.io.RandomAccessFile(j.file, "r").use { raf ->
      val start = (from - from % 188).coerceIn(0, raf.length())
      raf.seek(start)
      val buf = ByteArray(64 * 1024)
      var idle = 0
      while (true) {
        val n = raf.read(buf)
        if (n > 0) {
          out.write(buf, 0, n)
          idle = 0
          continue
        }
        out.flush()
        if (j.state != "recording") return
        Thread.sleep(200)
        if (++idle > 150) return // 30 s sin datos nuevos
      }
    }
  }

  private fun open(url: String, headers: Map<String, String>): HttpURLConnection {
    var current = url
    for (hop in 0 until 6) {
      val c = URL(current).openConnection() as HttpURLConnection
      c.instanceFollowRedirects = false
      c.connectTimeout = 10_000
      c.readTimeout = 20_000
      for ((k, v) in headers) c.setRequestProperty(k, v)
      val code = c.responseCode
      if (code in 300..399) {
        val loc = c.getHeaderField("Location") ?: throw IllegalStateException("Redirección sin destino")
        current = URL(URL(current), loc).toString()
        c.disconnect()
        continue
      }
      if (code !in 200..299) {
        c.disconnect()
        throw IllegalStateException("El servidor respondió $code")
      }
      return c
    }
    throw IllegalStateException("Demasiadas redirecciones")
  }

  private fun run(job: Job, url: String, headers: Map<String, String>, out: FileOutputStream) {
    var failures = 0
    while (!job.stop) {
      try {
        val c = open(url, headers)
        val input = c.inputStream.buffered(64 * 1024)
        input.mark(16)
        val head = ByteArray(7)
        val n = input.read(head)
        input.reset()
        val isHls = (n >= 7 && String(head, 0, 7, Charsets.US_ASCII) == "#EXTM3U") ||
          (c.contentType ?: "").contains("mpegurl", ignoreCase = true)
        if (isHls) {
          val text = input.readBytes().toString(Charsets.UTF_8)
          c.disconnect()
          hls(job, c.url.toString(), text, headers, out)
          return
        }
        copy(job, input, out)
        c.disconnect()
        failures = 0
      } catch (e: Exception) {
        if (job.stop) return
        failures++
        // Antes de tener nada grabado, 3 fallos seguidos = error. Ya grabando, se insiste más.
        if ((job.file.length() == 0L && failures >= 3) || failures >= 30) throw e
      }
      if (job.stop) return
      job.reconnects++
      Thread.sleep(2000)
    }
  }

  private fun copy(job: Job, input: InputStream, out: FileOutputStream) {
    val buf = ByteArray(64 * 1024)
    while (!job.stop) {
      val n = input.read(buf)
      if (n < 0) return
      out.write(buf, 0, n)
    }
  }

  private fun hls(job: Job, firstUrl: String, firstText: String, headers: Map<String, String>, out: FileOutputStream) {
    var playlistUrl = firstUrl
    var text = firstText
    // Lista "maestra": se elige la variante de mayor calidad.
    if (text.contains("#EXT-X-STREAM-INF")) {
      var best = -1L
      var bestUrl: String? = null
      val lines = text.lines()
      for (i in lines.indices) {
        val l = lines[i].trim()
        if (!l.startsWith("#EXT-X-STREAM-INF")) continue
        val bw = Regex("BANDWIDTH=(\\d+)").find(l)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val next = lines.drop(i + 1).firstOrNull { it.isNotBlank() && !it.startsWith("#") }?.trim() ?: continue
        if (bw > best) {
          best = bw
          bestUrl = URL(URL(playlistUrl), next).toString()
        }
      }
      playlistUrl = bestUrl ?: throw IllegalStateException("Lista HLS sin variantes")
      text = fetchText(playlistUrl, headers)
    }
    val seen = LinkedHashSet<String>()
    var wroteInit = false
    var failures = 0
    while (!job.stop) {
      val key = Regex("#EXT-X-KEY:.*METHOD=([A-Z0-9-]+)").find(text)?.groupValues?.get(1)
      if (key != null && key != "NONE") throw IllegalStateException("Este canal está cifrado (HLS $key); no se puede grabar")
      if (!wroteInit) {
        Regex("#EXT-X-MAP:.*URI=\"([^\"]+)\"").find(text)?.groupValues?.get(1)?.let { init ->
          fetchTo(URL(URL(playlistUrl), init).toString(), headers, out, job)
        }
        wroteInit = true
      }
      val target = Regex("#EXT-X-TARGETDURATION:(\\d+)").find(text)?.groupValues?.get(1)?.toIntOrNull() ?: 6
      for (line in text.lines()) {
        if (job.stop) return
        val l = line.trim()
        if (l.isEmpty() || l.startsWith("#")) continue
        val seg = URL(URL(playlistUrl), l).toString()
        if (!seen.add(seg)) continue
        try {
          fetchTo(seg, headers, out, job)
        } catch (e: Exception) {
          Log.w("TmaxRec", "segmento perdido: ${e.message}")
        }
      }
      while (seen.size > 500) seen.remove(seen.first())
      if (text.contains("#EXT-X-ENDLIST")) return
      Thread.sleep((target * 1000L / 2).coerceIn(1000L, 6000L))
      try {
        text = fetchText(playlistUrl, headers)
        failures = 0
      } catch (e: Exception) {
        failures++
        job.reconnects++
        if (failures >= 20) throw e
        Thread.sleep(2000)
      }
    }
  }

  private fun fetchText(url: String, headers: Map<String, String>): String {
    val c = open(url, headers)
    try {
      return c.inputStream.readBytes().toString(Charsets.UTF_8)
    } finally {
      c.disconnect()
    }
  }

  private fun fetchTo(url: String, headers: Map<String, String>, out: FileOutputStream, job: Job) {
    val c = open(url, headers)
    try {
      copy(job, c.inputStream, out)
    } finally {
      c.disconnect()
    }
  }
}
