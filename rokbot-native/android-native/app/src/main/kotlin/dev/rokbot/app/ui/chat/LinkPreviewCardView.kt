package dev.rokbot.app.ui.chat

import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.widget.Toast
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import dev.rokbot.app.data.model.LinkPreviewData
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.SquircleShape
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch

/**
 * In-memory LRU cache (64 entries, 24h TTL) for Host-proxied link previews so scrolling never
 * refetches or flickers.
 */
object LinkPreviewCache {
    private const val MAX_ENTRIES = 64
    private const val TTL_MS = 24L * 60L * 60L * 1000L

    private data class Entry(
        val data: LinkPreviewData?,
        val savedAtMs: Long,
        val failed: Boolean
    )

    private val lock = Any()
    private val map = object : LinkedHashMap<String, Entry>(MAX_ENTRIES, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Entry>?): Boolean {
            return size > MAX_ENTRIES
        }
    }

    fun get(url: String): Pair<Boolean, LinkPreviewData?> {
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val e = map[url] ?: return false to null
            if (now - e.savedAtMs > TTL_MS) {
                map.remove(url)
                return false to null
            }
            return (!e.failed) to e.data
        }
    }

    fun hasEntry(url: String): Boolean {
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val e = map[url] ?: return false
            if (now - e.savedAtMs > TTL_MS) {
                map.remove(url)
                return false
            }
            return true
        }
    }

    fun putSuccess(url: String, data: LinkPreviewData) {
        synchronized(lock) {
            map[url] = Entry(data = data, savedAtMs = System.currentTimeMillis(), failed = false)
        }
    }

    fun putFailure(url: String) {
        synchronized(lock) {
            map[url] = Entry(data = null, savedAtMs = System.currentTimeMillis(), failed = true)
        }
    }

    fun invalidate(url: String) {
        synchronized(lock) { map.remove(url) }
    }
}

private val FENCED_CODE_REGEX = Regex("(?s)(```.*?```|~~~.*?~~~)")
private val INLINE_CODE_REGEX = Regex("`[^`\\n]+`")
private val URL_REGEX = Regex("""https?://[^\s<>()\[\]"'`,;]+""")

/**
 * Extracts up to [maxCount] unique external `http://` / `https://` URLs from [raw],
 * skipping fenced code blocks and inline code spans.
 */
fun extractExternalUrls(raw: String, maxCount: Int = 3): List<String> {
    if (raw.isBlank() || (!raw.contains("http://") && !raw.contains("https://"))) return emptyList()
    val stripped = raw
        .replace(FENCED_CODE_REGEX, " ")
        .replace(INLINE_CODE_REGEX, " ")

    val out = LinkedHashSet<String>()
    for (m in URL_REGEX.findAll(stripped)) {
        val cleaned = m.value.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '}', '。', '，', '！', '？')
        if (cleaned.length < 10) continue
        val host = runCatching { Uri.parse(cleaned).host.orEmpty().lowercase() }.getOrDefault("")
        if (host.isBlank() || host == "localhost" || host == "127.0.0.1" || host == "::1") continue
        if (host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.")) continue
        out.add(cleaned)
        if (out.size >= maxCount) break
    }
    return out.toList()
}

private sealed interface LinkPreviewLoadState {
    data object Idle : LinkPreviewLoadState
    data object Loading : LinkPreviewLoadState
    data class Loaded(val data: LinkPreviewData) : LinkPreviewLoadState
    data object Failed : LinkPreviewLoadState
}

/**
 * Renders up to 3 smooth-animating link preview cards (`RichLinkCardFace` / `LinkCardFace` /
 * `LinkLoadPromptFace`) via `repository.api.getLinkPreview` for finished messages.
 */
@Composable
fun MessageLinkPreviewsColumn(
    content: String,
    isStreaming: Boolean,
    repository: ChatRepository,
    modifier: Modifier = Modifier
) {
    val urls = remember(content, isStreaming) {
        if (isStreaming) emptyList() else extractExternalUrls(content, maxCount = 3)
    }
    if (urls.isEmpty()) return

    Column(
        modifier = modifier
            .fillMaxWidth()
            .animateContentSize(spring(stiffness = Spring.StiffnessMediumLow)),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        urls.forEach { url ->
            LinkPreviewCardView(url = url, repository = repository)
        }
    }
}

