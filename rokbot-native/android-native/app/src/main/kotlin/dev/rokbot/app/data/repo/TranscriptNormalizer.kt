package dev.rokbot.app.data.repo

import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.model.EntryAuthor
import dev.rokbot.app.data.model.PendingAction
import dev.rokbot.app.data.model.SidebarSection
import dev.rokbot.app.data.model.TranscriptEntry
import dev.rokbot.app.data.model.VoiceCallRecord
import dev.rokbot.app.data.model.VoiceCallTurn
import dev.rokbot.app.data.model.boolVal
import dev.rokbot.app.data.model.intVal
import dev.rokbot.app.data.model.longVal
import dev.rokbot.app.data.model.str
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

enum class HomeGroupKey {
    PENDING,
    RUNNING,
    UNREAD,
    READ
}

data class GroupedAgents(
    val pending: List<AgentSummary>,
    val running: List<AgentSummary>,
    val unread: List<AgentSummary>,
    val read: List<AgentSummary>
)

data class BotSectionGroup(
    val id: String,
    val name: String,
    val agents: List<AgentSummary>,
    val isPinned: Boolean = false,
    val isOther: Boolean = false,
    val section: SidebarSection? = null
)

data class ApprovalAction(
    val id: String,
    val labelZh: String,
    val labelEn: String
)

data class FormFieldSpec(
    val id: String,
    val label: String,
    val type: String,
    val options: List<String> = emptyList(),
    val required: Boolean = false
)

interface NormalizedChatItem {
    val key: String
    val entryId: String
    val seq: Long
    val timestampMs: Long
    val isDeletable: Boolean

    data class MessageBubble(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val isUser: Boolean,
        val content: String,
        val isStreaming: Boolean,
        val author: EntryAuthor?,
        val senderName: String?,
        val attachments: List<AttachmentRef>,
        val replyTo: String?,
        val localStatus: String?,
        val localError: String?,
        val clientNonce: String?,
        override val isDeletable: Boolean = true,
        val reactions: Map<String, List<String>> = emptyMap(),
        val feedback: String? = null,
        val branched: Boolean = false,
        val replyCount: Int = 0,
        val editedAtMs: Long? = null
    ) : NormalizedChatItem {
        override val key: String get() = "msg:$entryId"
    }

    data class UserAttachmentTile(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val filePath: String,
        val fileName: String,
        val mimeType: String?,
        val localStatus: String?,
        val localError: String?,
        val clientNonce: String?,
        override val isDeletable: Boolean = true
    ) : NormalizedChatItem {
        override val key: String get() = "uatt:$entryId"
    }

    data class ReasoningCard(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val text: String,
        val isStreaming: Boolean,
        val durationMs: Long?,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "reason:$entryId"
    }

    data class ToolCallItem(
        val entryId: String,
        val toolCallId: String,
        val name: String,
        val status: String,
        val inputJson: String,
        val outputJson: String?,
        val isError: Boolean
    )

    data class ToolGroup(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val items: List<ToolCallItem>,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "tools:${items.firstOrNull()?.toolCallId ?: entryId}"
    }

    data class ApprovalCard(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val approvalType: String,
        val status: String, // pending | approved | denied | expired
        val title: String,
        val subtitle: String?,
        val detail: String?,
        val expiresAtMs: Long?,
        val actions: List<ApprovalAction>,
        override val isDeletable: Boolean = true
    ) : NormalizedChatItem {
        override val key: String get() = "appr:$entryId"
    }

    data class FormCard(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val formType: String, // widget | user-form
        val prompt: String,
        val options: List<String>,
        val fields: List<FormFieldSpec>,
        val resolved: Boolean,
        val resolvedSummary: String?,
        override val isDeletable: Boolean = true
    ) : NormalizedChatItem {
        override val key: String get() = "form:$entryId"
    }

    data class HandoffBanner(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val reason: String,
        val target: String,
        val vncUrl: String?,
        val resolved: Boolean,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "handoff:$entryId"
    }

    data class SubagentRow(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val subagentId: String,
        val name: String,
        val status: String,
        val summary: String?,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "subagent:$entryId"
    }

    data class CompactionDivider(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val tokensBefore: Long?,
        val tokensAfter: Long?,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "compact:$entryId"
    }

    data class TurnErrorChip(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val errorText: String,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "turnerr:$entryId"
    }

