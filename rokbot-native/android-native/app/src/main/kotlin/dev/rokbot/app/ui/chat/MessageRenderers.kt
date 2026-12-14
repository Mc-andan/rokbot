package dev.rokbot.app.ui.chat

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.LruCache
import android.view.ViewGroup
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.AnnotatedString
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
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.remote.StreamRequestSpec
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.AuthorTintScope
import dev.rokbot.app.ui.components.BotHues
import dev.rokbot.app.ui.components.LocalAuthorTint
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.RokBotHaptics
import dev.rokbot.app.ui.components.RokBotLivingAvatar
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotSandTokens
import dev.rokbot.app.ui.theme.SandChatType
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.nativeapp.ImageViewerMath
import dev.rokbot.nativeapp.ZoomImageView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

data class LinkLiftResult(
    val displayContent: String,
    val urls: List<String>,
    val omitEmptyBubble: Boolean
)

/**
 * Strips a trailing external URL from [raw] when link preview cards will render below,
 * and signals [omitEmptyBubble] when the message is a lone link.
 */
fun applyLinkLift(raw: String, isStreaming: Boolean): LinkLiftResult {
    if (isStreaming || raw.isBlank() || (!raw.contains("http://") && !raw.contains("https://"))) {
        return LinkLiftResult(displayContent = raw, urls = emptyList(), omitEmptyBubble = false)
    }
    val urls = extractExternalUrls(raw, maxCount = 3)
    if (urls.isEmpty()) {
        return LinkLiftResult(displayContent = raw, urls = emptyList(), omitEmptyBubble = false)
    }
    var trimmed = raw.trimEnd()
    val lastUrl = urls.last()
    val mdSelfLink = "[$lastUrl]($lastUrl)"
    val stripped = when {
        trimmed.endsWith(mdSelfLink) -> trimmed.removeSuffix(mdSelfLink).trimEnd()
        trimmed.endsWith("<$lastUrl>") -> trimmed.removeSuffix("<$lastUrl>").trimEnd()
        trimmed.endsWith(lastUrl) -> trimmed.removeSuffix(lastUrl).trimEnd()
        else -> trimmed
    }
    return LinkLiftResult(
        displayContent = stripped,
        urls = urls,
        omitEmptyBubble = stripped.isBlank()
    )
}

/**
 * Computes continuous asymmetric bubble corners:
 * 20.dp outer corners, 8.dp tucked inner corners along the sender edge for multi-message runs.
 */
