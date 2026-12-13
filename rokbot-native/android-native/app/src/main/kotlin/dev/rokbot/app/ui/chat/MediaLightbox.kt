package dev.rokbot.app.ui.chat

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.ViewGroup
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.nativeapp.ImageViewerMath
import dev.rokbot.nativeapp.ZoomImageView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt

data class MediaLightboxItem(
    val source: String,
    val name: String = "image.png",
    val caption: String? = null,
    val mimeType: String = "image/png",
    val headers: Map<String, String> = emptyMap()
)

private val lightboxHttpClient by lazy { OkHttpClient() }

private suspend fun resolveHttpImageToCache(
    context: Context,
    url: String,
    headers: Map<String, String>
): File? = withContext(Dispatchers.IO) {
    runCatching {
        val key = ImageViewerMath.sourceKey(url)
        val outFile = File(context.cacheDir, "viewer_http_$key.img")
        if (outFile.exists() && outFile.length() > 0L) return@runCatching outFile
        val reqBuilder = Request.Builder().url(url).get()
        headers.forEach { (k, v) -> reqBuilder.header(k, v) }
        lightboxHttpClient.newCall(reqBuilder.build()).execute().use { resp ->
            if (!resp.isSuccessful) return@runCatching null
            val body = resp.body ?: return@runCatching null
            val tmp = File(context.cacheDir, "viewer_http_${key}_.tmp")
            body.byteStream().use { input ->
                FileOutputStream(tmp).use { output -> input.copyTo(output) }
            }
            if (tmp.length() <= 0L) {
                tmp.delete()
                return@runCatching null
            }
            if (!tmp.renameTo(outFile)) {
                tmp.copyTo(outFile, overwrite = true)
                tmp.delete()
            }
            outFile
        }
    }.getOrNull()
}

private suspend fun readItemBytesForExport(
    context: Context,
    item: MediaLightboxItem
): Pair<ByteArray, String>? = withContext(Dispatchers.IO) {
    runCatching {
        val src = item.source
        val cached = prepareViewerImageSource(context, src)?.let { File(it.path) }
            ?: if (src.startsWith("http://", true) || src.startsWith("https://", true)) {
                resolveHttpImageToCache(context, src, item.headers)
            } else {
                null
            }
        if (cached != null && cached.exists()) {
            return@runCatching cached.readBytes() to inferMimeFromFile(item.name, item.mimeType)
        }
        null
    }.getOrNull()
}

private fun inferMimeFromFile(name: String, fallback: String): String {
    val lower = name.lowercase()
    return when {
        lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
        lower.endsWith(".webp") -> "image/webp"
        lower.endsWith(".gif") -> "image/gif"
        lower.endsWith(".png") -> "image/png"
        fallback.isNotBlank() -> fallback
        else -> "image/png"
    }
}

