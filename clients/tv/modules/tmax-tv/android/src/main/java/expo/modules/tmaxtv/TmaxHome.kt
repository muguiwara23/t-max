// Integración con la pantalla de inicio de Android TV (escrito para T-Max, GPL-3.0):
//  1) "Continuar viendo" (Watch Next): las películas y episodios a medias se publican en la fila del sistema que
//     leen los launchers (TvProvider de Android, API 26+). Todo queda en la TV; no sale nada a internet.
//  2) Abrir T-Max al encender: al arrancar la TV (BOOT_COMPLETED) y, si la app sigue viva, al despertar la pantalla.
//     Android 10+ solo deja abrir una app así si tiene el permiso "Mostrar sobre otras apps" (SYSTEM_ALERT_WINDOW).
// Nombres de columnas y valores según la documentación de android.media.tv.TvContract (se escriben como texto porque
// Kotlin no ve las constantes que WatchNextPrograms hereda de interfaces de Java).
package expo.modules.tmaxtv

import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.tv.TvContract
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.json.JSONObject

object TmaxWatchNext {
  private const val TAG = "TmaxWatchNext"
  // TvContract.PreviewPrograms.TYPE_MOVIE = 0 · TYPE_TV_EPISODE = 3
  private const val TYPE_MOVIE = 0
  private const val TYPE_TV_EPISODE = 3
  // TvContract.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE = 0
  private const val WATCH_NEXT_CONTINUE = 0
  // TvContract.PreviewPrograms.ASPECT_RATIO_2_3 = 4 (póster vertical)
  private const val ASPECT_2_3 = 4

  /** Clave interna con la que T-Max reconoce cada fila. */
  private const val ID_COL = "internal_provider_id"

  fun supported(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O

  /**
   * Agrega o actualiza un título en "Continuar viendo".
   * json: { id, kind: 'movie'|'episode', title, episodeTitle?, season?, episode?, poster?, positionMs, durationMs }
   * Devuelve false si la persona lo quitó de la fila desde el launcher (no se vuelve a poner) o si falla.
   */
  fun upsert(ctx: Context, json: String): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    return try {
      val o = JSONObject(json)
      val id = o.getString("id")
      val values = ContentValues().apply {
        put("type", if (o.optString("kind") == "episode") TYPE_TV_EPISODE else TYPE_MOVIE)
        put("watch_next_type", WATCH_NEXT_CONTINUE)
        put("title", o.optString("title"))
        o.optString("episodeTitle").takeIf { it.isNotEmpty() }?.let { put("episode_title", it) }
        if (o.has("season") && !o.isNull("season")) put("season_display_number", o.get("season").toString())
        if (o.has("episode") && !o.isNull("episode")) put("episode_display_number", o.get("episode").toString())
        o.optString("poster").takeIf { it.startsWith("http") }?.let {
          put("poster_art_uri", it)
          put("poster_art_aspect_ratio", ASPECT_2_3)
        }
        put("last_playback_position_millis", o.optLong("positionMs").toInt())
        put("duration_millis", o.optLong("durationMs").toInt())
        put("last_engagement_time_utc_millis", System.currentTimeMillis())
        put("intent_uri", launchUri(ctx, id))
        put(ID_COL, id)
      }
      val cr = ctx.contentResolver
      val uri = TvContract.WatchNextPrograms.CONTENT_URI
      var existing: Long? = null
      var browsable = true
      cr.query(uri, arrayOf("_id", "browsable"), "$ID_COL = ?", arrayOf(id), null)?.use { c ->
        if (c.moveToFirst()) {
          existing = c.getLong(0)
          browsable = c.getInt(1) != 0
        }
      }
      val row = existing
      if (row != null) {
        if (!browsable) return false // la persona lo quitó de la fila: se respeta
        cr.update(TvContract.buildWatchNextProgramUri(row), values, null, null) > 0
      } else {
        cr.insert(uri, values) != null
      }
    } catch (e: Exception) {
      Log.w(TAG, "upsert: ${e.message}")
      false
    }
  }