@Composable
fun LinkPreviewCardView(
    url: String,
    repository: ChatRepository,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val isZh = LocalIsChinese.current
    val scope = rememberCoroutineScope()

    var loadState by remember(url) {
        val cached = if (LinkPreviewCache.hasEntry(url)) LinkPreviewCache.get(url) else null
        mutableStateOf<LinkPreviewLoadState>(
            when {
                cached == null -> LinkPreviewLoadState.Idle
                cached.first && cached.second != null -> LinkPreviewLoadState.Loaded(cached.second!!)
                else -> LinkPreviewLoadState.Failed
            }
        )
    }

    suspend fun fetchPreview(force: Boolean = false) {
        if (force) LinkPreviewCache.invalidate(url)
        loadState = LinkPreviewLoadState.Loading
        val res = runCatching { repository.api.getLinkPreview(url) }.getOrNull()
        val data = res?.preview?.takeIf {
            it.title.isNotBlank() || it.description.isNotBlank() || !it.imageDataUrl.isNullOrBlank()
        }
        if (data != null) {
            LinkPreviewCache.putSuccess(url, data)
            loadState = LinkPreviewLoadState.Loaded(data)
        } else {
            LinkPreviewCache.putFailure(url)
            loadState = LinkPreviewLoadState.Failed
        }
    }

    LaunchedEffect(url) {
        if (loadState is LinkPreviewLoadState.Idle) {
            fetchPreview(force = false)
        }
    }

    fun openUrl(targetUrl: String) {
        runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }.onFailure {
            Toast.makeText(context, if (isZh) "无法打开链接" else "Unable to open link", Toast.LENGTH_SHORT).show()
        }
    }

    fun copyUrl(targetUrl: String) {
        copyToClipboard(context, targetUrl)
        Toast.makeText(context, if (isZh) "已复制链接" else "Link copied", Toast.LENGTH_SHORT).show()
    }

    val hostname = remember(url) {
        runCatching { Uri.parse(url).host?.removePrefix("www.").orEmpty() }.getOrDefault("").ifBlank { url }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .animateContentSize(spring(stiffness = Spring.StiffnessMediumLow))
    ) {
        when (val st = loadState) {
            is LinkPreviewLoadState.Loaded -> {
                val data = st.data
                val targetUrl = data.canonicalUrl.ifBlank { data.url.ifBlank { url } }
                if (!data.imageDataUrl.isNullOrBlank()) {
                    RichLinkCardFace(
                        data = data,
                        fallbackHost = hostname,
                        onOpen = { openUrl(targetUrl) },
                        onLongPress = { copyUrl(targetUrl) }
                    )
                } else {
                    LinkCardFace(
                        data = data,
                        fallbackHost = hostname,
                        onOpen = { openUrl(targetUrl) },
                        onLongPress = { copyUrl(targetUrl) }
                    )
                }
            }
            is LinkPreviewLoadState.Loading -> {
                LinkLoadPromptFace(
                    hostname = hostname,
                    loading = true,
                    onClick = { openUrl(url) },
                    onLongPress = { copyUrl(url) }
                )
            }
            is LinkPreviewLoadState.Idle, is LinkPreviewLoadState.Failed -> {
                LinkLoadPromptFace(
                    hostname = hostname,
                    loading = false,
                    onClick = {
                        if (st is LinkPreviewLoadState.Failed) {
                            scope.launch { fetchPreview(force = true) }
                        } else {
                            openUrl(url)
                        }
                    },
                    onLongPress = { copyUrl(url) }
                )
            }
        }
    }
}

