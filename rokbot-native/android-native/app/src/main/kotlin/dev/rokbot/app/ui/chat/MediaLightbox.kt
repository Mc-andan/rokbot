package dev.rokbot.app.ui.chat

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.TextureView
import android.view.ViewGroup
import android.widget.Toast
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Forward
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.MicNone
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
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
import dev.rokbot.app.ui.components.LocalBackSwipeLock
import dev.rokbot.app.ui.components.SheetSpring
import dev.rokbot.app.ui.components.holdBackSwipeWhileDragging
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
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
import kotlin.math.sign

data class MediaLightboxItem(
    val source: String,
    val name: String = "image.png",
    val caption: String? = null,
    val mimeType: String = "image/png",
    val headers: Map<String, String> = emptyMap(),
    val isVideo: Boolean = false,
    val durationMs: Long? = null,
    val lazyResolver: (suspend () -> Pair<String, Map<String, String>>?)? = null
)

data class LightboxActionBridge(
    val onSendMessageAboutImage: ((item: MediaLightboxItem, text: String) -> Unit)? = null,
    val onStartVoiceCall: (() -> Unit)? = null,
    val onForwardImage: ((item: MediaLightboxItem) -> Unit)? = null
)

val LocalLightboxActionBridge = staticCompositionLocalOf<LightboxActionBridge?> { null }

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
        val resolvedPair = if (item.source.isBlank() && item.lazyResolver != null) {
            item.lazyResolver.invoke()
        } else {
            item.source to item.headers
        }
        val src = resolvedPair?.first?.takeIf { it.isNotBlank() } ?: return@runCatching null
        val headers = resolvedPair.second
        val mime = inferMimeFromFile(item.name, item.mimeType)
        if (src.startsWith("content://", true) || src.startsWith("file://", true)) {
            val uri = Uri.parse(src)
            context.contentResolver.openInputStream(uri)?.use { input ->
                return@runCatching input.readBytes() to mime
            }
        }
        val localFile = File(src)
        if (localFile.exists() && localFile.canRead()) {
            return@runCatching localFile.readBytes() to mime
        }
        val cached = if (item.isVideo) {
            if (src.startsWith("http://", true) || src.startsWith("https://", true)) {
                resolveHttpImageToCache(context, src, headers)
            } else null
        } else {
            prepareViewerImageSource(context, src)?.let { File(it.path) }
                ?: if (src.startsWith("http://", true) || src.startsWith("https://", true)) {
                    resolveHttpImageToCache(context, src, headers)
                } else {
                    null
                }
        }
        if (cached != null && cached.exists()) {
            return@runCatching cached.readBytes() to mime
        }
        null
    }.getOrNull()
}

