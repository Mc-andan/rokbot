package dev.rokbot.app.ui.chat

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.LocalView
import dev.rokbot.app.ui.components.RokBotHaptics
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import coil3.compose.AsyncImage
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.RokBotLivingAvatar
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.nativeapp.ZoomImageView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.io.FileOutputStream

@Composable
fun MessageBubbleView(
    item: NormalizedChatItem.MessageBubble,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    showGroupAuthor: Boolean,
    onRetry: () -> Unit,
    onOpenImage: (String) -> Unit,
    currentUserId: String = "",
    onToggleReaction: ((String) -> Unit)? = null,
    bubbleModifier: Modifier = Modifier,
    allAgents: List<AgentSummary> = emptyList(),
    isGroupChat: Boolean = false
) {
    val colors = RokBotPalette
    val context = LocalContext.current
    val bubbleColor = if (item.isUser) colors.userBubble else colors.assistantBubble
    val textColor = if (item.isUser) colors.userBubbleText else colors.assistantBubbleText
    val sendingAlpha = if (item.localStatus == "sending") 0.6f else 1f

    val speakerBot = remember(item.author?.id, item.senderName, allAgents, showGroupAuthor) {
        if (!showGroupAuthor || item.isUser) null
        else {
            val aid = item.author?.id?.takeIf { it.isNotBlank() }
            (if (aid != null) allAgents.find { it.id == aid } else null)
                ?: item.senderName?.takeIf { it.isNotBlank() }?.let { sn ->
                    allAgents.find { it.name.equals(sn, ignoreCase = true) }
                }
        }
    }
    val authorDisplayName = remember(item.author?.name, item.senderName, speakerBot) {
        speakerBot?.name?.takeIf { it.isNotBlank() }
            ?: item.senderName?.takeIf { it.isNotBlank() }
            ?: item.author?.name?.takeIf { it.isNotBlank() }
    }

    val renderGroupAvatarGutter = (showGroupAuthor || isGroupChat) && !item.isUser

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (item.isUser) Arrangement.End else Arrangement.Start,
        verticalAlignment = Alignment.Top
    ) {
        if (renderGroupAvatarGutter) {
            if (showGroupAuthor) {
                Box(modifier = Modifier.padding(top = 2.dp, end = 8.dp)) {
                    if (speakerBot != null) {
                        AgentAvatar(
                            agent = speakerBot,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            size = 24.dp
                        )
                    } else {
                        RokBotLivingAvatar(
                            id = item.author?.id?.takeIf { it.isNotBlank() } ?: authorDisplayName ?: item.entryId,
                            size = 24.dp
                        )
                    }
                }
            } else {
                Spacer(Modifier.width(32.dp))
            }
        }

        Column(
            modifier = if (renderGroupAvatarGutter) Modifier.weight(1f, fill = false) else Modifier.fillMaxWidth(),
            horizontalAlignment = if (item.isUser) Alignment.End else Alignment.Start
        ) {
            if (showGroupAuthor && !item.isUser && !authorDisplayName.isNullOrBlank()) {
                Text(
                    text = authorDisplayName,
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(start = 4.dp, bottom = 3.dp)
                )
            }

            Surface(
                shape = RoundedCornerShape(RokBotRadius.bubble),
                color = bubbleColor,
                modifier = bubbleModifier
                    .widthIn(max = when {
                        item.isUser -> 300.dp
                        renderGroupAvatarGutter -> 304.dp
                        else -> 336.dp
                    })
                    .alpha(sendingAlpha)
            ) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                    if (item.attachments.isNotEmpty()) {
                        AttachmentListSection(
                            attachments = item.attachments,
                            agentId = agentId,
                            gatewayUrl = gatewayUrl,
                            repository = repository,
                            onOpenImage = onOpenImage
                        )
                        if (item.content.isNotBlank()) {
                            Spacer(Modifier.height(8.dp))
                        }
                    }

                    if (item.content.isNotBlank()) {
                        if (item.isUser) {
                            val userAnnotated = remember(item.content, textColor, colors.blueAccent) {
                                formatUserMentions(item.content, textColor, colors.blueAccent)
                            }
                            Text(
                                text = userAnnotated,
                                fontSize = 16.sp,
                                lineHeight = 22.sp
                            )
                        } else {
                            RokBotMarkdown(
                                content = item.content,
                                textColor = textColor,
                                isStreaming = item.isStreaming
                            )
                        }
                    }
                }
            }

            if (item.reactions.isNotEmpty()) {
                MessageReactionBar(
                    reactions = item.reactions,
                    currentUserId = currentUserId,
                    alignEnd = item.isUser,
                    onToggle = onToggleReaction
                )
            }

            if (item.localStatus == "sending") {
                Row(
                    modifier = Modifier.padding(top = 3.dp, end = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Schedule,
                        contentDescription = null,
                        tint = colors.textMuted,
                        modifier = Modifier.size(12.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(tr("发送中…", "Sending…"), color = colors.textMuted, fontSize = 11.sp)
                }
            } else if (item.localStatus == "failed") {
                Row(
                    modifier = Modifier
                        .padding(top = 4.dp, end = 4.dp)
                        .clickable(onClick = onRetry),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Warning,
                        contentDescription = null,
                        tint = colors.danger,
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = tr("点按重试", "Tap to retry"),
                        color = colors.danger,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
        }
    }
}

/**
 * Persisted reaction pills (`👍 1`, `❤️ 2`) rendered directly under a bubble.
 * Pills the current user already reacted with are highlighted; tapping toggles immediately.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MessageReactionBar(
    reactions: Map<String, List<String>>,
    currentUserId: String,
    alignEnd: Boolean,
    onToggle: ((String) -> Unit)?
) {
    val colors = RokBotPalette
    val view = LocalView.current
    FlowRow(
        modifier = Modifier
            .padding(top = 4.dp, start = 4.dp, end = 4.dp)
            .widthIn(max = 320.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp, if (alignEnd) Alignment.End else Alignment.Start),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        reactions.forEach { (emoji, users) ->
            if (users.isEmpty()) return@forEach
            val mine = currentUserId.isNotBlank() && currentUserId in users
            val popAnim = remember(emoji) { Animatable(0.6f) }
            LaunchedEffect(emoji, users.size, mine) {
                if (popAnim.value >= 1f) popAnim.snapTo(0.86f)
                popAnim.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium))
            }
            val pop = popAnim.value
            Surface(
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = if (mine) colors.blueAccent.copy(alpha = if (colors.isDark) 0.26f else 0.14f) else colors.bgSurface2,
                border = BorderStroke(
                    if (mine) 1.dp else 0.5.dp,
                    if (mine) colors.blueAccent.copy(alpha = 0.55f) else colors.border
                ),
                modifier = Modifier
                    .scale(pop)
                    .clip(RoundedCornerShape(RokBotRadius.pill))
                    .then(
                        if (onToggle != null) {
                            Modifier.clickable {
                                RokBotHaptics.emojiPop(view)
                                onToggle(emoji)
                            }
                        } else Modifier
                    )
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(emoji, fontSize = 14.sp)
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = users.size.toString(),
                        color = if (mine) colors.blueAccent else colors.textSecondary,
                        fontSize = 12.sp,
                        fontWeight = if (mine) FontWeight.SemiBold else FontWeight.Medium
                    )
                }
            }
        }
    }
}

private fun formatUserMentions(
    raw: String,
    textColor: Color,
    mentionTint: Color
) = buildAnnotatedString {
    val regex = Regex("@[A-Za-z0-9_\\u4E00-\\u9FFF-]+")
    var last = 0
    for (m in regex.findAll(raw)) {
        if (m.range.first > last) {
            withStyle(SpanStyle(color = textColor)) {
                append(raw.substring(last, m.range.first))
            }
        }
        withStyle(
            SpanStyle(
                color = if (textColor == Color.White) Color(0xFF93C5FD) else mentionTint,
                fontWeight = FontWeight.SemiBold,
                background = Color.White.copy(alpha = 0.12f)
            )
        ) {
            append(" ${m.value} ")
        }
        last = m.range.last + 1
    }
    if (last < raw.length) {
        withStyle(SpanStyle(color = textColor)) {
            append(raw.substring(last))
        }
    }
}

@Composable
fun WorkingStepPill(
    label: String? = null,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(RokBotRadius.pill),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = if (colors.isDark) 0.dp else 2.dp,
        modifier = modifier
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            RokBotLivingAvatar(
                id = "working_mini_orb",
                style = BotAvatarStyle.orb,
                shapeKey = "blob",
                baseColor = colors.blueAccent,
                size = 20.dp,
                isActive = true
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = label?.takeIf { it.isNotBlank() } ?: tr("正在一点点推进…", "Working step by step…"),
                color = colors.textSecondary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun UserAttachmentTileView(
    item: NormalizedChatItem.UserAttachmentTile,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    onOpenImage: (String) -> Unit
) {
    val ref = remember(item) {
        AttachmentRef(
            path = item.filePath,
            fileName = item.fileName,
            mimeType = item.mimeType
        )
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.End
    ) {
        Surface(
            shape = RoundedCornerShape(RokBotRadius.bubble),
            color = RokBotPalette.userBubble.copy(alpha = 0.9f),
            modifier = Modifier.widthIn(max = 260.dp)
        ) {
            Box(modifier = Modifier.padding(8.dp)) {
                AttachmentListSection(
                    attachments = listOf(ref),
                    agentId = agentId,
                    gatewayUrl = gatewayUrl,
                    repository = repository,
                    onOpenImage = onOpenImage
                )
            }
        }
    }
}

@Composable
private fun AttachmentListSection(
    attachments: List<AttachmentRef>,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    onOpenImage: (String) -> Unit
) {
    val colors = RokBotPalette
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val imageRefs = attachments.filter { isImageAttachment(it) }
        val otherRefs = attachments.filterNot { isImageAttachment(it) }

        if (imageRefs.isNotEmpty()) {
            val rows = imageRefs.chunked(2)
            rows.forEach { pair ->
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    pair.forEach { img ->
                        AttachmentImageCard(
                            ref = img,
                            repository = repository,
                            onOpenImage = onOpenImage,
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 110.dp, max = 210.dp)
                        )
                    }
                }
            }
        }

        otherRefs.forEach { ref ->
            when {
                isVideoOrAudio(ref) -> {
                    Media3AttachmentPlayer(
                        ref = ref,
                        agentId = agentId,
                        repository = repository
                    )
                }
                else -> {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.bgSurface2,
                        border = BorderStroke(RokBotSize.border, colors.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.InsertDriveFile,
                                contentDescription = null,
                                tint = colors.blueAccent,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = ref.resolvedName,
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AttachmentImageCard(
    ref: AttachmentRef,
    repository: ChatRepository,
    onOpenImage: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var resolvedDataUrl by remember(ref.resolvedPath) { mutableStateOf(ref.dataUrl) }
    LaunchedEffect(ref.resolvedPath) {
        if (resolvedDataUrl == null) {
            val p = ref.resolvedPath
            if (!p.isNullOrBlank()) {
                if (p.startsWith("http://") || p.startsWith("https://") || p.startsWith("data:") || p.startsWith("content://")) {
                    resolvedDataUrl = p
                } else {
                    resolvedDataUrl = runCatching { repository.api.readAttachmentImage(p) }.getOrNull()
                }
            }
        }
    }

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(RokBotPalette.bgSurface2)
            .clickable(enabled = resolvedDataUrl != null) {
                resolvedDataUrl?.let(onOpenImage)
            },
        contentAlignment = Alignment.Center
    ) {
        if (resolvedDataUrl != null) {
            AsyncImage(
                model = resolvedDataUrl,
                contentDescription = ref.resolvedName,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        } else {
            CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
        }
    }
}

@Composable
private fun Media3AttachmentPlayer(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    var localUri by remember(ref.resolvedPath) { mutableStateOf<Uri?>(null) }
    var loading by remember { mutableStateOf(false) }

    Surface(
        shape = RoundedCornerShape(12.dp),
        color = colors.bgSurface2,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        if (localUri == null) {
            Row(
                modifier = Modifier
                    .clickable(enabled = !loading) {
                        val p = ref.resolvedPath ?: return@clickable
                        if (p.startsWith("http")) {
                            localUri = Uri.parse(p)
                            return@clickable
                        }
                        loading = true
                    }
                    .padding(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.PlayCircleOutline,
                    contentDescription = null,
                    tint = colors.blueAccent,
                    modifier = Modifier.size(24.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = ref.resolvedName,
                    color = colors.textPrimary,
                    fontSize = 13.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                if (loading) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                }
            }
            LaunchedEffect(loading) {
                if (loading) {
                    val p = ref.resolvedPath
                    if (!p.isNullOrBlank()) {
                        runCatching {
                            val (bytes, _) = repository.api.readAttachmentBytes(agentId, p)
                            val f = File(context.cacheDir, "media_${p.hashCode()}_${ref.resolvedName}")
                            FileOutputStream(f).use { it.write(bytes) }
                            localUri = Uri.fromFile(f)
                        }
                    }
                    loading = false
                }
            }
        } else {
            val uri = localUri!!
            val player = remember(uri) {
                ExoPlayer.Builder(context).build().apply {
                    setMediaItem(MediaItem.fromUri(uri))
                    prepare()
                }
            }
            DisposableEffect(player) {
                onDispose { player.release() }
            }
            val isAudio = (ref.resolvedMime?.startsWith("audio/") == true) ||
                ref.resolvedName.endsWith(".mp3", true) ||
                ref.resolvedName.endsWith(".wav", true) ||
                ref.resolvedName.endsWith(".m4a", true)
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        this.player = player
                        useController = true
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(if (isAudio) 72.dp else 190.dp)
            )
        }
    }
}

@Composable
fun ReasoningCardView(item: NormalizedChatItem.ReasoningCard) {
    val colors = RokBotPalette
    var expanded by remember(item.entryId) { mutableStateOf(false) }
    val sec = item.durationMs?.let { (it / 1000L).coerceAtLeast(1L) }
    val label = when {
        item.isStreaming -> tr("思考中…", "Thinking…")
        sec != null -> tr("已思考 ${sec}s", "Thought for ${sec}s")
        else -> tr("思考过程", "Thought process")
    }

    Column {
        Surface(
            onClick = { expanded = !expanded },
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = colors.toolBubble
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.Psychology,
                    contentDescription = null,
                    tint = colors.textSecondary,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(label, color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                Spacer(Modifier.width(4.dp))
                Icon(
                    imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = null,
                    tint = colors.textMuted,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
        AnimatedVisibility(visible = expanded && item.text.isNotBlank()) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = colors.toolBubble,
                modifier = Modifier
                    .padding(top = 6.dp)
                    .fillMaxWidth(0.9f)
            ) {
                Text(
                    text = item.text,
                    color = colors.textSecondary,
                    fontSize = 13.sp,
                    lineHeight = 18.sp,
                    modifier = Modifier.padding(12.dp)
                )
            }
        }
    }
}

@Composable
fun ToolGroupView(item: NormalizedChatItem.ToolGroup) {
    val colors = RokBotPalette
    var showDetailSheet by remember { mutableStateOf(false) }
    val anyRunning = item.items.any { it.status == "running" }
    val anyError = item.items.any { it.isError }
    val title = if (item.items.size == 1) {
        item.items.first().name
    } else {
        tr("调用了 ${item.items.size} 个工具", "${item.items.size} tool calls")
    }

    Surface(
        onClick = { showDetailSheet = true },
        shape = RoundedCornerShape(14.dp),
        color = colors.toolBubble
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Rounded.Build,
                contentDescription = null,
                tint = if (anyError) colors.danger else colors.textSecondary,
                modifier = Modifier.size(15.dp)
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = title,
                color = colors.textPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false)
            )
            Spacer(Modifier.width(8.dp))
            when {
                anyRunning -> CircularProgressIndicator(modifier = Modifier.size(13.dp), strokeWidth = 2.dp)
                anyError -> Icon(Icons.Rounded.ErrorOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(15.dp))
                else -> Icon(Icons.Rounded.CheckCircleOutline, contentDescription = null, tint = colors.success, modifier = Modifier.size(15.dp))
            }
        }
    }

    if (showDetailSheet) {
        ModalBottomSheet(
            onDismissRequest = { showDetailSheet = false },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 560.dp)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = tr("工具详情", "Tool Details"),
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold
                )
                item.items.forEach { tc ->
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border)
                    ) {
                        Column(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(tc.name, color = colors.textPrimary, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                Text(
                                    text = tc.status,
                                    color = if (tc.isError) colors.danger else colors.textMuted,
                                    fontSize = 12.sp
                                )
                            }
                            if (tc.inputJson.isNotBlank()) {
                                Spacer(Modifier.height(6.dp))
                                Text("Input", color = colors.textMuted, fontSize = 11.sp)
                                Surface(color = colors.bgSurface2, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                                    Text(
                                        text = tc.inputJson,
                                        color = colors.textPrimary,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp,
                                        modifier = Modifier.padding(8.dp)
                                    )
                                }
                            }
                            if (!tc.outputJson.isNullOrBlank()) {
                                Spacer(Modifier.height(6.dp))
                                Text("Output", color = colors.textMuted, fontSize = 11.sp)
                                Surface(color = colors.bgSurface2, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                                    Text(
                                        text = tc.outputJson,
                                        color = if (tc.isError) colors.danger else colors.textPrimary,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp,
                                        modifier = Modifier.padding(8.dp)
                                    )
                                }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }
}

@Composable
fun ApprovalCardView(
    item: NormalizedChatItem.ApprovalCard,
    onResolve: (decision: String) -> Unit
) {
    val colors = RokBotPalette
    var showAlwaysMenu by remember { mutableStateOf(false) }
    var remainingSec by remember(item.expiresAtMs) {
        mutableLongStateOf(item.expiresAtMs?.let { ((it - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L) } ?: -1L)
    }

    LaunchedEffect(item.expiresAtMs, item.status) {
        val exp = item.expiresAtMs ?: return@LaunchedEffect
        if (item.status != "pending") return@LaunchedEffect
        while (true) {
            val rem = ((exp - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L)
            remainingSec = rem
            if (rem <= 0L) break
            delay(1000L)
        }
    }

    val effectiveStatus = if (item.status == "pending" && remainingSec == 0L) "expired" else item.status

    Surface(
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = if (colors.isDark) 0.dp else 3.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        if (effectiveStatus != "pending") {
            val label = when (effectiveStatus) {
                "approved" -> tr("已允许", "Allowed")
                "denied" -> tr("已拒绝", "Denied")
                else -> tr("已过期", "Expired")
            }
            Row(
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = if (effectiveStatus == "approved") Icons.Rounded.CheckCircle else Icons.Rounded.Block,
                    contentDescription = null,
                    tint = if (effectiveStatus == "approved") colors.success else colors.textMuted,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(item.title, color = colors.textPrimary, fontSize = 14.sp, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.width(8.dp))
                Text(label, color = colors.textMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            }
        } else {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = colors.bgSurface2,
                        modifier = Modifier.size(22.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.Terminal,
                                contentDescription = null,
                                tint = colors.textPrimary,
                                modifier = Modifier.size(14.dp)
                            )
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = tr("电脑权限", "Computer"),
                        color = colors.textSecondary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.weight(1f)
                    )
                    if (remainingSec > 0L) {
                        val m = remainingSec / 60L
                        val s = remainingSec % 60L
                        Text(
                            text = "%d:%02d".format(m, s),
                            color = colors.warning,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text(item.title, color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                if (!item.subtitle.isNullOrBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(item.subtitle, color = colors.textSecondary, fontSize = 14.sp)
                }
                if (!item.detail.isNullOrBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.bgSurface2,
                        border = BorderStroke(RokBotSize.border, colors.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = item.detail,
                            color = colors.codeCommand,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        )
                    }
                }
                Spacer(Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box {
                        IconButton(onClick = { showAlwaysMenu = true }) {
                            Icon(Icons.Rounded.MoreHoriz, contentDescription = tr("更多选项", "More options"), tint = colors.textMuted)
                        }
                        DropdownMenu(expanded = showAlwaysMenu, onDismissRequest = { showAlwaysMenu = false }) {
                            DropdownMenuItem(
                                text = { Text(tr("始终允许（24h）", "Always allow (24h)")) },
                                onClick = {
                                    showAlwaysMenu = false
                                    onResolve("always")
                                }
                            )
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    Button(
                        onClick = { onResolve("deny") },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.bgSurface2, contentColor = colors.textPrimary)
                    ) {
                        Text(tr("拒绝", "Deny"), color = colors.textPrimary)
                    }
                    Spacer(Modifier.width(8.dp))
                    Button(
                        onClick = { onResolve("allow-once") },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                    ) {
                        Text(tr("允许一次", "Allow once"), color = colors.accentText)
                    }
                }
            }
        }
    }
}

@Composable
fun FormCardView(
    item: NormalizedChatItem.FormCard,
    onRespondWidget: (String) -> Unit,
    onSubmitForm: (JsonObject) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = if (colors.isDark) 0.dp else 3.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        if (item.resolved) {
            Row(
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Rounded.CheckCircleOutline, contentDescription = null, tint = colors.success, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(item.prompt, color = colors.textPrimary, fontSize = 14.sp, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!item.resolvedSummary.isNullOrBlank()) {
                    Spacer(Modifier.width(8.dp))
                    Text(item.resolvedSummary, color = colors.textMuted, fontSize = 13.sp)
                }
            }
        } else {
            val fieldValues = remember(item.entryId) { mutableStateMapOf<String, String>() }
            var freeText by remember(item.entryId) { mutableStateOf("") }

            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(item.prompt, color = colors.textPrimary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                if (item.formType == "widget") {
                    if (item.options.isNotEmpty()) {
                        item.options.forEach { opt ->
                            OutlinedButton(
                                onClick = { onRespondWidget(opt) },
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                border = BorderStroke(RokBotSize.border, colors.border),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(opt, color = colors.textPrimary)
                            }
                        }
                    } else {
                        OutlinedTextField(
                            value = freeText,
                            onValueChange = { freeText = it },
                            placeholder = { Text(tr("输入回答…", "Type your reply…")) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = onDismiss) { Text(tr("跳过", "Dismiss"), color = colors.textMuted) }
                        if (item.options.isEmpty()) {
                            Button(
                                onClick = { onRespondWidget(freeText) },
                                enabled = freeText.isNotBlank(),
                                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                            ) { Text(tr("提交", "Submit"), color = colors.accentText) }
                        }
                    }
                } else {
                    item.fields.forEach { f ->
                        OutlinedTextField(
                            value = fieldValues[f.id] ?: "",
                            onValueChange = { fieldValues[f.id] = it },
                            label = { Text(if (f.required) "${f.label} *" else f.label) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = onDismiss) { Text(tr("取消", "Dismiss"), color = colors.textMuted) }
                        Button(
                            onClick = {
                                val obj = buildJsonObject {
                                    fieldValues.forEach { (k, v) -> put(k, JsonPrimitive(v)) }
                                }
                                onSubmitForm(obj)
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                        ) { Text(tr("提交", "Submit"), color = colors.accentText) }
                    }
                }
            }
        }
    }
}

@Composable
fun HandoffBannerView(
    item: NormalizedChatItem.HandoffBanner,
    onTakeOver: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.warning.copy(alpha = 0.6f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(Icons.Rounded.Computer, contentDescription = null, tint = colors.warning, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(tr("接管电脑", "Take over computer"), color = colors.textPrimary, fontWeight = FontWeight.SemiBold)
                if (item.reason.isNotBlank()) {
                    Text(item.reason, color = colors.textSecondary, fontSize = 13.sp)
                }
            }
            Button(
                onClick = onTakeOver,
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
            ) {
                Text(tr("打开", "Open"))
            }
        }
    }
}

@Composable
fun SubagentRowView(item: NormalizedChatItem.SubagentRow) {
    val colors = RokBotPalette
    var expanded by remember { mutableStateOf(false) }
    Surface(
        onClick = { expanded = !expanded },
        shape = RoundedCornerShape(12.dp),
        color = colors.toolBubble
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.AccountTree, contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(8.dp))
                Text(item.name, color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                Spacer(Modifier.width(8.dp))
                Text(item.status, color = colors.textMuted, fontSize = 12.sp)
            }
            if (expanded && !item.summary.isNullOrBlank()) {
                Spacer(Modifier.height(6.dp))
                Text(item.summary, color = colors.textSecondary, fontSize = 13.sp)
            }
        }
    }
}

@Composable
fun CompactionDividerView() {
    val colors = RokBotPalette
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        HorizontalDivider(modifier = Modifier.weight(1f), thickness = RokBotSize.divider, color = colors.border)
        Text(
            text = tr("上下文已压缩", "Context compacted"),
            color = colors.textMuted,
            fontSize = 12.sp,
            modifier = Modifier.padding(horizontal = 10.dp)
        )
        HorizontalDivider(modifier = Modifier.weight(1f), thickness = RokBotSize.divider, color = colors.border)
    }
}

@Composable
fun TurnErrorChipView(
    item: NormalizedChatItem.TurnErrorChip,
    onRetry: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.danger.copy(alpha = 0.12f),
        border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.4f))
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(Icons.Rounded.ErrorOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(item.errorText, color = colors.danger, fontSize = 13.sp, modifier = Modifier.weight(1f))
            TextButton(onClick = onRetry) {
                Text(tr("重试", "Retry"), color = colors.danger)
            }
        }
    }
}

@Composable
fun FullscreenZoomImageDialog(
    imageSource: String,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var zoomSource by remember(imageSource) { mutableStateOf<ZoomImageView.Source?>(null) }

    LaunchedEffect(imageSource) {
        zoomSource = withContext(Dispatchers.IO) {
            runCatching {
                val outFile = File(context.cacheDir, "viewer_${imageSource.hashCode()}.img")
                if (imageSource.startsWith("data:")) {
                    val b64 = imageSource.substringAfter("base64,", "")
                    val bytes = Base64.decode(b64, Base64.DEFAULT)
                    FileOutputStream(outFile).use { it.write(bytes) }
                } else if (imageSource.startsWith("content://")) {
                    context.contentResolver.openInputStream(Uri.parse(imageSource))?.use { inp ->
                        FileOutputStream(outFile).use { out -> inp.copyTo(out) }
                    }
                } else {
                    return@runCatching null
                }
                val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(outFile.absolutePath, opts)
                val exif = runCatching { ExifInterface(outFile.absolutePath) }.getOrNull()
                val rot = when (exif?.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                    ExifInterface.ORIENTATION_ROTATE_90 -> 90
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180
                    ExifInterface.ORIENTATION_ROTATE_270 -> 270
                    else -> 0
                }
                ZoomImageView.Source(outFile.absolutePath, outFile.absolutePath, opts.outWidth.coerceAtLeast(1), opts.outHeight.coerceAtLeast(1), rot)
            }.getOrNull()
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            if (zoomSource != null) {
                AndroidView(
                    factory = { ctx ->
                        ZoomImageView(ctx).apply {
                            setListener(object : ZoomImageView.Listener {
                                override fun onSingleTap() = onDismiss()
                                override fun onPage(direction: Int) {}
                            })
                            setSource(zoomSource)
                        }
                    },
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                AsyncImage(
                    model = imageSource,
                    contentDescription = null,
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxSize()
                        .clickable(onClick = onDismiss)
                )
            }
            IconButton(
                onClick = onDismiss,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .statusBarsPadding()
                    .padding(12.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.5f))
            ) {
                Icon(Icons.Rounded.Close, contentDescription = "Close", tint = Color.White)
            }
        }
    }
}

private fun isImageAttachment(ref: AttachmentRef): Boolean {
    if (ref.kind == "image") return true
    val mime = ref.resolvedMime?.lowercase().orEmpty()
    if (mime.startsWith("image/")) return true
    val name = ref.resolvedName.lowercase()
    return name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".webp") || name.endsWith(".gif")
}

private fun isVideoOrAudio(ref: AttachmentRef): Boolean {
    if (ref.kind == "video" || ref.kind == "audio") return true
    val mime = ref.resolvedMime?.lowercase().orEmpty()
    if (mime.startsWith("video/") || mime.startsWith("audio/")) return true
    val name = ref.resolvedName.lowercase()
    return name.endsWith(".mp4") || name.endsWith(".mov") || name.endsWith(".webm") ||
        name.endsWith(".mp3") || name.endsWith(".wav") || name.endsWith(".m4a")
}

fun copyToClipboard(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("RokBot", text))
}
