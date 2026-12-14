package dev.rokbot.app.ui.chat

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.media.AudioManager
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.content.FileProvider
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotSandTokens
import dev.rokbot.app.ui.theme.SandChatType
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.Locale

private val previewHttpClient by lazy { OkHttpClient() }

internal sealed interface FilePreviewMode {
    data object Audio : FilePreviewMode
    data object Pdf : FilePreviewMode
    data object Html : FilePreviewMode
    data object Markdown : FilePreviewMode
    data object Code : FilePreviewMode
    data object Csv : FilePreviewMode
    data object Unsupported : FilePreviewMode
}

internal fun resolveFilePreviewMode(fileName: String, mimeType: String?): FilePreviewMode {
    val ext = fileName.substringAfterLast('.', "").lowercase(Locale.US)
    val mime = mimeType?.lowercase(Locale.US).orEmpty()
    return when {
        ext in setOf("mp3", "m4a", "wav", "ogg", "aac", "flac", "opus") || mime.startsWith("audio/") -> FilePreviewMode.Audio
        ext == "pdf" || mime == "application/pdf" -> FilePreviewMode.Pdf
        ext in setOf("html", "htm", "xhtml") || mime == "text/html" -> FilePreviewMode.Html
        ext in setOf("md", "markdown", "mdx") || mime == "text/markdown" -> FilePreviewMode.Markdown
        ext in setOf("csv", "tsv") || mime == "text/csv" || mime == "text/tab-separated-values" -> FilePreviewMode.Csv
        ext in setOf(
            "txt", "log", "json", "jsonl", "xml", "yaml", "yml", "toml", "ini", "conf",
            "kt", "kts", "java", "swift", "m", "mm", "c", "cc", "cpp", "h", "hpp",
            "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs",
            "sh", "bash", "zsh", "sql", "css", "scss", "dart", "php", "lua", "r", "plist"
        ) || mime.startsWith("text/") || mime == "application/json" || mime == "application/xml" -> FilePreviewMode.Code
        else -> FilePreviewMode.Unsupported
    }
}

internal fun parseDelimitedTable(raw: String, delimiter: Char): List<List<String>> {
    if (raw.isBlank()) return emptyList()
    val rows = mutableListOf<List<String>>()
    val currentRow = mutableListOf<String>()
    val cell = StringBuilder()
    var inQuotes = false
    var i = 0
    val n = raw.length
    while (i < n) {
        val c = raw[i]
        when {
            c == '"' -> {
                if (inQuotes && i + 1 < n && raw[i + 1] == '"') {
                    cell.append('"')
                    i++
                } else {
                    inQuotes = !inQuotes
                }
            }
            c == delimiter && !inQuotes -> {
                currentRow.add(cell.toString())
                cell.setLength(0)
            }
            (c == '\n' || c == '\r') && !inQuotes -> {
                if (c == '\r' && i + 1 < n && raw[i + 1] == '\n') i++
                currentRow.add(cell.toString())
                cell.setLength(0)
                if (currentRow.any { it.isNotBlank() }) rows.add(currentRow.toList())
                currentRow.clear()
            }
            else -> cell.append(c)
        }
        i++
    }
    if (cell.isNotEmpty() || currentRow.isNotEmpty()) {
        currentRow.add(cell.toString())
        if (currentRow.any { it.isNotBlank() }) rows.add(currentRow.toList())
    }
    return rows
}

/**
 * Full-screen file preview sheet supporting 6 previewers:
 *  1. AudioNowPlaying (1:1 artwork `0.86 ↔ 1.0` `450ms` spring, scrubber, `-15s/Play/+15s`, volume, Share, View Transcript)
 *  2. Multi-page PDF (`android.graphics.pdf.PdfRenderer`)
 *  3. HTML Preview / Source toggle
 *  4. Markdown / Code + Copy
 *  5. CSV / TSV scrollable table
 *  6. Unsupported binary + Open externally
 */
