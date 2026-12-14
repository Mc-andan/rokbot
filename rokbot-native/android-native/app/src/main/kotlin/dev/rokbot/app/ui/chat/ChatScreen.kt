package dev.rokbot.app.ui.chat

import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Reply
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.rememberNestedScrollInteropConnection
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.local.DraftAttachment
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.model.SearchConversationHit
import dev.rokbot.app.data.remote.HostEventDecoder
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.plugins.PluginActionResultSheet
import dev.rokbot.app.ui.plugins.PluginSlotHost
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.TimeFormatter
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.nativeapp.AppContextHolder
import dev.rokbot.nativeapp.HostApiClient
import dev.rokbot.nativeapp.Localize
import dev.rokbot.nativeapp.Storage
import dev.rokbot.nativeapp.TaskProgressModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToInt

private const val MAX_STANDARD_UPLOAD_BYTES = 25L * 1024L * 1024L
private const val MAX_VIDEO_UPLOAD_BYTES = 200L * 1024L * 1024L
private const val STALE_OPEN_TASK_MS = 24L * 60L * 60L * 1000L
private const val STALE_IN_PROGRESS_TASK_MS = 6L * 60L * 60L * 1000L
private const val RECENT_SENT_TTL_MS = 10L * 60L * 1000L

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
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val focusRequester = remember { FocusRequester() }
    val keyboardController = LocalSoftwareKeyboardController.current
    val hostView = LocalView.current
    var composerImeFocusNonce by remember { mutableIntStateOf(0) }

    LaunchedEffect(composerImeFocusNonce) {
        if (composerImeFocusNonce > 0) {
            delay(64L)
            runCatching { focusRequester.requestFocus() }
            keyboardController?.show()
        }
    }

    val agent = remember(homeState.agents, agentId) {
        homeState.agents.find { it.id == agentId } ?: AgentSummary(id = agentId, name = agentId)
    }
    val otherUnreadCount = remember(homeState.agents, agentId) {
        homeState.agents.count { a ->
            a.id != agentId && !a.isHiddenFromSidebar && (a.hasUnread || a.unreadCount > 0)
        }
    }
    val timeZone = homeState.hostSettings.userTimeZone.takeIf { homeState.hostSettings.userTimeZoneOverride }
    val isRunning = agent.isRunning || agent.isComposingMessage
    val taskCapsuleEnabled = remember(homeState.hostSettings) {
        runCatching { Storage.getStringPref(context, "task_capsule_enabled", "1") != "0" }.getOrDefault(true)
    }

    // Composer, Edit Mode & Draft state
    var textValue by remember(agentId) { mutableStateOf(TextFieldValue("")) }
    var quoteState by remember(agentId) { mutableStateOf<QuoteState?>(null) }
    var editingState by remember(agentId) { mutableStateOf<EditingMessageState?>(null) }
    val composerAttachments = remember(agentId) { mutableStateListOf<ComposerAttachmentItem>() }
    val uploadJobs = remember(agentId) { mutableMapOf<String, Job>() }

    // Inline completion state + 64-entry LRU cache + prefix-slicing state
    var inlineCompletion by remember(agentId) { mutableStateOf("") }
    var activeCompletionFull by remember(agentId) { mutableStateOf<String?>(null) }
    var acceptedCompletionFull by remember(agentId) { mutableStateOf<String?>(null) }
    var dismissedCompletionDraft by remember(agentId) { mutableStateOf<String?>(null) }
    val completionLru = remember(agentId) {
        object : LinkedHashMap<String, String>(64, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > 64
        }
    }
    var completionJob by remember { mutableStateOf<Job?>(null) }
    var draftSaveJob by remember { mutableStateOf<Job?>(null) }

    // Recent sent texts (10-minute dedupe window for Smart Replies & Inline Completion)
    val recentSentMap = remember(agentId) { mutableStateMapOf<String, Long>() }
    val recentSentTexts = remember(recentSentMap.size, chatState.entries.size) {
        val now = System.currentTimeMillis()
        recentSentMap.entries.removeAll { now - it.value > RECENT_SENT_TTL_MS }
        recentSentMap.keys.toSet()
    }

    // UI overlays & dialogs
    var showStartFreshConfirm by remember { mutableStateOf(false) }
    var showFindBar by remember(agentId) { mutableStateOf(false) }
    var findQuery by remember(agentId) { mutableStateOf("") }
    var findRemoteHits by remember(agentId) { mutableStateOf<List<SearchConversationHit>>(emptyList()) }
    var findIsSearchingOlder by remember(agentId) { mutableStateOf(false) }
    var findCurrentIdx by remember(agentId) { mutableIntStateOf(0) }
    var findJob by remember { mutableStateOf<Job?>(null) }

    var longPressTarget by remember { mutableStateOf<LongPressTarget?>(null) }
    var highlightEntryId by remember { mutableStateOf<String?>(null) }
    var openChatFinished by remember(agentId) { mutableStateOf(false) }
    var ttsState by remember { mutableStateOf<String?>(null) }
    var ttsJob by remember { mutableStateOf<Job?>(null) }
    var ttsPlayer by remember { mutableStateOf<MediaPlayer?>(null) }
    val currentUserId = remember(homeState.isPaired) { repository.currentUserId() }

    // Multi-select & single-message delete sheet (decoupled so single delete NEVER forces multi-select!)
    var isMultiSelect by remember { mutableStateOf(false) }
    val selectedIds = remember { mutableStateListOf<String>() }
    var pendingDeleteIds by remember { mutableStateOf<List<String>>(emptyList()) }
    var pendingDeletePreview by remember { mutableStateOf<String?>(null) }
    var pendingDeleteWasMultiSelect by remember { mutableStateOf(false) }
    var deleteInFlight by remember { mutableStateOf(false) }
    var deleteError by remember { mutableStateOf<String?>(null) }

    // Substring selection dialog & long-message full screen viewer & Voice Call transcript sheet & group member sheet
    var selectTextContent by remember { mutableStateOf<String?>(null) }
    var fullScreenMessageContent by remember { mutableStateOf<String?>(null) }
    var activeVoiceReceipt by remember { mutableStateOf<NormalizedChatItem.VoiceCallReceipt?>(null) }
    var activeGroupMemberTarget by remember { mutableStateOf<Pair<AgentSummary?, String>?>(null) }

    var fullscreenImageSource by remember { mutableStateOf<String?>(null) }
    var forwardingImageItem by remember { mutableStateOf<MediaLightboxItem?>(null) }
    var showVoiceCall by remember { mutableStateOf(false) }
    var voiceTurnSender by remember(agentId) { mutableStateOf<((String) -> Boolean)?>(null) }
    var showTaskProgressPopover by remember { mutableStateOf(false) }
    var taskProgressSnapshot by remember(agentId) { mutableStateOf<TaskProgressModel.AgentProgressSnapshot?>(null) }
    var loadingTaskProgress by remember { mutableStateOf(false) }
    var activePluginSlashSheet by remember { mutableStateOf<Triple<String, String, kotlinx.serialization.json.JsonObject>?>(null) }

    // Latest draft snapshot helper (used in non-cancellable DisposableEffect & ON_STOP flushes)
    fun currentDraftAttachments(): List<DraftAttachment> = composerAttachments.map {
        DraftAttachment(
            localUri = it.localUri,
            name = it.name,
            size = it.size,
            mimeType = it.mimeType,
            committedPath = it.committedPath,
            uploadId = it.id
        )
    }

    fun flushDraftNowAsync() {
        draftSaveJob?.cancel()
        repository.saveDraftAsync(
            agentId = agentId,
            text = textValue.text,
            quoteEntryId = quoteState?.entryId,
            quoteExcerpt = quoteState?.excerpt,
            attachments = currentDraftAttachments()
        )
    }

    fun triggerDraftSave() {
        draftSaveJob?.cancel()
        draftSaveJob = scope.launch {
            delay(300L)
            repository.saveDraft(
                agentId = agentId,
                text = textValue.text,
                quoteEntryId = quoteState?.entryId,
                quoteExcerpt = quoteState?.excerpt,
                attachments = currentDraftAttachments()
            )
        }
    }

    fun insertTextIntoComposer(snippet: String) {
        val cur = textValue.text
        val next = if (cur.isBlank()) snippet else "$cur\n$snippet"
        textValue = TextFieldValue(next, TextRange(next.length))
        triggerDraftSave()
        composerImeFocusNonce += 1
    }

    // Load task progress snapshot when popover opens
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

    // Swipe-left whole-transcript timestamp peek + interactive left-edge swipe-back
    val transcriptPeekOffset = remember { Animatable(0f) }
    val maxPeekPx = with(density) { 72.dp.toPx() }
    val edgeExclusionPx = with(density) { 28.dp.toPx() }
    val edgeSwipeOffset = remember { Animatable(0f) }
    val edgeSwipeVelocityThresholdPx = with(density) { 800.dp.toPx() }
    var isEdgeBackCompleting by remember { mutableStateOf(false) }
    val currentOnBack by rememberUpdatedState(onBack)
    val listState = rememberLazyListState()

    // Open chat & restore draft (preserving mimeType!)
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
                            id = da.uploadId.ifBlank { UUID.randomUUID().toString() },
                            localUri = da.localUri,
                            name = da.name,
                            size = da.size,
                            mimeType = da.mimeType,
                            progress = if (da.committedPath != null) 1f else 0f,
                            committedPath = da.committedPath
                        )
                    )
                }
        }
        try {
            repository.openChat(agentId)
        } finally {
            openChatFinished = true
        }
    }

    // Zero-loss draft flush on Lifecycle.Event.ON_STOP (app backgrounded / switched)
    DisposableEffect(lifecycleOwner, agentId) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) {
                flushDraftNowAsync()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    // Zero-loss draft flush on screen dispose via repository's long-lived application scope!
    DisposableEffect(agentId) {
        onDispose {
            uploadJobs.values.forEach { it.cancel() }
            uploadJobs.clear()
            ttsPlayer?.release()
            AppContextHolder.setViewingAgentId(null)
            repository.closeChat()
            flushDraftNowAsync()
        }
    }

    // Close if agent deleted remotely
    LaunchedEffect(Unit) {
        repository.deletedAgentEvents.collect { deletedId ->
            if (deletedId == agentId) onBack()
        }
    }

    // Smart Replies: 1200ms post-turn idle settle gate + quote-aware context + busy retry
    val lastEntryId = chatState.entries.lastOrNull()?.id.orEmpty()
    LaunchedEffect(agentId, lastEntryId, quoteState?.entryId, isRunning) {
        if (isRunning) return@LaunchedEffect
        delay(1200L)
        val quotes = quoteState?.let { listOf(it.entryId to it.excerpt) } ?: emptyList()
        repository.loadSuggestions(agentId, quotes = quotes)
        var busyRetries = 0
        while (repository.chatState.value.suggestions?.source == "busy" && busyRetries < 10) {
            busyRetries++
            delay(5200L)
            if (isRunning) break
            repository.loadSuggestions(agentId, quotes = quotes)
        }
    }

    // Inline Find Bar matches (instant local scan + 250ms debounced cancellable remote search)
    val findMatches = remember(findQuery, chatState.normalizedItems, findRemoteHits) {
        buildChatFindMatches(findQuery, chatState.normalizedItems, findRemoteHits)
    }
    LaunchedEffect(findMatches.size) {
        if (findCurrentIdx >= findMatches.size) {
            findCurrentIdx = 0
        }
    }
    val activeFindMatch = findMatches.getOrNull(findCurrentIdx)
    val findHighlights = remember(showFindBar, findQuery, activeFindMatch) {
        if (!showFindBar || findQuery.isBlank()) {
            ChatFindHighlights()
        } else {
            ChatFindHighlights(
                query = findQuery,
                activeEntryId = activeFindMatch?.entryId,
                activeOccurrenceIndex = activeFindMatch?.occurrenceInEntry ?: 0
            )
        }
    }

    // Entry lookup map for structured `replyTo` previews
    val entryById = remember(chatState.normalizedItems) {
        chatState.normalizedItems.associateBy { it.entryId }
    }

    // Failed outbox summary for sticky FailedSendsBanner
    val failedSendsSummary = remember(chatState.normalizedItems) {
        val failed = chatState.normalizedItems
            .filterIsInstance<NormalizedChatItem.MessageBubble>()
            .filter { it.localStatus == "failed" }
        if (failed.isEmpty()) null
        else FailedSendsSummary(
            count = failed.size,
            firstEntryId = failed.first().entryId,
            firstError = failed.first().localError
        )
    }

    // Active group members currently running/composing for multi-Bot typing attribution
    val activeGroupMembers = remember(agent.isGroup, agent.memberIds, homeState.agents) {
        if (!agent.isGroup) emptyList()
        else agent.memberIds.mapNotNull { id ->
            homeState.agents.find { it.id == id && (it.isRunning || it.isComposingMessage) }
        }
    }

    // Build chronological rows with Timestamp separators & NEW divider, then reverse for bottom-anchored LazyColumn
    val displayRowsReversed = remember(agentId, chatState.agentId, chatState.normalizedItems, chatState.initialLastViewedAt, isZh, timeZone, agent.isGroup) {
        if (chatState.agentId != agentId) return@remember emptyList()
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

    val rowsState = rememberUpdatedState(displayRowsReversed)
    suspend fun jumpToEntry(entryId: String, pulseHighlight: Boolean = true) {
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
                if (pulseHighlight) {
                    highlightEntryId = entryId
                    delay(1800L)
                    if (highlightEntryId == entryId) highlightEntryId = null
                }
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

    // Consume pending search-jump from Home Search via SharedPreferences("rokbot_nav_state")
    LaunchedEffect(agentId, chatState.agentId, chatState.isLoadingInitial, openChatFinished) {
        if (chatState.agentId == agentId && !chatState.isLoadingInitial) {
            val prefs = context.getSharedPreferences("rokbot_nav_state", Context.MODE_PRIVATE)
            val jumpAgent = prefs.getString("pending_jump_agent_id", null)
            val jumpEntry = prefs.getString("pending_jump_entry_id", null)
            if (jumpAgent == agentId && !jumpEntry.isNullOrBlank()) {
                val alreadyInLoadedRows = rowsState.value.any { row ->
                    row is ChatRowModel.EntryRow && (
                        row.item.entryId == jumpEntry ||
                            (row.item is NormalizedChatItem.ToolGroup && row.item.items.any { it.entryId == jumpEntry })
                        )
                }
                if (alreadyInLoadedRows || openChatFinished) {
                    prefs.edit()
                        .remove("pending_jump_agent_id")
                        .remove("pending_jump_entry_id")
                        .apply()
                    jumpToEntry(jumpEntry)
                }
            }
        }
    }

    // Debounced Find Bar search query handler (250ms, cancellable)
    fun onFindQueryChanged(nextQuery: String) {
        findQuery = nextQuery
        findCurrentIdx = 0
        findJob?.cancel()
        val trimmed = nextQuery.trim()
        if (trimmed.isEmpty()) {
            findRemoteHits = emptyList()
            findIsSearchingOlder = false
            return
        }
        findJob = scope.launch {
            delay(250L)
            findIsSearchingOlder = true
            try {
                val res = repository.api.searchConversation(agentId, trimmed, limit = 50)
                if (findQuery.trim() == trimmed) {
                    findRemoteHits = res.resolvedMatches
                    val allNow = buildChatFindMatches(trimmed, repository.chatState.value.normalizedItems, res.resolvedMatches)
                    allNow.firstOrNull()?.let { first -> jumpToEntry(first.entryId, pulseHighlight = false) }
                }
            } catch (e: Throwable) {
                if (e is CancellationException) throw e
            } finally {
                if (findQuery.trim() == trimmed) {
                    findIsSearchingOlder = false
                }
            }
        }
    }

    fun stepFindMatch(delta: Int) {
        if (findMatches.isEmpty()) return
        val next = ((findCurrentIdx + delta) % findMatches.size + findMatches.size) % findMatches.size
        findCurrentIdx = next
        val target = findMatches[next]
        scope.launch { jumpToEntry(target.entryId, pulseHighlight = false) }
    }

    // Inline completion text handler with LRU cache + prefix slicing + IME & quality guards
    fun onComposerTextChanged(next: TextFieldValue) {
        val textChanged = next.text != textValue.text
        textValue = next
        if (!textChanged) {
            if (!next.selection.collapsed || next.selection.end != next.text.length || next.composition != null) {
                inlineCompletion = ""
            }
            return
        }

        triggerDraftSave()
        if (dismissedCompletionDraft != null && next.text != dismissedCompletionDraft) {
            dismissedCompletionDraft = null
        }
        if (editingState != null) {
            inlineCompletion = ""
            activeCompletionFull = null
            return
        }

        // 1. Typing-along-prediction prefix slicing (0 network calls!)
        val prevFull = activeCompletionFull
        if (prevFull != null &&
            next.text.isNotEmpty() &&
            prevFull.startsWith(next.text) &&
            next.text.length < prevFull.length &&
            next.composition == null &&
            next.selection.collapsed &&
            next.selection.end == next.text.length
        ) {
            inlineCompletion = prevFull.substring(next.text.length)
            return
        }

        inlineCompletion = ""
        activeCompletionFull = null
        repository.api.cancelInlineCompletion()
        completionJob?.cancel()

        val allowed = isInlineCompletionAllowed(
            value = next,
            completionEnabled = homeState.suggestionSettings.enabled && homeState.suggestionSettings.completionEnabled,
            hasHistory = chatState.normalizedItems.isNotEmpty(),
            recentSentTexts = recentSentTexts
        )
        if (!allowed || next.text == acceptedCompletionFull || next.text == dismissedCompletionDraft) {
            return
        }

        val cacheKey = "$agentId:$lastEntryId\u0000${next.text}"
        val cached = completionLru[cacheKey]
        if (cached != null) {
            if (cached.isNotEmpty()) {
                inlineCompletion = cached
                activeCompletionFull = next.text + cached
            }
            return
        }

        completionJob = scope.launch {
            delay(350L)
            val locale = if (Localize.isChinese(context)) "zh" else "en"
            runCatching { repository.api.fetchInlineCompletion(agentId, next.text, locale) }
                .onSuccess { res ->
                    if (textValue.text != next.text || textValue.composition != null) return@onSuccess
                    val safe = if (res.enabled) sanitizeGhostCompletion(next.text, res.completion) else ""
                    completionLru[cacheKey] = safe
                    if (safe.isNotEmpty()) {
                        inlineCompletion = safe
                        activeCompletionFull = next.text + safe
                    }
                }
        }
    }

    // Attachment upload with 0 B / 25 MB / 200 MB validation, mimeType capture, abort on remove, & retry
    fun startAttachmentUpload(itemId: String, uri: Uri) {
        uploadJobs[itemId]?.cancel()
        uploadJobs[itemId] = scope.launch {
            try {
                val (metaName, metaSize, metaMime) = withContext(Dispatchers.IO) {
                    val cr = context.contentResolver
                    var name = resolveAttachmentDisplayName(context, uri)
                    var size = 0L
                    cr.query(uri, null, null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val nIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            val sIdx = c.getColumnIndex(OpenableColumns.SIZE)
                            if (nIdx >= 0) {
                                val queried = c.getString(nIdx)?.trim()
                                if (!queried.isNullOrEmpty()) name = queried
                            }
                            if (sIdx >= 0) size = c.getLong(sIdx)
                        }
                    }
                    if (size <= 0L) {
                        cr.openAssetFileDescriptor(uri, "r")?.use { afd ->
                            if (afd.length > 0L) size = afd.length
                        }
                    }
                    val mime = cr.getType(uri)
                    Triple(name, size, mime)
                }

                // Update metadata immediately so non-image chips render name/size/mime before upload finishes
                val metaIdx = composerAttachments.indexOfFirst { it.id == itemId }
                if (metaIdx >= 0) {
                    composerAttachments[metaIdx] = composerAttachments[metaIdx].copy(
                        name = metaName,
                        size = metaSize,
                        mimeType = metaMime
                    )
                }

                val isVideo = metaMime?.startsWith("video/", ignoreCase = true) == true ||
                    listOf(".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".mpeg", ".mpg", ".ogv")
                        .any { metaName.lowercase(Locale.US).endsWith(it) }
                val limitBytes = if (isVideo) MAX_VIDEO_UPLOAD_BYTES else MAX_STANDARD_UPLOAD_BYTES

                if (metaSize == 0L) {
                    composerAttachments.removeAll { it.id == itemId }
                    RokBotHaptics.reject(hostView)
                    Toast.makeText(context, trZh(isZh, "无法发送空文件（0 B）", "Cannot attach an empty file (0 B)"), Toast.LENGTH_SHORT).show()
                    return@launch
                }
                if (metaSize > limitBytes) {
                    composerAttachments.removeAll { it.id == itemId }
                    RokBotHaptics.reject(hostView)
                    val limitMb = limitBytes / (1024L * 1024L)
                    Toast.makeText(
                        context,
                        trZh(isZh, "文件超过 ${limitMb} MB 上限", "File exceeds the $limitMb MB limit"),
                        Toast.LENGTH_SHORT
                    ).show()
                    return@launch
                }

                val (committed, name, size) = repository.uploadUriAttachment(agentId, uri) { prog ->
                    val idx = composerAttachments.indexOfFirst { it.id == itemId }
                    if (idx >= 0) {
                        composerAttachments[idx] = composerAttachments[idx].copy(progress = prog)
                    }
                }
                val idx = composerAttachments.indexOfFirst { it.id == itemId }
                if (idx >= 0) {
                    composerAttachments[idx] = composerAttachments[idx].copy(
                        name = name,
                        size = size,
                        mimeType = metaMime,
                        progress = 1f,
                        committedPath = committed,
                        error = null
                    )
                    triggerDraftSave()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (err: Throwable) {
                val idx = composerAttachments.indexOfFirst { it.id == itemId }
                if (idx >= 0) {
                    composerAttachments[idx] = composerAttachments[idx].copy(
                        error = err.message ?: trZh(isZh, "上传失败", "Upload failed")
                    )
                }
                RokBotHaptics.reject(hostView)
            } finally {
                uploadJobs.remove(itemId)
            }
        }
    }

    fun sendTextAndAttachments(rawText: String, sentAtts: List<DraftAttachment>, replyToEntryId: String?) {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty() && sentAtts.isEmpty()) return

        // Handle local slash commands cleanly
        if (sentAtts.isEmpty() && replyToEntryId == null) {
            when (trimmed.lowercase(Locale.US)) {
                "/search" -> {
                    showFindBar = true
                    return
                }
                "/fresh" -> {
                    showStartFreshConfirm = true
                    return
                }
                "/computer" -> {
                    NativeActivityLauncher.launchComputerViewer(context, agentId, agent.name)
                    return
                }
                "/compact" -> {
                    scope.launch {
                        runCatching { repository.api.compactContext(agentId) }
                            .onSuccess {
                                Toast.makeText(context, trZh(isZh, "已压缩上下文", "Context compacted"), Toast.LENGTH_SHORT).show()
                            }
                            .onFailure { err ->
                                Toast.makeText(context, err.message ?: trZh(isZh, "压缩失败", "Compaction failed"), Toast.LENGTH_SHORT).show()
                            }
                    }
                    return
                }
            }
            val cmdToken = trimmed.substringBefore(' ').lowercase(Locale.US)
            val pluginCmd = homeState.pluginRuntime?.slashCommands?.firstOrNull {
                it.command.equals(cmdToken, ignoreCase = true)
            }
            if (pluginCmd != null) {
                if (!pluginCmd.insertText.isNullOrBlank()) {
                    insertTextIntoComposer(pluginCmd.insertText)
                    return
                }
                val actionId = pluginCmd.actionId
                if (!actionId.isNullOrBlank()) {
                    val argText = trimmed.substringAfter(' ', "").trim()
                    scope.launch {
                        val payload = if (argText.isNotEmpty()) {
                            kotlinx.serialization.json.buildJsonObject {
                                put("text", kotlinx.serialization.json.JsonPrimitive(argText))
                            }
                        } else null
                        runCatching {
                            repository.api.executePluginAction(
                                pluginId = pluginCmd.pluginId,
                                actionId = actionId,
                                agentId = agentId,
                                payload = payload
                            )
                        }.onSuccess { res ->
                            res.toast?.resolve(isZh)?.takeIf { it.isNotBlank() }?.let { msg ->
                                Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                            }
                            if (!res.insertText.isNullOrBlank()) {
                                insertTextIntoComposer(res.insertText)
                            }
                            if (res.widget != null) {
                                activePluginSlashSheet = Triple(
                                    pluginCmd.pluginId,
                                    pluginCmd.title.resolve(isZh).ifBlank { pluginCmd.command },
                                    res.widget
                                )
                            }
                            repository.refreshPluginRuntime(agentId)
                        }.onFailure { err ->
                            Toast.makeText(context, err.message ?: trZh(isZh, "插件命令失败", "Plugin command failed"), Toast.LENGTH_SHORT).show()
                        }
                    }
                    return
                }
            }
        }

        if (trimmed.isNotEmpty()) {
            recentSentMap[trimmed] = System.currentTimeMillis()
        }
        scope.launch {
            val sentOverVoice = showVoiceCall && sentAtts.isEmpty() && (voiceTurnSender?.invoke(trimmed) == true)
            if (!sentOverVoice) {
                repository.sendMessage(agentId, trimmed, sentAtts, replyTo = replyToEntryId)
            }
            listState.animateScrollToItem(0)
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
                if (err is CancellationException) return@onFailure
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
        EmojiRecentsStore.record(context, emoji)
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
                Toast.makeText(context, trZh(isZh, "正在重新生成…", "Regenerating…"), Toast.LENGTH_SHORT).show()
                scope.launch {
                    val regenOk = runCatching {
                        repository.api.regenerateMessage(agentId, anchor.entryId)
                    }.isSuccess
                    if (!regenOk) {
                        repository.sendMessage(agentId, prevUser.content, emptyList())
                    }
                    listState.animateScrollToItem(0)
                }
            }
        }
    }

    fun firstMediaAttachment(item: NormalizedChatItem): AttachmentRef? = when (item) {
        is NormalizedChatItem.MessageBubble -> item.attachments.firstOrNull()
        is NormalizedChatItem.UserAttachmentTile -> AttachmentRef(
            path = item.filePath,
            fileName = item.fileName,
            mimeType = item.mimeType
        )
        else -> null
    }

    suspend fun resolveMediaBytes(ref: AttachmentRef): Pair<ByteArray, String>? = withContext(Dispatchers.IO) {
        runCatching {
            val dUrl = ref.dataUrl
            if (!dUrl.isNullOrBlank() && dUrl.contains("base64,")) {
                val mime = dUrl.substringAfter("data:").substringBefore(";").ifBlank { ref.resolvedMime ?: "image/png" }
                return@runCatching Base64.decode(dUrl.substringAfter("base64,"), Base64.DEFAULT) to mime
            }
            val p = ref.resolvedPath ?: return@runCatching null
            if (p.startsWith("content://")) {
                val uri = Uri.parse(p)
                val mime = context.contentResolver.getType(uri) ?: ref.resolvedMime ?: "application/octet-stream"
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching null
                return@runCatching bytes to mime
            }
            if (isImageAttachment(ref)) {
                val imgDataUrl = repository.api.readAttachmentImage(p)
                if (imgDataUrl.contains("base64,")) {
                    val mime = imgDataUrl.substringAfter("data:").substringBefore(";").ifBlank { "image/png" }
                    return@runCatching Base64.decode(imgDataUrl.substringAfter("base64,"), Base64.DEFAULT) to mime
                }
            }
            repository.api.readAttachmentBytes(agentId, p)
        }.getOrNull()
    }

    fun overlayActionsFor(item: NormalizedChatItem): List<OverlayAction> {
        val bubble = item as? NormalizedChatItem.MessageBubble
        val text = extractItemCopyText(item)
        val isLocal = item.entryId.startsWith("local-")
        val media = firstMediaAttachment(item)
        return buildList {
            // Group 0: Reply / Mark Unread / Branch Thread
            if (item.isDeletable && text.isNotBlank()) add(OverlayActions.Reply)
            if (bubble != null && !bubble.isUser && !isLocal) add(OverlayActions.MarkUnread)
            if (bubble != null && !isLocal && !bubble.isStreaming) add(OverlayActions.BranchThread)

            // Group 1: Copy / Select text / Read aloud / Copy image / Save media / Full screen
            if (text.isNotBlank()) add(OverlayActions.Copy)
            if (bubble != null && text.isNotBlank()) add(OverlayActions.SelectText)
            if (bubble != null && text.isNotBlank()) add(OverlayActions.ReadAloud)
            if (media != null && isImageAttachment(media)) add(OverlayActions.CopyImage)
            if (media != null) add(OverlayActions.SaveMedia)
            if (bubble != null && text.length > 600) add(OverlayActions.OpenFullScreen)

            // Group 2: Edit / Regenerate / Resend / Cancel send / Multi-Select
            if (bubble != null && bubble.isUser && !isLocal && !bubble.isStreaming && !bubble.branched && text.isNotBlank()) {
                add(OverlayActions.Edit)
            }
            if (bubble != null && !bubble.isUser && !bubble.isStreaming && !bubble.branched) {
                add(OverlayActions.Regenerate)
            }
            if (bubble != null && bubble.localStatus == "failed") {
                add(OverlayActions.Resend)
            }
            if (bubble != null && isLocal && (bubble.localStatus == "sending" || bubble.localStatus == "queued")) {
                add(OverlayActions.CancelSend)
            }
            if (item.isDeletable && !isLocal) {
                add(OverlayActions.Select)
            }

            // Group 3: Destructive Delete
            if (item.isDeletable) {
                add(OverlayActions.Delete)
            }
        }
    }

    fun isReactable(item: NormalizedChatItem): Boolean =
        item is NormalizedChatItem.MessageBubble && !item.entryId.startsWith("local-") && item.localStatus == null

    // Priority Back-stack handling
    val actionMenuItem = longPressTarget
    BackHandler(enabled = actionMenuItem != null) { longPressTarget = null }
    BackHandler(enabled = actionMenuItem == null && showFindBar) {
        showFindBar = false
        findQuery = ""
        findRemoteHits = emptyList()
        keyboardController?.hide()
    }
    BackHandler(enabled = actionMenuItem == null && !showFindBar && isMultiSelect) {
        isMultiSelect = false
        selectedIds.clear()
    }
    BackHandler(enabled = actionMenuItem == null && !showFindBar && !isMultiSelect && editingState != null) {
        editingState = null
        textValue = TextFieldValue("")
    }
    BackHandler(enabled = actionMenuItem == null && !showFindBar && !isMultiSelect && editingState == null && quoteState != null) {
        quoteState = null
        triggerDraftSave()
    }
    BackHandler(enabled = actionMenuItem == null && !showFindBar && !isMultiSelect && showTaskProgressPopover) {
        showTaskProgressPopover = false
    }
    BackHandler(
        enabled = actionMenuItem == null && !showFindBar && !isMultiSelect && !showTaskProgressPopover &&
            (pendingDeleteIds.isNotEmpty() || showStartFreshConfirm)
    ) {
        if (!deleteInFlight) {
            pendingDeleteIds = emptyList()
            pendingDeletePreview = null
            deleteError = null
        }
        showStartFreshConfirm = false
    }
    BackHandler(
        enabled = actionMenuItem == null && !showFindBar && !isMultiSelect && !showTaskProgressPopover &&
            pendingDeleteIds.isEmpty() && !showStartFreshConfirm && showVoiceCall
    ) {
        showVoiceCall = false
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

    val overlayShown = longPressTarget != null
    val backdropBlur by animateDpAsState(
        targetValue = if (overlayShown && SupportsBackdropBlur) 16.dp else 0.dp,
        animationSpec = androidx.compose.animation.core.tween(220),
        label = "overlay_backdrop_blur"
    )

    val allDeletableIds = remember(chatState.normalizedItems) {
        chatState.normalizedItems
            .filter { it.isDeletable && !it.entryId.startsWith("local-") }
            .map { it.entryId }
            .take(500)
    }

    BotTintScope(agent = agent, enabled = homeState.botColorInChat) {
        CompositionLocalProvider(
            LocalChatFindHighlights provides findHighlights,
            LocalLightboxActionBridge provides LightboxActionBridge(
                onSendMessageAboutImage = { item, msg ->
                    val label = item.caption?.takeIf { it.isNotBlank() } ?: item.name
                    val prompt = if (label.isNotBlank()) {
                        trZh(isZh, "关于「$label」：$msg", "Regarding \"$label\": $msg")
                    } else {
                        msg
                    }
                    sendTextAndAttachments(prompt, emptyList(), null)
                },
                onStartVoiceCall = { showVoiceCall = true },
                onForwardImage = { item ->
                    fullscreenImageSource = null
                    forwardingImageItem = item
                }
            )
        ) {
            val botTint = LocalBotTint.current
            val edgeSwipeEnabled = !isMultiSelect &&
                !showFindBar &&
                fullscreenImageSource == null &&
                longPressTarget == null &&
                !showVoiceCall &&
                !isEdgeBackCompleting

            BoxWithConstraints(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(edgeSwipeEnabled, edgeExclusionPx) {
                        if (!edgeSwipeEnabled) return@pointerInput
                        val touchSlop = viewConfiguration.touchSlop
                        val widthPx = size.width.toFloat().coerceAtLeast(1f)
                        val thresholdPx = widthPx * 0.30f
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                            if (down.position.x > edgeExclusionPx) return@awaitEachGesture
                            val velocityTracker = VelocityTracker()
                            var totalDx = 0f
                            var totalDy = 0f
                            var draggingBack = false
                            var detentFired = false
                            while (true) {
                                val event = awaitPointerEvent(PointerEventPass.Initial)
                                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                if (!change.pressed) break
                                val dx = change.position.x - change.previousPosition.x
                                val dy = change.position.y - change.previousPosition.y
                                if (!draggingBack) {
                                    totalDx += dx
                                    totalDy += dy
                                    if (abs(totalDy) > touchSlop && abs(totalDy) > abs(totalDx)) {
                                        return@awaitEachGesture
                                    }
                                    if (totalDx < -touchSlop && abs(totalDx) > abs(totalDy)) {
                                        return@awaitEachGesture
                                    }
                                    if (totalDx > touchSlop && totalDx > abs(totalDy)) {
                                        draggingBack = true
                                        change.consume()
                                        velocityTracker.addPosition(change.uptimeMillis, change.position)
                                        val startX = (totalDx - touchSlop).coerceAtLeast(0f)
                                        scope.launch { edgeSwipeOffset.snapTo(startX) }
                                    }
                                } else {
                                    change.consume()
                                    velocityTracker.addPosition(change.uptimeMillis, change.position)
                                    val next = (edgeSwipeOffset.value + dx).coerceIn(0f, widthPx)
                                    if (!detentFired && next >= thresholdPx) {
                                        detentFired = true
                                        if (homeState.hapticsEnabled) RokBotHaptics.selection(hostView)
                                    } else if (detentFired && next < thresholdPx * 0.85f) {
                                        detentFired = false
                                    }
                                    scope.launch { edgeSwipeOffset.snapTo(next) }
                                }
                            }
                            if (draggingBack) {
                                val vx = velocityTracker.calculateVelocity().x
                                velocityTracker.resetTracking()
                                val shouldComplete = edgeSwipeOffset.value >= thresholdPx || vx > edgeSwipeVelocityThresholdPx
                                if (shouldComplete) {
                                    isEdgeBackCompleting = true
                                    scope.launch {
                                        edgeSwipeOffset.animateTo(
                                            targetValue = widthPx,
                                            animationSpec = tween(190, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f))
                                        )
                                        currentOnBack()
                                    }
                                } else {
                                    scope.launch {
                                        edgeSwipeOffset.animateTo(0f, RokBotMotion.SheetSpring, initialVelocity = vx)
                                    }
                                }
                            }
                        }
                    }
            ) {
                val containerWidthPx = constraints.maxWidth.toFloat().coerceAtLeast(1f)
                val edgeProgress = (edgeSwipeOffset.value / containerWidthPx).coerceIn(0f, 1f)

                if (edgeSwipeOffset.value > 0.5f) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(Color.Black.copy(alpha = 0.22f * (1f - edgeProgress)))
                    )
                }

                Scaffold(
                    containerColor = colors.bgPaper,
                    contentWindowInsets = WindowInsets(0, 0, 0, 0),
                    modifier = Modifier
                        .graphicsLayer { translationX = edgeSwipeOffset.value }
                        .then(if (backdropBlur > 0.dp) Modifier.blur(backdropBlur) else Modifier)
                ) { _ ->
                Column(
                    modifier = Modifier.fillMaxSize()
                ) {
                    val statusBarTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
                    val isTopBarFloating = !isMultiSelect
                    val floatingTopInset = (if (isTopBarFloating) statusBarTop + 64.dp else 0.dp) +
                        (if (isTopBarFloating && showFindBar) 56.dp else 0.dp) +
                        (if (isTopBarFloating && isRunning) 4.dp else 0.dp) +
                        (if (isTopBarFloating && showVoiceCall) 86.dp else 0.dp) +
                        (if (isTopBarFloating && ttsState != null) 42.dp else 0.dp)

                    @Composable
                    fun TopHeaderContent() {
                        if (!isMultiSelect) {
                            ChatTopBar(
                                agent = agent,
                                allAgents = homeState.agents,
                                gatewayUrl = gatewayUrl,
                                otherUnreadCount = otherUnreadCount,
                                isRunning = isRunning,
                                taskCapsuleEnabled = taskCapsuleEnabled,
                                showTaskPopover = showTaskProgressPopover,
                                onToggleTaskPopover = {
                                    RokBotHaptics.tick(hostView)
                                    showTaskProgressPopover = !showTaskProgressPopover
                                },
                                onBack = onBack,
                                onOpenDetail = { onOpenBotDetail(agentId) },
                                onOpenVoiceCall = {
                                    RokBotHaptics.tick(hostView)
                                    showVoiceCall = true
                                }
                            )

                            AnimatedVisibility(visible = showFindBar) {
                                ChatFindBar(
                                    query = findQuery,
                                    onQueryChange = ::onFindQueryChanged,
                                    currentIndex = findCurrentIdx,
                                    totalMatches = findMatches.size,
                                    isSearchingOlder = findIsSearchingOlder,
                                    onStepPrevious = { stepFindMatch(+1) },
                                    onStepNext = { stepFindMatch(-1) },
                                    onClose = {
                                        showFindBar = false
                                        findQuery = ""
                                        findRemoteHits = emptyList()
                                        findJob?.cancel()
                                        keyboardController?.hide()
                                    }
                                )
                            }
                        }

                        if (isRunning) {
                            LinearProgressIndicator(
                                color = if (botTint.enabled) botTint.strong else colors.blueAccent,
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
                    }

                    if (isMultiSelect) {
                        MultiSelectTopBar(
                            selectedCount = selectedIds.size,
                            allSelected = allDeletableIds.isNotEmpty() && selectedIds.size >= allDeletableIds.size,
                            onCancel = {
                                isMultiSelect = false
                                selectedIds.clear()
                            },
                            onToggleSelectAll = {
                                if (selectedIds.size >= allDeletableIds.size && allDeletableIds.isNotEmpty()) {
                                    selectedIds.clear()
                                } else {
                                    selectedIds.clear()
                                    selectedIds.addAll(allDeletableIds)
                                }
                            },
                            onDeleteClick = {
                                if (selectedIds.isNotEmpty()) {
                                    pendingDeleteIds = selectedIds.toList()
                                    pendingDeletePreview = null
                                    pendingDeleteWasMultiSelect = true
                                    deleteError = null
                                }
                            }
                        )
                    }

                    // Transcript area (with floating frosted header + top scroll fade)
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .pointerInput(isMultiSelect) {
                                if (!isMultiSelect) {
                                    detectHorizontalDragGestures(
                                        onDragEnd = {
                                            scope.launch { transcriptPeekOffset.animateTo(0f, RokBotMotion.SwipeSpring) }
                                        },
                                        onDragCancel = {
                                            scope.launch { transcriptPeekOffset.animateTo(0f, RokBotMotion.SwipeSpring) }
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
                        if ((chatState.agentId != agentId || chatState.isLoadingInitial) && displayRowsReversed.isEmpty()) {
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
                                contentPadding = PaddingValues(
                                    start = 14.dp,
                                    end = 14.dp,
                                    top = floatingTopInset + 10.dp,
                                    bottom = if (isMultiSelect) 78.dp else 12.dp
                                ),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                itemsIndexed(
                                    items = displayRowsReversed,
                                    key = { _, row -> row.key },
                                    contentType = { _, row ->
                                        when (row) {
                                            is ChatRowModel.TimestampHeader -> "timestamp_header"
                                            is ChatRowModel.NewUnreadDivider -> "new_unread_divider"
                                            is ChatRowModel.EntryRow -> when (val entry = row.item) {
                                                is NormalizedChatItem.MessageBubble -> if (entry.isUser) "msg_user" else "msg_assistant"
                                                is NormalizedChatItem.UserAttachmentTile -> "user_attachment"
                                                is NormalizedChatItem.ReasoningCard -> "reasoning"
                                                is NormalizedChatItem.ToolGroup -> "tool_group"
                                                is NormalizedChatItem.ApprovalCard -> "approval"
                                                is NormalizedChatItem.FormCard -> "form"
                                                is NormalizedChatItem.HandoffBanner -> "handoff"
                                                is NormalizedChatItem.SubagentRow -> "subagent"
                                                is NormalizedChatItem.CompactionDivider -> "compaction"
                                                is NormalizedChatItem.TurnErrorChip -> "turn_error"
                                                is NormalizedChatItem.VoiceCallReceipt -> "voice_call_receipt"
                                                else -> "entry_other"
                                            }
                                        }
                                    }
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
                                            val quotedItem = (row.item as? NormalizedChatItem.MessageBubble)?.replyTo?.let { entryById[it] }
                                            val quotedPreview = quotedItem?.let { extractItemCopyText(it).lineSequence().firstOrNull { l -> l.isNotBlank() }?.take(120) }
                                            val quotedAuthor = (quotedItem as? NormalizedChatItem.MessageBubble)?.let { qb ->
                                                if (qb.isUser) tr("你", "You")
                                                else qb.senderName?.takeIf { it.isNotBlank() } ?: qb.author?.name?.takeIf { it.isNotBlank() } ?: agent.name
                                            }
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
                                                quotedPreview = quotedPreview,
                                                quotedAuthor = quotedAuthor,
                                                onClickQuote = {
                                                    val targetId = (row.item as? NormalizedChatItem.MessageBubble)?.replyTo
                                                    if (!targetId.isNullOrBlank()) {
                                                        scope.launch { jumpToEntry(targetId) }
                                                    }
                                                },
                                                onClickGroupMember = { memberBot, displayName ->
                                                    RokBotHaptics.tick(hostView)
                                                    activeGroupMemberTarget = memberBot to displayName
                                                },
                                                onOpenVoiceReceipt = { receipt ->
                                                    RokBotHaptics.tick(hostView)
                                                    activeVoiceReceipt = receipt
                                                },
                                                onToggleReaction = { emoji -> toggleReaction(row.item.entryId, emoji) },
                                                onDoubleTapLike = {
                                                    if (isReactable(row.item)) {
                                                        RokBotHaptics.emojiPop(hostView)
                                                        toggleReaction(row.item.entryId, "❤️")
                                                    }
                                                },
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
                                                    val excerpt = extractItemCopyText(row.item).lineSequence().firstOrNull { it.isNotBlank() }.orEmpty().take(120)
                                                    if (excerpt.isNotBlank()) {
                                                        val b = row.item as? NormalizedChatItem.MessageBubble
                                                        val author = when {
                                                            b == null -> null
                                                            b.isUser -> trZh(isZh, "你", "You")
                                                            else -> b.senderName?.takeIf { it.isNotBlank() } ?: b.author?.name?.takeIf { it.isNotBlank() } ?: agent.name
                                                        }
                                                        quoteState = QuoteState(row.item.entryId, excerpt, author)
                                                        triggerDraftSave()
                                                        runCatching { focusRequester.requestFocus() }
                                                        keyboardController?.show()
                                                        composerImeFocusNonce += 1
                                                    }
                                                },
                                                onRetryFailed = {
                                                    scope.launch { repository.retryFailedMessage(row.item.entryId) }
                                                },
                                                onOpenImage = { src -> fullscreenImageSource = src },
                                                onOpenComputer = {
                                                    NativeActivityLauncher.launchComputerViewer(context, agentId, agent.name, interactive = true)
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

                        // Floating Multi-Select Bottom Pill (`N selected | Select All / Clear | Cancel | Delete`)
                        androidx.compose.animation.AnimatedVisibility(
                            visible = isMultiSelect,
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .navigationBarsPadding()
                                .padding(horizontal = 16.dp, vertical = 14.dp)
                        ) {
                            MultiSelectBottomPill(
                                selectedCount = selectedIds.size,
                                allSelected = allDeletableIds.isNotEmpty() && selectedIds.size >= allDeletableIds.size,
                                onToggleSelectAll = {
                                    if (selectedIds.size >= allDeletableIds.size && allDeletableIds.isNotEmpty()) {
                                        selectedIds.clear()
                                    } else {
                                        selectedIds.clear()
                                        selectedIds.addAll(allDeletableIds)
                                    }
                                },
                                onCancel = {
                                    isMultiSelect = false
                                    selectedIds.clear()
                                },
                                onDelete = {
                                    if (selectedIds.isNotEmpty()) {
                                        pendingDeleteIds = selectedIds.toList()
                                        pendingDeletePreview = null
                                        pendingDeleteWasMultiSelect = true
                                        deleteError = null
                                    }
                                }
                            )
                        }

                        // Jump-to-bottom FAB
                        androidx.compose.animation.AnimatedVisibility(
                            visible = showJumpToBottom && !isMultiSelect,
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
                                    .padding(top = statusBarTop + 64.dp, start = 36.dp, end = 14.dp)
                            )
                        }

                        // Smooth top vertical scroll fade + floating frosted ChatTopBar + overlays
                        if (isTopBarFloating) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .fillMaxWidth()
                                    .height(statusBarTop + 68.dp)
                                    .background(
                                        Brush.verticalGradient(
                                            colors = listOf(
                                                colors.bgPaper.copy(alpha = 0.96f),
                                                colors.bgPaper.copy(alpha = 0.78f),
                                                colors.bgPaper.copy(alpha = 0f)
                                            )
                                        )
                                    )
                            )

                            Column(
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .fillMaxWidth()
                                    .statusBarsPadding()
                            ) {
                                TopHeaderContent()
                            }
                        }
                    }

                    // Active/thinking Bot status row + Composer Bar + Plugin Composer Actions
                    if (!isMultiSelect) {
                        AnimatedVisibility(visible = isRunning) {
                            ActiveBotStatusRow(
                                agent = agent,
                                allAgents = homeState.agents,
                                gatewayUrl = gatewayUrl,
                                label = humanizeTaskStep(agent.activeProgress?.currentStep ?: agent.activeProgress?.title, isZh),
                                activeGroupMembers = activeGroupMembers
                            )
                        }
                        PluginSlotHost(
                            slotName = "chat.composer.actions",
                            repository = repository,
                            agentId = agentId,
                            onInsertText = ::insertTextIntoComposer
                        )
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
                            editingState = editingState,
                            onCancelEdit = {
                                editingState = null
                                textValue = TextFieldValue("")
                            },
                            onConfirmEdit = {
                                val ed = editingState ?: return@ComposerBar
                                val updatedContent = textValue.text.trim()
                                if (updatedContent.isEmpty()) return@ComposerBar
                                editingState = null
                                textValue = TextFieldValue("")
                                scope.launch {
                                    runCatching {
                                        repository.api.editMessage(agentId, ed.entryId, updatedContent, rerun = true)
                                    }.onSuccess {
                                        RokBotHaptics.confirm(hostView)
                                        Toast.makeText(context, trZh(isZh, "消息已更新", "Message updated"), Toast.LENGTH_SHORT).show()
                                        repository.openChat(agentId)
                                    }.onFailure { err ->
                                        RokBotHaptics.reject(hostView)
                                        Toast.makeText(context, err.message ?: trZh(isZh, "编辑失败", "Edit failed"), Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                            failedSends = failedSendsSummary,
                            onRetryAllFailed = {
                                val ids = chatState.normalizedItems
                                    .filterIsInstance<NormalizedChatItem.MessageBubble>()
                                    .filter { it.localStatus == "failed" }
                                    .map { it.entryId }
                                scope.launch {
                                    ids.forEach { repository.retryFailedMessage(it) }
                                }
                            },
                            onDiscardAllFailed = {
                                val ids = chatState.normalizedItems
                                    .filterIsInstance<NormalizedChatItem.MessageBubble>()
                                    .filter { it.localStatus == "failed" }
                                    .map { it.entryId }
                                scope.launch {
                                    ids.forEach { repository.discardFailedMessage(it) }
                                }
                            },
                            onJumpToFailed = { entryId ->
                                scope.launch { jumpToEntry(entryId) }
                            },
                            attachments = composerAttachments,
                            onAddAttachment = { uri ->
                                val itemId = UUID.randomUUID().toString()
                                val initial = ComposerAttachmentItem(
                                    id = itemId,
                                    localUri = uri.toString(),
                                    name = resolveAttachmentDisplayName(context, uri),
                                    mimeType = runCatching { context.contentResolver.getType(uri) }.getOrNull()
                                )
                                composerAttachments.add(initial)
                                startAttachmentUpload(itemId, uri)
                            },
                            onRemoveAttachment = { id ->
                                uploadJobs.remove(id)?.cancel()
                                composerAttachments.removeAll { it.id == id }
                                triggerDraftSave()
                            },
                            onRetryAttachment = { id ->
                                val idx = composerAttachments.indexOfFirst { it.id == id }
                                if (idx >= 0) {
                                    val att = composerAttachments[idx]
                                    composerAttachments[idx] = att.copy(error = null, progress = 0f, committedPath = null)
                                    startAttachmentUpload(id, Uri.parse(att.localUri))
                                }
                            },
                            onPreviewImage = { src -> fullscreenImageSource = src },
                            suggestions = chatState.suggestions,
                            suggestionSettings = homeState.suggestionSettings,
                            recentSentTexts = recentSentTexts,
                            isSuggestionsLoading = chatState.isSuggestionsLoading,
                            suggestionsDismissed = chatState.suggestionsDismissed,
                            onDismissSuggestions = {
                                repository.dismissSuggestions(agentId)
                                scope.launch { repository.api.postSuggestionFeedback(agentId, "dismiss", "", emptyList()) }
                            },
                            onTapSuggestionSend = { chip, isPhrase, shown ->
                                inlineCompletion = ""
                                activeCompletionFull = null
                                val q = quoteState
                                quoteState = null
                                if (!isPhrase) {
                                    scope.launch { repository.api.postSuggestionFeedback(agentId, "tap", chip, shown) }
                                }
                                sendTextAndAttachments(chip, emptyList(), q?.entryId)
                            },
                            onLongPressSuggestionInsert = { chip ->
                                textValue = TextFieldValue(chip, TextRange(chip.length))
                                triggerDraftSave()
                                runCatching { focusRequester.requestFocus() }
                                keyboardController?.show()
                                composerImeFocusNonce += 1
                            },
                            onTapLocalMatchFill = { chip ->
                                inlineCompletion = ""
                                activeCompletionFull = null
                                textValue = TextFieldValue(chip, TextRange(chip.length))
                                triggerDraftSave()
                            },
                            inlineCompletion = inlineCompletion,
                            onAcceptInlineCompletion = {
                                if (inlineCompletion.isNotBlank()) {
                                    val combined = textValue.text + inlineCompletion
                                    acceptedCompletionFull = combined
                                    inlineCompletion = ""
                                    activeCompletionFull = null
                                    textValue = TextFieldValue(combined, TextRange(combined.length))
                                    triggerDraftSave()
                                }
                            },
                            onDismissInlineCompletion = {
                                dismissedCompletionDraft = textValue.text
                                inlineCompletion = ""
                                activeCompletionFull = null
                                repository.api.cancelInlineCompletion()
                            },
                            onSend = {
                                val rawText = textValue.text.trim()
                                val q = quoteState
                                val sentAtts = currentDraftAttachments()
                                textValue = TextFieldValue("")
                                quoteState = null
                                inlineCompletion = ""
                                activeCompletionFull = null
                                composerAttachments.clear()
                                uploadJobs.values.forEach { it.cancel() }
                                uploadJobs.clear()
                                sendTextAndAttachments(rawText, sentAtts, q?.entryId)
                            },
                            onDirectSendText = { directText ->
                                val q = quoteState
                                textValue = TextFieldValue("")
                                quoteState = null
                                inlineCompletion = ""
                                activeCompletionFull = null
                                sendTextAndAttachments(directText, emptyList(), q?.entryId)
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
                            repository = repository,
                            imePaddingEnabled = !showFindBar
                        )
                    }
                }
                }

                // Subtle left-edge shadow scrim while swiping back
                if (edgeSwipeOffset.value > 0.5f) {
                    Box(
                        modifier = Modifier
                            .offset { IntOffset((edgeSwipeOffset.value - with(density) { 14.dp.toPx() }).roundToInt(), 0) }
                            .width(14.dp)
                            .fillMaxHeight()
                            .background(
                                Brush.horizontalGradient(
                                    colors = listOf(
                                        Color.Transparent,
                                        Color.Black.copy(alpha = 0.16f * (1f - edgeProgress))
                                    )
                                )
                            )
                    )
                }
            }

            // Flagship long-press overlay (`MessageLiftMenu`, matching ref-06 1:1)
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
                                OverlayActions.SelectText.id -> {
                                    selectTextContent = extractItemCopyText(liveItem)
                                }
                                OverlayActions.OpenFullScreen.id -> {
                                    fullScreenMessageContent = extractItemCopyText(liveItem)
                                }
                                OverlayActions.CopyImage.id -> {
                                    val ref = firstMediaAttachment(liveItem)
                                    if (ref != null) {
                                        scope.launch {
                                            val resolved = resolveMediaBytes(ref)
                                            val ok = resolved != null && copyImageBytesToClipboard(context, resolved.first, ref.resolvedName)
                                            if (ok) {
                                                RokBotHaptics.confirm(hostView)
                                                Toast.makeText(context, trZh(isZh, "已复制图片", "Image copied"), Toast.LENGTH_SHORT).show()
                                            } else {
                                                RokBotHaptics.reject(hostView)
                                                Toast.makeText(context, trZh(isZh, "复制图片失败", "Failed to copy image"), Toast.LENGTH_SHORT).show()
                                            }
                                        }
                                    }
                                }
                                OverlayActions.SaveMedia.id -> {
                                    val ref = firstMediaAttachment(liveItem)
                                    if (ref != null) {
                                        scope.launch {
                                            val resolved = resolveMediaBytes(ref)
                                            val ok = resolved != null && saveMediaBytesToDevice(
                                                context,
                                                resolved.first,
                                                ref.resolvedName,
                                                resolved.second
                                            )
                                            if (ok) {
                                                RokBotHaptics.confirm(hostView)
                                                Toast.makeText(context, trZh(isZh, "已保存到相册/下载", "Saved to device"), Toast.LENGTH_SHORT).show()
                                            } else {
                                                RokBotHaptics.reject(hostView)
                                                Toast.makeText(context, trZh(isZh, "保存媒体失败", "Failed to save media"), Toast.LENGTH_SHORT).show()
                                            }
                                        }
                                    }
                                }
                                OverlayActions.Reply.id -> {
                                    val excerpt = extractItemCopyText(liveItem).lineSequence().firstOrNull { it.isNotBlank() }.orEmpty().take(120)
                                    if (excerpt.isNotBlank()) {
                                        val author = when {
                                            bubble == null -> null
                                            bubble.isUser -> trZh(isZh, "你", "You")
                                            else -> bubble.senderName?.takeIf { it.isNotBlank() } ?: bubble.author?.name?.takeIf { it.isNotBlank() } ?: agent.name
                                        }
                                        quoteState = QuoteState(liveItem.entryId, excerpt, author)
                                        triggerDraftSave()
                                        composerImeFocusNonce += 1
                                    }
                                }
                                OverlayActions.MarkUnread.id -> {
                                    scope.launch {
                                        runCatching { repository.setAgentUnread(agentId, true) }
                                            .onSuccess {
                                                RokBotHaptics.confirm(hostView)
                                                Toast.makeText(context, trZh(isZh, "已标为未读", "Marked as unread"), Toast.LENGTH_SHORT).show()
                                            }
                                            .onFailure { err ->
                                                RokBotHaptics.reject(hostView)
                                                Toast.makeText(context, err.message ?: trZh(isZh, "操作失败", "Failed"), Toast.LENGTH_SHORT).show()
                                            }
                                    }
                                }
                                OverlayActions.BranchThread.id -> {
                                    scope.launch {
                                        runCatching { repository.api.branchConversation(agentId, liveItem.entryId) }
                                            .onSuccess { res ->
                                                RokBotHaptics.confirm(hostView)
                                                val branchedName = res.agent?.name?.takeIf { it.isNotBlank() }
                                                Toast.makeText(
                                                    context,
                                                    if (branchedName != null) trZh(isZh, "已创建分支对话：$branchedName", "Branched: $branchedName")
                                                    else trZh(isZh, "已创建分支对话", "Branch conversation created"),
                                                    Toast.LENGTH_SHORT
                                                ).show()
                                            }
                                            .onFailure { err ->
                                                RokBotHaptics.reject(hostView)
                                                Toast.makeText(context, err.message ?: trZh(isZh, "创建分支失败", "Branch failed"), Toast.LENGTH_SHORT).show()
                                            }
                                    }
                                }
                                OverlayActions.ReadAloud.id -> readAloud(extractItemCopyText(liveItem))
                                OverlayActions.Edit.id -> {
                                    if (bubble != null) {
                                        quoteState = null
                                        editingState = EditingMessageState(bubble.entryId, bubble.content)
                                        textValue = TextFieldValue(bubble.content, TextRange(bubble.content.length))
                                        composerImeFocusNonce += 1
                                    }
                                }
                                OverlayActions.Resend.id -> {
                                    if (bubble != null && bubble.localStatus == "failed") {
                                        scope.launch { repository.retryFailedMessage(bubble.entryId) }
                                    }
                                }
                                OverlayActions.Regenerate.id -> {
                                    retryTurn(liveItem)
                                }
                                OverlayActions.CancelSend.id -> {
                                    scope.launch {
                                        val cancelled = repository.cancelOutboxItem(liveItem.entryId)
                                        RokBotHaptics.confirm(hostView)
                                        if (cancelled != null && cancelled.prompt.isNotBlank() && textValue.text.isBlank()) {
                                            textValue = TextFieldValue(cancelled.prompt, TextRange(cancelled.prompt.length))
                                        }
                                        Toast.makeText(context, trZh(isZh, "已取消发送", "Send cancelled"), Toast.LENGTH_SHORT).show()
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
                                        // Single delete opens confirmation directly with 72-char preview WITHOUT forcing multi-select!
                                        pendingDeleteIds = listOf(liveItem.entryId)
                                        pendingDeletePreview = extractItemCopyText(liveItem)
                                            .replace(Regex("\\s+"), " ")
                                            .trim()
                                            .take(72)
                                        pendingDeleteWasMultiSelect = false
                                        deleteError = null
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
                            quotedPreview = null,
                            quotedAuthor = null,
                            onClickQuote = null,
                            onClickGroupMember = null,
                            onOpenVoiceReceipt = {},
                            onToggleReaction = null,
                            onRetryFailed = {},
                            onRetryTurn = {},
                            onOpenImage = {},
                            onOpenComputer = {},
                            showLinkPreviews = false
                        )
                    }
                }
            }

            // Single or Multi-Message Delete Confirmation Sheet (awaits API result before closing!)
            if (pendingDeleteIds.isNotEmpty()) {
                MessageDeleteConfirmSheet(
                    count = pendingDeleteIds.size,
                    previewSnippet = pendingDeletePreview,
                    isDeleting = deleteInFlight,
                    errorMessage = deleteError,
                    onDismiss = {
                        if (!deleteInFlight) {
                            pendingDeleteIds = emptyList()
                            pendingDeletePreview = null
                            deleteError = null
                        }
                    },
                    onConfirmDelete = {
                        if (deleteInFlight) return@MessageDeleteConfirmSheet
                        val toDelete = pendingDeleteIds.toList()
                        deleteInFlight = true
                        deleteError = null
                        scope.launch {
                            val res = repository.deleteMessages(agentId, toDelete)
                            deleteInFlight = false
                            res.onSuccess {
                                RokBotHaptics.confirm(hostView)
                                pendingDeleteIds = emptyList()
                                pendingDeletePreview = null
                                deleteError = null
                                if (pendingDeleteWasMultiSelect) {
                                    isMultiSelect = false
                                    selectedIds.clear()
                                }
                                Toast.makeText(
                                    context,
                                    if (toDelete.size == 1) trZh(isZh, "已删除消息", "Message deleted")
                                    else trZh(isZh, "已删除 ${toDelete.size} 条消息", "Deleted ${toDelete.size} messages"),
                                    Toast.LENGTH_SHORT
                                ).show()
                            }.onFailure { err ->
                                RokBotHaptics.reject(hostView)
                                deleteError = err.message ?: trZh(isZh, "删除失败，请重试", "Delete failed. Please try again.")
                            }
                        }
                    }
                )
            }

            // Playable Voice Call Transcript Sheet
            activeVoiceReceipt?.let { receipt ->
                VoiceCallTranscriptSheet(
                    agentId = agentId,
                    agentName = agent.name.ifBlank { agent.id },
                    receipt = receipt,
                    repository = repository,
                    onDismiss = { activeVoiceReceipt = null }
                )
            }

            // Group Member Quick Action Sheet (`DM Bot`, `Mention @Bot`, `View Profile`)
            activeGroupMemberTarget?.let { (memberBot, displayName) ->
                val resolvedName = memberBot?.name?.takeIf { it.isNotBlank() } ?: displayName
                ModalBottomSheet(
                    onDismissRequest = { activeGroupMemberTarget = null },
                    containerColor = colors.bgHeader,
                    shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
                ) {
                    Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (memberBot != null) {
                                AgentAvatar(
                                    agent = memberBot,
                                    allAgents = homeState.agents,
                                    gatewayUrl = gatewayUrl,
                                    size = 36.dp
                                )
                                Spacer(Modifier.width(10.dp))
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(resolvedName, color = colors.textPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                                if (!memberBot?.title.isNullOrBlank()) {
                                    Text(memberBot!!.title, color = colors.textSecondary, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        InsetGroup {
                            InsetNavRow(
                                title = tr("提及 @$resolvedName", "Mention @$resolvedName"),
                                leadingIcon = Icons.Rounded.AlternateEmail,
                                onClick = {
                                    activeGroupMemberTarget = null
                                    val cur = textValue.text
                                    val prefix = if (cur.isEmpty() || cur.endsWith(" ") || cur.endsWith("\n")) cur else "$cur "
                                    val updated = "$prefix@$resolvedName "
                                    textValue = TextFieldValue(updated, TextRange(updated.length))
                                    composerImeFocusNonce += 1
                                }
                            )
                            if (memberBot != null) {
                                InsetDivider()
                                InsetNavRow(
                                    title = tr("私聊 $resolvedName", "DM $resolvedName"),
                                    leadingIcon = Icons.Rounded.ChatBubbleOutline,
                                    onClick = {
                                        activeGroupMemberTarget = null
                                        onOpenBotDetail(memberBot.id)
                                    }
                                )
                                InsetDivider()
                                InsetNavRow(
                                    title = tr("查看资料", "View Profile"),
                                    leadingIcon = Icons.Rounded.PersonOutline,
                                    onClick = {
                                        activeGroupMemberTarget = null
                                        onOpenBotDetail(memberBot.id)
                                    }
                                )
                            }
                        }
                        Spacer(Modifier.height(24.dp))
                    }
                }
            }

            // Substring Text Selection Dialog (`Select text`)
            selectTextContent?.let { raw ->
                AlertDialog(
                    onDismissRequest = { selectTextContent = null },
                    containerColor = colors.bgCard,
                    title = { Text(tr("选择文本", "Select text"), color = colors.textPrimary, fontWeight = FontWeight.SemiBold) },
                    text = {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 360.dp)
                                .verticalScroll(rememberScrollState())
                        ) {
                            SelectionContainer {
                                Text(
                                    text = raw,
                                    color = colors.textPrimary,
                                    fontSize = 15.sp,
                                    lineHeight = 22.sp
                                )
                            }
                        }
                    },
                    confirmButton = {
                        TextButton(onClick = {
                            copyToClipboard(context, raw)
                            RokBotHaptics.confirm(hostView)
                            selectTextContent = null
                            Toast.makeText(context, trZh(isZh, "已复制全文", "Copied all"), Toast.LENGTH_SHORT).show()
                        }) {
                            Text(tr("复制全部", "Copy all"), color = colors.blueAccent)
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { selectTextContent = null }) {
                            Text(tr("关闭", "Close"), color = colors.textSecondary)
                        }
                    }
                )
            }

            // Full-Screen Long Message Reader (`Open full screen`)
            fullScreenMessageContent?.let { raw ->
                ModalBottomSheet(
                    onDismissRequest = { fullScreenMessageContent = null },
                    containerColor = colors.bgPaper,
                    shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .fillMaxHeight(0.88f)
                            .padding(horizontal = 18.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = tr("全屏阅读", "Full screen"),
                                color = colors.textPrimary,
                                fontSize = 17.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = {
                                copyToClipboard(context, raw)
                                RokBotHaptics.confirm(hostView)
                                Toast.makeText(context, trZh(isZh, "已复制", "Copied"), Toast.LENGTH_SHORT).show()
                            }) {
                                Text(tr("复制", "Copy"), color = colors.blueAccent)
                            }
                        }
                        HorizontalDivider(thickness = RokBotSize.divider, color = colors.border)
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .verticalScroll(rememberScrollState())
                                .padding(vertical = 14.dp)
                        ) {
                            SelectionContainer {
                                RokBotMarkdown(
                                    content = raw,
                                    textColor = colors.textPrimary,
                                    isStreaming = false
                                )
                            }
                        }
                    }
                }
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

            fullscreenImageSource?.let { src ->
                val resolvedName = src.substringAfterLast('/').substringBefore('?')
                    .takeIf { it.isNotBlank() && !src.startsWith("data:", ignoreCase = true) }
                    ?: "image.png"
                MediaLightboxDialog(
                    images = listOf(MediaLightboxItem(source = src, name = resolvedName)),
                    initialIndex = 0,
                    onDismiss = { fullscreenImageSource = null }
                )
            }

            forwardingImageItem?.let { item ->
                ModalBottomSheet(
                    onDismissRequest = { forwardingImageItem = null },
                    containerColor = colors.bgHeader,
                    shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 16.dp, vertical = 8.dp)
                    ) {
                        Text(
                            text = tr("转发到 Bot", "Forward to Bot"),
                            color = colors.textPrimary,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(bottom = 10.dp)
                        )
                        val candidates = homeState.agents.filter { !it.isHiddenFromSidebar }
                        InsetGroup {
                            candidates.take(12).forEachIndexed { idx, targetBot ->
                                if (idx > 0) InsetDivider()
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable {
                                            val label = item.caption?.takeIf { it.isNotBlank() } ?: item.name
                                            val forwardPrompt = trZh(
                                                isZh,
                                                "转发图片「$label」：${item.source}",
                                                "Forwarded image \"$label\": ${item.source}"
                                            )
                                            forwardingImageItem = null
                                            scope.launch {
                                                runCatching { repository.sendMessage(targetBot.id, forwardPrompt, emptyList()) }
                                                    .onSuccess {
                                                        Toast.makeText(
                                                            context,
                                                            trZh(isZh, "已转发给 ${targetBot.name}", "Forwarded to ${targetBot.name}"),
                                                            Toast.LENGTH_SHORT
                                                        ).show()
                                                    }
                                                    .onFailure {
                                                        Toast.makeText(context, trZh(isZh, "转发失败", "Forward failed"), Toast.LENGTH_SHORT).show()
                                                    }
                                            }
                                        }
                                        .padding(horizontal = 14.dp, vertical = 11.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    AgentAvatar(
                                        agent = targetBot,
                                        allAgents = homeState.agents,
                                        gatewayUrl = gatewayUrl,
                                        size = 36.dp
                                    )
                                    Spacer(Modifier.width(12.dp))
                                    Text(
                                        text = targetBot.name.ifBlank { targetBot.id },
                                        color = colors.textPrimary,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                        Spacer(Modifier.height(18.dp))
                    }
                }
            }
        }
    }

    activePluginSlashSheet?.let { (pluginId, title, widgetJson) ->
        PluginActionResultSheet(
            pluginId = pluginId,
            title = title,
            widgetJson = widgetJson,
            repository = repository,
            agentId = agentId,
            onInsertText = ::insertTextIntoComposer,
            onDismiss = { activePluginSlashSheet = null }
        )
    }
}

@Composable
private fun ChatTopBar(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    otherUnreadCount: Int,
    isRunning: Boolean,
    taskCapsuleEnabled: Boolean,
    showTaskPopover: Boolean,
    onToggleTaskPopover: () -> Unit,
    onBack: () -> Unit,
    onOpenDetail: () -> Unit,
    onOpenVoiceCall: () -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val prog = agent.activeProgress
    // Stale task filtering: hide idle stale progress capsules older than 6h
    val progressIsFresh = remember(prog, isRunning, agent.lastActivityAt, agent.updatedAtMs) {
        if (isRunning) true
        else if (prog == null) false
        else {
            val lastTs = maxOf(agent.lastActivityAt, agent.updatedAtMs, agent.updatedAt)
            lastTs <= 0L || (System.currentTimeMillis() - lastTs) < STALE_IN_PROGRESS_TASK_MS
        }
    }
    val showTaskCapsule = taskCapsuleEnabled && (isRunning || (prog != null && progressIsFresh))
    val isReviewOrBlocked = prog?.status.equals("for_review", ignoreCase = true) ||
        prog?.status.equals("blocked", ignoreCase = true) ||
        prog?.phase.equals("for_review", ignoreCase = true) ||
        prog?.phase.equals("blocked", ignoreCase = true)
    val chevronRot by animateFloatAsState(
        targetValue = if (showTaskPopover) 180f else 0f,
        animationSpec = RokBotMotion.TactileSpring,
        label = "task_capsule_chevron"
    )

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        // Left floating frosted Back pill with optional black unread counter badge (matching ref-05 & ref-07!)
        val backInteraction = remember { MutableInteractionSource() }
        if (otherUnreadCount > 0) {
            Surface(
                onClick = onBack,
                interactionSource = backInteraction,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgGlass,
                border = BorderStroke(RokBotSize.border, colors.borderSubtle),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .height(40.dp)
                    .rokBotPressScale(pressedScale = 0.95f, interactionSource = backInteraction)
            ) {
                Row(
                    modifier = Modifier.padding(start = 10.dp, end = 9.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                        contentDescription = tr("返回", "Back"),
                        tint = colors.textPrimary,
                        modifier = Modifier.size(19.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Box(
                        modifier = Modifier
                            .defaultMinSize(minWidth = 20.dp, minHeight = 20.dp)
                            .clip(CircleShape)
                            .background(colors.textPrimary)
                            .padding(horizontal = 5.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (otherUnreadCount > 99) "99+" else otherUnreadCount.toString(),
                            color = colors.bgCard,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        } else {
            Surface(
                onClick = onBack,
                interactionSource = backInteraction,
                shape = CircleShape,
                color = colors.bgGlass,
                border = BorderStroke(RokBotSize.border, colors.borderSubtle),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .size(40.dp)
                    .rokBotPressScale(pressedScale = 0.95f, interactionSource = backInteraction)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                        contentDescription = tr("返回", "Back"),
                        tint = colors.textPrimary,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }

        Spacer(Modifier.width(8.dp))

        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            val detailInteraction = remember { MutableInteractionSource() }
            Surface(
                onClick = onOpenDetail,
                interactionSource = detailInteraction,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgGlass,
                border = BorderStroke(RokBotSize.border, colors.borderSubtle),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .weight(1f, fill = false)
                    .rokBotPressScale(pressedScale = 0.96f, interactionSource = detailInteraction)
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
                val rawStep = prog?.currentStep?.takeIf { it.isNotBlank() }
                    ?: prog?.title?.takeIf { it.isNotBlank() }
                    ?: prog?.summary?.takeIf { it.isNotBlank() }
                val stepLabel = humanizeTaskStep(rawStep, isZh) ?: tr("正在推进…", "Working…")
                val subLabel = when {
                    isReviewOrBlocked -> tr("• 等待确认", "• Needs input")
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
                val taskInteraction = remember { MutableInteractionSource() }
                Surface(
                    onClick = onToggleTaskPopover,
                    interactionSource = taskInteraction,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard.copy(alpha = 0.96f),
                    border = BorderStroke(
                        if (showTaskPopover || isReviewOrBlocked) 1.dp else RokBotSize.border,
                        when {
                            isReviewOrBlocked -> colors.warning
                            showTaskPopover -> colors.accent
                            else -> colors.border
                        }
                    ),
                    shadowElevation = 2.dp,
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .rokBotPressScale(pressedScale = 0.96f, interactionSource = taskInteraction)
                ) {
                    Row(
                        modifier = Modifier.padding(start = 9.dp, end = 7.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        when {
                            isReviewOrBlocked -> {
                                Box(
                                    modifier = Modifier
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(colors.warning)
                                )
                            }
                            determinate != null -> {
                                CircularProgressIndicator(
                                    progress = { determinate },
                                    strokeWidth = 2.dp,
                                    color = colors.textPrimary,
                                    trackColor = colors.bgSurface2,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                            else -> {
                                CircularProgressIndicator(
                                    strokeWidth = 2.dp,
                                    color = colors.textPrimary,
                                    trackColor = colors.bgSurface2,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                        Spacer(Modifier.width(7.dp))
                        Column(modifier = Modifier.widthIn(max = 108.dp)) {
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
                                    color = if (isReviewOrBlocked) colors.warning else colors.textMuted,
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

        // Right control: frosted 40dp Voice Call handset button in 1:1 chats
        if (!agent.isGroup) {
            Spacer(Modifier.width(6.dp))
            val callInteraction = remember { MutableInteractionSource() }
            Surface(
                onClick = onOpenVoiceCall,
                interactionSource = callInteraction,
                shape = CircleShape,
                color = colors.bgGlass,
                border = BorderStroke(RokBotSize.border, colors.borderSubtle),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .size(40.dp)
                    .rokBotPressScale(pressedScale = 0.95f, interactionSource = callInteraction)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.Call,
                        contentDescription = tr("语音通话", "Voice call"),
                        tint = colors.textPrimary,
                        modifier = Modifier.size(19.dp)
                    )
                }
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
    val isZh = LocalIsChinese.current
    val snapProg = snapshot?.activeProgress
    val agentProg = agent.activeProgress
    val now = System.currentTimeMillis()

    // Stale task filtering (tasks-proactive.cjs parity: drop stale open > 24h & idle in_progress > 6h)
    val tasks = remember(snapshot, isRunning) {
        snapshot?.tasks.orEmpty().filter { t ->
            val st = t.status.orEmpty().lowercase(Locale.US)
            val updated = t.updatedAtMs
            when {
                updated <= 0L -> true
                st == "done" || st == "completed" -> true
                (st == "in_progress" || st == "running") && !isRunning -> (now - updated) < STALE_IN_PROGRESS_TASK_MS
                st == "open" || st == "pending" -> (now - updated) < STALE_OPEN_TASK_MS
                else -> true
            }
        }
    }
    val workers = snapshot?.workers.orEmpty()
    val recentActivities = remember(snapshot) {
        snapshot?.activity.orEmpty().takeLast(3).asReversed()
    }

    val doneCount = snapProg?.done ?: agentProg?.done ?: tasks.count { it.status == "done" || it.status == "completed" }
    val totalCount = snapProg?.total ?: agentProg?.total ?: tasks.size
    val progressRatio: Float? = when {
        agentProg?.percent != null -> (agentProg.percent / 100f).coerceIn(0f, 1f)
        totalCount > 0 -> (doneCount.toFloat() / totalCount.toFloat()).coerceIn(0f, 1f)
        else -> null
    }
    val rawHeadline = snapProg?.summary?.takeIf { it.isNotBlank() }
        ?: agentProg?.title?.takeIf { it.isNotBlank() }
        ?: agentProg?.currentStep?.takeIf { it.isNotBlank() }
        ?: agentProg?.summary?.takeIf { it.isNotBlank() }
    val headline = humanizeTaskStep(rawHeadline, isZh) ?: tr("正在推进任务", "Working on task")

    Surface(
        shape = RoundedCornerShape(20.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = 10.dp,
        modifier = modifier.widthIn(min = 260.dp, max = 330.dp)
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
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

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (tasks.isNotEmpty()) {
                    tasks.take(5).forEach { step ->
                        val st = step.status.orEmpty().lowercase(Locale.US)
                        val isDone = st == "done" || st == "completed"
                        val isInProgress = st == "in_progress" || st == "running"
                        val isReviewOrBlocked = st == "for_review" || st == "blocked"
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
                                    isReviewOrBlocked -> Icon(
                                        imageVector = Icons.Rounded.PauseCircle,
                                        contentDescription = null,
                                        tint = colors.warning,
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
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            text = humanizeTaskStep(step.title, isZh) ?: step.title,
                                            color = colors.textPrimary,
                                            fontSize = 13.sp,
                                            fontWeight = if (isInProgress || isReviewOrBlocked) FontWeight.SemiBold else FontWeight.Normal,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false)
                                        )
                                        if (isReviewOrBlocked) {
                                            Spacer(Modifier.width(6.dp))
                                            Text(
                                                text = tr("等待确认", "Needs review"),
                                                color = colors.warning,
                                                fontSize = 10.5.sp,
                                                fontWeight = FontWeight.SemiBold
                                            )
                                        }
                                    }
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
                } else if (recentActivities.isNotEmpty()) {
                    val hhmmss = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }
                    recentActivities.forEach { act ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.bgSurface2,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (act.atMs > 0L) {
                                    Text(
                                        text = hhmmss.format(Date(act.atMs)),
                                        color = colors.textMuted,
                                        fontSize = 10.5.sp
                                    )
                                    Spacer(Modifier.width(8.dp))
                                }
                                Text(
                                    text = humanizeTaskStep(act.label, isZh) ?: act.label.orEmpty(),
                                    color = colors.textPrimary,
                                    fontSize = 12.5.sp,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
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
                                text = humanizeTaskStep(agentProg?.currentStep, isZh)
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
                                    text = if (w.stalled) {
                                        tr("等待确认 · ${sec}秒", "Needs input · ${sec}s")
                                    } else {
                                        tr("${sec}秒 · ${w.toolCallCount} 次调用", "${sec}s · ${w.toolCallCount} calls")
                                    },
                                    color = if (w.stalled) colors.warning else colors.textMuted,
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

private fun humanizeTaskStep(raw: String?, isZh: Boolean): String? {
    val t = raw?.trim().orEmpty()
    if (t.isEmpty()) return null
    val lower = t.lowercase(Locale.US)
    return when {
        lower == "shell" || lower == "bash" || lower == "run_shell" || lower.startsWith("background command") ->
            if (isZh) "正在执行终端命令" else "Running command"
        lower == "thinking" || lower == "reasoning" ->
            if (isZh) "正在分析与思考" else "Thinking"
        else -> t
    }
}

@Composable
private fun ActiveBotStatusRow(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    label: String?,
    activeGroupMembers: List<AgentSummary>
) {
    val colors = RokBotPalette
    val reducedMotion = LocalReducedMotion.current
    val defaultText = tr("正在推进", "Chipping away")
    val resolvedLabel = when {
        activeGroupMembers.size == 1 -> {
            val n = activeGroupMembers.first().name.ifBlank { activeGroupMembers.first().id }
            label?.takeIf { it.isNotBlank() }?.let { "$n · $it" } ?: "$n · $defaultText"
        }
        activeGroupMembers.size > 1 -> {
            tr("${activeGroupMembers.size} 位成员正在推进", "${activeGroupMembers.size} members chipping away")
        }
        !label.isNullOrBlank() -> label
        else -> defaultText
    }

    val shimmerX = if (reducedMotion) {
        0f
    } else {
        val transition = rememberInfiniteTransition(label = "active_bot_status_shimmer")
        val pos by transition.animateFloat(
            initialValue = -160f,
            targetValue = 520f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1600, easing = LinearEasing),
                repeatMode = RepeatMode.Restart
            ),
            label = "shimmer_x"
        )
        pos
    }

    val baseColor = colors.textMuted
    val highlightColor = colors.textPrimary.copy(alpha = if (colors.isDark) 0.90f else 0.78f)
    val textBrush = remember(shimmerX, baseColor, highlightColor, reducedMotion) {
        if (reducedMotion) {
            null
        } else {
            Brush.linearGradient(
                colors = listOf(baseColor, highlightColor, baseColor),
                start = Offset(shimmerX - 110f, 0f),
                end = Offset(shimmerX + 110f, 0f)
            )
        }
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.bgPaper)
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (activeGroupMembers.isNotEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) {
                activeGroupMembers.take(3).forEach { member ->
                    AgentAvatar(
                        agent = member,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        size = 22.dp,
                        showRunningDot = false
                    )
                }
            }
        } else {
            AgentAvatar(
                agent = agent,
                allAgents = allAgents,
                gatewayUrl = gatewayUrl,
                size = 22.dp,
                showRunningDot = false
            )
        }
        Spacer(Modifier.width(8.dp))
        Text(
            text = resolvedLabel,
            style = if (textBrush != null) {
                TextStyle(
                    brush = textBrush,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            } else {
                TextStyle(
                    color = colors.textSecondary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            },
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun MultiSelectTopBar(
    selectedCount: Int,
    allSelected: Boolean,
    onCancel: () -> Unit,
    onToggleSelectAll: () -> Unit,
    onDeleteClick: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.bgHeader)
            .statusBarsPadding()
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
        TextButton(onClick = onToggleSelectAll) {
            Text(
                text = if (allSelected) tr("清空", "Clear") else tr("全选", "Select all"),
                color = colors.blueAccent
            )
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

/** Floating multi-select bottom pill (`N selected | Select All / Clear | Cancel | Delete`). */
@Composable
private fun MultiSelectBottomPill(
    selectedCount: Int,
    allSelected: Boolean,
    onToggleSelectAll: () -> Unit,
    onCancel: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(RokBotRadius.pill),
        color = colors.bgCard.copy(alpha = 0.97f),
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = 10.dp
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = tr("$selectedCount 条", "$selectedCount selected"),
                color = colors.textPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(start = 4.dp)
            )
            TextButton(
                onClick = onToggleSelectAll,
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                modifier = Modifier.height(32.dp)
            ) {
                Text(
                    text = if (allSelected) tr("清空", "Clear") else tr("全选", "Select All"),
                    color = colors.blueAccent,
                    fontSize = 13.sp
                )
            }
            TextButton(
                onClick = onCancel,
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                modifier = Modifier.height(32.dp)
            ) {
                Text(tr("取消", "Cancel"), color = colors.textSecondary, fontSize = 13.sp)
            }
            Surface(
                onClick = onDelete,
                enabled = selectedCount > 0,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = if (selectedCount > 0) colors.danger else colors.bgSurface2
            ) {
                Text(
                    text = if (selectedCount > 0) tr("删除 ($selectedCount)", "Delete ($selectedCount)") else tr("删除", "Delete"),
                    color = if (selectedCount > 0) Color.White else colors.textMuted,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                )
            }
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
    quotedPreview: String?,
    quotedAuthor: String?,
    onClickQuote: () -> Unit,
    onClickGroupMember: (AgentSummary?, String) -> Unit,
    onOpenVoiceReceipt: (NormalizedChatItem.VoiceCallReceipt) -> Unit,
    onToggleReaction: (String) -> Unit,
    onDoubleTapLike: () -> Unit,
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
    val quoteThresholdPx = with(density) { 48.dp.toPx() }
    val quoteMaxLimitPx = with(density) { 68.dp.toPx() }
    var pressed by remember { mutableStateOf(false) }
    var contentCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val latestCanLongPress by rememberUpdatedState(canLongPress)
    val latestOnLongPress by rememberUpdatedState(onLongPress)
    val latestOnDoubleTapLike by rememberUpdatedState(onDoubleTapLike)
    val latestOnSwipeQuote by rememberUpdatedState(onSwipeQuote)

    val pressScale by animateFloatAsState(
        targetValue = when {
            isLifted -> 1.02f
            pressed -> 0.975f
            else -> 1f
        },
        animationSpec = RokBotMotion.TactileSpring,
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
                alpha = if (isLifted) 0f else 1f
            }
    ) {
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

        if (quoteDragOffset.value > 4f) {
            val progress = (quoteDragOffset.value / quoteThresholdPx).coerceIn(0f, 1f)
            val pastThreshold = quoteDragOffset.value >= quoteThresholdPx
            val replyScale = 0.4f + 0.6f * progress
            Surface(
                shape = CircleShape,
                color = if (pastThreshold) colors.blueAccent else colors.bgSurface2,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 4.dp)
                    .size(28.dp)
                    .graphicsLayer {
                        scaleX = replyScale
                        scaleY = replyScale
                        alpha = progress
                    }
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
                            .pointerInput(item.key, item.isDeletable, edgeExclusionPx, hapticsEnabled) {
                                if (!item.isDeletable) return@pointerInput
                                val touchSlop = viewConfiguration.touchSlop
                                awaitEachGesture {
                                    val down = awaitFirstDown(requireUnconsumed = false)
                                    if (down.position.x <= edgeExclusionPx || down.position.x >= size.width - edgeExclusionPx) {
                                        return@awaitEachGesture
                                    }
                                    var totalDx = 0f
                                    var totalDy = 0f
                                    var draggingRight = false
                                    var rawDrag = 0f
                                    var detentFired = false
                                    while (true) {
                                        val event = awaitPointerEvent()
                                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                        if (!change.pressed) break
                                        val dx = change.position.x - change.previousPosition.x
                                        val dy = change.position.y - change.previousPosition.y
                                        if (!draggingRight) {
                                            totalDx += dx
                                            totalDy += dy
                                            if (abs(totalDy) > touchSlop && abs(totalDy) > abs(totalDx)) {
                                                return@awaitEachGesture
                                            }
                                            if (totalDx < -touchSlop && abs(totalDx) > abs(totalDy)) {
                                                return@awaitEachGesture
                                            }
                                            if (totalDx > touchSlop && totalDx > abs(totalDy)) {
                                                draggingRight = true
                                                pressed = false
                                                change.consume()
                                                rawDrag = (totalDx - touchSlop).coerceAtLeast(0f)
                                                val visual = RokBotMotion.rubberBand(rawDrag, quoteMaxLimitPx)
                                                if (!detentFired && visual >= quoteThresholdPx) {
                                                    detentFired = true
                                                    if (hapticsEnabled) RokBotHaptics.selection(view)
                                                }
                                                scope.launch { quoteDragOffset.snapTo(visual) }
                                            }
                                        } else {
                                            change.consume()
                                            rawDrag = (rawDrag + dx).coerceAtLeast(0f)
                                            val visual = RokBotMotion.rubberBand(rawDrag, quoteMaxLimitPx)
                                            if (!detentFired && visual >= quoteThresholdPx) {
                                                detentFired = true
                                                if (hapticsEnabled) RokBotHaptics.selection(view)
                                            } else if (detentFired && visual < quoteThresholdPx * 0.85f) {
                                                detentFired = false
                                            }
                                            scope.launch { quoteDragOffset.snapTo(visual) }
                                        }
                                    }
                                    if (draggingRight) {
                                        if (quoteDragOffset.value >= quoteThresholdPx) {
                                            if (hapticsEnabled) RokBotHaptics.confirm(view)
                                            latestOnSwipeQuote()
                                        }
                                        scope.launch { quoteDragOffset.animateTo(0f, RokBotMotion.SwipeSpring) }
                                    }
                                }
                            }
                            .pointerInput(item.key) {
                                // Ripple-free press tracking + double-tap-to-like ❤️ + long-press lift
                                detectTapGestures(
                                    onDoubleTap = {
                                        latestOnDoubleTapLike()
                                    },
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
                        .background(if (isSelected) colors.blueAccent else colors.bgSurface2),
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
                    quotedPreview = quotedPreview,
                    quotedAuthor = quotedAuthor,
                    onClickQuote = onClickQuote,
                    onClickGroupMember = onClickGroupMember,
                    onOpenVoiceReceipt = onOpenVoiceReceipt,
                    onToggleReaction = if (isMultiSelect) null else onToggleReaction,
                    onRetryFailed = onRetryFailed,
                    onRetryTurn = onRetryTurn,
                    onOpenImage = onOpenImage,
                    onOpenComputer = onOpenComputer,
                    showLinkPreviews = true
                )
            }
        }
    }
}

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
    quotedPreview: String?,
    quotedAuthor: String?,
    onClickQuote: (() -> Unit)?,
    onClickGroupMember: ((AgentSummary?, String) -> Unit)?,
    onOpenVoiceReceipt: (NormalizedChatItem.VoiceCallReceipt) -> Unit,
    onToggleReaction: ((String) -> Unit)?,
    onRetryFailed: () -> Unit,
    onRetryTurn: () -> Unit,
    onOpenImage: (String) -> Unit,
    onOpenComputer: () -> Unit,
    showLinkPreviews: Boolean = true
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
            isGroupChat = isGroupChat,
            quotedPreview = quotedPreview,
            quotedAuthor = quotedAuthor,
            onClickQuote = onClickQuote,
            onClickGroupMember = onClickGroupMember,
            showLinkPreviews = showLinkPreviews
        )
        is NormalizedChatItem.UserAttachmentTile -> UserAttachmentTileView(
            item = item,
            agentId = agentId,
            gatewayUrl = gatewayUrl,
            repository = repository,
            onOpenImage = onOpenImage
        )
        is NormalizedChatItem.VoiceCallReceipt -> VoiceCallReceiptCard(
            item = item,
            onOpenSheet = { onOpenVoiceReceipt(item) }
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

/**
 * Single & multi-message delete confirmation sheet:
 *  - Shows a 72-char preview snippet for single-message delete (without forcing multi-select!)
 *  - Awaits API completion with loading indicator & inline error display on failure
 */
@Composable
private fun MessageDeleteConfirmSheet(
    count: Int,
    previewSnippet: String?,
    isDeleting: Boolean,
    errorMessage: String?,
    onDismiss: () -> Unit,
    onConfirmDelete: () -> Unit
) {
    val colors = RokBotPalette
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 12.dp)
        ) {
            Text(
                text = if (count == 1) tr("删除这条消息？", "Delete this message?")
                else tr("删除 $count 条消息？", "Delete $count messages?"),
                color = colors.textPrimary,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold
            )
            if (count == 1 && !previewSnippet.isNullOrBlank()) {
                Spacer(Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "\"$previewSnippet\"",
                        color = colors.textSecondary,
                        fontSize = 13.5.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp)
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            Text(
                text = tr(
                    "仅从本会话记录中移除，Bot 的记忆不受影响。",
                    "This will be permanently removed from this conversation history only."
                ),
                color = colors.textSecondary,
                fontSize = 14.sp
            )
            if (!errorMessage.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = errorMessage,
                    color = colors.danger,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            }
            Spacer(Modifier.height(18.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(
                    onClick = onDismiss,
                    enabled = !isDeleting,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(tr("取消", "Cancel"), color = colors.textPrimary)
                }
                Button(
                    onClick = onConfirmDelete,
                    enabled = !isDeleting,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.danger, contentColor = Color.White),
                    modifier = Modifier.weight(1f)
                ) {
                    if (isDeleting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = Color.White
                        )
                    } else {
                        Text(tr("删除", "Delete"))
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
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
        is NormalizedChatItem.VoiceCallReceipt -> item.summary?.takeIf { it.isNotBlank() }
            ?: item.turns.joinToString("\n") { "${it.speaker}: ${it.text}" }
        else -> ""
    }
}

private fun resolveAttachmentDisplayName(context: Context, uri: Uri): String {
    var displayName: String? = null
    runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) {
                    displayName = cursor.getString(idx)?.trim()?.takeIf { it.isNotEmpty() }
                }
            }
        }
    }
    val base = displayName
        ?: uri.lastPathSegment?.substringAfterLast('/')?.trim()?.takeIf { it.isNotEmpty() }
        ?: "file"
    if (base.contains('.')) return base
    val mime = runCatching { context.contentResolver.getType(uri) }.getOrNull()
    val ext = mime?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }?.takeIf { it.isNotBlank() }
    return if (ext != null) "$base.$ext" else base
}

private fun trCtxToast(isZh: Boolean): String = if (isZh) "最多选择 500 条消息" else "Maximum 500 messages"

private fun trZh(isZh: Boolean, zh: String, en: String): String = if (isZh) zh else en