fun computeBubbleShape(
    isUser: Boolean,
    isSameRunAsPrev: Boolean,
    isSameRunAsNext: Boolean
): RoundedCornerShape {
    val outer = 20.dp
    val tucked = 8.dp
    return if (isUser) {
        RoundedCornerShape(
            topStart = outer,
            bottomStart = outer,
            topEnd = if (isSameRunAsPrev) tucked else outer,
            bottomEnd = if (isSameRunAsNext) tucked else outer
        )
    } else {
        RoundedCornerShape(
            topEnd = outer,
            bottomEnd = outer,
            topStart = if (isSameRunAsPrev) tucked else outer,
            bottomStart = if (isSameRunAsNext) tucked else outer
        )
    }
}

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
    isGroupChat: Boolean = false,
    quotedPreview: String? = null,
    quotedAuthor: String? = null,
    onClickQuote: (() -> Unit)? = null,
    onClickGroupMember: ((AgentSummary?, String) -> Unit)? = null,
    onClickBotChip: ((AgentSummary) -> Unit)? = null,
    onClickAgentAttribution: ((peerAgentId: String, peerAgent: AgentSummary?, peerName: String) -> Unit)? = null,
    onOpenVoiceMemoTranscript: ((AttachmentRef, String?) -> Unit)? = null,
    isSameRunAsPrev: Boolean = false,
    isSameRunAsNext: Boolean = false,
    showLinkPreviews: Boolean = true
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val botTint = LocalBotTint.current
    val findHighlights = LocalChatFindHighlights.current

    val speakerBot = remember(item.author?.id, item.senderName, allAgents, isGroupChat, item.isUser) {
        if (!isGroupChat || item.isUser) null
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
    val sendingAlpha = if (item.localStatus == "sending" || item.localStatus == "queued") 0.65f else 1f
    val bubbleShape = remember(item.isUser, isSameRunAsPrev, isSameRunAsNext) {
        computeBubbleShape(item.isUser, isSameRunAsPrev, isSameRunAsNext)
    }

    // Inter-Bot attribution target (fromAgent takes precedence, else toAgent)
    val attributionInfo = remember(item.fromAgent, item.fromAgentName, item.toAgent, item.senderName, allAgents) {
        val fromRef = item.fromAgent
        val toRef = item.toAgent
        when {
            fromRef != null && fromRef.id.isNotBlank() -> {
                val peer = allAgents.find { it.id == fromRef.id }
                val name = peer?.name?.takeIf { it.isNotBlank() }
                    ?: item.fromAgentName?.takeIf { it.isNotBlank() }
                    ?: item.senderName?.takeIf { it.isNotBlank() }
                    ?: fromRef.id
                Triple(true, fromRef.id, peer to name)
            }
            toRef != null && toRef.id.isNotBlank() -> {
                val peer = allAgents.find { it.id == toRef.id }
                val name = peer?.name?.takeIf { it.isNotBlank() } ?: toRef.id
                Triple(false, toRef.id, peer to name)
            }
            else -> null
        }
    }

    AuthorTintScope(speakerAgent = speakerBot, enabled = isGroupChat && !item.isUser && speakerBot != null) {
        val authorTint = LocalAuthorTint.current
        val bubbleColor = when {
            item.isUser && botTint.enabled -> botTint.strong
            item.isUser -> colors.userBubble
            else -> colors.assistantBubble
        }
        val textColor = when {
            item.isUser && botTint.enabled -> botTint.onSolid
            item.isUser -> colors.userBubbleText
            else -> colors.assistantBubbleText
        }

        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = if (item.isUser) Alignment.End else Alignment.Start
        ) {
            // Centered inter-bot attribution line ("消息来自 [xs avatar Bot]" / "联系了 [xs avatar Bot]")
            if (attributionInfo != null) {
                val (isFrom, peerId, peerPair) = attributionInfo
                val (peerAgent, peerName) = peerPair
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 6.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Surface(
                        onClick = { onClickAgentAttribution?.invoke(peerId, peerAgent, peerName) },
                        enabled = onClickAgentAttribution != null,
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = sand.quaternaryFill
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Text(
                                text = if (isFrom) tr("消息来自", "From") else tr("联系了", "Contacted"),
                                color = colors.textMuted,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Medium
                            )
                            if (peerAgent != null) {
                                AgentAvatar(
                                    agent = peerAgent,
                                    allAgents = allAgents,
                                    gatewayUrl = gatewayUrl,
                                    size = 16.dp,
                                    showRunningDot = false
                                )
                            } else {
                                RokBotLivingAvatar(
                                    id = peerId,
                                    size = 16.dp
                                )
                            }
                            Text(
                                text = peerName,
                                color = colors.textPrimary,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            // Muted / author-tinted sender name above the bubble
            if (showGroupAuthor && !item.isUser && !authorDisplayName.isNullOrBlank()) {
                Text(
                    text = authorDisplayName,
                    color = authorTint?.strong ?: colors.textSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .padding(start = if (renderGroupAvatarGutter) 36.dp else 4.dp, bottom = 3.dp)
                        .then(
                            if (onClickGroupMember != null) {
                                Modifier.clickable { onClickGroupMember(speakerBot, authorDisplayName) }
                            } else Modifier
                        )
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = if (item.isUser) Arrangement.End else Arrangement.Start,
                verticalAlignment = if (renderGroupAvatarGutter) Alignment.Bottom else Alignment.Top
            ) {
                if (renderGroupAvatarGutter) {
                    if (showGroupAuthor) {
                        Box(
                            modifier = Modifier
                                .padding(end = 8.dp, bottom = 2.dp)
                                .clip(CircleShape)
                                .then(
                                    if (onClickGroupMember != null) {
                                        Modifier.clickable {
                                            onClickGroupMember(speakerBot, authorDisplayName ?: speakerBot?.name ?: "")
                                        }
                                    } else Modifier
                                )
                        ) {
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

                val hasQuote = !item.replyTo.isNullOrBlank() && !quotedPreview.isNullOrBlank()
                val hasEditedBadge = item.editedAtMs != null && item.editedAtMs > 0L
                val linkLift = remember(item.content, item.isStreaming, showLinkPreviews) {
                    if (showLinkPreviews) applyLinkLift(item.content, item.isStreaming)
                    else LinkLiftResult(item.content, emptyList(), false)
                }
                val displayContent = linkLift.displayContent
                val imageAttachments = remember(item.attachments) { item.attachments.filter { isImageAttachment(it) } }
                val nonImageAttachments = remember(item.attachments) { item.attachments.filterNot { isImageAttachment(it) } }
                val hasAudioAttachment = remember(nonImageAttachments) { nonImageAttachments.any { isAudioAttachment(it) } }
                val suppressVoiceMemoText = item.voiceMemo && hasAudioAttachment

                val hasTextBubble = if (suppressVoiceMemoText && !hasQuote && !hasEditedBadge) {
                    false
                } else if (linkLift.omitEmptyBubble && !hasQuote && !hasEditedBadge) {
                    false
                } else {
                    (!suppressVoiceMemoText && displayContent.isNotBlank()) || hasQuote || hasEditedBadge || item.attachments.isEmpty() || item.isStreaming
                }

                BoxWithConstraints(
                    modifier = if (renderGroupAvatarGutter) Modifier.weight(1f, fill = false) else Modifier.fillMaxWidth()
                ) {
                    val gutterGatedMax = (maxWidth - 44.dp).coerceAtLeast(180.dp)
                    val ninetyPctMax = maxWidth * 0.90f
                    val bubbleMaxWidth = minOf(gutterGatedMax, ninetyPctMax)

                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = if (item.isUser) Alignment.End else Alignment.Start
                    ) {
                        // ReplyQuote OUTSIDE above bubble (4.dp gap, 252.dp maxWidth)
                        if (hasQuote) {
                            ReplyQuotePill(
                                author = quotedAuthor,
                                excerpt = quotedPreview!!,
                                accentColor = if (botTint.enabled) botTint.strong else sand.blueAccent,
                                onClick = onClickQuote,
                                modifier = Modifier.widthIn(max = 252.dp)
                            )
                            Spacer(Modifier.height(4.dp))
                        }

                        // Non-image attachments (files, audio, video) outside above text bubble
                        if (nonImageAttachments.isNotEmpty()) {
                            Box(
                                modifier = (if (!hasTextBubble && imageAttachments.isEmpty()) bubbleModifier else Modifier)
                                    .widthIn(max = bubbleMaxWidth)
                                    .alpha(sendingAlpha)
                            ) {
                                AttachmentListSection(
                                    attachments = nonImageAttachments,
                                    agentId = agentId,
                                    gatewayUrl = gatewayUrl,
                                    repository = repository,
                                    onOpenImage = onOpenImage,
                                    transcriptOverride = item.content.takeIf { it.isNotBlank() },
                                    onOpenVoiceMemoTranscript = onOpenVoiceMemoTranscript
                                )
                            }
                            if (hasTextBubble) {
                                Spacer(Modifier.height(6.dp))
                            }
                        }

                        if (hasTextBubble) {
                            if (item.isUser) {
                                Surface(
                                    shape = bubbleShape,
                                    color = bubbleColor,
                                    modifier = bubbleModifier
                                        .widthIn(max = bubbleMaxWidth)
                                        .alpha(sendingAlpha)
                                ) {
                                    Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                                        if (displayContent.isNotBlank()) {
                                            val findQuery = findHighlights.query.trim()
                                            val isActiveFind = findHighlights.activeEntryId == item.entryId
                                            SandRichInlineText(
                                                raw = displayContent,
                                                style = SandChatType.body(textColor),
                                                textColor = textColor,
                                                allAgents = allAgents,
                                                gatewayUrl = gatewayUrl,
                                                findQuery = findQuery,
                                                isActiveFindEntry = isActiveFind,
                                                activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                                                onClickBotChip = onClickBotChip,
                                                isUserBubble = true
                                            )
                                        }
                                        if (hasEditedBadge) {
                                            Spacer(Modifier.height(3.dp))
                                            Text(
                                                text = tr("已编辑", "Edited"),
                                                color = textColor.copy(alpha = 0.6f),
                                                fontSize = 10.5.sp
                                            )
                                        }
                                    }
                                }
                            } else {
                                // Assistant: extract GFM tables outside text bubble into standalone TableCard!
                                val markdownSource = displayContent
                                val parsedBlocks = remember(markdownSource) { RokBotMarkdownParser.parseBlocks(markdownSource) }
                                val segments = remember(parsedBlocks) { RokBotMarkdownParser.segmentForBubbleAndTables(parsedBlocks) }
                                val findQuery = findHighlights.query.trim()
                                val isActiveFind = findHighlights.activeEntryId == item.entryId

                                if (segments.isEmpty()) {
                                    Surface(
                                        shape = bubbleShape,
                                        color = bubbleColor,
                                        modifier = bubbleModifier
                                            .widthIn(max = bubbleMaxWidth)
                                            .animateContentSize(
                                                animationSpec = tween(
                                                    durationMillis = 200,
                                                    easing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
                                                )
                                            )
                                            .alpha(sendingAlpha)
                                    ) {
                                        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                                            if (hasEditedBadge) {
                                                Text(
                                                    text = tr("已编辑", "Edited"),
                                                    color = textColor.copy(alpha = 0.6f),
                                                    fontSize = 10.5.sp
                                                )
                                            }
                                        }
                                    }
                                } else {
                                    Column(
                                        verticalArrangement = Arrangement.spacedBy(6.dp),
                                        horizontalAlignment = Alignment.Start
                                    ) {
                                        segments.forEachIndexed { segIdx, seg ->
                                            val isLastSeg = segIdx == segments.lastIndex
                                            when (seg) {
                                                is RichSegment.BubbleBlocks -> {
                                                    Surface(
                                                        shape = bubbleShape,
                                                        color = bubbleColor,
                                                        modifier = (if (segIdx == 0) bubbleModifier else Modifier)
                                                            .widthIn(max = bubbleMaxWidth)
                                                            .animateContentSize(
                                                                animationSpec = tween(
                                                                    durationMillis = 200,
                                                                    easing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
                                                                )
                                                            )
                                                            .alpha(sendingAlpha)
                                                    ) {
                                                        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                                                            RokBotMarkdownBlocks(
                                                                blocks = seg.blocks,
                                                                textColor = textColor,
                                                                isStreaming = item.isStreaming && isLastSeg,
                                                                entryId = item.entryId,
                                                                allAgents = allAgents,
                                                                gatewayUrl = gatewayUrl,
                                                                isGroupChat = isGroupChat,
                                                                onClickBotChip = onClickBotChip
                                                            )
                                                            if (hasEditedBadge && isLastSeg) {
                                                                Spacer(Modifier.height(3.dp))
                                                                Text(
                                                                    text = tr("已编辑", "Edited"),
                                                                    color = textColor.copy(alpha = 0.6f),
                                                                    fontSize = 10.5.sp
                                                                )
                                                            }
                                                        }
                                                    }
                                                }
                                                is RichSegment.StandaloneTable -> {
                                                    StandaloneTableCard(
                                                        table = seg.table,
                                                        textColor = textColor,
                                                        findQuery = findQuery,
                                                        isActiveFindEntry = isActiveFind,
                                                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                                                        modifier = (if (segIdx == 0) bubbleModifier else Modifier)
                                                            .widthIn(max = this@BoxWithConstraints.maxWidth)
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // AfterBubbleImages OUTSIDE below bubble (6.dp gap)
                        if (imageAttachments.isNotEmpty()) {
                            if (hasTextBubble || nonImageAttachments.isNotEmpty()) {
                                Spacer(Modifier.height(6.dp))
                            }
                            Box(
                                modifier = (if (!hasTextBubble) bubbleModifier else Modifier)
                                    .widthIn(max = bubbleMaxWidth)
                                    .alpha(sendingAlpha)
                            ) {
                                AttachmentListSection(
                                    attachments = imageAttachments,
                                    agentId = agentId,
                                    gatewayUrl = gatewayUrl,
                                    repository = repository,
                                    onOpenImage = onOpenImage
                                )
                            }
                        }

                        // Link preview cards directly below bubble when message finished streaming
                        if (showLinkPreviews && !item.isStreaming && linkLift.urls.isNotEmpty()) {
                            MessageLinkPreviewsColumn(
                                content = item.content,
                                isStreaming = false,
                                repository = repository,
                                modifier = Modifier
                                    .padding(top = 6.dp)
                                    .widthIn(max = minOf(bubbleMaxWidth, 320.dp))
                            )
                        }

                        if (item.reactions.isNotEmpty()) {
                            MessageReactionBar(
                                reactions = item.reactions,
                                currentUserId = currentUserId,
                                alignEnd = item.isUser,
                                onToggle = onToggleReaction
                            )
                        }

                        if (item.replyCount > 0) {
                            Spacer(Modifier.height(4.dp))
                            Surface(
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                color = colors.bgSurface2,
                                border = BorderStroke(RokBotSize.border, colors.border)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.CallSplit,
                                        contentDescription = null,
                                        tint = if (botTint.enabled) botTint.strong else sand.blueAccent,
                                        modifier = Modifier.size(13.dp)
                                    )
                                    Spacer(Modifier.width(4.dp))
                                    Text(
                                        text = tr("${item.replyCount} 条分支回复", "${item.replyCount} replies"),
                                        color = colors.textSecondary,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Medium
                                    )
                                }
                            }
                        }

                        when (item.localStatus) {
                            "sending" -> {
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
                            }
                            "queued" -> {
                                Row(
                                    modifier = Modifier.padding(top = 3.dp, end = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Schedule,
                                        contentDescription = null,
                                        tint = colors.warning,
                                        modifier = Modifier.size(12.dp)
                                    )
                                    Spacer(Modifier.width(4.dp))
                                    Text(tr("等待网络…", "Queued…"), color = colors.warning, fontSize = 11.sp)
                                }
                            }
                            "failed" -> {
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
            }
        }
    }
}

@Composable
private fun ReplyQuotePill(
    author: String?,
    excerpt: String,
    accentColor: Color,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = sand.quaternaryFill,
        modifier = modifier
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .width(2.5.dp)
                    .height(if (!author.isNullOrBlank()) 28.dp else 18.dp)
                    .background(accentColor, RoundedCornerShape(2.dp))
            )
            Spacer(Modifier.width(8.dp))
            Column(modifier = Modifier.weight(1f, fill = false)) {
                if (!author.isNullOrBlank()) {
                    Text(
                        text = author,
                        color = colors.textSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Text(
                    text = excerpt,
                    color = colors.textSecondary,
                    fontSize = 12.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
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
    val botTint = LocalBotTint.current
    val view = LocalView.current
    val activeAccent = if (botTint.enabled) botTint.strong else colors.blueAccent
    val activeFill = if (botTint.enabled) botTint.pale else colors.blueAccent.copy(alpha = if (colors.isDark) 0.26f else 0.14f)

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
                color = if (mine) activeFill else colors.bgSurface2,
                border = BorderStroke(
                    if (mine) 1.dp else 0.5.dp,
                    if (mine) activeAccent.copy(alpha = 0.55f) else colors.border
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
                        color = if (mine) activeAccent else colors.textSecondary,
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
    mentionTint: Color,
    allAgents: List<AgentSummary> = emptyList(),
    isDark: Boolean = false
): AnnotatedString = buildAnnotatedString {
    val regex = Regex("@[A-Za-z0-9_\\u4E00-\\u9FFF-]+")
    var last = 0
    for (m in regex.findAll(raw)) {
        if (m.range.first > last) {
            withStyle(SpanStyle(color = textColor)) {
                append(raw.substring(last, m.range.first))
            }
        }
        val handle = m.value.drop(1)
        val matched = allAgents.find { it.id.equals(handle, ignoreCase = true) || it.name.equals(handle, ignoreCase = true) }
        val display = matched?.name?.takeIf { it.isNotBlank() }?.let { "@$it" } ?: m.value
        val chipColor = when {
            textColor == Color.White -> Color(0xFF93C5FD)
            matched != null -> BotHues.forAgent(matched, isDark).strong
            else -> mentionTint
        }
        withStyle(
            SpanStyle(
                color = chipColor,
                fontWeight = FontWeight.SemiBold,
                background = textColor.copy(alpha = 0.14f)
            )
        ) {
            append(" $display ")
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
    activeGroupMembers: List<AgentSummary> = emptyList(),
    allAgents: List<AgentSummary> = emptyList(),
    gatewayUrl: String? = null,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val botTint = LocalBotTint.current
    val resolvedLabel = when {
        activeGroupMembers.size == 1 -> {
            val n = activeGroupMembers.first().name.ifBlank { activeGroupMembers.first().id }
            label?.takeIf { it.isNotBlank() }?.let { "$n · $it" } ?: tr("$n 正在回复…", "$n is replying…")
        }
        activeGroupMembers.size > 1 -> {
            tr("${activeGroupMembers.size} 位成员正在推进…", "${activeGroupMembers.size} members working…")
        }
        !label.isNullOrBlank() -> label
        else -> tr("正在一点点推进…", "Working step by step…")
    }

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
            if (activeGroupMembers.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) {
                    activeGroupMembers.take(3).forEach { member ->
                        AgentAvatar(
                            agent = member,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            size = 20.dp,
                            showRunningDot = false
                        )
                    }
                }
            } else {
                RokBotLivingAvatar(
                    id = "working_mini_orb",
                    style = BotAvatarStyle.orb,
                    shapeKey = "blob",
                    baseColor = if (botTint.enabled) botTint.strong else colors.blueAccent,
                    size = 20.dp,
                    isActive = true
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                text = resolvedLabel,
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
    onOpenImage: (String) -> Unit,
    onOpenVoiceMemoTranscript: ((AttachmentRef, String?) -> Unit)? = null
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
        Box(modifier = Modifier.widthIn(max = 292.dp)) {
            AttachmentListSection(
                attachments = listOf(ref),
                agentId = agentId,
                gatewayUrl = gatewayUrl,
                repository = repository,
                onOpenImage = onOpenImage,
                onOpenVoiceMemoTranscript = onOpenVoiceMemoTranscript
            )
        }
    }
}

@Composable
private fun AttachmentListSection(
    attachments: List<AttachmentRef>,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    onOpenImage: (String) -> Unit,
    transcriptOverride: String? = null,
    onOpenVoiceMemoTranscript: ((AttachmentRef, String?) -> Unit)? = null
) {
    val colors = RokBotPalette
    var lightboxGallery by remember { mutableStateOf<Pair<List<MediaLightboxItem>, Int>?>(null) }
    var previewFileRef by remember { mutableStateOf<AttachmentRef?>(null) }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val imageRefs = attachments.filter { isImageAttachment(it) }
        val otherRefs = attachments.filterNot { isImageAttachment(it) }

        if (imageRefs.isNotEmpty()) {
            val resolvedMap = remember(imageRefs) { mutableStateMapOf<Int, Pair<String, Map<String, String>>>() }
            val rows = imageRefs.chunked(2)
            var runningIdx = 0
            rows.forEach { pair ->
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    pair.forEach { img ->
                        val itemIndex = runningIdx++
                        val singleImageModifier = if (imageRefs.size == 1) {
                            val ratio = if (img.width != null && img.height != null && img.width > 0 && img.height > 0) {
                                (img.width.toFloat() / img.height.toFloat()).coerceIn(0.62f, 1.85f)
                            } else {
                                null
                            }
                            Modifier
                                .widthIn(min = 148.dp, max = 272.dp)
                                .then(
                                    if (ratio != null) {
                                        Modifier.aspectRatio(ratio).heightIn(max = 272.dp)
                                    } else {
                                        Modifier.fillMaxWidth().heightIn(min = 124.dp, max = 220.dp)
                                    }
                                )
                        } else {
                            Modifier
                                .weight(1f)
                                .heightIn(min = 110.dp, max = 210.dp)
                        }
                        AttachmentImageCard(
                            ref = img,
                            agentId = agentId,
                            repository = repository,
                            onResolved = { src, headers -> resolvedMap[itemIndex] = src to headers },
                            onOpenImage = { resolvedSrc ->
                                if (imageRefs.size > 1) {
                                    val galleryItems = imageRefs.mapIndexed { idx, refItem ->
                                        val entry = resolvedMap[idx]
                                        MediaLightboxItem(
                                            source = entry?.first ?: (if (idx == itemIndex) resolvedSrc else refItem.dataUrl ?: refItem.resolvedPath.orEmpty()),
                                            name = refItem.resolvedName,
                                            mimeType = refItem.resolvedMime ?: "image/png",
                                            headers = entry?.second ?: emptyMap()
                                        )
                                    }
                                    lightboxGallery = galleryItems to itemIndex
                                } else {
                                    val entry = resolvedMap[itemIndex]
                                    if (entry != null && entry.second.isNotEmpty()) {
                                        lightboxGallery = listOf(
                                            MediaLightboxItem(
                                                source = entry.first,
                                                name = img.resolvedName,
                                                mimeType = img.resolvedMime ?: "image/png",
                                                headers = entry.second
                                            )
                                        ) to 0
                                    } else {
                                        onOpenImage(resolvedSrc)
                                    }
                                }
                            },
                            modifier = singleImageModifier
                        )
                    }
                }
            }
        }

        otherRefs.forEach { ref ->
            when {
                isAudioAttachment(ref) -> {
                    val resolvedTranscript = ref.transcript?.takeIf { it.isNotBlank() }
                        ?: transcriptOverride?.takeIf { it.isNotBlank() }
                    VoiceMemoPellet(
                        ref = ref,
                        agentId = agentId,
                        repository = repository,
                        transcript = resolvedTranscript,
                        initialDurationMs = ref.resolvedDurationMs,
                        peaks = ref.peaks,
                        onOpenTranscript = onOpenVoiceMemoTranscript?.let { cb ->
                            { cb(ref, resolvedTranscript) }
                        }
                    )
                }
                isVideoAttachment(ref) -> {
                    StreamingVideoAttachmentCard(
                        ref = ref,
                        agentId = agentId,
                        repository = repository
                    )
                }
                else -> {
                    val extBadge = ref.resolvedName.substringAfterLast('.', "").uppercase().take(5).ifBlank { "FILE" }
                    val sizeLabel = ref.sizeBytes?.takeIf { it > 0L }?.let(::formatAttachmentBytes)
                    val mimeLabel = ref.resolvedMime?.takeIf {
                        it.isNotBlank() && it != "application/octet-stream" && !it.equals(extBadge, ignoreCase = true)
                    }
                    val metaLine = listOfNotNull(
                        extBadge,
                        sizeLabel ?: mimeLabel
                    ).joinToString(" · ")
                    Surface(
                        onClick = { previewFileRef = ref },
                        shape = RoundedCornerShape(16.dp),
                        color = colors.bgCard,
                        border = BorderStroke(1.dp, colors.border),
                        shadowElevation = if (colors.isDark) 0.dp else 1.dp,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(colors.blueAccent.copy(alpha = 0.12f)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.InsertDriveFile,
                                    contentDescription = null,
                                    tint = colors.blueAccent,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                            Spacer(Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = ref.resolvedName,
                                    color = colors.textPrimary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = metaLine,
                                    color = colors.textMuted,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Spacer(Modifier.width(8.dp))
                            Icon(
                                imageVector = Icons.Rounded.OpenInNew,
                                contentDescription = tr("打开文件", "Open file"),
                                tint = colors.textMuted,
                                modifier = Modifier.size(17.dp)
                            )
                        }
                    }
                }
            }
        }
    }

    lightboxGallery?.let { (items, idx) ->
        MediaLightboxDialog(
            images = items,
            initialIndex = idx,
            onDismiss = { lightboxGallery = null }
        )
    }

    previewFileRef?.let { ref ->
        FilePreviewSheet(
            ref = ref,
            agentId = agentId,
            repository = repository,
            onDismiss = { previewFileRef = null }
        )
    }
}

@Composable
private fun AttachmentImageCard(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    onResolved: (String, Map<String, String>) -> Unit = { _, _ -> },
    onOpenImage: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    var resolvedSource by remember(ref.resolvedPath, ref.dataUrl) { mutableStateOf(ref.dataUrl) }
    var streamHeaders by remember(ref.resolvedPath) { mutableStateOf<Map<String, String>>(emptyMap()) }

    LaunchedEffect(ref.resolvedPath, ref.dataUrl) {
        if (resolvedSource == null) {
            val p = ref.resolvedPath
            if (!p.isNullOrBlank()) {
                if (p.startsWith("http://", true) || p.startsWith("https://", true)) {
                    val spec = repository.api.attachmentStreamSpec(agentId, p)
                    streamHeaders = spec?.headers ?: emptyMap()
                    resolvedSource = spec?.url ?: p
                } else if (p.startsWith("data:", true) || p.startsWith("content://", true) || p.startsWith("file://", true)) {
                    resolvedSource = p
                } else {
                    val dataUrl = runCatching { repository.api.readAttachmentImage(p) }.getOrNull()
                    if (!dataUrl.isNullOrBlank()) {
                        resolvedSource = dataUrl
                    } else {
                        val spec = repository.api.attachmentStreamSpec(agentId, p)
                        if (spec != null) {
                            streamHeaders = spec.headers
                            resolvedSource = spec.url
                        }
                    }
                }
            }
        }
        resolvedSource?.let { onResolved(it, streamHeaders) }
    }

    val model = remember(resolvedSource, streamHeaders) {
        val src = resolvedSource
        if (src != null && streamHeaders.isNotEmpty() && src.startsWith("http", true)) {
            val nh = NetworkHeaders.Builder().apply {
                streamHeaders.forEach { (k, v) -> set(k, v) }
            }.build()
            ImageRequest.Builder(context).data(src).httpHeaders(nh).build()
        } else {
            src
        }
    }

    val colors = RokBotPalette
    val imageShape = RoundedCornerShape(16.dp)
    Box(
        modifier = modifier
            .clip(imageShape)
            .background(colors.bgSurface2)
            .border(RokBotSize.border, colors.border.copy(alpha = 0.65f), imageShape)
            .clickable(enabled = resolvedSource != null) {
                resolvedSource?.let(onOpenImage)
            },
        contentAlignment = Alignment.Center
    ) {
        if (model != null) {
            AsyncImage(
                model = model,
                contentDescription = ref.resolvedName,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        } else {
            CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
        }
    }
}

@androidx.annotation.OptIn(UnstableApi::class)
internal fun createStreamingExoPlayer(
    context: Context,
    uri: Uri,
    headers: Map<String, String>
): ExoPlayer {
    val isHttp = uri.scheme.equals("http", true) || uri.scheme.equals("https", true)
    return if (isHttp) {
        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .apply {
                if (headers.isNotEmpty()) setDefaultRequestProperties(headers)
            }
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(httpFactory))
            .build()
            .apply {
                setMediaItem(MediaItem.fromUri(uri))
                prepare()
            }
    } else {
        ExoPlayer.Builder(context).build().apply {
            setMediaItem(MediaItem.fromUri(uri))
            prepare()
        }
    }
}

internal fun formatDurationSeconds(ms: Long): String {
    val totalSec = (ms.coerceAtLeast(0L) / 1000L).toInt()
    val m = totalSec / 60
    val s = totalSec % 60
    return "$m:${s.toString().padStart(2, '0')}"
}

private fun formatAttachmentBytes(bytes: Long): String {
    if (bytes < 1024L) return "$bytes B"
    val kb = bytes / 1024.0
    if (kb < 1024.0) return String.format("%.1f KB", kb)
    val mb = kb / 1024.0
    return String.format("%.1f MB", mb)
}

private val videoPosterMemoryCache = object : LruCache<String, Bitmap>(24) {}

private suspend fun loadVideoPosterThumbnail(
    context: Context,
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository
): ImageBitmap? = withContext(Dispatchers.IO) {
    val path = ref.resolvedPath?.takeIf { it.isNotBlank() } ?: return@withContext null
    val cacheKey = "$agentId|$path"
    videoPosterMemoryCache.get(cacheKey)?.let { return@withContext it.asImageBitmap() }

    val diskCacheFile = File(context.cacheDir, "video_poster_${cacheKey.hashCode()}.jpg")
    if (diskCacheFile.exists() && diskCacheFile.length() > 0L) {
        val decoded = runCatching { BitmapFactory.decodeFile(diskCacheFile.absolutePath) }.getOrNull()
        if (decoded != null) {
            videoPosterMemoryCache.put(cacheKey, decoded)
            return@withContext decoded.asImageBitmap()
        }
    }

    fun extractFromRetriever(configure: (MediaMetadataRetriever) -> Unit): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            configure(retriever)
            retriever.getFrameAtTime(100_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                ?: retriever.getFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                ?: retriever.frameAtTime
        } catch (_: Throwable) {
            null
        } finally {
            runCatching { retriever.release() }
        }
    }

    var rawBitmap: Bitmap? = when {
        path.startsWith("content://", true) || path.startsWith("file://", true) -> {
            extractFromRetriever { it.setDataSource(context, Uri.parse(path)) }
        }
        File(path).exists() && File(path).canRead() -> {
            extractFromRetriever { it.setDataSource(path) }
        }
        else -> {
            val spec = runCatching { repository.api.attachmentStreamSpec(agentId, path) }.getOrNull()
            var bmp = if (spec != null) {
                extractFromRetriever { it.setDataSource(spec.url, spec.headers) }
            } else {
                null
            }
            if (bmp == null) {
                // Fallback for local/stream endpoints where MediaMetadataRetriever HTTP range seek fails
                val safeName = ref.resolvedName.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "video.mp4" }
                val mediaCache = File(context.cacheDir, "video_src_${cacheKey.hashCode()}_$safeName")
                val hasFile = (mediaCache.exists() && mediaCache.length() > 0L) ||
                    (spec != null && runCatching { repository.api.downloadStreamToFile(spec, mediaCache) }.getOrDefault(false)) ||
                    runCatching {
                        val (bytes, _) = repository.api.readAttachmentBytes(agentId, path)
                        mediaCache.writeBytes(bytes)
                        true
                    }.getOrDefault(false)
                if (hasFile && mediaCache.exists() && mediaCache.length() > 0L) {
                    bmp = extractFromRetriever { it.setDataSource(mediaCache.absolutePath) }
                }
            }
            bmp
        }
    }

    val raw = rawBitmap ?: return@withContext null
    val maxDim = max(raw.width, raw.height)
    val scaled = if (maxDim > 720) {
        val scale = 720f / maxDim.toFloat()
        val w = max(1, (raw.width * scale).roundToInt())
        val h = max(1, (raw.height * scale).roundToInt())
        Bitmap.createScaledBitmap(raw, w, h, true).also {
            if (it !== raw) raw.recycle()
        }
    } else {
        raw
    }

    runCatching {
        FileOutputStream(diskCacheFile).use { out ->
            scaled.compress(Bitmap.CompressFormat.JPEG, 85, out)
        }
    }
    videoPosterMemoryCache.put(cacheKey, scaled)
    scaled.asImageBitmap()
}

internal suspend fun resolvePlaybackSpec(
    context: Context,
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository
): Pair<Uri, Map<String, String>>? {
    val p = ref.resolvedPath?.takeIf { it.isNotBlank() } ?: return null
    if (p.startsWith("content://", true) || p.startsWith("file://", true)) {
        return Uri.parse(p) to emptyMap()
    }
    val localFile = File(p)
    if (localFile.exists() && localFile.canRead()) {
        return Uri.fromFile(localFile) to emptyMap()
    }
    val spec = repository.api.attachmentStreamSpec(agentId, p)
    if (spec != null) {
        return Uri.parse(spec.url) to spec.headers
    }
    return runCatching<Pair<Uri, Map<String, String>>> {
        val (bytes, _) = repository.api.readAttachmentBytes(agentId, p)
        val f = File(context.cacheDir, "media_${p.hashCode()}_${ref.resolvedName.replace(Regex("[^A-Za-z0-9._-]"), "_")}")
        FileOutputStream(f).use { it.write(bytes) }
        Pair(Uri.fromFile(f), emptyMap())
    }.getOrNull()
}

private suspend fun exportAttachmentToMediaStoreOrShare(
    context: Context,
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    saveToGallery: Boolean
): Boolean {
    val p = ref.resolvedPath ?: return false
    val mime = ref.resolvedMime?.takeIf { it.isNotBlank() } ?: inferMimeFromExtension(ref.resolvedName)
    val safeName = ref.resolvedName.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "attachment.bin" }
    val tempFile = File(context.cacheDir, "export_${p.hashCode()}_$safeName")
    val downloaded = withContext(Dispatchers.IO) {
        if (tempFile.exists() && tempFile.length() > 0L) {
            true
        } else {
            val spec = repository.api.attachmentStreamSpec(agentId, p, download = true)
            if (spec != null && repository.api.downloadStreamToFile(spec, tempFile)) {
                true
            } else {
                runCatching {
                    val (bytes, _) = repository.api.readAttachmentBytes(agentId, p)
                    tempFile.writeBytes(bytes)
                    true
                }.getOrDefault(false)
            }
        }
    }
    if (!downloaded || !tempFile.exists()) return false
    if (saveToGallery) {
        val bytes = withContext(Dispatchers.IO) { tempFile.readBytes() }
        return saveMediaBytesToDevice(context, bytes, ref.resolvedName, mime)
    }
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", tempFile)
    val intent = Intent(Intent.ACTION_SEND).apply {
        type = mime
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    context.startActivity(Intent.createChooser(intent, ref.resolvedName))
    return true
}

private fun inferMimeFromExtension(name: String): String {
    val ext = name.substringAfterLast('.', "").lowercase()
    return when (ext) {
        "mp4", "m4v" -> "video/mp4"
        "mov" -> "video/quicktime"
        "webm" -> "video/webm"
        "mp3" -> "audio/mpeg"
        "m4a" -> "audio/mp4"
        "wav" -> "audio/wav"
        "ogg" -> "audio/ogg"
        "aac" -> "audio/aac"
        "pdf" -> "application/pdf"
        "txt", "log" -> "text/plain"
        "md", "markdown" -> "text/markdown"
        "json" -> "application/json"
        "zip" -> "application/zip"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        else -> "application/octet-stream"
    }
}

@Composable
private fun StreamingVideoAttachmentCard(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    var streamSpec by remember(ref.resolvedPath) { mutableStateOf<Pair<Uri, Map<String, String>>?>(null) }
    var posterBitmap by remember(ref.resolvedPath) { mutableStateOf<ImageBitmap?>(null) }
    var loading by remember(ref.resolvedPath) { mutableStateOf(false) }
    var muted by remember { mutableStateOf(false) }
    var fullscreen by remember { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(false) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var playerInstance by remember { mutableStateOf<ExoPlayer?>(null) }

    LaunchedEffect(ref.resolvedPath, agentId) {
        if (posterBitmap == null) {
            posterBitmap = loadVideoPosterThumbnail(context, ref, agentId, repository)
        }
    }

    DisposableEffect(streamSpec) {
        val spec = streamSpec
        if (spec == null) {
            onDispose {}
        } else {
            val player = createStreamingExoPlayer(context, spec.first, spec.second).apply {
                volume = if (muted) 0f else 1f
                playWhenReady = true
            }
            val listener = object : Player.Listener {
                override fun onIsPlayingChanged(playing: Boolean) {
                    isPlaying = playing
                }
                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (player.duration > 0) durationMs = player.duration
                }
            }
            player.addListener(listener)
            playerInstance = player
            onDispose {
                player.removeListener(listener)
                player.release()
                playerInstance = null
            }
        }
    }

    LaunchedEffect(playerInstance, isPlaying) {
        val player = playerInstance ?: return@LaunchedEffect
        while (true) {
            if (player.duration > 0) durationMs = player.duration
            positionMs = player.currentPosition.coerceAtLeast(0L)
            if (!isPlaying) break
            delay(200)
        }
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = Color(0xFF101218),
        border = BorderStroke(1.dp, colors.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column {
            if (streamSpec == null) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(186.dp)
                        .background(Color(0xFF12141A))
                        .clickable(enabled = !loading) {
                            loading = true
                            scope.launch {
                                streamSpec = resolvePlaybackSpec(context, ref, agentId, repository)
                                loading = false
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    posterBitmap?.let { poster ->
                        Image(
                            bitmap = poster,
                            contentDescription = ref.resolvedName,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(
                                Brush.verticalGradient(
                                    colors = listOf(
                                        Color.Black.copy(alpha = if (posterBitmap != null) 0.12f else 0.0f),
                                        Color.Black.copy(alpha = 0.56f)
                                    )
                                )
                            )
                    )
                    Box(
                        modifier = Modifier
                            .size(54.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.46f))
                            .border(1.dp, Color.White.copy(alpha = 0.35f), CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        if (loading) {
                            CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
                        } else {
                            Icon(Icons.Rounded.PlayArrow, contentDescription = tr("播放视频", "Play video"), tint = Color.White, modifier = Modifier.size(30.dp))
                        }
                    }
                }
            } else {
                val activePlayer = playerInstance
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(210.dp)
                ) {
                    if (activePlayer != null) {
                        AndroidView(
                            factory = { ctx ->
                                PlayerView(ctx).apply {
                                    player = activePlayer
                                    useController = false
                                }
                            },
                            update = { pv -> pv.player = activePlayer },
                            modifier = Modifier
                                .fillMaxSize()
                                .clickable {
                                    if (activePlayer.isPlaying) activePlayer.pause() else activePlayer.play()
                                }
                        )
                    }
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(8.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        IconButton(
                            onClick = {
                                muted = !muted
                                activePlayer?.volume = if (muted) 0f else 1f
                            },
                            modifier = Modifier
                                .size(32.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.55f))
                        ) {
                            Icon(
                                imageVector = if (muted) Icons.Rounded.VolumeOff else Icons.Rounded.VolumeUp,
                                contentDescription = "Mute",
                                tint = Color.White,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                        IconButton(
                            onClick = { fullscreen = true },
                            modifier = Modifier
                                .size(32.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.55f))
                        ) {
                            Icon(Icons.Rounded.Fullscreen, contentDescription = "Fullscreen", tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                    }
                }
                if (activePlayer != null && durationMs > 0L) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xFF14161D))
                            .padding(horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(
                            onClick = { if (activePlayer.isPlaying) activePlayer.pause() else activePlayer.play() },
                            modifier = Modifier.size(30.dp)
                        ) {
                            Icon(
                                imageVector = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                contentDescription = "Play/Pause",
                                tint = Color.White,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        Slider(
                            value = (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f),
                            onValueChange = { frac ->
                                val t = (frac * durationMs).toLong()
                                activePlayer.seekTo(t)
                                positionMs = t
                            },
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = "${formatDurationSeconds(positionMs)}/${formatDurationSeconds(durationMs)}",
                            color = Color.White.copy(alpha = 0.8f),
                            fontSize = 10.5.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(0xFF181A22))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = ref.resolvedName,
                    color = Color.White.copy(alpha = 0.85f),
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    val videoSavedMsg = tr("视频已保存", "Video saved")
                    val videoSaveFailedMsg = tr("保存失败", "Save failed")
                    IconButton(
                        onClick = {
                            scope.launch {
                                val ok = exportAttachmentToMediaStoreOrShare(context, ref, agentId, repository, saveToGallery = true)
                                Toast.makeText(
                                    context,
                                    if (ok) videoSavedMsg else videoSaveFailedMsg,
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        },
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(Icons.Rounded.Download, contentDescription = tr("保存", "Save"), tint = Color.White, modifier = Modifier.size(16.dp))
                    }
                    IconButton(
                        onClick = {
                            scope.launch {
                                exportAttachmentToMediaStoreOrShare(context, ref, agentId, repository, saveToGallery = false)
                            }
                        },
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(Icons.Rounded.Share, contentDescription = tr("分享", "Share"), tint = Color.White, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }

    if (fullscreen && playerInstance != null) {
        Dialog(
            onDismissRequest = { fullscreen = false },
            properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
        ) {
            BackHandler { fullscreen = false }
            Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
                AndroidView(
                    factory = { ctx ->
                        PlayerView(ctx).apply {
                            player = playerInstance
                            useController = true
                        }
                    },
                    modifier = Modifier.fillMaxSize()
                )
                IconButton(
                    onClick = { fullscreen = false },
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .statusBarsPadding()
                        .padding(12.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.55f))
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = "Close", tint = Color.White)
                }
            }
        }
    }
}

@Composable
private fun FilePreviewSheet(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    var previewText by remember(ref.resolvedPath) { mutableStateOf<String?>(null) }
    var loadingPreview by remember(ref.resolvedPath) { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    val ext = ref.resolvedName.substringAfterLast('.', "").lowercase()
    val isTextLike = ext in setOf("txt", "md", "markdown", "json", "csv", "log", "xml", "yaml", "yml")
    LaunchedEffect(ref.resolvedPath) {
        val p = ref.resolvedPath
        if (isTextLike && !p.isNullOrBlank()) {
            loadingPreview = true
            previewText = runCatching { repository.api.readAttachmentText(agentId, p).text }.getOrNull()
            loadingPreview = false
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgCard
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(42.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.blueAccent.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Rounded.InsertDriveFile, contentDescription = null, tint = colors.blueAccent)
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = ref.resolvedName,
                        color = colors.textPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = ref.resolvedMime ?: inferMimeFromExtension(ref.resolvedName),
                        color = colors.textMuted,
                        fontSize = 12.sp
                    )
                }
            }

            if (loadingPreview) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
            } else if (!previewText.isNullOrBlank()) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 220.dp)
                ) {
                    Text(
                        text = previewText!!,
                        color = colors.textPrimary,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        modifier = Modifier
                            .verticalScroll(rememberScrollState())
                            .padding(12.dp)
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                val fileSavedMsg = tr("已保存到下载", "Saved to Downloads")
                val fileSaveFailedMsg = tr("保存失败", "Save failed")
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            val ok = exportAttachmentToMediaStoreOrShare(context, ref, agentId, repository, saveToGallery = true)
                            busy = false
                            Toast.makeText(
                                context,
                                if (ok) fileSavedMsg else fileSaveFailedMsg,
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(tr("保存", "Save"))
                }
                Button(
                    enabled = !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            exportAttachmentToMediaStoreOrShare(context, ref, agentId, repository, saveToGallery = false)
                            busy = false
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(tr("打开 / 分享", "Open / Share"))
                }
            }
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
    onDismiss: () -> Unit,
    onRespondWidgetAsync: (suspend (String) -> Result<Unit>)? = null,
    onSubmitFormAsync: (suspend (JsonObject) -> Result<Unit>)? = null,
    onDismissAsync: (suspend () -> Result<Unit>)? = null
) {
    InteractiveFormCard(
        item = item,
        onRespondWidget = onRespondWidget,
        onSubmitForm = onSubmitForm,
        onDismiss = onDismiss,
        onRespondWidgetAsync = onRespondWidgetAsync,
        onSubmitFormAsync = onSubmitFormAsync,
        onDismissAsync = onDismissAsync
    )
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

internal fun prepareViewerImageSource(context: Context, imageSource: String): ZoomImageView.Source? {
    if (imageSource.isBlank()) return null
    if (imageSource.startsWith("http://", ignoreCase = true) || imageSource.startsWith("https://", ignoreCase = true)) {
        return null
    }

    val key = ImageViewerMath.sourceKey(imageSource)
    var reusedExisting = false
    val targetFile: File = runCatching {
        if (imageSource.startsWith("/") || imageSource.startsWith("file://", ignoreCase = true)) {
            val localPath = if (imageSource.startsWith("file://", ignoreCase = true)) {
                Uri.parse(imageSource).path
            } else {
                imageSource
            }
            val file = localPath?.let(::File) ?: return null
            if (!file.exists() || !file.canRead() || file.length() <= 0L) return null
            reusedExisting = true
            return@runCatching file
        }

        val outFile = File(context.cacheDir, "viewer_$key.img")
        if (outFile.exists() && outFile.length() > 0L) {
            reusedExisting = true
            return@runCatching outFile
        }

        val tmp = File.createTempFile("viewer_${key}_", ".tmp", context.cacheDir)
        try {
            if (imageSource.startsWith("data:", ignoreCase = true)) {
                val comma = imageSource.indexOf(',')
                val header = if (comma > 5) imageSource.substring(5, comma).lowercase() else ""
                if (header.isNotEmpty() && !header.startsWith("image/")) {
                    return null
                }
                val payloadStart = ImageViewerMath.base64PayloadStart(imageSource)
                if (payloadStart >= 0) {
                    BufferedOutputStream(FileOutputStream(tmp)).use { out ->
                        ImageViewerMath.decodeBase64(imageSource, payloadStart, out)
                    }
                } else {
                    val idx = imageSource.indexOf("base64,", ignoreCase = true)
                    if (idx < 0) return null
                    val bytes = Base64.decode(imageSource.substring(idx + 7), Base64.DEFAULT)
                    FileOutputStream(tmp).use { it.write(bytes) }
                }
            } else if (imageSource.startsWith("content://", ignoreCase = true)) {
                val uri = Uri.parse(imageSource)
                val mime = runCatching { context.contentResolver.getType(uri) }.getOrNull()
                if (mime != null && !mime.startsWith("image/", ignoreCase = true)) {
                    return null
                }
                val copied = context.contentResolver.openInputStream(uri)?.use { inp ->
                    FileOutputStream(tmp).use { out -> inp.copyTo(out) > 0L }
                } ?: false
                if (!copied) return null
            } else {
                return null
            }

            if (tmp.length() <= 0L) return null
            if (!tmp.renameTo(outFile)) {
                tmp.copyTo(outFile, overwrite = true)
                tmp.delete()
            }
            outFile
        } finally {
            if (tmp.exists()) {
                tmp.delete()
            }
        }
    }.getOrNull() ?: return null

    return runCatching {
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(targetFile.absolutePath, opts)
        if (opts.outWidth <= 0 || opts.outHeight <= 0) {
            if (!reusedExisting) {
                targetFile.delete()
            }
            return null
        }
        val exif = runCatching { ExifInterface(targetFile.absolutePath) }.getOrNull()
        val rot = ImageViewerMath.rotationOf(
            exif?.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
                ?: ExifInterface.ORIENTATION_NORMAL
        )
        ZoomImageView.Source(key, targetFile.absolutePath, opts.outWidth, opts.outHeight, rot)
    }.getOrNull()
}

@Composable
fun FullscreenZoomImageDialog(
    imageSource: String,
    onDismiss: () -> Unit
) {
    MediaLightboxDialog(
        images = listOf(MediaLightboxItem(source = imageSource)),
        initialIndex = 0,
        onDismiss = onDismiss
    )
}

fun isImageAttachment(ref: AttachmentRef): Boolean {
    if (ref.kind == "image") return true
    val mime = ref.resolvedMime?.lowercase().orEmpty()
    if (mime.startsWith("image/")) return true
    val name = ref.resolvedName.lowercase()
    return name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".webp") || name.endsWith(".gif")
}

private fun isAudioAttachment(ref: AttachmentRef): Boolean {
    if (ref.kind == "audio") return true
    val mime = ref.resolvedMime?.lowercase().orEmpty()
    if (mime.startsWith("audio/")) return true
    val name = ref.resolvedName.lowercase()
    return name.endsWith(".mp3") || name.endsWith(".wav") || name.endsWith(".m4a") ||
        name.endsWith(".ogg") || name.endsWith(".aac") || name.endsWith(".flac") || name.endsWith(".opus")
}

private fun isVideoAttachment(ref: AttachmentRef): Boolean {
    if (ref.kind == "video") return true
    val mime = ref.resolvedMime?.lowercase().orEmpty()
    if (mime.startsWith("video/")) return true
    val name = ref.resolvedName.lowercase()
    return name.endsWith(".mp4") || name.endsWith(".mov") || name.endsWith(".webm") ||
        name.endsWith(".mkv") || name.endsWith(".avi") || name.endsWith(".m4v")
}

private fun isVideoOrAudio(ref: AttachmentRef): Boolean = isAudioAttachment(ref) || isVideoAttachment(ref)

fun copyToClipboard(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("RokBot", text))
}

/** Copies image bytes to system clipboard using FileProvider URI (`${packageName}.fileprovider`). */
suspend fun copyImageBytesToClipboard(context: Context, bytes: ByteArray, fileName: String): Boolean =
    withContext(Dispatchers.IO) {
        runCatching {
            val dir = File(context.cacheDir, "shared_images").apply { mkdirs() }
            val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "image.png" }
            val file = File(dir, safeName)
            FileOutputStream(file).use { it.write(bytes) }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return@runCatching false
            cm.setPrimaryClip(ClipData.newUri(context.contentResolver, "RokBot Image", uri))
            true
        }.getOrDefault(false)
    }

/** Saves image/video/file bytes to Android MediaStore (`Pictures/RokBot` or `Downloads/RokBot`). */
suspend fun saveMediaBytesToDevice(
    context: Context,
    bytes: ByteArray,
    fileName: String,
    mimeType: String
): Boolean = withContext(Dispatchers.IO) {
    runCatching {
        val isImage = mimeType.startsWith("image/", ignoreCase = true)
        val isVideo = mimeType.startsWith("video/", ignoreCase = true)
        val collection = when {
            isImage -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
            isVideo -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
            else -> MediaStore.Files.getContentUri("external")
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, fileName.ifBlank { "rokbot_media_${System.currentTimeMillis()}" })
            put(MediaStore.MediaColumns.MIME_TYPE, mimeType.ifBlank { "application/octet-stream" })
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val relDir = when {
                    isImage -> "${Environment.DIRECTORY_PICTURES}/RokBot"
                    isVideo -> "${Environment.DIRECTORY_MOVIES}/RokBot"
                    else -> "${Environment.DIRECTORY_DOWNLOADS}/RokBot"
                }
                put(MediaStore.MediaColumns.RELATIVE_PATH, relDir)
            }
        }
        val uri = context.contentResolver.insert(collection, values) ?: return@runCatching false
        context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return@runCatching false
        true
    }.getOrDefault(false)
}