  fun remove(ctx: Context, id: String): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    return try {
      ctx.contentResolver.delete(TvContract.WatchNextPrograms.CONTENT_URI, "$ID_COL = ?", arrayOf(id)) > 0
    } catch (e: Exception) {
      Log.w(TAG, "remove: ${e.message}")
      false
    }
  }

  /** Quita todo lo que T-Max puso en la fila (el sistema solo deja tocar las filas propias). */
  fun clear(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    return try {
      ctx.contentResolver.delete(TvContract.WatchNextPrograms.CONTENT_URI, null, null)
      true
    } catch (e: Exception) {
      Log.w(TAG, "clear: ${e.message}")
      false
    }
  }

  /** Al elegir el título en el launcher se abre T-Max con la clave del título (la lee JavaScript). */
  private fun launchUri(ctx: Context, id: String): String {
    val i = ctx.packageManager.getLeanbackLaunchIntentForPackage(ctx.packageName)
      ?: ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      ?: Intent(Intent.ACTION_MAIN).setPackage(ctx.packageName)
    i.putExtra(EXTRA_CONT, id)
    return i.toUri(Intent.URI_INTENT_SCHEME)
  }

  const val EXTRA_CONT = "tmax_cont"
}

/** Abrir T-Max al encender. La opción se guarda aquí (Android la lee antes de que arranque JavaScript). */
object TmaxBoot {
  private const val PREFS = "tmax_tv"
  private const val KEY = "bootLaunch"
  private var screenReceiver: BroadcastReceiver? = null

  fun enabled(ctx: Context): Boolean = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false)

  fun setEnabled(ctx: Context, on: Boolean) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, on).apply()
    if (on) watchScreen(ctx.applicationContext) else unwatchScreen(ctx.applicationContext)
  }

  /** Android 10+ solo deja abrir una app sola si tiene "Mostrar sobre otras apps". */
  fun allowed(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
    return Settings.canDrawOverlays(ctx)
  }

  fun launch(ctx: Context) {
    if (!enabled(ctx) || !allowed(ctx)) return
    try {
      val i = ctx.packageManager.getLeanbackLaunchIntentForPackage(ctx.packageName)
        ?: ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
        ?: return
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
      ctx.startActivity(i)
    } catch (e: Exception) {
      Log.w("TmaxBoot", "launch: ${e.message}")
    }
  }

  /**
   * Muchas TVs no se apagan del todo (quedan en espera): al prenderlas no hay BOOT_COMPLETED. Mientras T-Max siga
   * vivo en segundo plano, se escucha cuando se enciende la pantalla.
   */
  fun watchScreen(app: Context) {
    if (screenReceiver != null || !enabled(app)) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(c: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_SCREEN_ON) launch(c)
      }
    }
    try {
      if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(r, IntentFilter(Intent.ACTION_SCREEN_ON), Context.RECEIVER_NOT_EXPORTED)
      else app.registerReceiver(r, IntentFilter(Intent.ACTION_SCREEN_ON))
      screenReceiver = r
    } catch (e: Exception) {
      Log.w("TmaxBoot", "watchScreen: ${e.message}")
    }
  }

  fun unwatchScreen(app: Context) {
    val r = screenReceiver ?: return
    screenReceiver = null
    try {
      app.unregisterReceiver(r)
    } catch (_: Exception) {
    }
  }

  /** Abre la pantalla de Android para dar "Mostrar sobre otras apps" (algunas TVs no la tienen). */
  fun openOverlaySettings(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
    return try {
      val i = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (i.resolveActivity(ctx.packageManager) == null) return false
      ctx.startActivity(i)
      true
    } catch (_: Exception) {
      false
    }
  }
}

/** Al arrancar la TV: abre T-Max si la persona lo pidió (Ajustes → General). */
class TmaxBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) TmaxBoot.launch(context)
  }
}