private fun inferMimeFromFile(name: String, fallback: String): String {
    val lower = name.lowercase()
    return when {
        lower.endsWith(".mp4") || lower.endsWith(".m4v") -> "video/mp4"
        lower.endsWith(".mov") -> "video/quicktime"
        lower.endsWith(".webm") -> "video/webm"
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
    onSendMessageAboutImage: ((MediaLightboxItem, String) -> Unit)? = null,
    onStartVoiceCall: (() -> Unit)? = null,
    onForwardImage: ((MediaLightboxItem) -> Unit)? = null,
    onDismiss: () -> Unit
) {
    if (images.isEmpty()) return
    val context = LocalContext.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val backSwipeLock = LocalBackSwipeLock.current
    DisposableEffect(backSwipeLock) {
        if (backSwipeLock != null) backSwipeLock.overlayLockCount += 1
        onDispose {
            if (backSwipeLock != null) backSwipeLock.overlayLockCount = (backSwipeLock.overlayLockCount - 1).coerceAtLeast(0)
        }
    }
    val keyboardController = LocalSoftwareKeyboardController.current
    val bridge = LocalLightboxActionBridge.current
    val effectiveSend = onSendMessageAboutImage ?: bridge?.onSendMessageAboutImage
    val effectiveVoice = onStartVoiceCall ?: bridge?.onStartVoiceCall
    val effectiveForward = onForwardImage ?: bridge?.onForwardImage
    val currentOnDismiss by rememberUpdatedState(onDismiss)
    val clampedInitial = initialIndex.coerceIn(0, images.lastIndex)
    val pagerState = rememberPagerState(initialPage = clampedInitial, pageCount = { images.size })
    var chromeVisible by remember { mutableStateOf(true) }
    var isCurrentZoomed by remember { mutableStateOf(false) }
    val dismissDragY = remember { Animatable(0f) }
    var isDismissing by remember { mutableStateOf(false) }
    var busyAction by remember { mutableStateOf(false) }
    var showMoreMenu by remember { mutableStateOf(false) }
    var showCaptionDialog by remember { mutableStateOf(false) }
    var captionDraft by remember { mutableStateOf("") }
    var messageDraft by remember { mutableStateOf("") }
    val editedCaptions = remember(images) { mutableStateMapOf<Int, String>() }
    val messageFocusRequester = remember { FocusRequester() }

    val activePage = pagerState.currentPage.coerceIn(0, images.lastIndex)
    val activeItem = images[activePage]
    val activeDisplayName = remember(activeItem, editedCaptions[activePage]) {
        editedCaptions[activePage]?.takeIf { it.isNotBlank() }
            ?: activeItem.caption?.takeIf { it.isNotBlank() }
            ?: activeItem.name.substringBeforeLast('.').ifBlank { activeItem.name }.ifBlank { "image" }
    }
    val dismissDistThresholdPx = with(density) { 150.dp.toPx() }
    val dismissVelThresholdPx = with(density) { 950.dp.toPx() }
    val fullDragRangePx = with(density) { 320.dp.toPx() }
    val backdropFadePx = with(density) { 55.dp.toPx() }.coerceAtLeast(1f)
    val chromeFadePx = with(density) { 110.dp.toPx() }.coerceAtLeast(1f)
    val dragProgress = (abs(dismissDragY.value) / fullDragRangePx).coerceIn(0f, 1f)
    val imageScale = 1f - 0.14f * dragProgress
    val imageCornerRadius = 16.dp + (8.dp * dragProgress)
    val backdropAlpha = (1f - (abs(dismissDragY.value) / backdropFadePx).coerceIn(0f, 1f) * 0.88f).coerceIn(0.12f, 1f)
    val dragChromeAlpha = (1f - (abs(dismissDragY.value) / chromeFadePx).coerceIn(0f, 1f))

    suspend fun shareActiveImage() {
        val shareChooserTitle = context.getString(android.R.string.ok).let {
            if (java.util.Locale.getDefault().language.startsWith("zh")) "分享图片" else "Share image"
        }
        val shareFailedMsg = if (java.util.Locale.getDefault().language.startsWith("zh")) "无法分享此图片" else "Unable to share image"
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
            context.startActivity(Intent.createChooser(shareIntent, shareChooserTitle))
        } else {
            Toast.makeText(context, shareFailedMsg, Toast.LENGTH_SHORT).show()
        }
        busyAction = false
    }

    fun submitMessageAboutImage() {
        val trimmed = messageDraft.trim()
        if (trimmed.isEmpty()) return
        val itemToSend = activeItem.copy(caption = editedCaptions[activePage] ?: activeItem.caption)
        messageDraft = ""
        keyboardController?.hide()
        effectiveSend?.invoke(itemToSend, trimmed)
        currentOnDismiss()
    }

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
                userScrollEnabled = !isCurrentZoomed && abs(dismissDragY.value) < 8f && !isDismissing,
                modifier = Modifier
                    .fillMaxSize()
                    .holdBackSwipeWhileDragging()
                    .graphicsLayer {
                        translationY = dismissDragY.value
                        scaleX = imageScale
                        scaleY = imageScale
                    }
                    .pointerInput(isCurrentZoomed, isDismissing) {
                        if (!isCurrentZoomed && !isDismissing) {
                            val velocityTracker = VelocityTracker()
                            detectVerticalDragGestures(
                                onDragStart = {
                                    velocityTracker.resetTracking()
                                },
                                onDragEnd = {
                                    val vy = velocityTracker.calculateVelocity().y
                                    velocityTracker.resetTracking()
                                    val curY = dismissDragY.value
                                    if (abs(curY) > dismissDistThresholdPx || abs(vy) > dismissVelThresholdPx) {
                                        isDismissing = true
                                        haptics.lightTap()
                                        val dir = when {
                                            abs(curY) > 12f -> sign(curY)
                                            vy != 0f -> sign(vy)
                                            else -> 1f
                                        }
                                        val targetY = dir * with(density) { 640.dp.toPx() }
                                        scope.launch {
                                            dismissDragY.animateTo(
                                                targetValue = targetY,
                                                animationSpec = tween(180, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)),
                                                initialVelocity = vy
                                            )
                                            currentOnDismiss()
                                        }
                                    } else {
                                        scope.launch {
                                            dismissDragY.animateTo(0f, RokBotMotion.SheetSpring, initialVelocity = vy)
                                        }
                                    }
                                },
                                onDragCancel = {
                                    velocityTracker.resetTracking()
                                    scope.launch {
                                        dismissDragY.animateTo(0f, RokBotMotion.SheetSpring)
                                    }
                                },
                                onVerticalDrag = { change, dragAmount ->
                                    velocityTracker.addPosition(change.uptimeMillis, change.position)
                                    val next = dismissDragY.value + dragAmount * 0.5f
                                    scope.launch { dismissDragY.snapTo(next) }
                                }
                            )
                        }
                    }
            ) { page ->
                val item = images[page]
                if (item.isVideo) {
                    LightboxVideoPageContent(
                        item = item,
                        hasMultiStrip = images.size > 1,
                        chromeVisible = chromeVisible,
                        dragChromeAlpha = dragChromeAlpha,
                        onToggleChrome = { chromeVisible = !chromeVisible }
                    )
                } else {
                    LightboxPageContent(
                        item = item,
                        imageCornerRadius = imageCornerRadius,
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
            }

            // Top Chrome Bar (Close, Edit/Caption, More -> Forward / Share / Save) matching e_image_viewer.png 1:1
            AnimatedVisibility(
                visible = chromeVisible,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .graphicsLayer { alpha = dragChromeAlpha }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    IconButton(
                        onClick = { currentOnDismiss() },
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.16f))
                    ) {
                        Icon(Icons.Rounded.Close, contentDescription = tr("关闭", "Close"), tint = Color.White, modifier = Modifier.size(20.dp))
                    }

                    if (!activeItem.isVideo) {
                        IconButton(
                            onClick = {
                                captionDraft = editedCaptions[activePage] ?: activeItem.caption ?: activeDisplayName
                                showCaptionDialog = true
                            },
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(Color.White.copy(alpha = 0.16f))
                        ) {
                            Icon(Icons.Outlined.Edit, contentDescription = tr("编辑说明", "Edit caption"), tint = Color.White, modifier = Modifier.size(19.dp))
                        }
                    } else {
                        Spacer(Modifier.size(40.dp))
                    }

                    val savedToastMsg = tr("已保存到相册", "Saved to Photos")
                    val saveFailedToastMsg = tr("保存失败", "Save failed")
                    Box {
                        IconButton(
                            enabled = !busyAction,
                            onClick = { showMoreMenu = true },
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(Color.White.copy(alpha = 0.16f))
                        ) {
                            Icon(Icons.Rounded.MoreHoriz, contentDescription = tr("更多", "More"), tint = Color.White, modifier = Modifier.size(20.dp))
                        }

                        DropdownMenu(
                            expanded = showMoreMenu,
                            onDismissRequest = { showMoreMenu = false },
                            shape = RoundedCornerShape(16.dp),
                            containerColor = Color.White
                        ) {
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        tr("转发", "Forward"),
                                        color = Color(0xFF141414),
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Normal
                                    )
                                },
                                leadingIcon = {
                                    Icon(
                                        Icons.AutoMirrored.Rounded.Forward,
                                        contentDescription = null,
                                        tint = Color(0xFF6E6E73),
                                        modifier = Modifier.size(20.dp)
                                    )
                                },
                                onClick = {
                                    showMoreMenu = false
                                    if (effectiveForward != null) {
                                        effectiveForward.invoke(activeItem.copy(caption = editedCaptions[activePage] ?: activeItem.caption))
                                    } else {
                                        scope.launch { shareActiveImage() }
                                    }
                                }
                            )
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        tr("分享", "Share"),
                                        color = Color(0xFF141414),
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Normal
                                    )
                                },
                                leadingIcon = {
                                    Icon(
                                        Icons.Rounded.Share,
                                        contentDescription = null,
                                        tint = Color(0xFF6E6E73),
                                        modifier = Modifier.size(20.dp)
                                    )
                                },
                                onClick = {
                                    showMoreMenu = false
                                    scope.launch { shareActiveImage() }
                                }
                            )
                            if (!activeItem.isVideo) {
                                val copiedImageMsg = tr("已复制图片", "Copied image")
                                val copyFailedMsg = tr("复制失败", "Copy failed")
                                DropdownMenuItem(
                                    text = {
                                        Text(
                                            tr("复制图片", "Copy Image"),
                                            color = Color(0xFF141414),
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.Normal
                                        )
                                    },
                                    leadingIcon = {
                                        Icon(
                                            Icons.Rounded.ContentCopy,
                                            contentDescription = null,
                                            tint = Color(0xFF6E6E73),
                                            modifier = Modifier.size(20.dp)
                                        )
                                    },
                                    onClick = {
                                        showMoreMenu = false
                                        scope.launch {
                                            busyAction = true
                                            val exported = readItemBytesForExport(context, activeItem)
                                            val ok = exported != null && copyImageBytesToClipboard(
                                                context = context,
                                                bytes = exported.first,
                                                fileName = activeItem.name.ifBlank { "rokbot_${System.currentTimeMillis()}.png" }
                                            )
                                            busyAction = false
                                            Toast.makeText(
                                                context,
                                                if (ok) copiedImageMsg else copyFailedMsg,
                                                Toast.LENGTH_SHORT
                                            ).show()
                                        }
                                    }
                                )
                            }
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        tr("保存", "Save"),
                                        color = Color(0xFF141414),
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Normal
                                    )
                                },
                                leadingIcon = {
                                    Icon(
                                        Icons.Rounded.Download,
                                        contentDescription = null,
                                        tint = Color(0xFF6E6E73),
                                        modifier = Modifier.size(20.dp)
                                    )
                                },
                                onClick = {
                                    showMoreMenu = false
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
                                }
                            )
                        }
                    }
                }
            }

            // Bottom Caption + 48dp Thumbnail Strip + "Message about <name>" Dark Composer Pill
            AnimatedVisibility(
                visible = chromeVisible,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .graphicsLayer { alpha = dragChromeAlpha }
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.verticalGradient(
                                colors = listOf(
                                    Color.Transparent,
                                    Color.Black.copy(alpha = 0.72f),
                                    Color.Black.copy(alpha = 0.94f)
                                )
                            )
                        )
                        .navigationBarsPadding()
                        .imePadding()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = activeDisplayName,
                        color = Color.White.copy(alpha = 0.92f),
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Normal,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(bottom = 12.dp)
                    )
                    if (images.size > 1) {
                        LazyRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            contentPadding = PaddingValues(horizontal = 4.dp),
                            modifier = Modifier
                                .holdBackSwipeWhileDragging()
                                .padding(bottom = 12.dp)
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
                                        .size(48.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .border(
                                            width = if (selected) 2.dp else 1.dp,
                                            color = if (selected) Color.White else Color.White.copy(alpha = 0.22f),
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

                    // Bottom dark "Message about \"<name>\"" pill matching e_image_viewer.png
                    Surface(
                        shape = RoundedCornerShape(22.dp),
                        color = Color(0xFF1C1C1E),
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.12f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = 44.dp)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 16.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .padding(end = 8.dp),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                if (messageDraft.isEmpty()) {
                                    Text(
                                        text = tr("关于「$activeDisplayName」发消息", "Message about \"$activeDisplayName\""),
                                        color = Color.White.copy(alpha = 0.45f),
                                        fontSize = 15.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                BasicTextField(
                                    value = messageDraft,
                                    onValueChange = { messageDraft = it },
                                    singleLine = true,
                                    textStyle = TextStyle(color = Color.White, fontSize = 15.sp),
                                    cursorBrush = SolidColor(Color.White),
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                                    keyboardActions = KeyboardActions(onSend = { submitMessageAboutImage() }),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .focusRequester(messageFocusRequester)
                                )
                            }

                            Surface(
                                onClick = {
                                    runCatching { messageFocusRequester.requestFocus() }
                                    keyboardController?.show()
                                },
                                shape = CircleShape,
                                color = Color.White.copy(alpha = 0.12f),
                                modifier = Modifier.size(34.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.MicNone,
                                        contentDescription = tr("输入", "Voice or type"),
                                        tint = Color.White.copy(alpha = 0.9f),
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }

                            Spacer(Modifier.width(6.dp))

                            val hasDraft = messageDraft.isNotBlank()
                            val showVoiceBtn = !hasDraft && effectiveVoice != null
                            Surface(
                                onClick = {
                                    if (hasDraft) {
                                        submitMessageAboutImage()
                                    } else if (effectiveVoice != null) {
                                        currentOnDismiss()
                                        effectiveVoice.invoke()
                                    }
                                },
                                enabled = hasDraft || effectiveVoice != null,
                                shape = CircleShape,
                                color = Color.White,
                                modifier = Modifier.size(34.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = if (showVoiceBtn) Icons.Rounded.Call else Icons.Rounded.ArrowUpward,
                                        contentDescription = if (showVoiceBtn) tr("语音通话", "Voice call") else tr("发送", "Send"),
                                        tint = if (hasDraft || showVoiceBtn) Color(0xFF141414) else Color(0xFF141414).copy(alpha = 0.35f),
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (showCaptionDialog) {
                AlertDialog(
                    onDismissRequest = { showCaptionDialog = false },
                    containerColor = Color(0xFF1C1C1E),
                    title = {
                        Text(tr("编辑图片说明", "Edit caption"), color = Color.White, fontWeight = FontWeight.SemiBold)
                    },
                    text = {
                        OutlinedTextField(
                            value = captionDraft,
                            onValueChange = { captionDraft = it },
                            singleLine = true,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White,
                                focusedBorderColor = Color.White.copy(alpha = 0.6f),
                                unfocusedBorderColor = Color.White.copy(alpha = 0.25f),
                                cursorColor = Color.White
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
                    },
                    confirmButton = {
                        TextButton(onClick = {
                            editedCaptions[activePage] = captionDraft.trim()
                            showCaptionDialog = false
                        }) {
                            Text(tr("保存", "Save"), color = Color.White)
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { showCaptionDialog = false }) {
                            Text(tr("取消", "Cancel"), color = Color.White.copy(alpha = 0.7f))
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun LightboxVideoPageContent(
    item: MediaLightboxItem,
    hasMultiStrip: Boolean,
    chromeVisible: Boolean,
    dragChromeAlpha: Float,
    onToggleChrome: () -> Unit
) {
    val context = LocalContext.current
    val haptics = rememberRokBotHaptics()
    val backSwipeLock = LocalBackSwipeLock.current
    DisposableEffect(backSwipeLock) {
        if (backSwipeLock != null) backSwipeLock.overlayLockCount += 1
        onDispose {
            if (backSwipeLock != null) backSwipeLock.overlayLockCount = (backSwipeLock.overlayLockCount - 1).coerceAtLeast(0)
        }
    }
    var resolvedPair by remember(item.source) {
        mutableStateOf<Pair<String, Map<String, String>>?>(
            item.source.takeIf { it.isNotBlank() }?.let { it to item.headers }
        )
    }
    LaunchedEffect(item) {
        if (resolvedPair == null && item.lazyResolver != null) {
            resolvedPair = item.lazyResolver.invoke()
        }
    }
    val spec = resolvedPair
    var isPlaying by remember { mutableStateOf(false) }
    var isMuted by remember { mutableStateOf(false) }
    var playbackSpeed by remember { mutableFloatStateOf(1f) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember(item.durationMs) { mutableLongStateOf((item.durationMs ?: 0L).coerceAtLeast(0L)) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubMs by remember { mutableLongStateOf(0L) }
    var videoAspect by remember { mutableFloatStateOf(16f / 9f) }

    val player = remember(spec) {
        spec?.let { (src, hdrs) ->
            createStreamingExoPlayer(context, Uri.parse(src), hdrs).apply {
                playWhenReady = true
            }
        }
    }

    if (player != null) {
        DisposableEffect(player) {
            val listener = object : Player.Listener {
                override fun onIsPlayingChanged(playing: Boolean) {
                    isPlaying = playing
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (player.duration > 0) durationMs = player.duration
                    if (playbackState == Player.STATE_ENDED) {
                        isPlaying = false
                        player.seekTo(0L)
                        player.pause()
                        positionMs = 0L
                    }
                }

                override fun onVideoSizeChanged(videoSize: androidx.media3.common.VideoSize) {
                    if (videoSize.width > 0 && videoSize.height > 0) {
                        videoAspect = videoSize.width.toFloat() / videoSize.height.toFloat()
                    }
                }
            }
            player.addListener(listener)
            onDispose {
                player.removeListener(listener)
                player.release()
            }
        }

        LaunchedEffect(player, isPlaying) {
            while (true) {
                if (player.duration > 0) durationMs = player.duration
                if (!isScrubbing) positionMs = player.currentPosition.coerceAtLeast(0L)
                if (!isPlaying) break
                kotlinx.coroutines.delay(80L)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(item.source) {
                detectTapGestures(onTap = { onToggleChrome() })
            },
        contentAlignment = Alignment.Center
    ) {
        if (player == null) {
            CircularProgressIndicator(color = Color.White)
        } else {
            AndroidView(
                factory = { ctx ->
                    TextureView(ctx).also { tv ->
                        player.setVideoTextureView(tv)
                    }
                },
                update = { tv ->
                    player.setVideoTextureView(tv)
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(videoAspect.coerceIn(0.4f, 2.5f))
            )

            AnimatedVisibility(
                visible = chromeVisible,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .imePadding()
                    .padding(bottom = if (hasMultiStrip) 196.dp else 138.dp)
                    .graphicsLayer { alpha = dragChromeAlpha }
            ) {
                val displayPos = if (isScrubbing) scrubMs else positionMs
                val remaining = (durationMs - displayPos).coerceAtLeast(0L)
                val speedLabel = when {
                    abs(playbackSpeed - 1.5f) < 0.05f -> "1.5×"
                    abs(playbackSpeed - 2f) < 0.05f -> "2×"
                    else -> "1×"
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .clip(RoundedCornerShape(22.dp))
                        .background(Color.Black.copy(alpha = 0.62f))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    IconButton(
                        onClick = {
                            haptics.tick()
                            if (player.isPlaying) player.pause() else player.play()
                        },
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            imageVector = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            contentDescription = if (isPlaying) "Pause" else "Play",
                            tint = Color.White,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    Text(
                        text = formatDurationSeconds(displayPos),
                        color = Color.White.copy(alpha = 0.9f),
                        fontSize = 11.5.sp,
                        style = TextStyle(fontFeatureSettings = "tnum")
                    )
                    Slider(
                        value = if (durationMs > 0L) (displayPos.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f,
                        onValueChange = { frac ->
                            if (durationMs > 0L) {
                                isScrubbing = true
                                scrubMs = (frac * durationMs).toLong()
                            }
                        },
                        onValueChangeFinished = {
                            if (isScrubbing) {
                                player.seekTo(scrubMs)
                                positionMs = scrubMs
                                isScrubbing = false
                            }
                        },
                        colors = SliderDefaults.colors(
                            thumbColor = Color.White,
                            activeTrackColor = Color.White,
                            inactiveTrackColor = Color.White.copy(alpha = 0.28f)
                        ),
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        text = "-${formatDurationSeconds(remaining)}",
                        color = Color.White.copy(alpha = 0.78f),
                        fontSize = 11.5.sp,
                        style = TextStyle(fontFeatureSettings = "tnum")
                    )
                    IconButton(
                        onClick = {
                            haptics.tick()
                            val nextMuted = !isMuted
                            isMuted = nextMuted
                            player.volume = if (nextMuted) 0f else 1f
                        },
                        modifier = Modifier.size(30.dp)
                    ) {
                        Icon(
                            imageVector = if (isMuted) Icons.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp,
                            contentDescription = if (isMuted) "Unmute" else "Mute",
                            tint = Color.White,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    Surface(
                        onClick = {
                            haptics.tick()
                            val speeds = listOf(1f, 1.5f, 2f)
                            val next = speeds[(speeds.indexOfFirst { abs(it - playbackSpeed) < 0.05f }.coerceAtLeast(0) + 1) % speeds.size]
                            playbackSpeed = next
                            player.setPlaybackSpeed(next)
                        },
                        shape = RoundedCornerShape(12.dp),
                        color = Color.White.copy(alpha = 0.18f)
                    ) {
                        Text(
                            text = speedLabel,
                            color = Color.White,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            style = TextStyle(fontFeatureSettings = "tnum"),
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun LightboxPageContent(
    item: MediaLightboxItem,
    imageCornerRadius: Dp,
    onToggleChrome: () -> Unit,
    onZoomChanged: (Boolean) -> Unit,
    onPageStep: (Int) -> Unit
) {
    val context = LocalContext.current
    var resolvedSrc by remember(item.source) { mutableStateOf(item.source) }
    var resolvedHeaders by remember(item.source, item.headers) { mutableStateOf(item.headers) }
    var prepared by remember(resolvedSrc) { mutableStateOf<ZoomImageView.Source?>(null) }
    var prepareDone by remember(resolvedSrc) { mutableStateOf(false) }

    LaunchedEffect(item) {
        if (resolvedSrc.isBlank() && item.lazyResolver != null) {
            item.lazyResolver.invoke()?.let { (s, h) ->
                resolvedSrc = s
                resolvedHeaders = h
            }
        }
    }

    LaunchedEffect(resolvedSrc, resolvedHeaders) {
        if (resolvedSrc.isBlank()) return@LaunchedEffect
        prepared = null
        prepareDone = false
        prepared = withContext(Dispatchers.IO) {
            val local = prepareViewerImageSource(context, resolvedSrc)
            if (local != null) {
                local
            } else if (resolvedSrc.startsWith("http://", true) || resolvedSrc.startsWith("https://", true)) {
                resolveHttpImageToCache(context, resolvedSrc, resolvedHeaders)?.let { cachedFile ->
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
            BoxWithConstraints(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(activeSource.key) {
                        detectTapGestures(onTap = { onToggleChrome() })
                    },
                contentAlignment = Alignment.Center
            ) {
                val density = LocalDensity.current
                val ow = (if (activeSource.rotation % 180 == 0) activeSource.width else activeSource.height).coerceAtLeast(1)
                val oh = (if (activeSource.rotation % 180 == 0) activeSource.height else activeSource.width).coerceAtLeast(1)
                val vw = constraints.maxWidth.toFloat().coerceAtLeast(1f)
                val vh = constraints.maxHeight.toFloat().coerceAtLeast(1f)
                val contain = minOf(vw / ow, vh / oh)
                val isTall = ow * contain < vw * 0.6f
                val fitScale = if (isTall) vw / ow else contain
                val fitW = with(density) { (ow * fitScale).coerceAtMost(vw).toDp() }
                val fitH = with(density) { (oh * fitScale).coerceAtMost(vh).toDp() }
                AndroidView(
                    factory = { ctx ->
                        ZoomImageView(ctx).apply {
                            setListener(object : ZoomImageView.Listener {
                                override fun onSingleTap() = onToggleChrome()
                                override fun onPage(direction: Int) = onPageStep(direction)
                                override fun onZoomChanged(isZoomed: Boolean) = onZoomChanged(isZoomed)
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
                    modifier = Modifier
                        .size(fitW, fitH)
                        .clip(RoundedCornerShape(imageCornerRadius))
                )
            }
        }
        !prepareDone -> {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Color.White)
            }
        }
        else -> {
            ComposePinchZoomImage(
                source = resolvedSrc,
                headers = resolvedHeaders,
                imageCornerRadius = imageCornerRadius,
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
    imageCornerRadius: Dp,
    onTap: () -> Unit,
    onZoomChanged: (Boolean) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val scaleAnim = remember(source) { Animatable(1f) }
    val offsetXAnim = remember(source) { Animatable(0f) }
    val offsetYAnim = remember(source) { Animatable(0f) }
    var intrinsicSize by remember(source) { mutableStateOf(Size.Unspecified) }
    val scale = scaleAnim.value
    val offsetX = offsetXAnim.value
    val offsetY = offsetYAnim.value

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

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(source) {
                detectTapGestures(
                    onTap = { onTap() },
                    onDoubleTap = { tapOffset ->
                        val animSpec = tween<Float>(durationMillis = 180, easing = FastOutSlowInEasing)
                        if (scaleAnim.value > 1.05f) {
                            scope.launch { scaleAnim.animateTo(1f, animSpec) }
                            scope.launch { offsetXAnim.animateTo(0f, animSpec) }
                            scope.launch { offsetYAnim.animateTo(0f, animSpec) }
                        } else {
                            val target = 2.5f
                            val cx = size.width / 2f
                            val cy = size.height / 2f
                            val tx = ((cx - tapOffset.x) * (target - 1f))
                                .coerceIn(-size.width * target * 0.5f, size.width * target * 0.5f)
                            val ty = ((cy - tapOffset.y) * (target - 1f))
                                .coerceIn(-size.height * target * 0.5f, size.height * target * 0.5f)
                            scope.launch { scaleAnim.animateTo(target, animSpec) }
                            scope.launch { offsetXAnim.animateTo(tx, animSpec) }
                            scope.launch { offsetYAnim.animateTo(ty, animSpec) }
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
                        if (pointerCount >= 2 || scaleAnim.value > 1.05f || scaleAnim.value < 0.99f) {
                            val prevScale = scaleAnim.value
                            val nextScale = (prevScale * zoomChange).coerceIn(0.5f, 5f)
                            if (nextScale < 1f) {
                                scope.launch { scaleAnim.snapTo(nextScale) }
                                scope.launch { offsetXAnim.snapTo(0f) }
                                scope.launch { offsetYAnim.snapTo(0f) }
                            } else {
                                val centroid = event.calculateCentroid()
                                val ratio = nextScale / prevScale.coerceAtLeast(0.5f)
                                val cx = size.width / 2f
                                val cy = size.height / 2f
                                val nx = (offsetXAnim.value + (centroid.x - cx) * (1f - ratio) + panChange.x)
                                    .coerceIn(-size.width * nextScale * 0.5f, size.width * nextScale * 0.5f)
                                val ny = (offsetYAnim.value + (centroid.y - cy) * (1f - ratio) + panChange.y)
                                    .coerceIn(-size.height * nextScale * 0.5f, size.height * nextScale * 0.5f)
                                scope.launch { scaleAnim.snapTo(nextScale) }
                                scope.launch { offsetXAnim.snapTo(nx) }
                                scope.launch { offsetYAnim.snapTo(ny) }
                            }
                            event.changes.forEach { if (it.positionChanged()) it.consume() }
                        }
                    } while (event.changes.any { it.pressed })
                    if (scaleAnim.value < 1.02f) {
                        val bounceSpec = spring<Float>(dampingRatio = 0.78f, stiffness = 420f)
                        scope.launch { scaleAnim.animateTo(1f, bounceSpec) }
                        scope.launch { offsetXAnim.animateTo(0f, bounceSpec) }
                        scope.launch { offsetYAnim.animateTo(0f, bounceSpec) }
                    }
                }
            },
        contentAlignment = Alignment.Center
    ) {
        val density = LocalDensity.current
        val vw = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val vh = constraints.maxHeight.toFloat().coerceAtLeast(1f)
        val photoModifier = if (intrinsicSize.width > 0f && intrinsicSize.height > 0f) {
            val fitScale = minOf(vw / intrinsicSize.width, vh / intrinsicSize.height)
            val fitW = with(density) { (intrinsicSize.width * fitScale).coerceAtMost(vw).toDp() }
            val fitH = with(density) { (intrinsicSize.height * fitScale).coerceAtMost(vh).toDp() }
            Modifier.size(fitW, fitH)
        } else {
            Modifier.fillMaxSize()
        }
        AsyncImage(
            model = model,
            contentDescription = null,
            contentScale = ContentScale.Fit,
            onSuccess = { state -> intrinsicSize = state.painter.intrinsicSize },
            modifier = photoModifier
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationX = offsetX
                    translationY = offsetY
                }
                .clip(if (scale <= 1.01f) RoundedCornerShape(imageCornerRadius) else RectangleShape)
        )
    }
}
