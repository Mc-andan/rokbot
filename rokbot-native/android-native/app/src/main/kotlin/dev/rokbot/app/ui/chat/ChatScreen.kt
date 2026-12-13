package dev.rokbot.app.ui.chat

import android.media.MediaPlayer
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.ui.draw.blur
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalView
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Reply
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.rememberNestedScrollInteropConnection
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.local.DraftAttachment
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.SearchConversationHit
import dev.rokbot.app.data.remote.HostEventDecoder
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.TimeFormatter
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.nativeapp.AppContextHolder
import dev.rokbot.nativeapp.HostApiClient
import dev.rokbot.nativeapp.Localize
import dev.rokbot.nativeapp.TaskProgressModel
import org.json.JSONObject
import androidx.compose.ui.draw.rotate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.util.Calendar
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToInt

private sealed interface ChatRowModel {
    val key: String

    data class TimestampHeader(override val key: String, val label: String) : ChatRowModel
    data class NewUnreadDivider(override val key: String = "new_divider") : ChatRowModel
    data class EntryRow(
        val item: NormalizedChatItem,
        val showGroupAuthor: Boolean
    ) : ChatRowModel {
        override val key: String get() = item.key
    }
}

@Composable
fun ChatScreen(
    agentId: String,
    repository: ChatRepository,
    gatewayUrl: String?,
    onBack: () -> Unit,
    onOpenBotDetail: (String) -> Unit
) {
    val homeState by repository.homeState.collectAsState()
    val chatState by repository.chatState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val focusRequester = remember { FocusRequester() }

    val agent = remember(homeState.agents, agentId) {
        homeState.agents.find { it.id == agentId } ?: AgentSummary(id = agentId, name = agentId)
    }
    val timeZone = homeState.hostSettings.userTimeZone.takeIf { homeState.hostSettings.userTimeZoneOverride }
    val isRunning = agent.isRunning || agent.isComposingMessage

    // Composer & draft state
    var textValue by remember(agentId) { mutableStateOf(TextFieldValue("")) }
    var quoteState by remember(agentId) { mutableStateOf<QuoteState?>(null) }
    val composerAttachments = remember(agentId) { mutableStateListOf<ComposerAttachmentItem>() }
    var inlineCompletion by remember(agentId) { mutableStateOf("") }
    var completionJob by remember { mutableStateOf<Job?>(null) }
    var draftSaveJob by remember { mutableStateOf<Job?>(null) }

    // UI overlays
    var showMoreMenu by remember { mutableStateOf(false) }
    var showStartFreshConfirm by remember { mutableStateOf(false) }
    var showSearchInChat by remember { mutableStateOf(false) }
    var longPressTarget by remember { mutableStateOf<LongPressTarget?>(null) }
    var highlightEntryId by remember { mutableStateOf<String?>(null) }
    var ttsState by remember { mutableStateOf<String?>(null) } // "loading" | "playing" | null
    var ttsJob by remember { mutableStateOf<Job?>(null) }
    val hostView = LocalView.current
    val currentUserId = remember(homeState.isPaired) { repository.currentUserId() }
    var isMultiSelect by remember { mutableStateOf(false) }
    val selectedIds = remember { mutableStateListOf<String>() }
    var showDeleteConfirmSheet by remember { mutableStateOf(false) }
    var fullscreenImageSource by remember { mutableStateOf<String?>(null) }
    var showVoiceCall by remember { mutableStateOf(false) }
    var voiceTurnSender by remember(agentId) { mutableStateOf<((String) -> Boolean)?>(null) }
    var ttsPlayer by remember { mutableStateOf<MediaPlayer?>(null) }
    var showTaskProgressPopover by remember { mutableStateOf(false) }
    var taskProgressSnapshot by remember(agentId) { mutableStateOf<TaskProgressModel.AgentProgressSnapshot?>(null) }
    var loadingTaskProgress by remember { mutableStateOf(false) }

    LaunchedEffect(showTaskProgressPopover, agentId, isRunning, agent.activeProgress) {
        if (showTaskProgressPopover) {
            loadingTaskProgress = true
            val snap = withContext(Dispatchers.IO) {
                runCatching {
                    val json = HostApiClient.getAgentTaskProgress(context, agentId)
                    TaskProgressModel.parseSnapshot(json)
                }.getOrNull()
            }
            if (snap != null) taskProgressSnapshot = snap
            loadingTaskProgress = false
        }
    }

    // Swipe-left whole-transcript timestamp peek
    val transcriptPeekOffset = remember { Animatable(0f) }
    val maxPeekPx = with(density) { 72.dp.toPx() }
    val edgeExclusionPx = with(density) { 24.dp.toPx() }

    val listState = rememberLazyListState()

    // Open chat & restore draft
    LaunchedEffect(agentId) {
        AppContextHolder.setViewingAgentId(agentId)
        val draft = repository.loadDraft(agentId)
        if (draft != null) {
            textValue = TextFieldValue(draft.text, TextRange(draft.text.length))
            if (!draft.quoteEntryId.isNullOrBlank() && !draft.quoteExcerpt.isNullOrBlank()) {
                quoteState = QuoteState(draft.quoteEntryId, draft.quoteExcerpt)
            }
            runCatching { HostEventDecoder.json.decodeFromString<List<DraftAttachment>>(draft.attachmentsJson) }
                .getOrDefault(emptyList())
                .forEach { da ->
                composerAttachments.add(
                    ComposerAttachmentItem(
                        localUri = da.localUri,
                        name = da.name,
                        size = da.size,
                        progress = if (da.committedPath != null) 1f else 0f,
                        committedPath = da.committedPath
                    )
                )
            }
        }
        repository.openChat(agentId)
    }

    // Close & persist draft on dispose
    DisposableEffect(agentId) {
        onDispose {
            ttsPlayer?.release()
            AppContextHolder.setViewingAgentId(null)
            repository.closeChat()
            val curText = textValue.text
            val curQuote = quoteState
            val curAtts = composerAttachments.map {
                DraftAttachment(it.localUri, it.name, it.size, committedPath = it.committedPath)
            }
            scope.launch {
                repository.saveDraft(agentId, curText, curQuote?.entryId, curQuote?.excerpt, curAtts)
            }
        }
    }

    // Close if agent deleted remotely
    LaunchedEffect(Unit) {
        repository.deletedAgentEvents.collect { deletedId ->
            if (deletedId == agentId) onBack()
        }
    }

    // Debounced draft save (300ms) + inline completion
    fun triggerDraftSave() {
        draftSaveJob?.cancel()
        draftSaveJob = scope.launch {
            delay(300L)
            repository.saveDraft(
                agentId = agentId,
                text = textValue.text,
                quoteEntryId = quoteState?.entryId,
                quoteExcerpt = quoteState?.excerpt,
                attachments = composerAttachments.map {
                    DraftAttachment(it.localUri, it.name, it.size, committedPath = it.committedPath)
                }
            )
        }
    }

    fun onComposerTextChanged(next: TextFieldValue) {
        val textChanged = next.text != textValue.text
        textValue = next
        if (textChanged) {
            inlineCompletion = ""
            repository.api.cancelInlineCompletion()
            completionJob?.cancel()
            triggerDraftSave()
            if (next.text.length >= 6 && next.selection.end == next.text.length) {
                completionJob = scope.launch {
                    delay(360L)
                    val locale = if (Localize.isChinese(context)) "zh" else "en"
                    runCatching { repository.api.fetchInlineCompletion(agentId, next.text, locale) }
                        .onSuccess { res ->
                            if (res.enabled && res.completion.isNotEmpty() && textValue.text == next.text) {
                                inlineCompletion = res.completion
                            }
                        }
                }
            }
        }
    }

    fun stopTts() {
        ttsJob?.cancel()
        ttsJob = null
        runCatching { ttsPlayer?.stop() }
        runCatching { ttsPlayer?.release() }
        ttsPlayer = null
        ttsState = null
    }

    fun readAloud(txt: String) {
        if (txt.isBlank()) return
        stopTts()
        ttsState = "loading"
        ttsJob = scope.launch {
            runCatching {
                val (bytes, _) = repository.api.synthesizeSpeech(txt, agentId = agentId)
                val f = withContext(Dispatchers.IO) {
                    File(context.cacheDir, "tts_${System.currentTimeMillis()}.mp3").also { file ->
                        FileOutputStream(file).use { it.write(bytes) }
                    }
                }
                withContext(Dispatchers.IO) {
                    MediaPlayer().apply {
                        setDataSource(f.absolutePath)
                        prepare()
                    }
                }
            }.onSuccess { player ->
                player.setOnCompletionListener { mp ->
                    runCatching { mp.release() }
                    if (ttsPlayer === mp) {
                        ttsPlayer = null
                        ttsState = null
                    }
                }
                ttsPlayer = player
                player.start()
                ttsState = "playing"
            }.onFailure { err ->
                if (err is kotlinx.coroutines.CancellationException) return@onFailure
                ttsState = null
                RokBotHaptics.reject(hostView)
                Toast.makeText(
                    context,
                    trZh(isZh, "朗读失败：${err.message ?: "未知错误"}", "Read aloud failed: ${err.message ?: "unknown error"}"),
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    fun toggleReaction(entryId: String, emoji: String) {
        if (entryId.startsWith("local-")) return
        scope.launch {
            repository.toggleReaction(agentId, entryId, emoji).onFailure { err ->
                RokBotHaptics.reject(hostView)
                Toast.makeText(
                    context,
                    trZh(isZh, "表情回应失败，已撤销：${err.message ?: ""}", "Reaction failed and was reverted: ${err.message ?: ""}"),
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    /** Retries the turn anchored at [anchor]: re-sends the closest preceding user prompt. */
    fun retryTurn(anchor: NormalizedChatItem) {
        val items = repository.chatState.value.normalizedItems
        val idx = items.indexOfFirst { it.key == anchor.key }
        val head = if (idx >= 0) items.subList(0, idx + 1) else items
        val prevUser = head.lastOrNull { it is NormalizedChatItem.MessageBubble && it.isUser } as? NormalizedChatItem.MessageBubble
        when {
            prevUser == null || (prevUser.content.isBlank() && prevUser.localStatus != "failed") -> {
                RokBotHaptics.reject(hostView)
                Toast.makeText(context, trZh(isZh, "没有可重试的消息", "Nothing to retry"), Toast.LENGTH_SHORT).show()
            }
            prevUser.localStatus == "failed" -> {
                RokBotHaptics.confirm(hostView)
                scope.launch { repository.retryFailedMessage(prevUser.entryId) }
            }
            else -> {
                RokBotHaptics.confirm(hostView)
                Toast.makeText(context, trZh(isZh, "正在重试…", "Retrying…"), Toast.LENGTH_SHORT).show()
                scope.launch {
                    repository.sendMessage(agentId, prevUser.content, emptyList())
                    listState.animateScrollToItem(0)
                }
            }
        }
    }

    fun overlayActionsFor(item: NormalizedChatItem): List<OverlayAction> {
        val bubble = item as? NormalizedChatItem.MessageBubble
        val text = extractItemCopyText(item)
        return buildList {
            if (text.isNotBlank()) add(OverlayActions.Copy)
            if (item.isDeletable && text.isNotBlank()) add(OverlayActions.Reply)
            if (bubble != null && text.isNotBlank()) add(OverlayActions.ReadAloud)
            if (bubble != null && (bubble.localStatus == "failed" || !bubble.isUser)) add(OverlayActions.Retry)
            if (item.isDeletable && !item.entryId.startsWith("local-")) add(OverlayActions.Select)
            if (item.isDeletable) add(OverlayActions.Delete)
        }
    }

    fun isReactable(item: NormalizedChatItem): Boolean =
        item is NormalizedChatItem.MessageBubble && !item.entryId.startsWith("local-") && item.localStatus == null

    // Priority back-stack handling (UX_SPEC §4.6 steps 1-4 before step 6 navigation)
    val actionMenuItem = longPressTarget
    BackHandler(enabled = actionMenuItem != null) { longPressTarget = null }
    BackHandler(enabled = actionMenuItem == null && isMultiSelect) {
        isMultiSelect = false
        selectedIds.clear()
    }
    BackHandler(enabled = actionMenuItem == null && !isMultiSelect && quoteState != null) {
        quoteState = null
        triggerDraftSave()
    }
    BackHandler(enabled = actionMenuItem == null && !isMultiSelect && quoteState == null && showTaskProgressPopover) {
        showTaskProgressPopover = false
    }
    BackHandler(enabled = actionMenuItem == null && !isMultiSelect && quoteState == null && !showTaskProgressPopover && (showDeleteConfirmSheet || showSearchInChat || showStartFreshConfirm)) {
        showDeleteConfirmSheet = false
        showSearchInChat = false
        showStartFreshConfirm = false
    }

    // Build chronological rows with Timestamp separators & NEW divider, then reverse for bottom-anchored LazyColumn
    val displayRowsReversed = remember(chatState.normalizedItems, chatState.initialLastViewedAt, isZh, timeZone, agent.isGroup) {
        val chronological = mutableListOf<ChatRowModel>()
        var lastTs = 0L
        var lastDayKey = -1L
        var lastAuthorId: String? = null
        var insertedNewDivider = false

        for (item in chatState.normalizedItems) {
            val ts = item.timestampMs
            if (ts > 0L) {
                val cal = Calendar.getInstance().apply { timeInMillis = ts }
                val dayKey = cal.get(Calendar.YEAR) * 1000L + cal.get(Calendar.DAY_OF_YEAR)
                if (dayKey != lastDayKey || (lastTs > 0L && ts - lastTs > 15 * 60_000L)) {
                    chronological.add(
                        ChatRowModel.TimestampHeader(
                            key = "ts_${item.key}_$ts",
                            label = TimeFormatter.formatSeparatorTimestamp(ts, isZh, timeZone)
                        )
                    )
                    lastDayKey = dayKey
                }
                lastTs = ts
            }

            if (!insertedNewDivider &&
                chatState.initialLastViewedAt > 0L &&
                ts > chatState.initialLastViewedAt &&
                (item !is NormalizedChatItem.MessageBubble || !item.isUser)
            ) {
                chronological.add(ChatRowModel.NewUnreadDivider())
                insertedNewDivider = true
            }

            val bubble = item as? NormalizedChatItem.MessageBubble
            val authorKey = bubble?.takeIf { !it.isUser }?.let { b ->
                b.author?.id?.takeIf { it.isNotBlank() } ?: b.senderName?.takeIf { it.isNotBlank() }
            }
            val showAuthor = agent.isGroup && bubble != null && !bubble.isUser && authorKey != null && authorKey != lastAuthorId
            lastAuthorId = if (bubble != null && !bubble.isUser) authorKey else null

            chronological.add(ChatRowModel.EntryRow(item, showAuthor))
        }
        chronological.asReversed()
    }

    // Trigger older page load when approaching top (end of reversed LazyColumn)
    val shouldLoadMore by remember {
        derivedStateOf {
            val lastVisible = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
            val total = listState.layoutInfo.totalItemsCount
            total > 0 && lastVisible >= total - 5
        }
    }
    LaunchedEffect(shouldLoadMore, chatState.nextBeforeSeq) {
        if (shouldLoadMore && chatState.nextBeforeSeq != null && !chatState.isLoadingOlder) {
            repository.loadOlderMessages()
        }
    }

    val showJumpToBottom by remember {
        derivedStateOf { listState.firstVisibleItemIndex > 4 }
    }

    val rowsState = rememberUpdatedState(displayRowsReversed)
    suspend fun jumpToEntry(entryId: String) {
        var attempts = 0
        while (true) {
            val idx = rowsState.value.indexOfFirst { row ->
                row is ChatRowModel.EntryRow && (
                    row.item.entryId == entryId ||
                        (row.item is NormalizedChatItem.ToolGroup && row.item.items.any { it.entryId == entryId })
                    )
            }
            if (idx >= 0) {
                listState.animateScrollToItem(idx)
                RokBotHaptics.tick(hostView)
                highlightEntryId = entryId
                delay(1800L)
                if (highlightEntryId == entryId) highlightEntryId = null
                return
            }
            if (repository.chatState.value.nextBeforeSeq == null || attempts >= 8) {
                Toast.makeText(context, trZh(isZh, "未在已加载的记录中找到该消息", "Message not found in loaded history"), Toast.LENGTH_SHORT).show()
                return
            }
            attempts++
            repository.loadOlderMessages()
            delay(120L)
        }
    }

    val overlayShown = longPressTarget != null
    val backdropBlur by animateDpAsState(
        targetValue = if (overlayShown && SupportsBackdropBlur) 12.dp else 0.dp,
        animationSpec = androidx.compose.animation.core.tween(200),
        label = "overlay_backdrop_blur"
    )

    Scaffold(
        containerColor = colors.bgPaper,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        modifier = if (backdropBlur > 0.dp) Modifier.blur(backdropBlur) else Modifier
    ) { _ ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
        ) {
            // Top bar (Normal or Multi-select)
            if (isMultiSelect) {
                MultiSelectTopBar(
                    selectedCount = selectedIds.size,
                    onCancel = {
                        isMultiSelect = false
                        selectedIds.clear()
                    },
                    onSelectAll = {
                        val deletables = chatState.normalizedItems
                            .filter { it.isDeletable && !it.entryId.startsWith("local-") }
                            .map { it.entryId }
                            .take(500)
                        selectedIds.clear()
                        selectedIds.addAll(deletables)
                    },
                    onDeleteClick = {
                        if (selectedIds.isNotEmpty()) showDeleteConfirmSheet = true
                    }
                )
            } else {
                ChatTopBar(
                    agent = agent,
                    allAgents = homeState.agents,
                    gatewayUrl = gatewayUrl,
                    isRunning = isRunning,
                    showTaskPopover = showTaskProgressPopover,
                    onToggleTaskPopover = {
                        RokBotHaptics.tick(hostView)
                        showTaskProgressPopover = !showTaskProgressPopover
                    },
                    onBack = onBack,
                    onOpenDetail = { onOpenBotDetail(agentId) },
                    showMoreMenu = showMoreMenu,
                    onToggleMoreMenu = { showMoreMenu = it },
                    onOpenVoiceCall = {
                        showMoreMenu = false
                        RokBotHaptics.tick(hostView)
                        showVoiceCall = true
                    },
                    onSearchInChat = {
                        showMoreMenu = false
                        showSearchInChat = true
                    },
                    onOpenComputer = {
                        showMoreMenu = false
                        NativeActivityLauncher.launchComputerViewer(context, agentId, agent.name)
                    },
                    onOpenContext = {
                        showMoreMenu = false
                        NativeActivityLauncher.launchBotContext(context, agentId, agent.name)
                    },
                    onOpenTaskProgress = {
                        showMoreMenu = false
                        NativeActivityLauncher.launchTaskProgress(context, agentId, agent.name)
                    },
                    onEnterDeleteMode = {
                        showMoreMenu = false
                        isMultiSelect = true
                        selectedIds.clear()
                    },
                    onStartFresh = {
                        showMoreMenu = false
                        showStartFreshConfirm = true
                    },
                    onToggleNotify = {
                        showMoreMenu = false
                        val next = !agent.notifyOnUpdatesEnabled
                        scope.launch {
                            runCatching { repository.setAgentNotify(agentId, next) }
                                .onSuccess {
                                    RokBotHaptics.tick(hostView)
                                    Toast.makeText(
                                        context,
                                        if (next) trZh(isZh, "已开启通知", "Notifications on") else trZh(isZh, "已静音通知", "Notifications muted"),
                                        Toast.LENGTH_SHORT
                                    ).show()
                                }
                                .onFailure { err ->
                                    Toast.makeText(context, err.message ?: trZh(isZh, "操作失败", "Failed"), Toast.LENGTH_SHORT).show()
                                }
                        }
                    }
                )
            }

            if (isRunning) {
                LinearProgressIndicator(
                    color = colors.blueAccent,
                    trackColor = colors.border,
                    modifier = Modifier.fillMaxWidth().height(2.dp)
                )
            }

            AnimatedVisibility(visible = showVoiceCall) {
                VoiceCallOverlay(
                    agent = agent,
                    allAgents = homeState.agents,
                    gatewayUrl = gatewayUrl,
                    repository = repository,
                    onDismiss = { showVoiceCall = false },
                    onRegisterVoiceTurnSender = { sender -> voiceTurnSender = sender }
                )
            }

            AnimatedVisibility(visible = ttsState != null) {
                TtsSpeakingPill(
                    loading = ttsState == "loading",
                    onStop = {
                        RokBotHaptics.tick(hostView)
                        stopTts()
                    }
                )
            }

            // Transcript area
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .pointerInput(isMultiSelect) {
                        if (!isMultiSelect) {
                            detectHorizontalDragGestures(
                                onDragEnd = {
                                    scope.launch { transcriptPeekOffset.animateTo(0f, spring(stiffness = Spring.StiffnessMediumLow)) }
                                },
                                onDragCancel = {
                                    scope.launch { transcriptPeekOffset.animateTo(0f, spring(stiffness = Spring.StiffnessMediumLow)) }
                                },
                                onHorizontalDrag = { change, dragAmount ->
                                    val x = change.position.x
                                    if (x > edgeExclusionPx && x < size.width - edgeExclusionPx && (dragAmount < 0 || transcriptPeekOffset.value < 0f)) {
                                        val next = (transcriptPeekOffset.value + dragAmount).coerceIn(-maxPeekPx, 0f)
                                        scope.launch { transcriptPeekOffset.snapTo(next) }
                                    }
                                }
                            )
                        }
                    }
            ) {
                if (chatState.isLoadingInitial && displayRowsReversed.isEmpty()) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                } else {
                    LazyColumn(
                        state = listState,
                        reverseLayout = true,
                        modifier = Modifier
                            .fillMaxSize()
                            .nestedScroll(rememberNestedScrollInteropConnection()),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        itemsIndexed(
                            items = displayRowsReversed,
                            key = { _, row -> row.key }
                        ) { _, row ->
                            when (row) {
                                is ChatRowModel.TimestampHeader -> {
                                    Box(
                                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(
                                            text = row.label,
                                            color = colors.textMuted,
                                            fontSize = 13.sp
                                        )
                                    }
                                }
                                is ChatRowModel.NewUnreadDivider -> {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        HorizontalDivider(modifier = Modifier.weight(1f), thickness = 1.dp, color = colors.blueAccent)
                                        Text(
                                            text = tr("新消息", "NEW"),
                                            color = colors.blueAccent,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 10.dp)
                                        )
                                        HorizontalDivider(modifier = Modifier.weight(1f), thickness = 1.dp, color = colors.blueAccent)
                                    }
                                }
                                is ChatRowModel.EntryRow -> {
                                    val isLifted = longPressTarget?.itemKey == row.item.key
                                    TranscriptEntryRowWrapper(
                                        item = row.item,
                                        showGroupAuthor = row.showGroupAuthor,
                                        isGroupChat = agent.isGroup,
                                        allAgents = homeState.agents,
                                        agentId = agentId,
                                        gatewayUrl = gatewayUrl,
                                        repository = repository,
                                        isMultiSelect = isMultiSelect,
                                        isSelected = row.item.entryId in selectedIds,
                                        isLifted = isLifted,
                                        isHighlighted = highlightEntryId != null && highlightEntryId == row.item.entryId,
                                        currentUserId = currentUserId,
                                        onToggleReaction = { emoji -> toggleReaction(row.item.entryId, emoji) },
                                        onRetryTurn = { retryTurn(row.item) },
                                        peekOffsetPx = transcriptPeekOffset.value,
                                        timeZone = timeZone,
                                        edgeExclusionPx = edgeExclusionPx,
                                        hapticsEnabled = homeState.hapticsEnabled,
                                        onToggleSelect = {
                                            if (!row.item.isDeletable || row.item.entryId.startsWith("local-")) return@TranscriptEntryRowWrapper
                                            if (row.item.entryId in selectedIds) {
                                                selectedIds.remove(row.item.entryId)
                                            } else if (selectedIds.size >= 500) {
                                                Toast.makeText(context, trCtxToast(isZh), Toast.LENGTH_SHORT).show()
                                            } else {
                                                selectedIds.add(row.item.entryId)
                                            }
                                        },
                                        canLongPress = overlayActionsFor(row.item).isNotEmpty() || isReactable(row.item),
                                        onLongPress = { bounds ->
                                            longPressTarget = LongPressTarget(
                                                itemKey = row.item.key,
                                                entryId = row.item.entryId,
                                                isUser = (row.item as? NormalizedChatItem.MessageBubble)?.isUser
                                                    ?: (row.item is NormalizedChatItem.UserAttachmentTile),
                                                screenBounds = bounds,
                                                reactable = isReactable(row.item)
                                            )
                                        },
                                        onSwipeQuote = {
                                            val excerpt = extractItemCopyText(row.item).lineSequence().firstOrNull().orEmpty().take(120)
                                            if (excerpt.isNotBlank()) {
                                                quoteState = QuoteState(row.item.entryId, excerpt)
                                                triggerDraftSave()
                                                runCatching { focusRequester.requestFocus() }
                                            }
                                        },
                                        onRetryFailed = {
                                            scope.launch { repository.retryFailedMessage(row.item.entryId) }
                                        },
                                        onOpenImage = { src -> fullscreenImageSource = src },
                                        onOpenComputer = {
                                            NativeActivityLauncher.launchComputerViewer(context, agentId, agent.name)
                                        }
                                    )
                                }
                            }
                        }

                        if (chatState.isLoadingOlder) {
                            item(key = "loading_older_spinner") {
                                Box(
                                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                                }
                            }
                        }
                    }
                }

                // Animated working pill ("正在一点点推进..." + mini Fluid Orb)
                androidx.compose.animation.AnimatedVisibility(
                    visible = isRunning && !isMultiSelect,
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(start = 14.dp, bottom = 10.dp)
                ) {
                    WorkingStepPill(
                        label = agent.activeProgress?.currentStep ?: agent.activeProgress?.title
                    )
                }

                // Jump-to-bottom FAB
                androidx.compose.animation.AnimatedVisibility(
                    visible = showJumpToBottom,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(16.dp)
                ) {
                    CircleIconButton(
                        icon = Icons.Rounded.ArrowDownward,
                        contentDescription = tr("回到底部", "Jump to bottom"),
                        badgeCount = agent.unreadCount,
                        onClick = {
                            scope.launch { listState.animateScrollToItem(0) }
                        }
                    )
                }

                // Floating Task Progress Popover anchored beneath ChatTopBar
                if (showTaskProgressPopover) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .clickable(
                                interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() },
                                indication = null
                            ) { showTaskProgressPopover = false }
                    )
                    FloatingTaskProgressPopover(
                        agent = agent,
                        isRunning = isRunning,
                        snapshot = taskProgressSnapshot,
                        loading = loadingTaskProgress,
                        onClose = { showTaskProgressPopover = false },
                        onNudge = { kind ->
                            RokBotHaptics.tick(hostView)
                            scope.launch {
                                val res = withContext(Dispatchers.IO) {
                                    runCatching {
                                        HostApiClient.nudgeAgentTask(
                                            context,
                                            agentId,
                                            JSONObject().put("action", kind)
                                        )
                                    }
                                }
                                res.onSuccess {
                                    Toast.makeText(
                                        context,
                                        if (kind == "resume") trZh(isZh, "已请求继续推进", "Requested resume")
                                        else trZh(isZh, "已催看进度", "Asked for status update"),
                                        Toast.LENGTH_SHORT
                                    ).show()
                                }.onFailure { err ->
                                    Toast.makeText(context, err.message ?: trZh(isZh, "操作失败", "Failed"), Toast.LENGTH_SHORT).show()
                                }
                            }
                        },
                        onOpenFullTaskProgress = {
                            showTaskProgressPopover = false
                            NativeActivityLauncher.launchTaskProgress(context, agentId, agent.name)
                        },
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 6.dp, start = 36.dp, end = 14.dp)
                    )
                }
            }

            // Composer Bar
            if (!isMultiSelect) {
                ComposerBar(
                    agent = agent,
                    allAgents = homeState.agents,
                    gatewayUrl = gatewayUrl,
                    isRunning = isRunning,
                    textValue = textValue,
                    onTextChange = ::onComposerTextChanged,
                    quote = quoteState,
                    onClearQuote = {
                        quoteState = null
                        triggerDraftSave()
                    },
                    attachments = composerAttachments,
                    onAddAttachment = { uri ->
                        val itemId = UUID.randomUUID().toString()
                        val initial = ComposerAttachmentItem(
                            id = itemId,
                            localUri = uri.toString(),
                            name = uri.lastPathSegment ?: "file"
                        )
                        composerAttachments.add(initial)
                        scope.launch {
                            runCatching {
                                repository.uploadUriAttachment(agentId, uri) { prog ->
                                    val idx = composerAttachments.indexOfFirst { it.id == itemId }
                                    if (idx >= 0) {
                                        composerAttachments[idx] = composerAttachments[idx].copy(progress = prog)
                                    }
                                }
                            }.onSuccess { (committed, name, size) ->
                                val idx = composerAttachments.indexOfFirst { it.id == itemId }
                                if (idx >= 0) {
                                    composerAttachments[idx] = composerAttachments[idx].copy(
                                        name = name,
                                        size = size,
                                        progress = 1f,
                                        committedPath = committed
                                    )
                                    triggerDraftSave()
                                }
                            }.onFailure { err ->
                                val idx = composerAttachments.indexOfFirst { it.id == itemId }
                                if (idx >= 0) {
                                    composerAttachments[idx] = composerAttachments[idx].copy(error = err.message ?: "Upload failed")
                                }
                            }
                        }
                    },
                    onRemoveAttachment = { id ->
                        composerAttachments.removeAll { it.id == id }
                        triggerDraftSave()
                    },
                    suggestions = chatState.suggestions,
                    isSuggestionsLoading = chatState.isSuggestionsLoading,
                    suggestionsDismissed = chatState.suggestionsDismissed,
                    onDismissSuggestions = {
                        repository.dismissSuggestions(agentId)
                        scope.launch { repository.api.postSuggestionFeedback(agentId, "dismiss", "", emptyList()) }
                    },
                    onTapSuggestion = { chip, shown ->
                        textValue = TextFieldValue(chip, TextRange(chip.length))
                        scope.launch { repository.api.postSuggestionFeedback(agentId, "tap", chip, shown) }
                    },
                    inlineCompletion = inlineCompletion,
                    onAcceptInlineCompletion = {
                        if (inlineCompletion.isNotBlank()) {
                            val combined = textValue.text + inlineCompletion
                            inlineCompletion = ""
                            textValue = TextFieldValue(combined, TextRange(combined.length))
                        }
                    },
                    onSend = {
                        val rawText = textValue.text.trim()
                        val q = quoteState
                        val finalPrompt = if (q != null) {
                            val quotedLines = q.excerpt.lines().joinToString("\n") { "> $it" }
                            if (rawText.isNotEmpty()) "$quotedLines\n\n$rawText" else quotedLines
                        } else rawText

                        val sentAtts = composerAttachments.map {
                            DraftAttachment(it.localUri, it.name, it.size, committedPath = it.committedPath)
                        }
                        textValue = TextFieldValue("")
                        quoteState = null
                        inlineCompletion = ""
                        composerAttachments.clear()
                        scope.launch {
                            val sentOverVoice = showVoiceCall && sentAtts.isEmpty() && (voiceTurnSender?.invoke(finalPrompt) == true)
                            if (!sentOverVoice) {
                                repository.sendMessage(agentId, finalPrompt, sentAtts)
                            }
                            listState.animateScrollToItem(0)
                        }
                    },
                    onStopRun = {
                        scope.launch {
                            runCatching { repository.api.interruptAgentRun(agentId) }
                                .onFailure { err ->
                                    Toast.makeText(context, err.message ?: trZh(isZh, "停止失败", "Stop failed"), Toast.LENGTH_SHORT).show()
                                }
                        }
                    },
                    onOpenVoiceCall = { showVoiceCall = true },
                    focusRequester = focusRequester,
                    repository = repository
                )
            }
        }
    }

    // Flagship long-press overlay: lifted bubble + 7-emoji reaction bar + frosted action card
    longPressTarget?.let { target ->
        val liveItem = chatState.normalizedItems.firstOrNull { it.key == target.itemKey }
        if (liveItem == null) {
            LaunchedEffect(target) { longPressTarget = null }
        } else {
            val bubble = liveItem as? NormalizedChatItem.MessageBubble
            val reacted = bubble?.reactions?.filterValues { currentUserId in it }?.keys ?: emptySet()
            MessageLongPressOverlay(
                target = target,
                reactedEmojis = reacted,
                actions = overlayActionsFor(liveItem),
                onDismiss = { longPressTarget = null },
                onReact = { emoji -> toggleReaction(liveItem.entryId, emoji) },
                onAction = { actionId ->
                    when (actionId) {
                        OverlayActions.Copy.id -> {
                            copyToClipboard(context, extractItemCopyText(liveItem))
                            RokBotHaptics.confirm(hostView)
                            Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
                        }
                        OverlayActions.Reply.id -> {
                            val excerpt = extractItemCopyText(liveItem).lineSequence().firstOrNull { it.isNotBlank() }.orEmpty().take(120)
                            if (excerpt.isNotBlank()) {
                                quoteState = QuoteState(liveItem.entryId, excerpt)
                                triggerDraftSave()
                                runCatching { focusRequester.requestFocus() }
                            }
                        }
                        OverlayActions.ReadAloud.id -> readAloud(extractItemCopyText(liveItem))
                        OverlayActions.Retry.id -> {
                            if (bubble != null && bubble.localStatus == "failed") {
                                scope.launch { repository.retryFailedMessage(bubble.entryId) }
                            } else {
                                retryTurn(liveItem)
                            }
                        }
                        OverlayActions.Select.id -> {
                            isMultiSelect = true
                            selectedIds.clear()
                            if (liveItem.isDeletable && !liveItem.entryId.startsWith("local-")) {
                                selectedIds.add(liveItem.entryId)
                            }
                        }
                        OverlayActions.Delete.id -> {
                            if (liveItem.entryId.startsWith("local-")) {
                                scope.launch { repository.discardFailedMessage(liveItem.entryId) }
                                Toast.makeText(context, if (isZh) "已删除" else "Deleted", Toast.LENGTH_SHORT).show()
                            } else {
                                isMultiSelect = true
                                selectedIds.clear()
                                selectedIds.add(liveItem.entryId)
                                showDeleteConfirmSheet = true
                            }
                        }
                    }
                }
            ) {
                TranscriptItemBody(
                    item = liveItem,
                    showGroupAuthor = false,
                    isGroupChat = agent.isGroup,
                    allAgents = homeState.agents,
                    agentId = agentId,
                    gatewayUrl = gatewayUrl,
                    repository = repository,
                    currentUserId = currentUserId,
                    onToggleReaction = null,
                    onRetryFailed = {},
                    onRetryTurn = {},
                    onOpenImage = {},
                    onOpenComputer = {}
                )
            }
        }
    }

    if (showDeleteConfirmSheet) {
        MessageDeleteConfirmSheet(
            count = selectedIds.size,
            onDismiss = { showDeleteConfirmSheet = false },
            onConfirmDelete = {
                val toDelete = selectedIds.toList()
                showDeleteConfirmSheet = false
                isMultiSelect = false
                selectedIds.clear()
                scope.launch {
                    repository.deleteMessages(agentId, toDelete)
                        .onSuccess {
                            RokBotHaptics.confirm(hostView)
                            Toast.makeText(context, trZh(isZh, "已删除 ${toDelete.size} 条消息", "Deleted ${toDelete.size} messages"), Toast.LENGTH_SHORT).show()
                        }
                        .onFailure { err ->
                            RokBotHaptics.reject(hostView)
                            Toast.makeText(context, err.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                        }
                }
            }
        )
    }

    if (showStartFreshConfirm) {
        AlertDialog(
            onDismissRequest = { showStartFreshConfirm = false },
            containerColor = colors.bgCard,
            title = { Text(tr("开始新对话？", "Start fresh conversation?"), color = colors.textPrimary) },
            text = { Text(tr("将开启新的上下文窗口。", "Starts a fresh context session."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    showStartFreshConfirm = false
                    scope.launch {
                        runCatching { repository.api.startFreshConversation(agentId) }
                            .onSuccess {
                                Toast.makeText(context, trZh(isZh, "已开始新对话", "Started a fresh conversation"), Toast.LENGTH_SHORT).show()
                                repository.openChat(agentId)
                            }
                            .onFailure { err ->
                                Toast.makeText(context, err.message ?: trZh(isZh, "操作失败", "Failed"), Toast.LENGTH_SHORT).show()
                            }
                    }
                }) {
                    Text(tr("确认", "Confirm"), color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { showStartFreshConfirm = false }) {
                    Text(tr("取消", "Cancel"), color = colors.textPrimary)
                }
            }
        )
    }

    if (showSearchInChat) {
        SearchInChatSheet(
            agentId = agentId,
            repository = repository,
            onDismiss = { showSearchInChat = false },
            onHitClick = { hit ->
                showSearchInChat = false
                scope.launch { jumpToEntry(hit.entryId) }
            }
        )
    }

    fullscreenImageSource?.let { src ->
        FullscreenZoomImageDialog(
            imageSource = src,
            onDismiss = { fullscreenImageSource = null }
        )
    }
}

@Composable
private fun ChatTopBar(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    isRunning: Boolean,
    showTaskPopover: Boolean,
    onToggleTaskPopover: () -> Unit,
    onBack: () -> Unit,
    onOpenDetail: () -> Unit,
    showMoreMenu: Boolean,
    onToggleMoreMenu: (Boolean) -> Unit,
    onOpenVoiceCall: () -> Unit,
    onSearchInChat: () -> Unit,
    onOpenComputer: () -> Unit,
    onOpenContext: () -> Unit,
    onOpenTaskProgress: () -> Unit,
    onEnterDeleteMode: () -> Unit,
    onStartFresh: () -> Unit,
    onToggleNotify: () -> Unit
) {
    val colors = RokBotPalette
    val showTaskCapsule = isRunning || agent.activeProgress != null
    val chevronRot by animateFloatAsState(
        targetValue = if (showTaskPopover) 180f else 0f,
        label = "task_capsule_chevron"
    )
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        CircleIconButton(
            icon = Icons.AutoMirrored.Rounded.ArrowBack,
            contentDescription = tr("返回", "Back"),
            onClick = onBack
        )

        Spacer(Modifier.width(8.dp))

        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                onClick = onOpenDetail,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgCard,
                border = BorderStroke(RokBotSize.border, colors.border),
                shadowElevation = 2.dp,
                modifier = Modifier.weight(1f, fill = false)
            ) {
                Row(
                    modifier = Modifier.padding(start = 6.dp, end = 12.dp, top = 5.dp, bottom = 5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val groupMembers = remember(agent.isGroup, agent.memberIds, allAgents) {
                        if (agent.isGroup) agent.memberIds.mapNotNull { id -> allAgents.find { it.id == id } }
                        else emptyList()
                    }
                    if (agent.isGroup && groupMembers.size >= 2) {
                        OverlappingGroupAvatars(
                            members = groupMembers,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            avatarSize = 26.dp,
                            maxShown = 3
                        )
                    } else {
                        AgentAvatar(
                            agent = agent,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            size = 28.dp
                        )
                    }
                    Spacer(Modifier.width(7.dp))
                    if (agent.isGroup) {
                        Column {
                            Text(
                                text = agent.name.ifBlank { agent.id },
                                color = colors.textPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                lineHeight = 16.sp
                            )
                            Text(
                                text = tr("${agent.memberIds.size} 位成员", "${agent.memberIds.size} members"),
                                color = colors.textMuted,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                lineHeight = 13.sp
                            )
                        }
                    } else {
                        Text(
                            text = agent.name.ifBlank { agent.id },
                            color = colors.textPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            if (showTaskCapsule) {
                val prog = agent.activeProgress
                val stepLabel = prog?.currentStep?.takeIf { it.isNotBlank() }
                    ?: prog?.title?.takeIf { it.isNotBlank() }
                    ?: prog?.summary?.takeIf { it.isNotBlank() }
                    ?: tr("正在推进…", "Working…")
                val subLabel = when {
                    prog?.done != null && prog.total != null && prog.total > 0 ->
                        "• ${prog.done}/${prog.total}"
                    isRunning -> tr("• 后台运行中", "• Running")
                    else -> prog?.status?.takeIf { it.isNotBlank() }?.let { "• $it" }
                }
                val determinate = when {
                    prog?.percent != null -> (prog.percent / 100f).coerceIn(0f, 1f)
                    prog?.done != null && prog.total != null && prog.total > 0 ->
                        (prog.done.toFloat() / prog.total.toFloat()).coerceIn(0f, 1f)
                    else -> null
                }
                Surface(
                    onClick = onToggleTaskPopover,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard,
                    border = BorderStroke(
                        if (showTaskPopover) 1.dp else RokBotSize.border,
                        if (showTaskPopover) colors.accent else colors.border
                    ),
                    shadowElevation = 2.dp,
                    modifier = Modifier.weight(1f, fill = false)
                ) {
                    Row(
                        modifier = Modifier.padding(start = 9.dp, end = 7.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (determinate != null) {
                            CircularProgressIndicator(
                                progress = { determinate },
                                strokeWidth = 2.dp,
                                color = colors.textPrimary,
                                trackColor = colors.bgSurface2,
                                modifier = Modifier.size(16.dp)
                            )
                        } else {
                            CircularProgressIndicator(
                                strokeWidth = 2.dp,
                                color = colors.textPrimary,
                                trackColor = colors.bgSurface2,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                        Spacer(Modifier.width(7.dp))
                        Column(modifier = Modifier.widthIn(max = 112.dp)) {
                            Text(
                                text = stepLabel,
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                lineHeight = 14.sp
                            )
                            if (!subLabel.isNullOrBlank()) {
                                Text(
                                    text = subLabel,
                                    color = colors.textMuted,
                                    fontSize = 10.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    lineHeight = 12.sp
                                )
                            }
                        }
                        Spacer(Modifier.width(3.dp))
                        Icon(
                            imageVector = Icons.Rounded.KeyboardArrowDown,
                            contentDescription = tr("任务进度详情", "Task progress details"),
                            tint = colors.textSecondary,
                            modifier = Modifier
                                .size(16.dp)
                                .rotate(chevronRot)
                        )
                    }
                }
            }
        }

        Spacer(Modifier.width(8.dp))

        Box {
            CircleIconButton(
                icon = Icons.Rounded.MoreHoriz,
                contentDescription = tr("更多", "More"),
                onClick = { onToggleMoreMenu(true) }
            )
            DropdownMenu(
                expanded = showMoreMenu,
                onDismissRequest = { onToggleMoreMenu(false) },
                containerColor = colors.bgCard
            ) {
                DropdownMenuItem(
                    text = { Text(tr("语音通话", "Voice call")) },
                    leadingIcon = { Icon(Icons.Rounded.GraphicEq, contentDescription = null) },
                    onClick = onOpenVoiceCall
                )
                DropdownMenuItem(
                    text = { Text(tr("搜索", "Search in chat")) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    onClick = onSearchInChat
                )
                if (!agent.isGroup) {
                    DropdownMenuItem(
                        text = { Text(tr("电脑", "Computer")) },
                        leadingIcon = { Icon(Icons.Rounded.Computer, contentDescription = null) },
                        onClick = onOpenComputer
                    )
                }
                DropdownMenuItem(
                    text = { Text(tr("上下文", "Context")) },
                    leadingIcon = { Icon(Icons.Rounded.DataUsage, contentDescription = null) },
                    onClick = onOpenContext
                )
                DropdownMenuItem(
                    text = { Text(tr("任务进度", "Task progress")) },
                    leadingIcon = { Icon(Icons.Rounded.ChecklistRtl, contentDescription = null) },
                    onClick = onOpenTaskProgress
                )
                DropdownMenuItem(
                    text = { Text(tr("删除消息", "Delete messages")) },
                    leadingIcon = { Icon(Icons.Rounded.Checklist, contentDescription = null) },
                    onClick = onEnterDeleteMode
                )
                DropdownMenuItem(
                    text = {
                        Text(
                            if (agent.notifyOnUpdatesEnabled) tr("静音通知", "Mute notifications")
                            else tr("开启通知", "Enable notifications")
                        )
                    },
                    leadingIcon = { Icon(Icons.Rounded.NotificationsNone, contentDescription = null) },
                    onClick = onToggleNotify
                )
                DropdownMenuItem(
                    text = { Text(tr("新对话", "Start fresh"), color = colors.danger) },
                    leadingIcon = { Icon(Icons.Rounded.Refresh, contentDescription = null, tint = colors.danger) },
                    onClick = onStartFresh
                )
            }
        }
    }
}

@Composable
private fun FloatingTaskProgressPopover(
    agent: AgentSummary,
    isRunning: Boolean,
    snapshot: TaskProgressModel.AgentProgressSnapshot?,
    loading: Boolean,
    onClose: () -> Unit,
    onNudge: (String) -> Unit,
    onOpenFullTaskProgress: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val snapProg = snapshot?.activeProgress
    val agentProg = agent.activeProgress
    val tasks = snapshot?.tasks.orEmpty()
    val workers = snapshot?.workers.orEmpty()

    val doneCount = snapProg?.done ?: agentProg?.done ?: tasks.count { it.status == "done" || it.status == "completed" }
    val totalCount = snapProg?.total ?: agentProg?.total ?: tasks.size
    val progressRatio: Float? = when {
        agentProg?.percent != null -> (agentProg.percent / 100f).coerceIn(0f, 1f)
        totalCount > 0 -> (doneCount.toFloat() / totalCount.toFloat()).coerceIn(0f, 1f)
        else -> null
    }
    val headline = snapProg?.summary?.takeIf { it.isNotBlank() }
        ?: agentProg?.title?.takeIf { it.isNotBlank() }
        ?: agentProg?.currentStep?.takeIf { it.isNotBlank() }
        ?: agentProg?.summary?.takeIf { it.isNotBlank() }
        ?: tr("正在推进任务", "Working on task")

    Surface(
        shape = RoundedCornerShape(20.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = 10.dp,
        modifier = modifier.widthIn(min = 260.dp, max = 330.dp)
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            // Header
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (progressRatio != null) {
                    CircularProgressIndicator(
                        progress = { progressRatio },
                        strokeWidth = 2.2.dp,
                        color = colors.textPrimary,
                        trackColor = colors.bgSurface2,
                        modifier = Modifier.size(18.dp)
                    )
                } else {
                    CircularProgressIndicator(
                        strokeWidth = 2.2.dp,
                        color = colors.textPrimary,
                        trackColor = colors.bgSurface2,
                        modifier = Modifier.size(18.dp)
                    )
                }
                Spacer(Modifier.width(10.dp))
                Text(
                    text = headline,
                    color = colors.textPrimary,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(Modifier.width(6.dp))
                Surface(
                    onClick = onClose,
                    shape = CircleShape,
                    color = colors.bgSurface2,
                    modifier = Modifier.size(28.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = tr("关闭", "Close"),
                            tint = colors.textSecondary,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            // Progress bar
            if (progressRatio != null) {
                LinearProgressIndicator(
                    progress = { progressRatio },
                    color = colors.textPrimary,
                    trackColor = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .clip(RoundedCornerShape(2.dp))
                )
            } else if (isRunning || loading) {
                LinearProgressIndicator(
                    color = colors.textPrimary,
                    trackColor = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .clip(RoundedCornerShape(2.dp))
                )
            }

            Spacer(Modifier.height(10.dp))

            // Steps list
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (tasks.isNotEmpty()) {
                    tasks.take(5).forEach { step ->
                        val isDone = step.status.equals("done", ignoreCase = true) ||
                            step.status.equals("completed", ignoreCase = true)
                        val isInProgress = step.status.equals("in_progress", ignoreCase = true) ||
                            step.status.equals("running", ignoreCase = true)
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.bgSurface2,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                when {
                                    isDone -> Icon(
                                        imageVector = Icons.Rounded.CheckCircle,
                                        contentDescription = null,
                                        tint = colors.textPrimary,
                                        modifier = Modifier.size(17.dp)
                                    )
                                    isInProgress -> CircularProgressIndicator(
                                        strokeWidth = 2.dp,
                                        color = colors.textPrimary,
                                        trackColor = colors.border,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    else -> Icon(
                                        imageVector = Icons.Rounded.RadioButtonUnchecked,
                                        contentDescription = null,
                                        tint = colors.textMuted,
                                        modifier = Modifier.size(17.dp)
                                    )
                                }
                                Spacer(Modifier.width(9.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = step.title,
                                        color = colors.textPrimary,
                                        fontSize = 13.sp,
                                        fontWeight = if (isInProgress) FontWeight.SemiBold else FontWeight.Normal,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (!step.notes.isNullOrBlank()) {
                                        Text(
                                            text = step.notes,
                                            color = colors.textSecondary,
                                            fontSize = 11.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }
                } else {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.bgSurface2,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (isRunning) {
                                CircularProgressIndicator(
                                    strokeWidth = 2.dp,
                                    color = colors.textPrimary,
                                    trackColor = colors.border,
                                    modifier = Modifier.size(15.dp)
                                )
                            } else {
                                Icon(
                                    imageVector = Icons.Rounded.TaskAlt,
                                    contentDescription = null,
                                    tint = colors.textSecondary,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                            Spacer(Modifier.width(9.dp))
                            Text(
                                text = agentProg?.currentStep?.takeIf { it.isNotBlank() }
                                    ?: if (isRunning) tr("正在处理当前步骤…", "Processing current step…")
                                    else tr("点击下方按钮查看完整任务板", "Open full task board below"),
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }

                // Active subagent / worker line if present
                workers.take(2).forEach { w ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.bgSurface2,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(if (w.stalled) colors.warning else colors.textPrimary)
                            )
                            Spacer(Modifier.width(9.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "[${w.kind.ifBlank { "subagent" }}] ${w.title}",
                                    color = colors.textPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                val sec = (w.elapsedMs / 1000L).coerceAtLeast(0L)
                                Text(
                                    text = tr("${sec}秒 · ${w.toolCallCount} 次调用", "${sec}s · ${w.toolCallCount} calls"),
                                    color = colors.textMuted,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            HorizontalDivider(thickness = RokBotSize.divider, color = colors.border)
            Spacer(Modifier.height(10.dp))

            // Footer action buttons + progress percent (matching android-task-capsule.webp)
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    onClick = { onNudge("status") },
                    shape = CircleShape,
                    color = colors.accent,
                    modifier = Modifier.size(32.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.NotificationsActive,
                            contentDescription = tr("催看进度", "Ask update"),
                            tint = colors.accentText,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                Surface(
                    onClick = { onNudge("resume") },
                    shape = CircleShape,
                    color = colors.bgSurface2,
                    modifier = Modifier.size(32.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.PlayArrow,
                            contentDescription = tr("继续推进", "Resume"),
                            tint = colors.textPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                Surface(
                    onClick = onOpenFullTaskProgress,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgSurface2,
                    modifier = Modifier.height(32.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ChecklistRtl,
                            contentDescription = null,
                            tint = colors.textPrimary,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(Modifier.width(5.dp))
                        Text(
                            text = tr("任务详情", "Full view"),
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
                Spacer(Modifier.weight(1f))
                Text(
                    text = if (progressRatio != null) "${(progressRatio * 100).roundToInt()}%"
                    else if (isRunning) tr("进行中", "Live")
                    else "",
                    color = colors.textMuted,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium
                )
            }
        }
    }
}

@Composable
private fun MultiSelectTopBar(
    selectedCount: Int,
    onCancel: () -> Unit,
    onSelectAll: () -> Unit,
    onDeleteClick: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.bgHeader)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconButton(onClick = onCancel) {
            Icon(Icons.Rounded.Close, contentDescription = tr("取消", "Cancel"), tint = colors.textPrimary)
        }
        Text(
            text = tr("已选 $selectedCount 条", "$selectedCount selected"),
            color = colors.textPrimary,
            fontSize = 17.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.weight(1f)
        )
        TextButton(onClick = onSelectAll) {
            Text(tr("全选", "Select all"), color = colors.blueAccent)
        }
        IconButton(onClick = onDeleteClick, enabled = selectedCount > 0) {
            Icon(
                Icons.Rounded.DeleteOutline,
                contentDescription = tr("删除", "Delete"),
                tint = if (selectedCount > 0) colors.danger else colors.textMuted
            )
        }
    }
}

@Composable
private fun TranscriptEntryRowWrapper(
    item: NormalizedChatItem,
    showGroupAuthor: Boolean,
    isGroupChat: Boolean,
    allAgents: List<AgentSummary>,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    isMultiSelect: Boolean,
    isSelected: Boolean,
    isLifted: Boolean,
    isHighlighted: Boolean,
    currentUserId: String,
    onToggleReaction: (String) -> Unit,
    onRetryTurn: () -> Unit,
    peekOffsetPx: Float,
    timeZone: String?,
    edgeExclusionPx: Float,
    hapticsEnabled: Boolean,
    onToggleSelect: () -> Unit,
    canLongPress: Boolean,
    onLongPress: (Rect) -> Unit,
    onSwipeQuote: () -> Unit,
    onRetryFailed: () -> Unit,
    onOpenImage: (String) -> Unit,
    onOpenComputer: () -> Unit
) {
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    val view = LocalView.current
    val density = LocalDensity.current
    val quoteDragOffset = remember { Animatable(0f) }
    val quoteThresholdPx = with(density) { 64.dp.toPx() }
    val quoteMaxPx = with(density) { 96.dp.toPx() }
    var ticked by remember { mutableStateOf(false) }
    var pressed by remember { mutableStateOf(false) }
    var contentCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val latestCanLongPress by rememberUpdatedState(canLongPress)
    val latestOnLongPress by rememberUpdatedState(onLongPress)

    // Subtle spring press-down while holding, spring lift when the overlay takes over.
    val pressScale by animateFloatAsState(
        targetValue = when {
            isLifted -> 1.025f
            pressed -> 0.975f
            else -> 1f
        },
        animationSpec = spring(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow),
        label = "press_lift_scale"
    )
    val highlightColor by animateColorAsState(
        targetValue = if (isHighlighted) colors.blueAccent.copy(alpha = if (colors.isDark) 0.22f else 0.12f) else Color.Transparent,
        animationSpec = androidx.compose.animation.core.tween(320),
        label = "search_highlight"
    )

    val rowSelectable = item.isDeletable && !item.entryId.startsWith("local-")

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(highlightColor)
            .graphicsLayer {
                scaleX = pressScale
                scaleY = pressScale
                // The lifted copy lives in the overlay window; hide the in-list original meanwhile.
                alpha = if (isLifted) 0f else 1f
            }
    ) {
        // Right gutter timestamp revealed during swipe-left peek
        if (peekOffsetPx < -4f && item.timestampMs > 0L) {
            Text(
                text = TimeFormatter.formatClock(item.timestampMs, timeZone),
                color = colors.textMuted,
                fontSize = 12.sp,
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 4.dp)
                    .alpha((-peekOffsetPx / 48f).coerceIn(0f, 1f))
            )
        }

        // Left reply icon revealed during swipe-right quote
        if (quoteDragOffset.value > 6f) {
            val pastThreshold = quoteDragOffset.value >= quoteThresholdPx
            Surface(
                shape = CircleShape,
                color = if (pastThreshold) colors.blueAccent else colors.bgSurface2,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 4.dp)
                    .size(28.dp)
                    .alpha((quoteDragOffset.value / quoteThresholdPx).coerceIn(0f, 1f))
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.Reply,
                        contentDescription = null,
                        tint = if (pastThreshold) Color.White else colors.textSecondary,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }
        }

        Row(
            modifier = Modifier
                .offset { IntOffset((peekOffsetPx + quoteDragOffset.value).roundToInt(), 0) }
                .fillMaxWidth()
                .alpha(if (isMultiSelect && !rowSelectable) 0.4f else 1f)
                .then(
                    if (isMultiSelect) {
                        Modifier.clickable(enabled = rowSelectable, onClick = onToggleSelect)
                    } else {
                        Modifier
                            .pointerInput(item.key, item.isDeletable) {
                                if (item.isDeletable) {
                                    detectHorizontalDragGestures(
                                        onDragEnd = {
                                            if (quoteDragOffset.value >= quoteThresholdPx) {
                                                onSwipeQuote()
                                            }
                                            ticked = false
                                            scope.launch { quoteDragOffset.animateTo(0f, spring(stiffness = Spring.StiffnessMediumLow)) }
                                        },
                                        onDragCancel = {
                                            ticked = false
                                            scope.launch { quoteDragOffset.animateTo(0f, spring(stiffness = Spring.StiffnessMediumLow)) }
                                        },
                                        onHorizontalDrag = { change, dragAmount ->
                                            val x = change.position.x
                                            if (x > edgeExclusionPx && x < size.width - edgeExclusionPx && (dragAmount > 0 || quoteDragOffset.value > 0f)) {
                                                val next = (quoteDragOffset.value + dragAmount * 0.6f).coerceIn(0f, quoteMaxPx)
                                                if (!ticked && next >= quoteThresholdPx) {
                                                    ticked = true
                                                    if (hapticsEnabled) RokBotHaptics.swipeThreshold(view)
                                                }
                                                scope.launch { quoteDragOffset.snapTo(next) }
                                            }
                                        }
                                    )
                                }
                            }
                            .pointerInput(item.key) {
                                // Ripple-free press tracking + long-press trigger (no generic combinedClickable).
                                detectTapGestures(
                                    onPress = {
                                        if (!latestCanLongPress) return@detectTapGestures
                                        val pressJob = scope.launch {
                                            delay(90L)
                                            pressed = true
                                        }
                                        try {
                                            tryAwaitRelease()
                                        } finally {
                                            pressJob.cancel()
                                            pressed = false
                                        }
                                    },
                                    onLongPress = {
                                        if (!latestCanLongPress) return@detectTapGestures
                                        val coords = contentCoords ?: return@detectTapGestures
                                        if (!coords.isAttached) return@detectTapGestures
                                        pressed = false
                                        RokBotHaptics.longPressTrigger(view)
                                        val pos = coords.positionInWindow()
                                        val origin = IntArray(2)
                                        view.rootView.getLocationOnScreen(origin)
                                        val left = pos.x + origin[0]
                                        val top = pos.y + origin[1]
                                        latestOnLongPress(
                                            Rect(
                                                left,
                                                top,
                                                left + coords.size.width,
                                                top + coords.size.height
                                            )
                                        )
                                    }
                                )
                            }
                    }
                ),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (isMultiSelect && rowSelectable) {
                Box(
                    modifier = Modifier
                        .padding(end = 10.dp)
                        .size(22.dp)
                        .clip(CircleShape)
                        .background(if (isSelected) colors.blueAccent else Color.Transparent)
                        .then(
                            if (!isSelected) Modifier.background(colors.bgSurface2) else Modifier
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    if (isSelected) {
                        Icon(Icons.Rounded.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(14.dp))
                    }
                }
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .onGloballyPositioned { contentCoords = it }
            ) {
                TranscriptItemBody(
                    item = item,
                    showGroupAuthor = showGroupAuthor,
                    isGroupChat = isGroupChat,
                    allAgents = allAgents,
                    agentId = agentId,
                    gatewayUrl = gatewayUrl,
                    repository = repository,
                    currentUserId = currentUserId,
                    onToggleReaction = if (isMultiSelect) null else onToggleReaction,
                    onRetryFailed = onRetryFailed,
                    onRetryTurn = onRetryTurn,
                    onOpenImage = onOpenImage,
                    onOpenComputer = onOpenComputer
                )
            }
        }
    }
}

/** Renders a single normalized transcript item (shared by the list row and the long-press preview). */
@Composable
private fun TranscriptItemBody(
    item: NormalizedChatItem,
    showGroupAuthor: Boolean,
    isGroupChat: Boolean,
    allAgents: List<AgentSummary>,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    currentUserId: String,
    onToggleReaction: ((String) -> Unit)?,
    onRetryFailed: () -> Unit,
    onRetryTurn: () -> Unit,
    onOpenImage: (String) -> Unit,
    onOpenComputer: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val isZh = LocalIsChinese.current
    fun reportFailure(err: Throwable) {
        Toast.makeText(context, err.message ?: trZh(isZh, "操作失败", "Action failed"), Toast.LENGTH_SHORT).show()
    }
    when (item) {
        is NormalizedChatItem.MessageBubble -> MessageBubbleView(
            item = item,
            agentId = agentId,
            gatewayUrl = gatewayUrl,
            repository = repository,
            showGroupAuthor = showGroupAuthor,
            onRetry = onRetryFailed,
            onOpenImage = onOpenImage,
            currentUserId = currentUserId,
            onToggleReaction = onToggleReaction,
            allAgents = allAgents,
            isGroupChat = isGroupChat
        )
        is NormalizedChatItem.UserAttachmentTile -> UserAttachmentTileView(
            item = item,
            agentId = agentId,
            gatewayUrl = gatewayUrl,
            repository = repository,
            onOpenImage = onOpenImage
        )
        is NormalizedChatItem.ReasoningCard -> ReasoningCardView(item)
        is NormalizedChatItem.ToolGroup -> ToolGroupView(item)
        is NormalizedChatItem.ApprovalCard -> ApprovalCardView(item) { decision ->
            scope.launch {
                runCatching { repository.api.resolveApproval(agentId, item.entryId, item.approvalType, decision) }
                    .onFailure(::reportFailure)
            }
        }
        is NormalizedChatItem.FormCard -> FormCardView(
            item = item,
            onRespondWidget = { value ->
                scope.launch {
                    runCatching {
                        repository.api.respondToWidget(agentId, item.entryId, kotlinx.serialization.json.JsonPrimitive(value))
                    }.onFailure(::reportFailure)
                }
            },
            onSubmitForm = { valuesObj ->
                scope.launch {
                    runCatching { repository.api.submitUserForm(agentId, item.entryId, valuesObj) }
                        .onFailure(::reportFailure)
                }
            },
            onDismiss = {
                scope.launch {
                    runCatching {
                        if (item.formType == "widget") repository.api.dismissWidget(agentId, item.entryId)
                        else repository.api.dismissUserForm(agentId, item.entryId)
                    }.onFailure(::reportFailure)
                }
            }
        )
        is NormalizedChatItem.HandoffBanner -> HandoffBannerView(item, onTakeOver = onOpenComputer)
        is NormalizedChatItem.SubagentRow -> SubagentRowView(item)
        is NormalizedChatItem.CompactionDivider -> CompactionDividerView()
        is NormalizedChatItem.TurnErrorChip -> TurnErrorChipView(item, onRetry = onRetryTurn)
    }
}

/** Top pill shown while a message is being read aloud, with a Stop button. */
@Composable
private fun TtsSpeakingPill(loading: Boolean, onStop: () -> Unit) {
    val colors = RokBotPalette
    Box(modifier = Modifier.fillMaxWidth().padding(top = 6.dp), contentAlignment = Alignment.Center) {
        Surface(
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = colors.bgCard,
            border = BorderStroke(RokBotSize.border, colors.border),
            shadowElevation = 4.dp
        ) {
            Row(
                modifier = Modifier.padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (loading) {
                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = colors.blueAccent)
                } else {
                    Icon(
                        Icons.AutoMirrored.Rounded.VolumeUp,
                        contentDescription = null,
                        tint = colors.blueAccent,
                        modifier = Modifier.size(16.dp)
                    )
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (loading) tr("正在生成语音…", "Preparing audio…") else tr("正在朗读…", "Reading aloud…"),
                    color = colors.textPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
                Spacer(Modifier.width(6.dp))
                TextButton(
                    onClick = onStop,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                    modifier = Modifier.height(30.dp)
                ) {
                    Icon(Icons.Rounded.Stop, contentDescription = null, tint = colors.danger, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(tr("停止", "Stop"), color = colors.danger, fontSize = 13.sp)
                }
            }
        }
    }
}

@Composable
private fun MessageDeleteConfirmSheet(
    count: Int,
    onDismiss: () -> Unit,
    onConfirmDelete: () -> Unit
) {
    val colors = RokBotPalette
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) {
            Text(
                text = tr("删除 $count 条消息？", "Delete $count messages?"),
                color = colors.textPrimary,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = tr(
                    "仅从本会话记录中移除，Bot 的记忆不受影响。",
                    "They are removed from this conversation history only."
                ),
                color = colors.textSecondary,
                fontSize = 14.sp
            )
            Spacer(Modifier.height(18.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(
                    onClick = onDismiss,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(tr("取消", "Cancel"), color = colors.textPrimary)
                }
                Button(
                    onClick = onConfirmDelete,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.danger, contentColor = Color.White),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(tr("删除", "Delete"))
                }
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

@Composable
private fun SearchInChatSheet(
    agentId: String,
    repository: ChatRepository,
    onDismiss: () -> Unit,
    onHitClick: (SearchConversationHit) -> Unit
) {
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var hits by remember { mutableStateOf<List<SearchConversationHit>>(emptyList()) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.75f)
                .padding(horizontal = 16.dp)
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = { q ->
                    query = q
                    scope.launch {
                        if (q.isBlank()) hits = emptyList()
                        else hits = runCatching { repository.api.searchConversation(agentId, q).items }.getOrDefault(emptyList())
                    }
                },
                placeholder = { Text(tr("搜索当前对话…", "Search this conversation…")) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                singleLine = true,
                shape = RoundedCornerShape(RokBotRadius.pill),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(10.dp))
            LazyColumn(modifier = Modifier.weight(1f)) {
                items(hits.size) { i ->
                    val hit = hits[i]
                    ListItem(
                        headlineContent = { Text(hit.snippet, color = colors.textPrimary, maxLines = 3) },
                        supportingContent = { Text(TimeFormatter.formatClock(hit.timestampMs), color = colors.textMuted) },
                        trailingContent = {
                            Icon(Icons.Rounded.NorthEast, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(16.dp))
                        },
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                        modifier = Modifier
                            .clip(RoundedCornerShape(12.dp))
                            .clickable(enabled = hit.entryId.isNotBlank()) { onHitClick(hit) }
                    )
                }
            }
        }
    }
}

private fun extractItemCopyText(item: NormalizedChatItem): String {
    return when (item) {
        is NormalizedChatItem.MessageBubble -> item.content
        is NormalizedChatItem.ReasoningCard -> item.text
        is NormalizedChatItem.ApprovalCard -> listOfNotNull(item.title, item.subtitle, item.detail).joinToString("\n")
        is NormalizedChatItem.FormCard -> item.prompt
        is NormalizedChatItem.UserAttachmentTile -> item.fileName
        else -> ""
    }
}

private fun trCtxToast(isZh: Boolean): String = if (isZh) "最多选择 500 条消息" else "Maximum 500 messages"

private fun trZh(isZh: Boolean, zh: String, en: String): String = if (isZh) zh else en