@Composable
private fun RichLinkCardFace(
    data: LinkPreviewData,
    fallbackHost: String,
    onOpen: () -> Unit,
    onLongPress: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val heroModel = rememberDataUrlCoilModel(data.imageDataUrl)
    val faviconModel = rememberDataUrlCoilModel(data.faviconDataUrl)
    val siteLabel = data.siteName.ifBlank { data.hostname.ifBlank { fallbackHost } }
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()

    Surface(
        shape = SquircleShape(14.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier
            .fillMaxWidth()
            .alpha(if (pressed) 0.70f else 1f)
            .clip(SquircleShape(14.dp))
            .combinedClickable(
                interactionSource = interactionSource,
                indication = LocalIndication.current,
                onClick = onOpen,
                onLongClick = {
                    haptics.lightClick()
                    onLongPress()
                }
            )
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            if (heroModel != null) {
                AsyncImage(
                    model = heroModel,
                    contentDescription = data.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 110.dp, max = 160.dp)
                        .background(colors.bgSurface2)
                )
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    if (faviconModel != null) {
                        AsyncImage(
                            model = faviconModel,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(16.dp)
                                .clip(RoundedCornerShape(4.dp))
                        )
                    } else {
                        Icon(
                            imageVector = Icons.Rounded.Link,
                            contentDescription = null,
                            tint = colors.textMuted,
                            modifier = Modifier.size(14.dp)
                        )
                    }
                    Text(
                        text = siteLabel,
                        color = colors.textMuted,
                        fontSize = 11.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                }
                if (data.title.isNotBlank()) {
                    Text(
                        text = data.title,
                        color = colors.textPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        lineHeight = 19.sp
                    )
                }
                if (data.description.isNotBlank()) {
                    Text(
                        text = data.description,
                        color = colors.textSecondary,
                        fontSize = 12.5.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        lineHeight = 17.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun LinkCardFace(
    data: LinkPreviewData,
    fallbackHost: String,
    onOpen: () -> Unit,
    onLongPress: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val faviconModel = rememberDataUrlCoilModel(data.faviconDataUrl)
    val siteLabel = data.siteName.ifBlank { data.hostname.ifBlank { fallbackHost } }
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()

    Surface(
        shape = SquircleShape(14.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier
            .fillMaxWidth()
            .alpha(if (pressed) 0.70f else 1f)
            .clip(SquircleShape(14.dp))
            .combinedClickable(
                interactionSource = interactionSource,
                indication = LocalIndication.current,
                onClick = onOpen,
                onLongClick = {
                    haptics.lightClick()
                    onLongPress()
                }
            )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(colors.bgSurface2),
                contentAlignment = Alignment.Center
            ) {
                if (faviconModel != null) {
                    AsyncImage(
                        model = faviconModel,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxSize()
                            .clip(RoundedCornerShape(6.dp))
                    )
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Link,
                        contentDescription = null,
                        tint = colors.textSecondary,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = data.title.ifBlank { siteLabel },
                    color = colors.textPrimary,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (data.description.isNotBlank()) {
                    Text(
                        text = data.description,
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        lineHeight = 16.sp
                    )
                }
                Text(
                    text = siteLabel,
                    color = colors.textMuted,
                    fontSize = 11.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun LinkLoadPromptFace(
    hostname: String,
    loading: Boolean,
    onClick: () -> Unit,
    onLongPress: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    Surface(
        shape = SquircleShape(12.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier
            .fillMaxWidth()
            .alpha(if (pressed) 0.70f else 1f)
            .clip(SquircleShape(12.dp))
            .combinedClickable(
                interactionSource = interactionSource,
                indication = LocalIndication.current,
                onClick = onClick,
                onLongClick = {
                    haptics.lightClick()
                    onLongPress()
                }
            )
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (loading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(14.dp),
                    strokeWidth = 1.8.dp,
                    color = colors.textMuted
                )
            } else {
                Icon(
                    imageVector = Icons.Rounded.Link,
                    contentDescription = null,
                    tint = colors.textSecondary,
                    modifier = Modifier.size(16.dp)
                )
            }
            Text(
                text = hostname,
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            Text(
                text = if (loading) tr("加载预览…", "Loading…") else tr("加载预览", "Load preview"),
                color = colors.textMuted,
                fontSize = 11.5.sp
            )
        }
    }
}

@Composable
private fun rememberDataUrlCoilModel(source: String?): Any? {
    return remember(source) {
        if (source.isNullOrBlank()) {
            null
        } else if (source.startsWith("data:") && source.contains(";base64,")) {
            val b64 = source.substringAfter(";base64,")
            runCatching { Base64.decode(b64, Base64.DEFAULT) }.getOrNull() ?: source
        } else {
            source
        }
    }
}
