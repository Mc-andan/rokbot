package dev.rokbot.app.ui.chat

import android.media.MediaPlayer
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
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
import dev.rokbot.nativeapp.Localize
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
    var actionMenuItem by remember { mutableStateOf<NormalizedChatItem?>(null) }
    var isMultiSelect by remember { mutableStateOf(false) }
    val selectedIds = remember { mutableStateListOf<String>() }
    var showDeleteConfirmSheet by remember { mutableStateOf(false) }
    var fullscreenImageSource by remember { mutableStateOf<String?>(null) }
    var showVoiceCall by remember { mutableStateOf(false) }
    var ttsPlayer by remember { mutableStateOf<MediaPlayer?>(null) }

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

    // Priority back-stack handling (UX_SPEC §4.6 steps 1-4 before step 6 navigation)
    BackHandler(enabled = actionMenuItem != null) { actionMenuItem = null }
    BackHandler(enabled = actionMenuItem == null && isMultiSelect) {
        isMultiSelect = false
        selectedIds.clear()
    }
    BackHandler(enabled = actionMenuItem == null && !isMultiSelect && quoteState != null) {
        quoteState = null
        triggerDraftSave()
    }
    BackHandler(enabled = actionMenuItem == null && !isMultiSelect && quoteState == null && (showDeleteConfirmSheet || showSearchInChat || showStartFreshConfirm)) {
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

            val authorId = (item as? NormalizedChatItem.MessageBubble)?.author?.id
            val showAuthor = agent.isGroup && authorId != null && authorId != lastAuthorId
            lastAuthorId = if (item is NormalizedChatItem.MessageBubble) authorId else null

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

    Scaffold(
        containerColor = colors.bgPaper,
        contentWindowInsets = WindowInsets(0, 0, 0, 0)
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
                    onBack = onBack,
                    onOpenDetail = { onOpenBotDetail(agentId) },
                    showMoreMenu = showMoreMenu,
                    onToggleMoreMenu = { showMoreMenu = it },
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
                        scope.launch { runCatching { repository.setAgentNotify(agentId, !agent.notifyOnUpdatesEnabled) } }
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
                                    val isLifted = actionMenuItem?.entryId == row.item.entryId
                                    TranscriptEntryRowWrapper(
                                        item = row.item,
                                        showGroupAuthor = row.showGroupAuthor,
                                        agentId = agentId,
                                        gatewayUrl = gatewayUrl,
                                        repository = repository,
                                        isMultiSelect = isMultiSelect,
                                        isSelected = row.item.entryId in selectedIds,
                                        isLifted = isLifted,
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
                                        onLongPress = {
                                            if (homeState.hapticsEnabled) {
                                                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                            }
                                            actionMenuItem = row.item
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
            }

            // Composer Bar
            if (!isMultiSelect) {
                ComposerBar(
                    agent = agent,
                    allAgents = homeState.agents,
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
                            repository.sendMessage(agentId, finalPrompt, sentAtts)
                            listState.animateScrollToItem(0)
                        }
                    },
                    onStopRun = {
                        scope.launch { runCatching { repository.api.interruptAgentRun(agentId) } }
                    },
                    onOpenVoiceCall = { showVoiceCall = true },
                    focusRequester = focusRequester,
                    repository = repository
                )
            }
        }
    }

    // Long-press action menu popover
    actionMenuItem?.let { item ->
        MessageActionMenuDialog(
            item = item,
            onDismiss = { actionMenuItem = null },
            onVote = { vote ->
                actionMenuItem = null
                scope.launch { runCatching { repository.api.voteFeedback(agentId, item.entryId, vote) } }
            },
            onCopy = {
                copyToClipboard(context, extractItemCopyText(item))
                actionMenuItem = null
                Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
            },
            onQuote = {
                val excerpt = extractItemCopyText(item).lineSequence().firstOrNull().orEmpty().take(120)
                if (excerpt.isNotBlank()) {
                    quoteState = QuoteState(item.entryId, excerpt)
                    triggerDraftSave()
                }
                actionMenuItem = null
            },
            onSelect = {
                actionMenuItem = null
                isMultiSelect = true
                selectedIds.clear()
                if (item.isDeletable && !item.entryId.startsWith("local-")) {
                    selectedIds.add(item.entryId)
                }
            },
            onReadAloud = {
                val txt = extractItemCopyText(item)
                actionMenuItem = null
                if (txt.isNotBlank()) {
                    scope.launch {
                        runCatching {
                            val (bytes, _) = repository.api.synthesizeSpeech(txt, agentId = agentId)
                            val f = withContext(Dispatchers.IO) {
                                File(context.cacheDir, "tts_${System.currentTimeMillis()}.mp3").also { file ->
                                    FileOutputStream(file).use { it.write(bytes) }
                                }
                            }
                            ttsPlayer?.release()
                            ttsPlayer = MediaPlayer().apply {
                                setDataSource(f.absolutePath)
                                prepare()
                                start()
                            }
                        }
                    }
                }
            },
            onRetry = {
                actionMenuItem = null
                scope.launch { repository.retryFailedMessage(item.entryId) }
            },
            onDelete = {
                actionMenuItem = null
                if (item.entryId.startsWith("local-")) {
                    scope.launch { repository.discardFailedMessage(item.entryId) }
                } else {
                    isMultiSelect = true
                    selectedIds.clear()
                    selectedIds.add(item.entryId)
                    showDeleteConfirmSheet = true
                }
            }
        )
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
                    repository.deleteMessages(agentId, toDelete).onFailure { err ->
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
                            .onSuccess { repository.openChat(agentId) }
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
            onDismiss = { showSearchInChat = false }
        )
    }

    fullscreenImageSource?.let { src ->
        FullscreenZoomImageDialog(
            imageSource = src,
            onDismiss = { fullscreenImageSource = null }
        )
    }

    if (showVoiceCall) {
        VoiceCallOverlay(
            agent = agent,
            allAgents = homeState.agents,
            gatewayUrl = gatewayUrl,
            repository = repository,
            onDismiss = { showVoiceCall = false }
        )
    }
}

