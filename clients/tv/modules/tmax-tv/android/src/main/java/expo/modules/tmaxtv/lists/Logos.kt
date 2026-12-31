// Logos de los canales. Usa el cargador de imágenes que la app ya trae (Fresco, el mismo de React Native), para no tener
// dos memorias de imágenes en equipos con poca RAM. Cada logo se guarda del tamaño en que se dibuja, no del original.
package expo.modules.tmaxtv.lists

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import com.facebook.cache.common.CacheKey
import com.facebook.cache.common.SimpleCacheKey
import com.facebook.common.executors.UiThreadImmediateExecutorService
import com.facebook.common.references.CloseableReference
import com.facebook.datasource.BaseDataSubscriber
import com.facebook.datasource.DataSource
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.imagepipeline.bitmaps.PlatformBitmapFactory
import com.facebook.imagepipeline.common.ResizeOptions
import com.facebook.imagepipeline.image.CloseableBitmap
import com.facebook.imagepipeline.image.CloseableImage
import com.facebook.imagepipeline.request.BasePostprocessor
import com.facebook.imagepipeline.request.ImageRequest
import com.facebook.imagepipeline.request.ImageRequestBuilder
import kotlinx.coroutines.delay

/** Encoge el logo para que quepa en su espacio, sin deformarlo. */
private class Fit(private val w: Int, private val h: Int) : BasePostprocessor() {
  override fun getName(): String = "tmax-logo"
  override fun getPostprocessorCacheKey(): CacheKey = SimpleCacheKey("tmax-logo-${w}x$h")
  override fun process(sourceBitmap: Bitmap, bitmapFactory: PlatformBitmapFactory): CloseableReference<Bitmap> {
    val k = minOf(w.toFloat() / sourceBitmap.width, h.toFloat() / sourceBitmap.height, 1f)
    val out = bitmapFactory.createBitmap(maxOf(1, (sourceBitmap.width * k).toInt()), maxOf(1, (sourceBitmap.height * k).toInt()), Bitmap.Config.ARGB_8888)
    try {
      val b = out.get()
      Canvas(b).drawBitmap(sourceBitmap, null, Rect(0, 0, b.width, b.height), Paint(Paint.FILTER_BITMAP_FLAG))
      return CloseableReference.cloneOrNull(out)!!
    } finally {
      CloseableReference.closeSafely(out)
    }
  }
}

private class Holder {
  val bitmap: MutableState<Bitmap?> = mutableStateOf(null)
  private var ref: CloseableReference<CloseableImage>? = null
  private var source: DataSource<CloseableReference<CloseableImage>>? = null

  fun take(r: CloseableReference<CloseableImage>?): Boolean {
    val b = (r?.takeIf { it.isValid }?.get() as? CloseableBitmap)?.underlyingBitmap
    if (b == null) {
      CloseableReference.closeSafely(r)
      return false
    }
    CloseableReference.closeSafely(ref)
    ref = r
    bitmap.value = b
    return true
  }

  fun load(req: ImageRequest) {
    val ds = Fresco.getImagePipeline().fetchDecodedImage(req, null)
    source = ds
    ds.subscribe(object : BaseDataSubscriber<CloseableReference<CloseableImage>>() {
      override fun onNewResultImpl(dataSource: DataSource<CloseableReference<CloseableImage>>) {
        // Si la fila ya cambió de canal, este logo ya no es de aquí.
        if (dataSource.isFinished && source === dataSource) take(dataSource.result)
      }
      override fun onFailureImpl(dataSource: DataSource<CloseableReference<CloseableImage>>) = Unit
    }, UiThreadImmediateExecutorService.getInstance())
  }

  fun close() {
    source?.close()
    source = null
    bitmap.value = null
    CloseableReference.closeSafely(ref)
    ref = null
  }
}

/** Logo de un canal, o null mientras llega (o si no hay). Al recorrer rápido no se piden los que solo van pasando. */
@Composable
internal fun rememberLogo(url: String?, w: Int, h: Int): State<Bitmap?> {
  val holder = remember(url) { Holder() }
  if (url != null) {
    LaunchedEffect(holder) {
      try {
        val req = ImageRequestBuilder.newBuilderWithSource(Uri.parse(url)).setResizeOptions(ResizeOptions(w, h)).setPostprocessor(Fit(w, h)).build()
        val cached = Fresco.getImagePipeline().fetchImageFromBitmapCache(req, null)
        val hit = holder.take(cached.result)
        cached.close()
        if (!hit) {
          delay(120)
          holder.load(req)
        }
      } catch (_: IllegalArgumentException) {
        // dirección de logo mal escrita en la lista: se queda sin logo
      }
    }
  }
  DisposableEffect(holder) { onDispose { holder.close() } }
  return holder.bitmap
}
