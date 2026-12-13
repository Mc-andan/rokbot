package dev.rokbot.app.ui.chat

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import coil3.compose.AsyncImage
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.local.DraftAttachment
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.SuggestionsResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.InsetDivider
import dev.rokbot.app.ui.components.InsetGroup
import dev.rokbot.app.ui.components.InsetNavRow
import dev.rokbot.app.ui.components.ShimmerBox
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.design.tokens.RokBotType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID

data class ComposerAttachmentItem(
    val id: String = UUID.randomUUID().toString(),
    val localUri: String,
    val name: String,
    val size: Long = 0L,
    val progress: Float = 0f,
    val committedPath: String? = null,
    val error: String? = null
)

data class QuoteState(
    val entryId: String,
    val excerpt: String
)

@Composable
fun ComposerBar(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String? = null,
    isRunning: Boolean,
    textValue: TextFieldValue,
    onTextChange: (TextFieldValue) -> Unit,
    quote: QuoteState?,
    onClearQuote: () -> Unit,
    attachments: List<ComposerAttachmentItem>,
    onAddAttachment: (Uri) -> Unit,
    onRemoveAttachment: (String) -> Unit,
    suggestions: SuggestionsResponse?,
    isSuggestionsLoading: Boolean,
    suggestionsDismissed: Boolean,
    onDismissSuggestions: () -> Unit,
    onTapSuggestion: (String, List<String>) -> Unit,
    inlineCompletion: String,
    onAcceptInlineCompletion: () -> Unit,
    onSend: () -> Unit,
    onStopRun: () -> Unit,
    onOpenVoiceCall: () -> Unit,
    focusRequester: FocusRequester,
    repository: ChatRepository
) {
    val colors = RokBotPalette
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()

    var showAttachSheet by remember { mutableStateOf(false) }
    var isDictating by remember { mutableStateOf(false) }
    var isTranscribing by remember { mutableStateOf(false) }
    var dictationJob by remember { mutableStateOf<Job?>(null) }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
        uris.forEach(onAddAttachment)
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        uris.forEach(onAddAttachment)
    }
    var cameraUri by remember { mutableStateOf<Uri?>(null) }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) {
            cameraUri?.let(onAddAttachment)
        }
    }

    val micPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            isDictating = true
        }
    }

    LaunchedEffect(isDictating) {
        if (isDictating) {
            dictationJob = scope.launch(Dispatchers.IO) {
                val pcmBytes = recordPcm16(sampleRate = 16_000, keepRecording = { isDictating })
                if (pcmBytes.isNotEmpty()) {
                    withContext(Dispatchers.Main) { isTranscribing = true }
                    val wav = wrapWavHeader(pcmBytes, 16_000)
                    runCatching { repository.api.transcribeAudio(wav, "audio/wav") }
                        .onSuccess { res ->
                            withContext(Dispatchers.Main) {
                                if (res.text.isNotBlank()) {
                                    val combined = if (textValue.text.isBlank()) res.text else "${textValue.text.trimEnd()} ${res.text}"
                                    onTextChange(TextFieldValue(combined, TextRange(combined.length)))
                                }
                            }
                        }
                    withContext(Dispatchers.Main) { isTranscribing = false }
                }
            }
        } else {
            dictationJob = null
        }
    }

    // Detect @ or / mention triggers
    val activeTrigger = remember(textValue.text) {
        val lastToken = textValue.text.substringAfterLast(' ').substringAfterLast('\n')
        when {
            lastToken.startsWith("@") -> "@" to lastToken.drop(1)
            lastToken.startsWith("/") -> "/" to lastToken.drop(1)
            else -> null
        }
    }

    // Prioritize this group's member Bots first for @ autocomplete & quick-mention chips
    val groupMemberIds = remember(agent.isGroup, agent.memberIds) {
        if (agent.isGroup) agent.memberIds.toSet() else emptySet()
    }
    val groupMembers = remember(agent.isGroup, agent.memberIds, allAgents) {
        if (!agent.isGroup) emptyList()
        else agent.memberIds.mapNotNull { id -> allAgents.find { it.id == id } }
    }
    val orderedMentionAgents = remember(agent.isGroup, agent.memberIds, allAgents) {
        val nonGroup = allAgents.filter { !it.isGroup }
        if (!agent.isGroup || agent.memberIds.isEmpty()) nonGroup
        else {
            val memberSet = agent.memberIds.toSet()
            val membersFirst = agent.memberIds.mapNotNull { id -> nonGroup.find { it.id == id } }
            val others = nonGroup.filterNot { it.id in memberSet }
            membersFirst + others
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.bgPaper)
            .navigationBarsPadding()
            .imePadding()
            .padding(horizontal = 12.dp, vertical = 8.dp)
    ) {
        // @ or / mention popup (group members prioritized first)
        if (activeTrigger != null) {
            MentionSuggestionMenu(
                prefix = activeTrigger.first,
                query = activeTrigger.second,
                agents = orderedMentionAgents,
                allAgents = allAgents,
                gatewayUrl = gatewayUrl,
                groupMemberIds = groupMemberIds,
                onPick = { replacement ->
                    val idx = maxOf(textValue.text.lastIndexOf(' '), textValue.text.lastIndexOf('\n'))
                    val head = if (idx >= 0) textValue.text.substring(0, idx + 1) else ""
                    val updated = "$head$replacement "
                    onTextChange(TextFieldValue(updated, TextRange(updated.length)))
                }
            )
        }

        // Sleek horizontal @Member quick-mention chip strip for Group chats
        if (agent.isGroup && groupMembers.isNotEmpty() && activeTrigger == null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                groupMembers.forEach { member ->
                    val name = member.name.ifBlank { member.id }
                    Surface(
                        onClick = {
                            haptics.tick()
                            val current = textValue.text
                            val prefix = if (current.isEmpty() || current.endsWith(" ") || current.endsWith("\n")) current else "$current "
                            val updated = "$prefix@$name "
                            onTextChange(TextFieldValue(updated, TextRange(updated.length)))
                            runCatching { focusRequester.requestFocus() }
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(start = 4.dp, end = 9.dp, top = 4.dp, bottom = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AgentAvatar(
                                agent = member,
                                allAgents = allAgents,
                                gatewayUrl = gatewayUrl,
                                size = 18.dp
                            )
                            Spacer(Modifier.width(5.dp))
                            Text(
                                text = "@$name",
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }

        // Suggestions bar (above composer when empty & enabled & not dismissed)
        val showSuggestions = textValue.text.isEmpty() && !suggestionsDismissed &&
            (isSuggestionsLoading || (suggestions?.enabled != false && buildChipList(suggestions).isNotEmpty()))
        AnimatedVisibility(visible = showSuggestions) {
            SuggestionsBarRow(
                suggestions = suggestions,
                isLoading = isSuggestionsLoading,
                onTap = onTapSuggestion,
                onDismiss = onDismissSuggestions
            )
        }

        // Quote preview strip
        if (quote != null) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.bgSurface2,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .width(3.dp)
                            .height(22.dp)
                            .background(colors.blueAccent, RoundedCornerShape(2.dp))
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = quote.excerpt,
                        color = colors.textSecondary,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = onClearQuote, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = tr("取消引用", "Clear quote"), tint = colors.textMuted, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }

        // Attachment thumbnails row
        if (attachments.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                attachments.forEach { att ->
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.bgSurface2)
                    ) {
                        AsyncImage(
                            model = att.localUri,
                            contentDescription = att.name,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                        if (att.committedPath == null && att.error == null) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(Color.Black.copy(alpha = 0.4f)),
                                contentAlignment = Alignment.Center
                            ) {
                                CircularProgressIndicator(
                                    progress = { att.progress.coerceIn(0.05f, 1f) },
                                    modifier = Modifier.size(26.dp),
                                    strokeWidth = 2.5.dp,
                                    color = Color.White
                                )
                            }
                        }
                        Surface(
                            onClick = { onRemoveAttachment(att.id) },
                            shape = CircleShape,
                            color = Color.Black.copy(alpha = 0.65f),
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(3.dp)
                                .size(20.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Rounded.Close, contentDescription = "Remove", tint = Color.White, modifier = Modifier.size(13.dp))
                            }
                        }
                    }
                }
            }
        }

        // Main pill composer
        val canSend = (textValue.text.isNotBlank() || attachments.isNotEmpty()) &&
            attachments.all { it.committedPath != null }
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = colors.bgCard,
            border = BorderStroke(RokBotSize.border, colors.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .defaultMinSize(minHeight = 52.dp)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                verticalAlignment = Alignment.Bottom
            ) {
                // Leading + attach button
                Surface(
                    onClick = { showAttachSheet = true },
                    shape = CircleShape,
                    color = colors.bgSurface2,
                    modifier = Modifier.size(36.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.Add,
                            contentDescription = tr("添加附件", "Attach"),
                            tint = colors.textPrimary,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }

                Spacer(Modifier.width(10.dp))

                // Text field with inline ghost completion + swipe-right/Tab accept
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 36.dp)
                        .padding(vertical = 6.dp)
                        .pointerInput(inlineCompletion) {
                            if (inlineCompletion.isNotBlank()) {
                                detectHorizontalDragGestures { _, dragAmount ->
                                    if (dragAmount > 24f) {
                                        onAcceptInlineCompletion()
                                    }
                                }
                            }
                        },
                    contentAlignment = Alignment.CenterStart
                ) {
                    if (textValue.text.isEmpty()) {
                        Text(
                            text = tr("向 ${agent.name} 提问", "Ask ${agent.name}"),
                            color = colors.textMuted,
                            fontSize = RokBotType.inputSize,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    } else if (inlineCompletion.isNotBlank() && textValue.selection.end == textValue.text.length) {
                        Text(
                            text = textValue.text + inlineCompletion,
                            color = colors.textMuted,
                            fontSize = RokBotType.inputSize,
                            maxLines = 6
                        )
                    }

                    BasicTextField(
                        value = textValue,
                        onValueChange = onTextChange,
                        textStyle = TextStyle(
                            color = colors.textPrimary,
                            fontSize = RokBotType.inputSize,
                            lineHeight = 21.sp
                        ),
                        cursorBrush = SolidColor(colors.blueAccent),
                        maxLines = 6,
                        modifier = Modifier
                            .fillMaxWidth()
                            .focusRequester(focusRequester)
                            .onPreviewKeyEvent { ev ->
                                if (ev.key == Key.Tab && inlineCompletion.isNotBlank()) {
                                    onAcceptInlineCompletion()
                                    true
                                } else false
                            }
                    )
                }

                Spacer(Modifier.width(8.dp))

                // Trailing controls: Send / (Stop + Voice Call) / (Mic + Voice Call)
                when {
                    textValue.text.isNotBlank() || attachments.isNotEmpty() -> {
                        Surface(
                            onClick = { if (canSend) onSend() },
                            shape = CircleShape,
                            color = if (canSend) colors.accent else colors.bgSurface2,
                            modifier = Modifier.size(36.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Rounded.ArrowUpward,
                                    contentDescription = tr("发送", "Send"),
                                    tint = if (canSend) colors.accentText else colors.textMuted,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                    }
                    isRunning -> {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    onStopRun()
                                },
                                shape = CircleShape,
                                color = colors.accent,
                                modifier = Modifier.size(36.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.Stop,
                                        contentDescription = tr("停止", "Stop"),
                                        tint = colors.accentText,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    onOpenVoiceCall()
                                },
                                shape = CircleShape,
                                color = colors.bgSurface2,
                                modifier = Modifier.size(36.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.GraphicEq,
                                        contentDescription = tr("语音通话", "Voice call"),
                                        tint = colors.textPrimary,
                                        modifier = Modifier.size(20.dp)
                                    )
                                }
                            }
                        }
                    }
                    else -> {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    if (isDictating) {
                                        isDictating = false
                                    } else {
                                        val ok = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                                        if (ok) isDictating = true else micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                    }
                                },
                                shape = CircleShape,
                                color = if (isDictating) colors.danger else colors.bgSurface2,
                                modifier = Modifier.size(36.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    if (isTranscribing) {
                                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                    } else {
                                        Icon(
                                            imageVector = if (isDictating) Icons.Rounded.Stop else Icons.Rounded.Mic,
                                            contentDescription = tr("语音输入", "Dictate"),
                                            tint = if (isDictating) Color.White else colors.textPrimary,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                            }
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    onOpenVoiceCall()
                                },
                                shape = CircleShape,
                                color = colors.accent,
                                modifier = Modifier.size(36.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.GraphicEq,
                                        contentDescription = tr("语音通话", "Voice call"),
                                        tint = colors.accentText,
                                        modifier = Modifier.size(20.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAttachSheet) {
        ModalBottomSheet(
            onDismissRequest = { showAttachSheet = false },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                InsetGroup {
                    InsetNavRow(
                        title = tr("照片图库", "Photos"),
                        leadingIcon = Icons.Rounded.PhotoLibrary,
                        onClick = {
                            showAttachSheet = false
                            photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("拍照", "Camera"),
                        leadingIcon = Icons.Rounded.PhotoCamera,
                        onClick = {
                            showAttachSheet = false
                            val values = ContentValues().apply {
                                put(MediaStore.Images.Media.DISPLAY_NAME, "rokbot_${System.currentTimeMillis()}.jpg")
                                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                            }
                            val photoUri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                            if (photoUri != null) {
                                cameraUri = photoUri
                                runCatching { cameraLauncher.launch(photoUri) }
                            }
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("文件", "Files"),
                        leadingIcon = Icons.Rounded.AttachFile,
                        onClick = {
                            showAttachSheet = false
                            filePicker.launch(arrayOf("*/*"))
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("资料库文件", "Library file"),
                        leadingIcon = Icons.Rounded.FolderOpen,
                        onClick = {
                            showAttachSheet = false
                            NativeActivityLauncher.launchLibrary(context, agent.id)
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("语音通话", "Voice call"),
                        leadingIcon = Icons.Rounded.Call,
                        onClick = {
                            showAttachSheet = false
                            onOpenVoiceCall()
                        }
                    )
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}

@Composable
private fun SuggestionsBarRow(
    suggestions: SuggestionsResponse?,
    isLoading: Boolean,
    onTap: (String, List<String>) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val chips = remember(suggestions) { buildChipList(suggestions) }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(34.dp)
            .padding(bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = Icons.Rounded.AutoAwesome,
            contentDescription = null,
            tint = colors.blueAccent,
            modifier = Modifier.size(16.dp).padding(end = 2.dp)
        )
        Spacer(Modifier.width(4.dp))

        if (isLoading && chips.isEmpty()) {
            Row(
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                repeat(3) {
                    ShimmerBox(modifier = Modifier.width(86.dp).height(26.dp))
                }
            }
        } else {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                chips.forEachIndexed { idx, chip ->
                    var visible by remember(chip) { mutableStateOf(false) }
                    LaunchedEffect(chip) {
                        delay(idx * RokBotMotion.chipStaggerMs.toLong())
                        visible = true
                    }
                    val alpha by animateFloatAsState(
                        targetValue = if (visible) 1f else 0f,
                        animationSpec = tween(RokBotMotion.chipFadeInMs),
                        label = "chip_fade"
                    )
                    Surface(
                        onClick = { onTap(chip, chips) },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border),
                        modifier = Modifier
                            .alpha(alpha)
                            .height(26.dp)
                            .widthIn(max = 200.dp)
                    ) {
                        Box(
                            modifier = Modifier.padding(horizontal = 10.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = chip,
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }

        IconButton(onClick = onDismiss, modifier = Modifier.size(26.dp)) {
            Icon(Icons.Rounded.Close, contentDescription = tr("关闭建议", "Dismiss suggestions"), tint = colors.textMuted, modifier = Modifier.size(15.dp))
        }
    }
}

private fun buildChipList(res: SuggestionsResponse?): List<String> {
    if (res == null || !res.enabled) return emptyList()
    val ordered = linkedSetOf<String>()
    res.quickPhrases.forEach { if (it.text.isNotBlank()) ordered.add(it.text) }
    res.aiSuggestions.take(3).forEach { if (it.isNotBlank()) ordered.add(it) }
    res.frequentSuggestions.forEach { if (it.isNotBlank()) ordered.add(it) }
    if (ordered.isEmpty()) {
        res.items.forEach { if (it.text.isNotBlank()) ordered.add(it.text) }
        res.suggestions.forEach { if (it.isNotBlank()) ordered.add(it) }
    }
    return ordered.toList()
}

@Composable
private fun MentionSuggestionMenu(
    prefix: String,
    query: String,
    agents: List<AgentSummary>,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    groupMemberIds: Set<String>,
    onPick: (String) -> Unit
) {
    val colors = RokBotPalette
    val agentCandidates = remember(prefix, query, agents) {
        if (prefix == "@") {
            agents.filter { it.name.contains(query, ignoreCase = true) || it.id.contains(query, ignoreCase = true) }
                .take(6)
        } else emptyList()
    }
    val commandCandidates = remember(prefix, query) {
        if (prefix != "@") {
            listOf(
                "/compact" to "Compact context",
                "/fresh" to "Start fresh conversation",
                "/computer" to "Open computer viewer",
                "/search" to "Search conversation"
            ).filter { it.first.contains(query, ignoreCase = true) }
        } else emptyList()
    }
    if (prefix == "@" && agentCandidates.isEmpty()) return
    if (prefix != "@" && commandCandidates.isEmpty()) return

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = 4.dp,
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 6.dp)
    ) {
        Column {
            if (prefix == "@") {
                agentCandidates.forEach { bot ->
                    val token = "@${bot.name.ifBlank { bot.id }}"
                    val isMember = bot.id in groupMemberIds
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPick(token) }
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        AgentAvatar(
                            agent = bot,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            size = 22.dp
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(token, color = colors.textPrimary, fontWeight = FontWeight.Medium, fontSize = 14.sp)
                        if (isMember) {
                            Spacer(Modifier.width(6.dp))
                            Surface(
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                color = colors.blueAccent.copy(alpha = 0.14f)
                            ) {
                                Text(
                                    text = tr("群成员", "Member"),
                                    color = colors.blueAccent,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp)
                                )
                            }
                        }
                        if (bot.title.isNotBlank()) {
                            Spacer(Modifier.width(8.dp))
                            Text(bot.title, color = colors.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            } else {
                commandCandidates.forEach { (token, desc) ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPick(token) }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(token, color = colors.textPrimary, fontWeight = FontWeight.Medium, fontSize = 14.sp)
                        if (desc.isNotBlank()) {
                            Spacer(Modifier.width(10.dp))
                            Text(desc, color = colors.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

@SuppressLint("MissingPermission")
private suspend fun recordPcm16(sampleRate: Int, keepRecording: () -> Boolean): ByteArray {
    val minBuf = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val recorder = AudioRecord(
        MediaRecorder.AudioSource.MIC,
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(minBuf, sampleRate)
    )
    val out = ByteArrayOutputStream()
    val buf = ByteArray(2048)
    try {
        recorder.startRecording()
        while (kotlinx.coroutines.currentCoroutineContext().isActive && keepRecording()) {
            val read = recorder.read(buf, 0, buf.size)
            if (read > 0) out.write(buf, 0, read)
        }
    } finally {
        runCatching {
            recorder.stop()
            recorder.release()
        }
    }
    return out.toByteArray()
}

private fun wrapWavHeader(pcmData: ByteArray, sampleRate: Int): ByteArray {
    val totalDataLen = pcmData.size + 36
    val byteRate = sampleRate * 2
    val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
        put("RIFF".toByteArray())
        putInt(totalDataLen)
        put("WAVE".toByteArray())
        put("fmt ".toByteArray())
        putInt(16)
        putShort(1.toShort())
        putShort(1.toShort())
        putInt(sampleRate)
        putInt(byteRate)
        putShort(2.toShort())
        putShort(16.toShort())
        put("data".toByteArray())
        putInt(pcmData.size)
    }.array()
    return header + pcmData
}