@Composable
private fun ChatTopBar(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    onBack: () -> Unit,
    onOpenDetail: () -> Unit,
    showMoreMenu: Boolean,
    onToggleMoreMenu: (Boolean) -> Unit,
    onSearchInChat: () -> Unit,
    onOpenComputer: () -> Unit,
    onOpenContext: () -> Unit,
    onOpenTaskProgress: () -> Unit,
    onEnterDeleteMode: () -> Unit,
    onStartFresh: () -> Unit,
    onToggleNotify: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        CircleIconButton(
            icon = Icons.AutoMirrored.Rounded.ArrowBack,
            contentDescription = tr("返回", "Back"),
            onClick = onBack
        )

        Spacer(Modifier.width(10.dp))

        Box(
            modifier = Modifier.weight(1f),
            contentAlignment = Alignment.CenterStart
        ) {
            Surface(
                onClick = onOpenDetail,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgCard,
                border = BorderStroke(RokBotSize.border, colors.border),
                shadowElevation = 2.dp
            ) {
                Row(
                    modifier = Modifier.padding(start = 6.dp, end = 14.dp, top = 5.dp, bottom = 5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    AgentAvatar(
                        agent = agent,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        size = 28.dp
                    )
                    Spacer(Modifier.width(8.dp))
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

        Spacer(Modifier.width(10.dp))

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

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun TranscriptEntryRowWrapper(
    item: NormalizedChatItem,
    showGroupAuthor: Boolean,
    agentId: String,
    gatewayUrl: String?,
    repository: ChatRepository,
    isMultiSelect: Boolean,
    isSelected: Boolean,
    isLifted: Boolean,
    peekOffsetPx: Float,
    timeZone: String?,
    edgeExclusionPx: Float,
    hapticsEnabled: Boolean,
    onToggleSelect: () -> Unit,
    onLongPress: () -> Unit,
    onSwipeQuote: () -> Unit,
    onRetryFailed: () -> Unit,
    onOpenImage: (String) -> Unit,
    onOpenComputer: () -> Unit
) {
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val quoteDragOffset = remember { Animatable(0f) }
    val quoteThresholdPx = with(density) { 64.dp.toPx() }
    val quoteMaxPx = with(density) { 96.dp.toPx() }
    var ticked by remember { mutableStateOf(false) }
    val liftScale by animateFloatAsState(
        targetValue = if (isLifted) 1.02f else 1f,
        animationSpec = spring(dampingRatio = 0.7f, stiffness = Spring.StiffnessMedium),
        label = "lift_scale"
    )

    val rowSelectable = item.isDeletable && !item.entryId.startsWith("local-")

    Box(modifier = Modifier.fillMaxWidth().scale(liftScale)) {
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
                                                    if (hapticsEnabled) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                }
                                                scope.launch { quoteDragOffset.snapTo(next) }
                                            }
                                        }
                                    )
                                }
                            }
                            .combinedClickable(
                                onClick = {},
                                onLongClick = onLongPress
                            )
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

            Box(modifier = Modifier.weight(1f)) {
                when (item) {
                    is NormalizedChatItem.MessageBubble -> MessageBubbleView(
                        item = item,
                        agentId = agentId,
                        gatewayUrl = gatewayUrl,
                        repository = repository,
                        showGroupAuthor = showGroupAuthor,
                        onRetry = onRetryFailed,
                        onOpenImage = onOpenImage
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
                        }
                    }
                    is NormalizedChatItem.FormCard -> FormCardView(
                        item = item,
                        onRespondWidget = { value ->
                            scope.launch {
                                runCatching {
                                    repository.api.respondToWidget(agentId, item.entryId, kotlinx.serialization.json.JsonPrimitive(value))
                                }
                            }
                        },
                        onSubmitForm = { valuesObj ->
                            scope.launch {
                                runCatching { repository.api.submitUserForm(agentId, item.entryId, valuesObj) }
                            }
                        },
                        onDismiss = {
                            scope.launch {
                                runCatching {
                                    if (item.formType == "widget") repository.api.dismissWidget(agentId, item.entryId)
                                    else repository.api.dismissUserForm(agentId, item.entryId)
                                }
                            }
                        }
                    )
                    is NormalizedChatItem.HandoffBanner -> HandoffBannerView(item, onTakeOver = onOpenComputer)
                    is NormalizedChatItem.SubagentRow -> SubagentRowView(item)
                    is NormalizedChatItem.CompactionDivider -> CompactionDividerView()
                    is NormalizedChatItem.TurnErrorChip -> TurnErrorChipView(item, onRetry = {})
                }
            }
        }
    }
}