    data class VoiceCallReceipt(
        override val entryId: String,
        override val seq: Long,
        override val timestampMs: Long,
        val callId: String,
        val durationMs: Long,
        val startedAtMs: Long,
        val endedAtMs: Long,
        val ending: String?,
        val summary: String?,
        val turns: List<VoiceCallTurn>,
        override val isDeletable: Boolean = false
    ) : NormalizedChatItem {
        override val key: String get() = "vcall:$entryId"
    }
}

object TranscriptNormalizer {
    private val DELETABLE_KINDS = setOf("message", "send-message", "agent-message", "user-attachment")
    private val APPROVAL_TYPES = setOf(
        "auto-review-approval",
        "local-tool-permission",
        "connector-grant",
        "virtual-card-approval",
        "meeting-join-consent",
        "cookie-origin-approval",
        "publish-approval",
        "x-money-challenge",
        "credential-request"
    )
    private val OFF_CHAT_CHANNEL_PREFIXES = listOf("voice:", "meeting:", "meeting-request:")
    private val INVISIBLE_KINDS = setOf(
        "request-id",
        "status",
        "memory-extraction",
        "introduction-pending",
        "runner-event",
        "turn-started"
    )

    /** Drops empty / blank reaction buckets and de-duplicates reactor ids (stable emoji order). */
    fun normalizeReactions(raw: Map<String, List<String>>?): Map<String, List<String>> {
        if (raw.isNullOrEmpty()) return emptyMap()
        val out = LinkedHashMap<String, List<String>>()
        for ((emoji, users) in raw) {
            if (emoji.isBlank()) continue
            val clean = users.filter { it.isNotBlank() }.distinct()
            if (clean.isNotEmpty()) out[emoji] = clean
        }
        return out
    }

    /** Pure toggle helper used for optimistic reaction updates. */
    fun toggleReaction(
        current: Map<String, List<String>>?,
        emoji: String,
        userId: String
    ): Map<String, List<String>> {
        val base = LinkedHashMap(normalizeReactions(current))
        val users = base[emoji].orEmpty()
        val next = if (userId in users) users - userId else users + userId
        if (next.isEmpty()) base.remove(emoji) else base[emoji] = next
        return base
    }

    fun isDeletable(entry: TranscriptEntry): Boolean {
        if (entry.kind !in DELETABLE_KINDS) return false
        if (entry.kind == "message" && entry.role == "system") return false
        if (entry.kind == "send-message") {
            val msgType = entry.message?.get("type")?.str.orEmpty()
            if (msgType in APPROVAL_TYPES || msgType == "widget" || msgType == "user-form" ||
                msgType == "voice-call-receipt" || msgType == "voice-call"
            ) {
                return false
            }
        }
        return true
    }