@Composable
fun FilePreviewSheet(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    onDismiss: () -> Unit,
    onOpenTranscript: ((AttachmentRef, String?) -> Unit)? = null
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val scope = rememberCoroutineScope()
    val mode = remember(ref.resolvedName, ref.resolvedMime) {
        resolveFilePreviewMode(ref.resolvedName, ref.resolvedMime)
    }

    var localFile by remember(ref.resolvedPath, ref.resolvedName) { mutableStateOf<File?>(null) }
    var downloadedBytes by remember(ref.resolvedPath) { mutableLongStateOf(0L) }
    var totalBytes by remember(ref.resolvedPath, ref.resolvedSizeBytes) {
        mutableLongStateOf(ref.resolvedSizeBytes ?: 0L)
    }
    var loadingFile by remember(ref.resolvedPath) { mutableStateOf(true) }
    var loadError by remember(ref.resolvedPath) { mutableStateOf<String?>(null) }
    var textContent by remember(ref.resolvedPath) { mutableStateOf<String?>(null) }
    var reloadNonce by remember { mutableIntStateOf(0) }
    var showTranscriptSheet by remember { mutableStateOf(false) }

    LaunchedEffect(ref.resolvedPath, reloadNonce) {
        loadingFile = true
        loadError = null
        try {
            val resolved = withContext(Dispatchers.IO) {
                downloadAttachmentToCacheWithProgress(
                    context = context,
                    ref = ref,
                    agentId = agentId,
                    repository = repository,
                    onProgress = { dl, tot ->
                        downloadedBytes = dl
                        if (tot > 0L) totalBytes = tot
                    }
                )
            }
            if (resolved == null || !resolved.exists()) {
                loadError = if (isZh) "无法下载或读取文件" else "Unable to load file"
            } else {
                localFile = resolved
                if (totalBytes <= 0L) totalBytes = resolved.length()
                if (mode in setOf(FilePreviewMode.Html, FilePreviewMode.Markdown, FilePreviewMode.Code, FilePreviewMode.Csv)) {
                    textContent = withContext(Dispatchers.IO) {
                        runCatching { resolved.readText(Charsets.UTF_8) }.getOrNull()
                    }
                }
            }
        } catch (e: Throwable) {
            loadError = e.message?.takeIf { it.isNotBlank() } ?: if (isZh) "加载失败" else "Failed to load"
        } finally {
            loadingFile = false
        }
    }

    fun shareFile() {
        val f = localFile ?: return
        runCatching {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", f)
            val mime = ref.resolvedMime ?: inferMimeFromExtension(ref.resolvedName)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(Intent.createChooser(intent, ref.resolvedName))
        }.onFailure {
            Toast.makeText(context, if (isZh) "分享失败" else "Share failed", Toast.LENGTH_SHORT).show()
        }
    }

    fun openExternally() {
        val f = localFile ?: return
        runCatching {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", f)
            val mime = ref.resolvedMime ?: inferMimeFromExtension(ref.resolvedName)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mime)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(Intent.createChooser(intent, ref.resolvedName))
        }.onFailure {
            Toast.makeText(context, if (isZh) "找不到可打开此文件的应用" else "No app found to open this file", Toast.LENGTH_SHORT).show()
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        val dialogView = LocalView.current
        SideEffect {
            runCatching {
                (dialogView.parent as? DialogWindowProvider)?.window?.let { w ->
                    w.setLayout(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
                    w.setDimAmount(0f)
                }
            }
        }
        BackHandler { onDismiss() }

        Surface(
            color = colors.bgPaper,
            modifier = Modifier.fillMaxSize()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
            ) {
                // Header Bar: Close ×, middle-ellipsized title, optional Transcript / Copy / Share
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                        .padding(horizontal = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = {
                        haptics.tick()
                        onDismiss()
                    }) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = tr("关闭", "Close"),
                            tint = colors.textPrimary
                        )
                    }
                    Text(
                        text = ref.resolvedName,
                        color = colors.textPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.MiddleEllipsis,
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 6.dp)
                    )
                    if (mode == FilePreviewMode.Audio) {
                        IconButton(onClick = {
                            haptics.tick()
                            if (onOpenTranscript != null) {
                                onOpenTranscript(ref, ref.transcript)
                            } else {
                                showTranscriptSheet = true
                            }
                        }) {
                            Icon(
                                imageVector = Icons.Rounded.Subtitles,
                                contentDescription = tr("查看转写", "View Transcript"),
                                tint = colors.textPrimary
                            )
                        }
                    }
                    if (!textContent.isNullOrBlank()) {
                        IconButton(onClick = {
                            haptics.confirm()
                            copyToClipboard(context, textContent.orEmpty())
                            Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
                        }) {
                            Icon(
                                imageVector = Icons.Rounded.ContentCopy,
                                contentDescription = tr("复制", "Copy"),
                                tint = colors.textPrimary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    if (localFile != null) {
                        IconButton(onClick = {
                            haptics.tick()
                            shareFile()
                        }) {
                            Icon(
                                imageVector = Icons.Rounded.Share,
                                contentDescription = tr("分享", "Share"),
                                tint = colors.textPrimary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }

                HorizontalDivider(thickness = RokBotSize.divider, color = colors.borderSubtle)

                // Body
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                ) {
                    when {
                        loadingFile -> {
                            DownloadSpinnerView(
                                fileName = ref.resolvedName,
                                mimeType = ref.resolvedMime,
                                downloadedBytes = downloadedBytes,
                                totalBytes = totalBytes
                            )
                        }
                        loadError != null -> {
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center
                            ) {
                                FileKindIcon(fileName = ref.resolvedName, mimeType = ref.resolvedMime, size = 64.dp)
                                Spacer(Modifier.height(14.dp))
                                Text(loadError.orEmpty(), color = colors.danger, fontSize = 14.sp)
                                Spacer(Modifier.height(12.dp))
                                OutlinedButton(
                                    onClick = {
                                        haptics.tick()
                                        reloadNonce++
                                    },
                                    shape = RoundedCornerShape(RokBotRadius.pill)
                                ) {
                                    Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text(tr("重试", "Retry"), color = colors.textPrimary)
                                }
                            }
                        }
                        localFile != null -> {
                            val file = localFile!!
                            when (mode) {
                                FilePreviewMode.Audio -> AudioNowPlayingView(
                                    file = file,
                                    ref = ref,
                                    onShare = ::shareFile,
                                    onViewTranscript = {
                                        if (onOpenTranscript != null) {
                                            onOpenTranscript(ref, ref.transcript)
                                        } else {
                                            showTranscriptSheet = true
                                        }
                                    }
                                )
                                FilePreviewMode.Pdf -> PdfDocumentPreviewer(file = file)
                                FilePreviewMode.Html -> HtmlDocumentPreviewer(
                                    fileName = ref.resolvedName,
                                    htmlText = textContent.orEmpty()
                                )
                                FilePreviewMode.Markdown -> {
                                    val md = textContent.orEmpty()
                                    val blocks = remember(md) { RokBotMarkdownParser.parseBlocks(md) }
                                    Column(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .verticalScroll(rememberScrollState())
                                            .padding(18.dp)
                                    ) {
                                        SelectionContainer {
                                            RokBotMarkdownBlocks(
                                                blocks = blocks,
                                                textColor = colors.textPrimary,
                                                isStreaming = false
                                            )
                                        }
                                    }
                                }
                                FilePreviewMode.Code -> {
                                    val raw = textContent.orEmpty()
                                    val ext = ref.resolvedName.substringAfterLast('.', "")
                                    val highlighted = remember(raw, ext, colors.isDark) {
                                        CodeHighlighter.highlight(raw, ext, colors.isDark)
                                    }
                                    Box(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .background(sand.paper)
                                            .verticalScroll(rememberScrollState())
                                            .horizontalScroll(rememberScrollState())
                                            .padding(16.dp)
                                    ) {
                                        SelectionContainer {
                                            Text(
                                                text = highlighted,
                                                style = SandChatType.codeBlock(colors.textPrimary),
                                                softWrap = false
                                            )
                                        }
                                    }
                                }
                                FilePreviewMode.Csv -> {
                                    val delimiter = if (ref.resolvedName.endsWith(".tsv", true)) '\t' else ','
                                    CsvTablePreviewer(raw = textContent.orEmpty(), delimiter = delimiter)
                                }
                                FilePreviewMode.Unsupported -> {
                                    UnsupportedBinaryPreviewer(
                                        ref = ref,
                                        fileSize = file.length(),
                                        onOpenExternal = ::openExternally,
                                        onShare = ::shareFile
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showTranscriptSheet) {
        VoiceMemoTranscriptSheet(
            target = VoiceMemoTranscriptTarget(
                ref = ref,
                initialTranscript = ref.transcript,
                durationMs = ref.resolvedDurationMs
            ),
            agentId = agentId,
            repository = repository,
            onDismiss = { showTranscriptSheet = false }
        )
    }
}

@Composable
private fun DownloadSpinnerView(
    fileName: String,
    mimeType: String?,
    downloadedBytes: Long,
    totalBytes: Long
) {
    val colors = RokBotPalette
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        FileKindIcon(fileName = fileName, mimeType = mimeType, size = 56.dp)
        Spacer(Modifier.height(16.dp))
        if (totalBytes > 0L && downloadedBytes > 0L) {
            CircularProgressIndicator(
                progress = { (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0.04f, 1f) },
                color = colors.blueAccent,
                strokeWidth = 3.dp,
                modifier = Modifier.size(32.dp)
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = "${formatFilePreviewBytes(downloadedBytes)} / ${formatFilePreviewBytes(totalBytes)}",
                color = colors.textSecondary,
                fontSize = 13.sp,
                style = TextStyle(fontFeatureSettings = "tnum")
            )
        } else {
            CircularProgressIndicator(
                color = colors.blueAccent,
                strokeWidth = 3.dp,
                modifier = Modifier.size(30.dp)
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = tr("正在下载文件…", "Downloading file…"),
                color = colors.textSecondary,
                fontSize = 13.sp
            )
        }
    }
}

/**
 * AudioNowPlaying:
 * - 1:1 artwork `0.86 ↔ 1.0` `450ms` spring
 * - Scrubber + `tnum` timestamps
 * - `-15s / Play / +15s`
 * - Volume bar
 * - Share AND `"View Transcript"` button
 */
@Composable
private fun AudioNowPlayingView(
    file: File,
    ref: AttachmentRef,
    onShare: () -> Unit,
    onViewTranscript: () -> Unit
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val botTint = LocalBotTint.current
    val haptics = rememberRokBotHaptics()
    val accent = if (botTint.enabled) botTint.strong else colors.blueAccent

    var isPlaying by remember { mutableStateOf(false) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember(ref.resolvedDurationMs) { mutableLongStateOf((ref.resolvedDurationMs ?: 0L).coerceAtLeast(0L)) }
    var volumeLevel by remember { mutableFloatStateOf(1f) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubMs by remember { mutableLongStateOf(0L) }

    val player = remember(file.absolutePath) {
        createStreamingExoPlayer(context, Uri.fromFile(file), emptyMap())
    }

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
            delay(80L)
        }
    }

    val artScale by animateFloatAsState(
        targetValue = if (isPlaying) 1.0f else 0.86f,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = 175f),
        label = "audio_artwork_spring"
    )

    val displayPos = if (isScrubbing) scrubMs else positionMs
    val remaining = (durationMs - displayPos).coerceAtLeast(0L)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 28.dp, vertical = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        // 1:1 Artwork card scaling 0.86 <-> 1.0
        Surface(
            shape = RoundedCornerShape(28.dp),
            color = colors.bgCard,
            border = BorderStroke(0.5.dp, colors.textPrimary.copy(alpha = 0.12f)),
            shadowElevation = if (isPlaying) 14.dp else 4.dp,
            modifier = Modifier
                .fillMaxWidth(0.76f)
                .aspectRatio(1f)
                .graphicsLayer {
                    scaleX = artScale
                    scaleY = artScale
                }
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(FileKind.AUDIO.surfaceTint.copy(alpha = if (colors.isDark) 0.12f else 1f)),
                contentAlignment = Alignment.Center
            ) {
                FileKindIcon(
                    fileName = ref.resolvedName,
                    mimeType = ref.resolvedMime,
                    size = 112.dp
                )
            }
        }

        Spacer(Modifier.height(24.dp))

        Text(
            text = ref.resolvedName.substringBeforeLast('.').ifBlank { ref.resolvedName },
            color = colors.textPrimary,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.MiddleEllipsis
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = listOfNotNull(
                ref.resolvedName.substringAfterLast('.', "").uppercase(Locale.US).takeIf { it.isNotBlank() },
                file.length().takeIf { it > 0L }?.let(::formatFilePreviewBytes)
            ).joinToString(" · "),
            color = colors.textMuted,
            fontSize = 13.sp
        )

        Spacer(Modifier.height(20.dp))

        // Scrubber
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
                thumbColor = accent,
                activeTrackColor = accent,
                inactiveTrackColor = sand.quaternaryFill
            ),
            modifier = Modifier.fillMaxWidth()
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = formatDurationSeconds(displayPos),
                color = colors.textMuted,
                fontSize = 12.sp,
                style = TextStyle(fontFeatureSettings = "tnum")
            )
            Text(
                text = "-${formatDurationSeconds(remaining)}",
                color = colors.textMuted,
                fontSize = 12.sp,
                style = TextStyle(fontFeatureSettings = "tnum")
            )
        }

        Spacer(Modifier.height(16.dp))

        // -15s / Play / +15s
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(26.dp)
        ) {
            IconButton(
                onClick = {
                    haptics.tick()
                    val target = (player.currentPosition - 15_000L).coerceAtLeast(0L)
                    player.seekTo(target)
                    positionMs = target
                },
                modifier = Modifier.size(48.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Replay10,
                    contentDescription = "-15s",
                    tint = colors.textPrimary,
                    modifier = Modifier.size(30.dp)
                )
            }

            Surface(
                onClick = {
                    haptics.tick()
                    if (player.isPlaying) player.pause() else player.play()
                },
                shape = CircleShape,
                color = colors.textPrimary,
                modifier = Modifier.size(64.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        contentDescription = if (isPlaying) "Pause" else "Play",
                        tint = colors.bgPaper,
                        modifier = Modifier.size(34.dp)
                    )
                }
            }

            IconButton(
                onClick = {
                    haptics.tick()
                    val cap = if (durationMs > 0L) durationMs else Long.MAX_VALUE
                    val target = (player.currentPosition + 15_000L).coerceAtMost(cap)
                    player.seekTo(target)
                    positionMs = target
                },
                modifier = Modifier.size(48.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Forward10,
                    contentDescription = "+15s",
                    tint = colors.textPrimary,
                    modifier = Modifier.size(30.dp)
                )
            }
        }

        Spacer(Modifier.height(20.dp))

        // Volume bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(
                imageVector = if (volumeLevel <= 0.01f) Icons.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp,
                contentDescription = null,
                tint = colors.textMuted,
                modifier = Modifier.size(18.dp)
            )
            Slider(
                value = volumeLevel,
                onValueChange = { v ->
                    volumeLevel = v.coerceIn(0f, 1f)
                    player.volume = volumeLevel
                },
                colors = SliderDefaults.colors(
                    thumbColor = colors.textSecondary,
                    activeTrackColor = colors.textSecondary,
                    inactiveTrackColor = sand.quaternaryFill
                ),
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(Modifier.height(16.dp))

        // View Transcript & Share action pills
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            OutlinedButton(
                onClick = {
                    haptics.tick()
                    onViewTranscript()
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                modifier = Modifier.weight(1f)
            ) {
                Icon(Icons.Rounded.Subtitles, contentDescription = null, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(6.dp))
                Text(tr("查看转写", "View Transcript"), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Button(
                onClick = {
                    haptics.tick()
                    onShare()
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                modifier = Modifier.weight(1f)
            ) {
                Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(6.dp))
                Text(tr("分享", "Share"), maxLines = 1)
            }
        }
    }
}

@Composable
private fun PdfDocumentPreviewer(file: File) {
    val colors = RokBotPalette
    var pageCount by remember(file.absolutePath) { mutableIntStateOf(0) }
    var rendererState by remember(file.absolutePath) { mutableStateOf<Pair<ParcelFileDescriptor, PdfRenderer>?>(null) }
    var pdfError by remember(file.absolutePath) { mutableStateOf<String?>(null) }

    DisposableEffect(file.absolutePath) {
        val pair = runCatching {
            val pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
            val renderer = PdfRenderer(pfd)
            pageCount = renderer.pageCount
            pfd to renderer
        }.onFailure {
            pdfError = it.message ?: "Unable to open PDF"
        }.getOrNull()
        rendererState = pair
        onDispose {
            runCatching { pair?.second?.close() }
            runCatching { pair?.first?.close() }
        }
    }

    if (pdfError != null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(pdfError.orEmpty(), color = colors.danger, fontSize = 14.sp)
        }
        return
    }

    val activeRenderer = rendererState?.second ?: return
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.bgSurface2),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        itemsIndexed(List(pageCount) { it }, key = { _, idx -> idx }) { pageIndex, _ ->
            var pageBitmap by remember(file.absolutePath, pageIndex) { mutableStateOf<Bitmap?>(null) }
            LaunchedEffect(activeRenderer, pageIndex) {
                pageBitmap = withContext(Dispatchers.IO) {
                    runCatching {
                        synchronized(activeRenderer) {
                            activeRenderer.openPage(pageIndex).use { page ->
                                val targetW = 1080
                                val scale = targetW.toFloat() / page.width.coerceAtLeast(1)
                                val targetH = (page.height * scale).toInt().coerceIn(1, 2400)
                                val bmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
                                bmp.eraseColor(android.graphics.Color.WHITE)
                                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                bmp
                            }
                        }
                    }.getOrNull()
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = Color.White,
                    shadowElevation = 2.dp,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    val bmp = pageBitmap
                    if (bmp != null) {
                        Image(
                            bitmap = bmp.asImageBitmap(),
                            contentDescription = "Page ${pageIndex + 1}",
                            contentScale = ContentScale.FillWidth,
                            modifier = Modifier.fillMaxWidth()
                        )
                    } else {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(360.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "${pageIndex + 1} / $pageCount",
                    color = colors.textMuted,
                    fontSize = 11.5.sp,
                    style = TextStyle(fontFeatureSettings = "tnum")
                )
            }
        }
    }
}