@Composable
private fun MessageActionMenuDialog(
    item: NormalizedChatItem,
    onDismiss: () -> Unit,
    onVote: (String) -> Unit,
    onCopy: () -> Unit,
    onQuote: () -> Unit,
    onSelect: () -> Unit,
    onReadAloud: () -> Unit,
    onRetry: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = RokBotPalette
    val isBotText = item is NormalizedChatItem.MessageBubble && !item.isUser && item.content.isNotBlank()
    val isFailedOwn = item is NormalizedChatItem.MessageBubble && item.localStatus == "failed"

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            if (item.isDeletable) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    FilledTonalButton(onClick = { onVote("up") }) { Text("👍") }
                    FilledTonalButton(onClick = { onVote("down") }) { Text("👎") }
                }
            }
            InsetGroup {
                InsetNavRow(
                    title = tr("复制", "Copy"),
                    leadingIcon = Icons.Rounded.ContentCopy,
                    trailingIcon = null,
                    onClick = onCopy
                )
                if (item.isDeletable) {
                    InsetDivider()
                    InsetNavRow(
                        title = tr("引用", "Quote"),
                        leadingIcon = Icons.AutoMirrored.Rounded.Reply,
                        trailingIcon = null,
                        onClick = onQuote
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("多选", "Select"),
                        leadingIcon = Icons.Rounded.CheckCircleOutline,
                        trailingIcon = null,
                        onClick = onSelect
                    )
                    if (isBotText) {
                        InsetDivider()
                        InsetNavRow(
                            title = tr("朗读", "Read aloud"),
                            leadingIcon = Icons.Rounded.VolumeUp,
                            trailingIcon = null,
                            onClick = onReadAloud
                        )
                    }
                    if (isFailedOwn) {
                        InsetDivider()
                        InsetNavRow(
                            title = tr("重试", "Retry"),
                            leadingIcon = Icons.Rounded.Refresh,
                            trailingIcon = null,
                            onClick = onRetry
                        )
                    }
                    InsetDivider()
                    InsetNavRow(
                        title = tr("删除", "Delete"),
                        leadingIcon = Icons.Rounded.DeleteOutline,
                        trailingIcon = null,
                        titleColor = colors.danger,
                        onClick = onDelete
                    )
                }
            }
            Spacer(Modifier.height(24.dp))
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
    onDismiss: () -> Unit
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
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent)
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