    /** Strips raw Markdown syntax for clean single-line previews in Home rows and Search snippets. */
    fun stripMarkdownForPreview(raw: String): String {
        if (raw.isBlank()) return ""
        return raw
            .replace(Regex("```[a-zA-Z0-9_-]*\\s*"), " ")
            .replace("```", " ")
            .replace(Regex("!\\[([^\\]]*)]\\([^)]*\\)"), "$1")
            .replace(Regex("\\[([^\\]]+)]\\([^)]*\\)"), "$1")
            .replace(Regex("(?m)^\\s{0,3}#{1,6}\\s+"), "")
            .replace(Regex("(?m)^\\s{0,3}>\\s?"), "")
            .replace(Regex("(?m)^\\s{0,3}[-*+]\\s+"), "")
            .replace(Regex("`([^`]+)`"), "$1")
            .replace(Regex("\\*\\*([^*]+)\\*\\*"), "$1")
            .replace(Regex("__([^_]+)__"), "$1")
            .replace(Regex("~~([^~]+)~~"), "$1")
            .replace(Regex("(?<!\\w)\\*([^*\\n]+)\\*(?!\\w)"), "$1")
            .replace(Regex("(?<!\\w)_([^_\\n]+)_(?!\\w)"), "$1")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    /** Builds a clean single-line agent preview with Markdown stripped. */
    fun buildAgentPreview(
        agent: AgentSummary,
        groupKey: HomeGroupKey,
        allAgents: List<AgentSummary>,
        isZh: Boolean
    ): String {
        if (groupKey == HomeGroupKey.PENDING || agent.pendingAction != null || agent.awaitingUserResponse != null) {
            return if (isZh) "等待你的确认或回复" else "Needs your attention"
        }
        val activeStep = agent.activeProgress?.currentStep?.takeIf { it.isNotBlank() }
            ?: agent.activeProgress?.summary?.takeIf { it.isNotBlank() }
        if ((agent.isRunning || agent.isComposingMessage) && !activeStep.isNullOrBlank()) {
            return stripMarkdownForPreview(activeStep)
        }
        val rawText = agent.lastMessagePreview?.takeIf { it.isNotBlank() }
            ?: agent.lastEntry?.text?.takeIf { it.isNotBlank() }
            ?: ""
        val clean = stripMarkdownForPreview(rawText)
        if (clean.isNotEmpty()) {
            val authorId = agent.lastMessageAuthorId
            if (agent.isGroup && !authorId.isNullOrBlank()) {
                val authorName = allAgents.find { it.id == authorId }?.name?.takeIf { it.isNotBlank() }
                if (authorName != null) return "$authorName: $clean"
            }
            return clean
        }
        val lastEntry = agent.lastEntry
        if (lastEntry != null && lastEntry.kind != "text") {
            return when (lastEntry.kind) {
                "image" -> if (isZh) "[图片]" else "[Photo]"
                "video" -> if (isZh) "[视频]" else "[Video]"
                "audio" -> if (isZh) "[语音]" else "[Audio]"
                "voice-call" -> if (isZh) "[语音通话]" else "[Voice call]"
                else -> if (isZh) "[文件]" else "[File]"
            }
        }
        return agent.title.ifBlank { agent.description }.let { stripMarkdownForPreview(it) }
    }

    fun groupAgents(agents: List<AgentSummary>, pinnedIds: List<String>): GroupedAgents {
        val visible = agents.filter { !it.isHiddenFromSidebar }
        val pinOrder = pinnedIds.withIndex().associate { it.value to it.index }

        val pending = mutableListOf<AgentSummary>()
        val running = mutableListOf<AgentSummary>()
        val unread = mutableListOf<AgentSummary>()
        val read = mutableListOf<AgentSummary>()

        for (agent in visible) {
            when (classifyGroup(agent)) {
                HomeGroupKey.PENDING -> pending.add(agent)
                HomeGroupKey.RUNNING -> running.add(agent)
                HomeGroupKey.UNREAD -> unread.add(agent)
                HomeGroupKey.READ -> read.add(agent)
            }
        }

        val comparator = Comparator<AgentSummary> { a, b ->
            val pa = pinOrder[a.id]
            val pb = pinOrder[b.id]
            when {
                pa != null && pb != null -> pa.compareTo(pb)
                pa != null -> -1
                pb != null -> 1
                else -> b.sortTimestamp.compareTo(a.sortTimestamp)
            }
        }

        pending.sortWith(comparator)
        running.sortWith(comparator)
        unread.sortWith(comparator)
        read.sortWith(comparator)

        return GroupedAgents(pending = pending, running = running, unread = unread, read = read)
    }

    /** Flat default ("official") arrangement: pinned Bots first (in pin order), then newest activity. */
    fun flatSortAgents(agents: List<AgentSummary>, pinnedIds: List<String>): List<AgentSummary> {
        val visible = agents.filter { !it.isHiddenFromSidebar }
        val pinOrder = pinnedIds.withIndex().associate { it.value to it.index }
        return visible.sortedWith(Comparator { a, b ->
            val pa = pinOrder[a.id]
            val pb = pinOrder[b.id]
            when {
                pa != null && pb != null -> pa.compareTo(pb)
                pa != null -> -1
                pb != null -> 1
                else -> b.sortTimestamp.compareTo(a.sortTimestamp)
            }
        })
    }

    /**
     * Builds the official BOT-grouping sections:
     * 1. Collapsible Pinned section (if any visible Bots are pinned)
     * 2. Each custom SidebarSection in user order (preserving empty sections so users can rename/delete)
     * 3. Other Bots section for ungrouped & unpinned Bots (newest activity first)
     *
     * Returns an empty list only when there are no visible Bots and no custom sections; callers can
     * detect the clean ungrouped case via `pinned.isEmpty() && sidebarSections.isEmpty()`.
     */
    fun buildBotSections(
        agents: List<AgentSummary>,
        pinnedIds: List<String>,
        sidebarSections: List<SidebarSection>,
        pinnedTitle: String = "置顶",
        otherTitle: String = "其他 Bot"
    ): List<BotSectionGroup> {
        val visible = agents.filter { !it.isHiddenFromSidebar }
        val byId = visible.associateBy { it.id }
        val pinnedSet = linkedSetOf<String>()
        val pinnedAgents = mutableListOf<AgentSummary>()
        for (pid in pinnedIds) {
            val a = byId[pid] ?: continue
            if (pinnedSet.add(pid)) pinnedAgents.add(a)
        }

        val assignedToCustom = mutableSetOf<String>()
        val groups = mutableListOf<BotSectionGroup>()

        if (pinnedAgents.isNotEmpty()) {
            groups.add(
                BotSectionGroup(
                    id = "__pinned__",
                    name = pinnedTitle,
                    agents = pinnedAgents,
                    isPinned = true
                )
            )
        }

        for (sec in sidebarSections) {
            val secAgents = mutableListOf<AgentSummary>()
            val seenInSec = mutableSetOf<String>()
            for (aid in sec.agentIds) {
                val a = byId[aid] ?: continue
                if (seenInSec.add(aid)) {
                    secAgents.add(a)
                    assignedToCustom.add(aid)
                }
            }
            groups.add(
                BotSectionGroup(
                    id = "sec_${sec.id}",
                    name = sec.displayTitle.ifBlank { sec.id },
                    agents = secAgents,
                    section = sec
                )
            )
        }

        val otherAgents = visible
            .filter { it.id !in pinnedSet && it.id !in assignedToCustom }
            .sortedByDescending { it.sortTimestamp }

        if (otherAgents.isNotEmpty()) {
            groups.add(
                BotSectionGroup(
                    id = "__other__",
                    name = otherTitle,
                    agents = otherAgents,
                    isOther = true
                )
            )
        }

        return groups
    }

    fun classifyGroup(agent: AgentSummary): HomeGroupKey {
        if (agent.pendingAction != null || agent.awaitingUserResponse != null) {
            return HomeGroupKey.PENDING
        }
        if (agent.isRunning || agent.isComposingMessage) {
            return HomeGroupKey.RUNNING
        }
        val unreadByTime = (agent.lastMessageAt ?: 0L) > agent.lastViewedAt && agent.lastMessageAuthorId == null &&
            (agent.lastMessageId != null || agent.newestEntryId != null)
        if (agent.hasUnread || agent.unreadCount > 0 || unreadByTime) {
            return HomeGroupKey.UNREAD
        }
        return HomeGroupKey.READ
    }

    fun computePendingAction(entries: List<TranscriptEntry>, nowMs: Long = System.currentTimeMillis()): PendingAction? {
        val tail = entries.takeLast(48)
        var lastBotChatTs: Long? = null
        for (i in tail.indices.reversed()) {
            val e = tail[i]
            if (e.branched == true) continue
            val ch = e.channel
            if (!ch.isNullOrBlank() && OFF_CHAT_CHANNEL_PREFIXES.any { ch.startsWith(it) }) continue

            if (e.kind == "user-attachment" || (e.kind == "message" && e.role == "user")) {
                return null
            }
            if (e.kind == "send-message") {
                val msg = e.message
                val msgType = msg?.get("type")?.str.orEmpty()
                if (msgType == "widget") {
                    if (e.respondedValue != null || e.widgetDismissed == true) {
                        return null
                    }
                    val prompt = msg?.get("widget")?.let { it as? JsonObject }?.get("prompt")?.str
                        ?: msg?.get("prompt")?.str
                    if (!prompt.isNullOrBlank()) {
                        val laterBot = lastBotChatTs
                        if (laterBot == null || (laterBot - e.effectiveTimestampMs) <= 120_000L) {
                            return PendingAction("question", e.effectiveTimestampMs, e.id)
                        }
                    }
                } else if (msgType == "user-form") {
                    if (e.formResolution != null) return null
                    val laterBot = lastBotChatTs
                    if (laterBot == null || (laterBot - e.effectiveTimestampMs) <= 120_000L) {
                        return PendingAction("question", e.effectiveTimestampMs, e.id)
                    }
                } else if (msgType in APPROVAL_TYPES) {
                    val stateObj = extractApprovalStateObject(msg, msgType)
                    val status = stateObj?.get("status")?.str ?: "pending"
                    val exp = stateObj?.get("expiresAtMs")?.longVal ?: stateObj?.get("expiresAt")?.longVal
                    val expired = exp != null && exp > 0L && nowMs >= exp
                    if (status == "pending" && !expired) {
                        return PendingAction("approval", e.effectiveTimestampMs, e.id)
                    }
                } else {
                    if (lastBotChatTs == null) {
                        lastBotChatTs = e.effectiveTimestampMs
                    }
                }
            } else if (e.kind == "message" && e.role == "assistant") {
                if (lastBotChatTs == null) {
                    lastBotChatTs = e.effectiveTimestampMs
                }
            }
        }
        return null
    }

    fun normalizeTranscript(
        entries: List<TranscriptEntry>,
        nowMs: Long = System.currentTimeMillis(),
        threadCounts: Map<String, Int> = emptyMap(),
        includeBranched: Boolean = false
    ): List<NormalizedChatItem> {
        val resultMap = mutableMapOf<String, TranscriptEntry>()
        for (entry in entries) {
            if (entry.kind == "tool-result" && !entry.toolCallId.isNullOrBlank()) {
                resultMap[entry.toolCallId] = entry
            }
        }

        val out = mutableListOf<NormalizedChatItem>()
        val pendingToolBatch = mutableListOf<NormalizedChatItem.ToolCallItem>()
        var toolBatchAnchor: TranscriptEntry? = null

        fun flushToolBatch() {
            if (pendingToolBatch.isEmpty()) return
            val anchor = toolBatchAnchor ?: return
            out.add(
                NormalizedChatItem.ToolGroup(
                    entryId = anchor.id,
                    seq = anchor.seq,
                    timestampMs = anchor.effectiveTimestampMs,
                    items = pendingToolBatch.toList()
                )
            )
            pendingToolBatch.clear()
            toolBatchAnchor = null
        }

        for (entry in entries) {
            if (entry.branched == true && !includeBranched) continue
            val ch = entry.channel
            if (!ch.isNullOrBlank() && OFF_CHAT_CHANNEL_PREFIXES.any { ch.startsWith(it) }) continue
            if (entry.kind in INVISIBLE_KINDS) continue
            if (entry.kind == "tool-result") continue

            if (entry.kind == "tool-call") {
                val tcId = entry.toolCallId ?: entry.id
                val res = resultMap[tcId]
                val status = when {
                    res?.isError == true -> "error"
                    res != null -> "done"
                    !entry.status.isNullOrBlank() -> entry.status
                    else -> "running"
                }
                if (toolBatchAnchor == null) toolBatchAnchor = entry
                pendingToolBatch.add(
                    NormalizedChatItem.ToolCallItem(
                        entryId = entry.id,
                        toolCallId = tcId,
                        name = entry.name ?: "tool",
                        status = status,
                        inputJson = prettyElement(entry.input),
                        outputJson = res?.output?.let { prettyElement(it) },
                        isError = res?.isError == true || status == "error"
                    )
                )
                continue
            }

            flushToolBatch()

            val resolvedReplyCount = maxOf(entry.replyCount, threadCounts[entry.id] ?: 0)

            when (entry.kind) {
                "voice-call", "voice-call-receipt" -> {
                    out.add(normalizeVoiceCallReceipt(entry, entry.message))
                }
                "message" -> {
                    if (entry.role == "system") continue
                    if (entry.fromAgent != null && entry.toAgent == null) continue
                    val isUser = entry.role == "user"
                    out.add(
                        NormalizedChatItem.MessageBubble(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            isUser = isUser,
                            content = entry.content.orEmpty(),
                            isStreaming = entry.isStreaming == true,
                            author = entry.author,
                            senderName = entry.senderName,
                            attachments = entry.allAttachments(),
                            replyTo = entry.replyTo,
                            localStatus = entry.localStatus,
                            localError = entry.localError,
                            clientNonce = entry.clientNonce,
                            isDeletable = isDeletable(entry),
                            reactions = normalizeReactions(entry.reactions),
                            feedback = entry.feedback,
                            branched = entry.branched == true,
                            replyCount = resolvedReplyCount,
                            editedAtMs = entry.editedAtMs
                        )
                    )
                }
                "agent-message" -> {
                    val isUser = entry.role == "user"
                    out.add(
                        NormalizedChatItem.MessageBubble(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            isUser = isUser,
                            content = entry.content ?: entry.message?.get("content")?.str ?: entry.message?.get("text")?.str ?: "",
                            isStreaming = entry.streaming == true || entry.isStreaming == true,
                            author = entry.author,
                            senderName = entry.senderName,
                            attachments = entry.allAttachments(),
                            replyTo = entry.replyTo,
                            localStatus = entry.localStatus,
                            localError = entry.localError,
                            clientNonce = entry.clientNonce,
                            isDeletable = true,
                            reactions = normalizeReactions(entry.reactions),
                            feedback = entry.feedback,
                            branched = entry.branched == true,
                            replyCount = resolvedReplyCount,
                            editedAtMs = entry.editedAtMs
                        )
                    )
                }
                "send-message" -> {
                    val msg = entry.message
                    val msgType = msg?.get("type")?.str ?: "text"
                    val msgChannel = msg?.get("channel")?.str
                    if (!msgChannel.isNullOrBlank() && OFF_CHAT_CHANNEL_PREFIXES.any { msgChannel.startsWith(it) }) {
                        continue
                    }
                    when {
                        msgType == "voice-call-receipt" || msgType == "voice-call" -> {
                            out.add(normalizeVoiceCallReceipt(entry, msg))
                        }
                        msgType in APPROVAL_TYPES -> {
                            out.add(normalizeApprovalFromWire(entry, msg, msgType, nowMs))
                        }
                        msgType == "widget" || msgType == "user-form" -> {
                            out.add(normalizeFormFromWire(entry, msg, msgType))
                        }
                        else -> {
                            val txt = msg?.get("content")?.str
                                ?: msg?.get("text")?.str
                                ?: msg?.get("caption")?.str
                                ?: entry.content
                                ?: ""
                            out.add(
                                NormalizedChatItem.MessageBubble(
                                    entryId = entry.id,
                                    seq = entry.seq,
                                    timestampMs = entry.effectiveTimestampMs,
                                    isUser = false,
                                    content = txt,
                                    isStreaming = entry.streaming == true,
                                    author = entry.author,
                                    senderName = entry.senderName,
                                    attachments = entry.allAttachments(),
                                    replyTo = entry.replyTo,
                                    localStatus = null,
                                    localError = null,
                                    clientNonce = entry.clientNonce,
                                    isDeletable = true,
                                    reactions = normalizeReactions(entry.reactions),
                                    feedback = entry.feedback,
                                    branched = entry.branched == true,
                                    replyCount = resolvedReplyCount,
                                    editedAtMs = entry.editedAtMs
                                )
                            )
                        }
                    }
                }
                "user-attachment" -> {
                    out.add(
                        NormalizedChatItem.UserAttachmentTile(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            filePath = entry.filePath.orEmpty(),
                            fileName = entry.fileName ?: entry.filePath?.substringAfterLast('/') ?: "attachment",
                            mimeType = entry.resolvedMimeType,
                            localStatus = entry.localStatus,
                            localError = entry.localError,
                            clientNonce = entry.clientNonce
                        )
                    )
                }
                "reasoning", "thinking" -> {
                    val body = entry.text ?: entry.content ?: ""
                    if (body.isNotBlank() || entry.isStreaming == true) {
                        out.add(
                            NormalizedChatItem.ReasoningCard(
                                entryId = entry.id,
                                seq = entry.seq,
                                timestampMs = entry.effectiveTimestampMs,
                                text = body,
                                isStreaming = entry.isStreaming == true,
                                durationMs = entry.durationMs
                            )
                        )
                    }
                }
                "approval" -> {
                    out.add(
                        NormalizedChatItem.ApprovalCard(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            approvalType = entry.approvalType ?: "auto-review-approval",
                            status = entry.status ?: "pending",
                            title = entry.title ?: "Approval required",
                            subtitle = entry.subtitle,
                            detail = entry.detail,
                            expiresAtMs = entry.expiresAtMs,
                            actions = defaultApprovalActions()
                        )
                    )
                }
                "form" -> {
                    out.add(
                        NormalizedChatItem.FormCard(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            formType = entry.formType ?: "widget",
                            prompt = entry.prompt ?: "",
                            options = emptyList(),
                            fields = emptyList(),
                            resolved = entry.resolved == true,
                            resolvedSummary = null
                        )
                    )
                }
                "handoff" -> {
                    out.add(
                        NormalizedChatItem.HandoffBanner(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            reason = entry.reason ?: "",
                            target = entry.target ?: "box",
                            vncUrl = entry.vncUrl,
                            resolved = entry.resolved == true
                        )
                    )
                }
                "subagent" -> {
                    out.add(
                        NormalizedChatItem.SubagentRow(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            subagentId = entry.subagentId ?: entry.id,
                            name = entry.name ?: "Subagent",
                            status = entry.status ?: "running",
                            summary = entry.summary
                        )
                    )
                }
                "context-compaction" -> {
                    out.add(
                        NormalizedChatItem.CompactionDivider(
                            entryId = entry.id,
                            seq = entry.seq,
                            timestampMs = entry.effectiveTimestampMs,
                            tokensBefore = entry.tokensBefore,
                            tokensAfter = entry.tokensAfter
                        )
                    )
                }
                "turn-ended" -> {
                    if (entry.status == "error" && !entry.error.isNullOrBlank()) {
                        out.add(
                            NormalizedChatItem.TurnErrorChip(
                                entryId = entry.id,
                                seq = entry.seq,
                                timestampMs = entry.effectiveTimestampMs,
                                errorText = entry.error
                            )
                        )
                    }
                }
                else -> {
                    if (entry.call != null) {
                        out.add(normalizeVoiceCallReceipt(entry, entry.message))
                    }
                    // Unknown kinds must be preserved in state and rendered as nothing (API_CONTRACT §6.1).
                }
            }
        }
        flushToolBatch()
        return out
    }

    private fun normalizeVoiceCallReceipt(
        entry: TranscriptEntry,
        msg: JsonObject?
    ): NormalizedChatItem.VoiceCallReceipt {
        val callObj = entry.call
        val nestedCall = msg?.get("call") as? JsonObject
        val src = nestedCall ?: msg
        val turns: List<VoiceCallTurn> = when {
            callObj != null && callObj.turns.isNotEmpty() -> callObj.turns
            src != null -> (src["turns"] as? JsonArray)?.mapIndexedNotNull { idx, elem ->
                val obj = elem as? JsonObject ?: return@mapIndexedNotNull null
                val text = obj["text"]?.str ?: obj["content"]?.str ?: return@mapIndexedNotNull null
                VoiceCallTurn(
                    id = obj["id"]?.str ?: "${entry.id}-t$idx",
                    speaker = obj["speaker"]?.str ?: obj["role"]?.str ?: "assistant",
                    text = text,
                    atMs = obj["atMs"]?.longVal ?: 0L,
                    timestampMs = obj["timestampMs"]?.longVal ?: obj["atMs"]?.longVal ?: 0L,
                    hasCachedAudio = obj["hasCachedAudio"]?.boolVal == true
                )
            } ?: emptyList()
            else -> emptyList()
        }
        val callId = callObj?.callId?.takeIf { it.isNotBlank() }
            ?: src?.get("callId")?.str?.takeIf { it.isNotBlank() }
            ?: entry.id
        val startedAt = callObj?.startedAtMs?.takeIf { it > 0L }
            ?: src?.get("startedAtMs")?.longVal
            ?: entry.effectiveTimestampMs
        val endedAt = callObj?.endedAtMs?.takeIf { it > 0L }
            ?: src?.get("endedAtMs")?.longVal
            ?: entry.effectiveTimestampMs
        val durationMs = callObj?.durationMs?.takeIf { it > 0L }
            ?: src?.get("durationMs")?.longVal
            ?: entry.durationMs
            ?: (endedAt - startedAt).coerceAtLeast(0L)
        val ending = callObj?.ending ?: src?.get("ending")?.str
        val summary = callObj?.description?.takeIf { it.isNotBlank() }
            ?: callObj?.summary?.takeIf { it.isNotBlank() }
            ?: src?.get("description")?.str?.takeIf { it.isNotBlank() }
            ?: src?.get("summary")?.str?.takeIf { it.isNotBlank() }
            ?: entry.summary?.takeIf { it.isNotBlank() }
            ?: entry.content?.takeIf { it.isNotBlank() }
            ?: turns.firstOrNull { it.text.isNotBlank() }?.text
        return NormalizedChatItem.VoiceCallReceipt(
            entryId = entry.id,
            seq = entry.seq,
            timestampMs = entry.effectiveTimestampMs,
            callId = callId,
            durationMs = durationMs,
            startedAtMs = startedAt,
            endedAtMs = endedAt,
            ending = ending,
            summary = summary,
            turns = turns
        )
    }

    private fun extractApprovalStateObject(msg: JsonObject?, type: String): JsonObject? {
        if (msg == null) return null
        return when (type) {
            "local-tool-permission", "connector-grant" -> msg["ask"] as? JsonObject
            "x-money-challenge" -> msg["challenge"] as? JsonObject
            "credential-request" -> msg["credentialRequest"] as? JsonObject
            else -> msg["approval"] as? JsonObject
        }
    }

    private fun normalizeApprovalFromWire(
        entry: TranscriptEntry,
        msg: JsonObject?,
        msgType: String,
        nowMs: Long
    ): NormalizedChatItem.ApprovalCard {
        val stateObj = extractApprovalStateObject(msg, msgType)
        val rawStatus = when {
            msgType == "credential-request" && entry.credentialResolution != null -> "approved"
            else -> stateObj?.get("status")?.str ?: "pending"
        }
        val expiresAt = stateObj?.get("expiresAtMs")?.longVal ?: stateObj?.get("expiresAt")?.longVal
        val finalStatus = if (rawStatus == "pending" && expiresAt != null && expiresAt > 0L && nowMs >= expiresAt) {
            "expired"
        } else {
            rawStatus
        }
        val title = stateObj?.get("title")?.str
            ?: msg?.get("title")?.str
            ?: msg?.get("content")?.str
            ?: msgType
        val subtitle = stateObj?.get("subtitle")?.str
            ?: stateObj?.get("reason")?.str
            ?: msg?.get("subtitle")?.str
        val detail = stateObj?.get("command")?.str
            ?: stateObj?.get("detail")?.str
            ?: stateObj?.get("tool")?.str
            ?: msg?.get("detail")?.str
        return NormalizedChatItem.ApprovalCard(
            entryId = entry.id,
            seq = entry.seq,
            timestampMs = entry.effectiveTimestampMs,
            approvalType = msgType,
            status = finalStatus,
            title = title,
            subtitle = subtitle,
            detail = detail,
            expiresAtMs = expiresAt,
            actions = defaultApprovalActions()
        )
    }

    private fun normalizeFormFromWire(
        entry: TranscriptEntry,
        msg: JsonObject?,
        msgType: String
    ): NormalizedChatItem.FormCard {
        if (msgType == "widget") {
            val widgetObj = msg?.get("widget") as? JsonObject ?: msg
            val prompt = widgetObj?.get("prompt")?.str ?: msg?.get("content")?.str ?: ""
            val options = (widgetObj?.get("options") as? JsonArray)?.mapNotNull { elem ->
                when (elem) {
                    is JsonPrimitive -> elem.content
                    is JsonObject -> elem["label"]?.str ?: elem["value"]?.str
                    else -> null
                }
            } ?: emptyList()
            val resolved = entry.respondedValue != null || entry.widgetDismissed == true
            val summary = when {
                entry.widgetDismissed == true -> "Dismissed"
                entry.respondedValue != null -> entry.respondedValue.str ?: entry.respondedValue.toString()
                else -> null
            }
            return NormalizedChatItem.FormCard(
                entryId = entry.id,
                seq = entry.seq,
                timestampMs = entry.effectiveTimestampMs,
                formType = "widget",
                prompt = prompt,
                options = options,
                fields = emptyList(),
                resolved = resolved,
                resolvedSummary = summary
            )
        } else {
            val formObj = msg?.get("form") as? JsonObject ?: msg
            val prompt = formObj?.get("prompt")?.str ?: formObj?.get("title")?.str ?: msg?.get("content")?.str ?: ""
            val fields = (formObj?.get("fields") as? JsonArray)?.mapNotNull { elem ->
                val obj = elem as? JsonObject ?: return@mapNotNull null
                val fid = obj["id"]?.str ?: return@mapNotNull null
                val label = obj["label"]?.str ?: fid
                val type = obj["type"]?.str ?: "text"
                val opts = (obj["options"] as? JsonArray)?.mapNotNull { it.str } ?: emptyList()
                val req = obj["required"]?.boolVal == true
                FormFieldSpec(fid, label, type, opts, req)
            } ?: emptyList()
            val resolved = entry.formResolution != null
            return NormalizedChatItem.FormCard(
                entryId = entry.id,
                seq = entry.seq,
                timestampMs = entry.effectiveTimestampMs,
                formType = "user-form",
                prompt = prompt,
                options = emptyList(),
                fields = fields,
                resolved = resolved,
                resolvedSummary = entry.formResolution?.toString()
            )
        }
    }

    private fun defaultApprovalActions(): List<ApprovalAction> = listOf(
        ApprovalAction("deny", "拒绝", "Deny"),
        ApprovalAction("allow-once", "允许一次", "Allow once"),
        ApprovalAction("always", "始终允许", "Always allow")
    )

    private fun prettyElement(elem: JsonElement?): String {
        if (elem == null) return ""
        return when (elem) {
            is JsonPrimitive -> elem.content
            else -> elem.toString()
        }
    }
}