@Composable
private fun HtmlDocumentPreviewer(
    fileName: String,
    htmlText: String
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val haptics = rememberRokBotHaptics()
    var showSource by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.Center
        ) {
            Surface(
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgSurface2
            ) {
                Row(modifier = Modifier.padding(3.dp)) {
                    listOf(false to tr("预览", "Preview"), true to tr("源码", "Source")).forEach { (isSrc, label) ->
                        val selected = showSource == isSrc
                        Surface(
                            onClick = {
                                haptics.tick()
                                showSource = isSrc
                            },
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = if (selected) colors.bgCard else Color.Transparent
                        ) {
                            Text(
                                text = label,
                                color = if (selected) colors.textPrimary else colors.textMuted,
                                fontSize = 13.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }
        }
        if (showSource) {
            val highlighted = remember(htmlText, colors.isDark) {
                CodeHighlighter.highlight(htmlText, "html", colors.isDark)
            }
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .background(sand.paper)
                    .verticalScroll(rememberScrollState())
                    .horizontalScroll(rememberScrollState())
                    .padding(16.dp)
            ) {
                SelectionContainer {
                    Text(
                        text = highlighted,
                        style = SandChatType.codeBlock(colors.textPrimary),
                        softWrap = false
                    )
                }
            }
        } else {
            AndroidView(
                factory = { ctx ->
                    WebView(ctx).apply {
                        settings.javaScriptEnabled = false
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        settings.builtInZoomControls = true
                        settings.displayZoomControls = false
                        loadDataWithBaseURL(null, htmlText, "text/html", "UTF-8", null)
                    }
                },
                update = { wv ->
                    if (wv.tag != fileName) {
                        wv.tag = fileName
                        wv.loadDataWithBaseURL(null, htmlText, "text/html", "UTF-8", null)
                    }
                },
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            )
        }
    }
}

@Composable
private fun CsvTablePreviewer(
    raw: String,
    delimiter: Char
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val rows = remember(raw, delimiter) { parseDelimitedTable(raw, delimiter) }
    if (rows.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(tr("空表格", "Empty table"), color = colors.textMuted, fontSize = 14.sp)
        }
        return
    }
    val colCount = rows.maxOf { it.size }.coerceAtLeast(1)
    Box(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .horizontalScroll(rememberScrollState())
            .padding(14.dp)
    ) {
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = colors.bgCard,
            border = BorderStroke(0.6.dp, sand.strokeSoft)
        ) {
            Column(modifier = Modifier.width(IntrinsicSize.Max)) {
                rows.forEachIndexed { rIdx, row ->
                    if (rIdx > 0) {
                        HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min)
                            .background(if (rIdx == 0) colors.bgSurface2 else Color.Transparent)
                    ) {
                        for (c in 0 until colCount) {
                            if (c > 0) VerticalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                            Box(
                                modifier = Modifier
                                    .widthIn(min = 72.dp, max = 240.dp)
                                    .padding(horizontal = 12.dp, vertical = 9.dp)
                            ) {
                                Text(
                                    text = row.getOrElse(c) { "" },
                                    color = colors.textPrimary,
                                    fontSize = 13.5.sp,
                                    fontWeight = if (rIdx == 0) FontWeight.SemiBold else FontWeight.Normal,
                                    style = TextStyle(fontFeatureSettings = "tnum")
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun UnsupportedBinaryPreviewer(
    ref: AttachmentRef,
    fileSize: Long,
    onOpenExternal: () -> Unit,
    onShare: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val ext = ref.resolvedName.substringAfterLast('.', "").uppercase(Locale.US).ifBlank { "FILE" }
    val sizeStr = fileSize.takeIf { it > 0L }?.let(::formatFilePreviewBytes)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        FileKindIcon(fileName = ref.resolvedName, mimeType = ref.resolvedMime, size = 72.dp)
        Spacer(Modifier.height(16.dp))
        Text(
            text = ref.resolvedName,
            color = colors.textPrimary,
            fontSize = 17.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 2,
            overflow = TextOverflow.MiddleEllipsis
        )
        Spacer(Modifier.height(6.dp))
        Text(
            text = listOfNotNull(ext, sizeStr).joinToString(" · "),
            color = colors.textMuted,
            fontSize = 13.sp
        )
        Spacer(Modifier.height(12.dp))
        Text(
            text = tr("暂不支持应用内预览此文件类型", "In-app preview is not available for this file type"),
            color = colors.textSecondary,
            fontSize = 13.5.sp
        )
        Spacer(Modifier.height(22.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(
                onClick = {
                    haptics.tick()
                    onShare()
                },
                shape = RoundedCornerShape(RokBotRadius.pill)
            ) {
                Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(6.dp))
                Text(tr("分享", "Share"))
            }
            Button(
                onClick = {
                    haptics.tick()
                    onOpenExternal()
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
            ) {
                Icon(Icons.Rounded.OpenInNew, contentDescription = null, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(6.dp))
                Text(tr("用其他应用打开", "Open externally"))
            }
        }
    }
}

private suspend fun downloadAttachmentToCacheWithProgress(
    context: android.content.Context,
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    onProgress: (downloadedBytes: Long, totalBytes: Long) -> Unit
): File? {
    val safeName = ref.resolvedName.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "attachment.bin" }
    val p = ref.resolvedPath?.takeIf { it.isNotBlank() } ?: return null
    if (p.startsWith("content://", true) || p.startsWith("file://", true)) {
        val uri = Uri.parse(p)
        if (p.startsWith("file://", true)) {
            val f = File(uri.path.orEmpty())
            if (f.exists() && f.canRead()) return f
        }
        val dest = File(context.cacheDir, "preview_${p.hashCode()}_$safeName")
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(dest).use { out -> input.copyTo(out) }
        }
        return dest.takeIf { it.exists() && it.length() > 0L }
    }
    val localFile = File(p)
    if (localFile.exists() && localFile.canRead()) return localFile

    val cached = File(context.cacheDir, "preview_${p.hashCode()}_$safeName")
    if (cached.exists() && cached.length() > 0L) return cached

    val spec = runCatching { repository.api.attachmentStreamSpec(agentId, p, download = true) }.getOrNull()
    if (spec != null) {
        val reqBuilder = Request.Builder().url(spec.url).get()
        spec.headers.forEach { (k, v) -> reqBuilder.header(k, v) }
        val ok = runCatching {
            previewHttpClient.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) return@use false
                val body = resp.body ?: return@use false
                val tot = body.contentLength()
                val tmp = File(context.cacheDir, "preview_${p.hashCode()}_.tmp")
                var dl = 0L
                val buf = ByteArray(16 * 1024)
                body.byteStream().use { input ->
                    FileOutputStream(tmp).use { out ->
                        while (true) {
                            val r = input.read(buf)
                            if (r <= 0) break
                            out.write(buf, 0, r)
                            dl += r
                            onProgress(dl, tot)
                        }
                    }
                }
                if (tmp.length() > 0L) {
                    if (!tmp.renameTo(cached)) {
                        tmp.copyTo(cached, overwrite = true)
                        tmp.delete()
                    }
                    true
                } else {
                    tmp.delete()
                    false
                }
            }
        }.getOrDefault(false)
        if (ok && cached.exists()) return cached
    }

    return runCatching {
        val (bytes, _) = repository.api.readAttachmentBytes(agentId, p)
        cached.writeBytes(bytes)
        onProgress(bytes.size.toLong(), bytes.size.toLong())
        cached
    }.getOrNull()
}

private fun formatFilePreviewBytes(bytes: Long): String {
    if (bytes < 1024L) return "$bytes B"
    val kb = bytes / 1024.0
    if (kb < 1024.0) return String.format(Locale.US, "%.1f KB", kb)
    val mb = kb / 1024.0
    return String.format(Locale.US, "%.1f MB", mb)
}