@Composable
fun MediaLightboxDialog(
    images: List<MediaLightboxItem>,
    initialIndex: Int = 0,
    onDismiss: () -> Unit
) {
    if (images.isEmpty()) return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val currentOnDismiss by rememberUpdatedState(onDismiss)
    val clampedInitial = initialIndex.coerceIn(0, images.lastIndex)
    val pagerState = rememberPagerState(initialPage = clampedInitial, pageCount = { images.size })
    var chromeVisible by remember { mutableStateOf(true) }
    var isCurrentZoomed by remember { mutableStateOf(false) }
    var dismissDragY by remember { mutableFloatStateOf(0f) }
    var busyAction by remember { mutableStateOf(false) }

    val activeItem = images[pagerState.currentPage.coerceIn(0, images.lastIndex)]
    val backdropAlpha = (1f - (abs(dismissDragY) / 520f)).coerceIn(0.25f, 1f)

    Dialog(
        onDismissRequest = { currentOnDismiss() },
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false
        )
    ) {
        val dialogView = LocalView.current
        SideEffect {
            runCatching {
                (dialogView.parent as? DialogWindowProvider)?.window?.let { w ->
                    w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    w.setDimAmount(1f)
                    WindowCompat.setDecorFitsSystemWindows(w, false)
                    val ctrl = WindowInsetsControllerCompat(w, dialogView)
                    ctrl.isAppearanceLightStatusBars = false
                    ctrl.isAppearanceLightNavigationBars = false
                }
            }
        }

        BackHandler { currentOnDismiss() }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = backdropAlpha))
        ) {
            HorizontalPager(
                state = pagerState,
                userScrollEnabled = !isCurrentZoomed && abs(dismissDragY) < 8f,
                modifier = Modifier
                    .fillMaxSize()
                    .offset { IntOffset(0, dismissDragY.roundToInt()) }
                    .pointerInput(isCurrentZoomed) {
                        if (!isCurrentZoomed) {
                            detectVerticalDragGestures(
                                onDragEnd = {
                                    if (abs(dismissDragY) > 220f) {
                                        currentOnDismiss()
                                    } else {
                                        dismissDragY = 0f
                                    }
                                },
                                onDragCancel = { dismissDragY = 0f },
                                onVerticalDrag = { _, dragAmount ->
                                    dismissDragY = (dismissDragY + dragAmount).coerceIn(-600f, 600f)
                                }
                            )
                        }
                    }
            ) { page ->
                val item = images[page]
                LightboxPageContent(
                    item = item,
                    onToggleChrome = { chromeVisible = !chromeVisible },
                    onZoomChanged = { zoomed ->
                        if (page == pagerState.currentPage) isCurrentZoomed = zoomed
                    },
                    onPageStep = { direction ->
                        val target = (page + direction).coerceIn(0, images.lastIndex)
                        if (target != page) {
                            scope.launch { pagerState.animateScrollToPage(target) }
                        }
                    }
                )
            }

            // Top Chrome Bar (Close, Counter, Save, Share)
            AnimatedVisibility(
                visible = chromeVisible,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier.align(Alignment.TopCenter)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    IconButton(
                        onClick = { currentOnDismiss() },
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.55f))
                    ) {
                        Icon(Icons.Rounded.Close, contentDescription = tr("关闭", "Close"), tint = Color.White)
                    }

                    if (images.size > 1) {
                        Surface(
                            shape = CircleShape,
                            color = Color.Black.copy(alpha = 0.55f)
                        ) {
                            Text(
                                text = "${pagerState.currentPage + 1} / ${images.size}",
                                color = Color.White,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                            )
                        }
                    } else {
                        Spacer(Modifier.width(1.dp))
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val savedToastMsg = tr("已保存到相册", "Saved to Photos")
                        val saveFailedToastMsg = tr("保存失败", "Save failed")
                        val shareChooserTitle = tr("分享图片", "Share image")
                        val shareFailedToastMsg = tr("无法分享此图片", "Unable to share image")
                        IconButton(
                            enabled = !busyAction,
                            onClick = {
                                scope.launch {
                                    busyAction = true
                                    val exported = readItemBytesForExport(context, activeItem)
                                    val ok = exported != null && saveMediaBytesToDevice(
                                        context = context,
                                        bytes = exported.first,
                                        fileName = activeItem.name.ifBlank { "rokbot_${System.currentTimeMillis()}.png" },
                                        mimeType = exported.second
                                    )
                                    busyAction = false
                                    Toast.makeText(
                                        context,
                                        if (ok) savedToastMsg else saveFailedToastMsg,
                                        Toast.LENGTH_SHORT
                                    ).show()
                                }
                            },
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.55f))
                        ) {
                            Icon(Icons.Rounded.Download, contentDescription = tr("保存", "Save"), tint = Color.White)
                        }

                        IconButton(
                            enabled = !busyAction,
                            onClick = {
                                scope.launch {
                                    busyAction = true
                                    val exported = readItemBytesForExport(context, activeItem)
                                    if (exported != null) {
                                        val shareFile = withContext(Dispatchers.IO) {
                                            val dir = File(context.cacheDir, "shared_images").apply { mkdirs() }
                                            val safe = activeItem.name.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "image.png" }
                                            File(dir, safe).apply { writeBytes(exported.first) }
                                        }
                                        val uri: Uri = FileProvider.getUriForFile(
                                            context,
                                            "${context.packageName}.fileprovider",
                                            shareFile
                                        )
                                        val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                            type = exported.second
                                            putExtra(Intent.EXTRA_STREAM, uri)
                                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                        }
                                        context.startActivity(
                                            Intent.createChooser(shareIntent, shareChooserTitle)
                                        )
                                    } else {
                                        Toast.makeText(context, shareFailedToastMsg, Toast.LENGTH_SHORT).show()
                                    }
                                    busyAction = false
                                }
                            },
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.55f))
                        ) {
                            Icon(Icons.Rounded.Share, contentDescription = tr("分享", "Share"), tint = Color.White)
                        }
                    }
                }
            }

            // Bottom Caption + Multi-Image Thumbnail Strip
            AnimatedVisibility(
                visible = chromeVisible && (!activeItem.caption.isNullOrBlank() || images.size > 1),
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier.align(Alignment.BottomCenter)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.55f))
                        .navigationBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    if (!activeItem.caption.isNullOrBlank()) {
                        Text(
                            text = activeItem.caption,
                            color = Color.White,
                            fontSize = 13.5.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(bottom = if (images.size > 1) 10.dp else 0.dp)
                        )
                    }
                    if (images.size > 1) {
                        LazyRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            contentPadding = PaddingValues(horizontal = 4.dp)
                        ) {
                            itemsIndexed(images) { idx, thumb ->
                                val selected = idx == pagerState.currentPage
                                val model = remember(thumb.source, thumb.headers) {
                                    if (thumb.headers.isNotEmpty() && thumb.source.startsWith("http", true)) {
                                        val nh = NetworkHeaders.Builder().apply {
                                            thumb.headers.forEach { (k, v) -> set(k, v) }
                                        }.build()
                                        ImageRequest.Builder(context).data(thumb.source).httpHeaders(nh).build()
                                    } else {
                                        thumb.source
                                    }
                                }
                                Box(
                                    modifier = Modifier
                                        .size(52.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .border(
                                            width = if (selected) 2.dp else 1.dp,
                                            color = if (selected) Color.White else Color.White.copy(alpha = 0.25f),
                                            shape = RoundedCornerShape(10.dp)
                                        )
                                        .clickable {
                                            scope.launch { pagerState.animateScrollToPage(idx) }
                                        }
                                ) {
                                    AsyncImage(
                                        model = model,
                                        contentDescription = thumb.name,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize()
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LightboxPageContent(
    item: MediaLightboxItem,
    onToggleChrome: () -> Unit,
    onZoomChanged: (Boolean) -> Unit,
    onPageStep: (Int) -> Unit
) {
    val context = LocalContext.current
    var prepared by remember(item.source) { mutableStateOf<ZoomImageView.Source?>(null) }
    var prepareDone by remember(item.source) { mutableStateOf(false) }

    LaunchedEffect(item.source) {
        prepared = null
        prepareDone = false
        prepared = withContext(Dispatchers.IO) {
            val local = prepareViewerImageSource(context, item.source)
            if (local != null) {
                local
            } else if (item.source.startsWith("http://", true) || item.source.startsWith("https://", true)) {
                resolveHttpImageToCache(context, item.source, item.headers)?.let { cachedFile ->
                    prepareViewerImageSource(context, cachedFile.absolutePath)
                }
            } else {
                null
            }
        }
        prepareDone = true
    }

    val activeSource = prepared
    when {
        activeSource != null -> {
            AndroidView(
                factory = { ctx ->
                    ZoomImageView(ctx).apply {
                        setListener(object : ZoomImageView.Listener {
                            override fun onSingleTap() = onToggleChrome()
                            override fun onPage(direction: Int) = onPageStep(direction)
                        })
                        tag = activeSource.key
                        setSource(activeSource)
                    }
                },
                update = { view ->
                    if (view.tag != activeSource.key) {
                        view.tag = activeSource.key
                        view.setSource(activeSource)
                    }
                },
                onRelease = { view -> view.release() },
                modifier = Modifier.fillMaxSize()
            )
        }
        !prepareDone -> {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Color.White)
            }
        }
        else -> {
            ComposePinchZoomImage(
                source = item.source,
                headers = item.headers,
                onTap = onToggleChrome,
                onZoomChanged = onZoomChanged
            )
        }
    }
}

@Composable
private fun ComposePinchZoomImage(
    source: String,
    headers: Map<String, String>,
    onTap: () -> Unit,
    onZoomChanged: (Boolean) -> Unit
) {
    val context = LocalContext.current
    var scale by remember(source) { mutableFloatStateOf(1f) }
    var offsetX by remember(source) { mutableFloatStateOf(0f) }
    var offsetY by remember(source) { mutableFloatStateOf(0f) }

    LaunchedEffect(scale) {
        onZoomChanged(scale > 1.05f)
    }

    val model = remember(source, headers) {
        if (headers.isNotEmpty() && source.startsWith("http", true)) {
            val nh = NetworkHeaders.Builder().apply {
                headers.forEach { (k, v) -> set(k, v) }
            }.build()
            ImageRequest.Builder(context).data(source).httpHeaders(nh).build()
        } else {
            source
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(source) {
                detectTapGestures(
                    onTap = { onTap() },
                    onDoubleTap = { tapOffset ->
                        if (scale > 1.05f) {
                            scale = 1f
                            offsetX = 0f
                            offsetY = 0f
                        } else {
                            val target = 2.5f
                            val cx = size.width / 2f
                            val cy = size.height / 2f
                            offsetX = (cx - tapOffset.x) * (target - 1f)
                            offsetY = (cy - tapOffset.y) * (target - 1f)
                            scale = target
                        }
                    }
                )
            }
            .pointerInput(source) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    do {
                        val event = awaitPointerEvent()
                        val zoomChange = event.calculateZoom()
                        val panChange = event.calculatePan()
                        val pointerCount = event.changes.count { it.pressed }
                        if (pointerCount >= 2 || scale > 1.05f) {
                            val prevScale = scale
                            val nextScale = (prevScale * zoomChange).coerceIn(1f, 5f)
                            if (nextScale <= 1.02f) {
                                scale = 1f
                                offsetX = 0f
                                offsetY = 0f
                            } else {
                                val centroid = event.calculateCentroid()
                                val ratio = nextScale / prevScale
                                val cx = size.width / 2f
                                val cy = size.height / 2f
                                offsetX = (offsetX + (centroid.x - cx) * (1f - ratio) + panChange.x)
                                    .coerceIn(-size.width * nextScale * 0.5f, size.width * nextScale * 0.5f)
                                offsetY = (offsetY + (centroid.y - cy) * (1f - ratio) + panChange.y)
                                    .coerceIn(-size.height * nextScale * 0.5f, size.height * nextScale * 0.5f)
                                scale = nextScale
                            }
                            event.changes.forEach { if (it.positionChanged()) it.consume() }
                        }
                    } while (event.changes.any { it.pressed })
                }
            },
        contentAlignment = Alignment.Center
    ) {
        AsyncImage(
            model = model,
            contentDescription = null,
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationX = offsetX
                    translationY = offsetY
                }
        )
    }
}
