package dev.rokbot.app.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull

@Serializable
data class HealthResponse(
    val ok: Boolean = false,
    val initialized: Boolean = true
)

@Serializable
data class ConnectStatusResponse(
    val deviceId: String = "",
    val deviceName: String = "",
    val platform: String = "android",
    val connected: Boolean = true,
    val needsModel: Boolean = false,
    val brand: String = "RokBot",
    val lastSeenAt: Long = 0L
)

@Serializable
data class LastEntryKindCount(
    val kind: String = "file",
    val count: Int = 1
)

@Serializable
data class LastEntry(
    val kind: String = "text",
    val text: String? = null,
    val count: Int? = null,
    val kinds: List<LastEntryKindCount> = emptyList()
)

@Serializable
data class PendingAction(
    val kind: String = "",
    val since: Long = 0L,
    val entryId: String? = null
)

@Serializable
data class ActiveProgress(
    val title: String? = null,
    val summary: String? = null,
    val status: String? = null,
    val phase: String? = null,
    val percent: Int? = null,
    val done: Int? = null,
    val total: Int? = null,
    val runningWorkers: Int? = null,
    val currentStep: String? = null
)

@Serializable
data class AgentSummary(
    val id: String = "",
    val name: String = "",
    val title: String = "",
    val description: String = "",
    val role: String = "assistant",
    val avatarUrl: String? = null,
    val avatarDataUrl: String? = null,
    val avatarVersion: Long? = null,
    val avatarShape: String = "circle",
    val avatarColor: String = "",
    val avatarStyle: String? = null,
    val createdAt: Long = 0L,
    val createdAtMs: Long = 0L,
    val updatedAt: Long = 0L,
    val updatedAtMs: Long = 0L,
    val isActive: Boolean = false,
    val isRunning: Boolean = false,
    val isComposingMessage: Boolean = false,
    val lastEntry: LastEntry? = null,
    val lastMessageId: String? = null,
    val lastMessagePreview: String? = null,
    val lastMessagePreviewSource: String? = null,
    val lastMessageAuthorId: String? = null,
    val newestEntryId: String? = null,
    val hasUnread: Boolean = false,
    val unreadCount: Int = 0,
    val lastViewedAt: Long = 0L,
    val lastActivityAt: Long = 0L,
    val awaitingUserResponse: JsonObject? = null,
    val notificationsEnabled: Boolean = true,
    val notifyOnUpdatesEnabled: Boolean = true,
    val isHiddenFromSidebar: Boolean = false,
    val origin: String = "user",
    val isGroup: Boolean = false,
    val memberIds: List<String> = emptyList(),
    val lastMessageAt: Long? = null,
    val pendingAction: PendingAction? = null,
    val activeProgress: ActiveProgress? = null
) {
    val sortTimestamp: Long
        get() = lastMessageAt ?: maxOf(lastActivityAt, updatedAt, updatedAtMs, createdAt, createdAtMs)
}

@Serializable
data class AgentsEnvelope(
    val agents: List<AgentSummary> = emptyList()
)

@Serializable
data class CreateAgentResponse(
    val agent: AgentSummary,
    val transcript: List<TranscriptEntry> = emptyList()
)

@Serializable
data class AgentWrapperResponse(
    val agent: AgentSummary
)

@Serializable
data class DeleteAgentsResponse(
    val ok: Boolean = true,
    val deletedIds: List<String> = emptyList()
)

@Serializable
data class EntryAuthor(
    val id: String = "",
    val name: String = "",
    val kind: String? = null
)

@Serializable
data class EntryAgentRef(
    val kind: String? = null,
    val id: String = ""
)

@Serializable
data class AttachmentRef(
    val kind: String? = null,
    val path: String? = null,
    @SerialName("file_path") val filePathSnake: String? = null,
    val url: String? = null,
    val dataUrl: String? = null,
    val fileName: String? = null,
    @SerialName("file_name") val fileNameSnake: String? = null,
    val name: String? = null,
    val mimeType: String? = null,
    @SerialName("mime_type") val mimeTypeSnake: String? = null,
    val type: String? = null,
    val width: Int? = null,
    val height: Int? = null,
    val sizeBytes: Long? = null
) {
    val resolvedPath: String? get() = path ?: filePathSnake ?: url ?: dataUrl
    val resolvedName: String get() = fileName ?: fileNameSnake ?: name ?: resolvedPath?.substringAfterLast('/') ?: "file"
    val resolvedMime: String? get() = mimeType ?: mimeTypeSnake ?: type
}

@Serializable
data class TranscriptEntry(
    val kind: String = "",
    val id: String = "",
    val seq: Long = 0L,
    val timestampMs: Long = 0L,
    val createdAtMs: Long = 0L,
    val batchId: String? = null,
    val clientNonce: String? = null,
    val requestId: String? = null,
    val branched: Boolean? = null,
    val author: EntryAuthor? = null,
    val replyTo: String? = null,
    val senderName: String? = null,
    // message fields
    val role: String? = null,
    val content: String? = null,
    val isStreaming: Boolean? = null,
    val channel: String? = null,
    val fromAgent: JsonElement? = null,
    val toAgent: EntryAgentRef? = null,
    val message: JsonObject? = null,
    val attachments: List<AttachmentRef>? = null,
    val selectedImages: List<AttachmentRef>? = null,
    val images: List<AttachmentRef>? = null,
    val media: List<AttachmentRef>? = null,
    val files: List<AttachmentRef>? = null,
    // send-message fields
    val streaming: Boolean? = null,
    val respondedValue: JsonElement? = null,
    val widgetDismissed: Boolean? = null,
    val formResolution: JsonElement? = null,
    val credentialResolution: JsonElement? = null,
    // user-attachment fields
    @SerialName("file_path") val filePath: String? = null,
    @SerialName("file_name") val fileName: String? = null,
    val mimeType: String? = null,
    @SerialName("mime_type") val mimeTypeSnake: String? = null,
    val type: String? = null,
    // reasoning / thinking fields
    val text: String? = null,
    val durationMs: Long? = null,
    // tool-call / tool-result fields
    val toolCallId: String? = null,
    val name: String? = null,
    val input: JsonElement? = null,
    val output: JsonElement? = null,
    val isError: Boolean? = null,
    val status: String? = null,
    // context-compaction / turn fields
    val summary: String? = null,
    val tokensBefore: Long? = null,
    val tokensAfter: Long? = null,
    val forced: Boolean? = null,
    val turnId: String? = null,
    val error: String? = null,
    // normalised fields if sent directly on wire
    val approvalType: String? = null,
    val title: String? = null,
    val subtitle: String? = null,
    val detail: String? = null,
    val expiresAtMs: Long? = null,
    val formType: String? = null,
    val prompt: String? = null,
    val resolved: Boolean? = null,
    val reason: String? = null,
    val target: String? = null,
    val vncUrl: String? = null,
    val subagentId: String? = null,
    // reactions (emoji -> userIds) & thumbs feedback ('up' | 'down' | null)
    val reactions: Map<String, List<String>>? = null,
    val feedback: String? = null,
    // local-only optimistic state
    val localStatus: String? = null, // "sending" | "failed" | null
    val localError: String? = null
) {
    val effectiveTimestampMs: Long
        get() = if (timestampMs > 0L) timestampMs else createdAtMs

    val resolvedMimeType: String?
        get() = mimeType ?: mimeTypeSnake ?: type

    fun allAttachments(): List<AttachmentRef> {
        val combined = buildList {
            attachments?.let { addAll(it) }
            selectedImages?.let { addAll(it) }
            images?.let { addAll(it) }
            media?.let { addAll(it) }
            files?.let { addAll(it) }
            val msgObj = message
            if (msgObj != null) {
                listOf("attachments", "selectedImages", "images", "media", "files").forEach { key ->
                    val arr = msgObj[key] as? JsonArray
                    arr?.forEach { elem ->
                        (elem as? JsonObject)?.let { obj ->
                            add(
                                AttachmentRef(
                                    kind = obj["kind"]?.str,
                                    path = obj["path"]?.str ?: obj["file_path"]?.str,
                                    url = obj["url"]?.str,
                                    dataUrl = obj["dataUrl"]?.str,
                                    fileName = obj["fileName"]?.str ?: obj["file_name"]?.str ?: obj["name"]?.str,
                                    mimeType = obj["mimeType"]?.str ?: obj["mime_type"]?.str ?: obj["type"]?.str,
                                    width = obj["width"]?.intVal,
                                    height = obj["height"]?.intVal,
                                    sizeBytes = obj["sizeBytes"]?.longVal
                                )
                            )
                        }
                    }
                }
            }
        }
        return combined
    }
}

internal val JsonElement.str: String?
    get() = (this as? JsonPrimitive)?.contentOrNull

internal val JsonElement.boolVal: Boolean?
    get() = (this as? JsonPrimitive)?.booleanOrNull

internal val JsonElement.intVal: Int?
    get() = (this as? JsonPrimitive)?.intOrNull

internal val JsonElement.longVal: Long?
    get() = (this as? JsonPrimitive)?.longOrNull

@Serializable
data class TranscriptWindowResponse(
    val entries: List<TranscriptEntry> = emptyList(),
    val nextBeforeSeq: Long? = null,
    val threadCounts: Map<String, Int> = emptyMap(),
    val cloudAgentPeerIds: List<String> = emptyList()
)

@Serializable
data class SendPromptResponse(
    val accepted: Boolean = true,
    val nonce: String? = null,
    val messageId: String? = null
)

@Serializable
data class NotificationsSettings(
    // Host defaults global notifications ON; a missing field must not render the bell as muted.
    val isEnabled: Boolean = true
)

@Serializable
data class AutoReviewInstructions(
    val isEnabled: Boolean = false,
    val allowInstructions: List<String> = emptyList(),
    val blockInstructions: List<String> = emptyList()
)

@Serializable
data class SidebarSection(
    val id: String = "",
    val name: String = "",
    val agentIds: List<String> = emptyList(),
    val collapsed: Boolean = false
)

@Serializable
data class HostSettings(
    val notifications: NotificationsSettings = NotificationsSettings(),
    val autoReviewInstructions: AutoReviewInstructions = AutoReviewInstructions(),
    val localToolPermission: String = "ask",
    val webauthnProxyEnabled: Boolean = true,
    val pinnedAgentIds: List<String> = emptyList(),
    val sidebarSections: List<SidebarSection> = emptyList(),
    val userTimeZone: String = "",
    val userTimeZoneOverride: Boolean = false,
    val hasSeenOnboarding: Boolean = true
)

@Serializable
data class HostStatusResponse(
    val hostVersion: String = "",
    val latestHostVersion: String? = null,
    val hostUpdateAvailable: Boolean = false,
    val isBusy: Boolean = false,
    val capabilities: List<String> = emptyList()
)

@Serializable
data class ForeverBoxWindow(
    val windowIndex: Int = 0,
    val vncUrl: String = ""
)

@Serializable
data class ForeverBoxStatus(
    val agentId: String = "",
    val state: String = "stopped",
    val vncUrl: String? = null,
    val windows: List<ForeverBoxWindow> = emptyList(),
    val imageUpdateAvailable: Boolean = false,
    val hostVersion: String? = null,
    val hostUpdateAvailable: Boolean = false,
    val handoff: JsonObject? = null
)

@Serializable
data class QuickPhrase(
    val id: String = "",
    val text: String = ""
)

@Serializable
data class SuggestionItem(
    val type: String = "ai",
    val id: String? = null,
    val text: String = ""
)

@Serializable
data class SuggestionsResponse(
    val enabled: Boolean = true,
    val aiEnabled: Boolean = true,
    val quickPhrases: List<QuickPhrase> = emptyList(),
    val aiSuggestions: List<String> = emptyList(),
    val frequentSuggestions: List<String> = emptyList(),
    val completionCandidates: List<String> = emptyList(),
    val learningEnabled: Boolean = true,
    val localCompletionEnabled: Boolean = true,
    val suggestions: List<String> = emptyList(),
    val items: List<SuggestionItem> = emptyList(),
    val source: String = "empty",
    val cached: Boolean = false,
    val lang: String? = null,
    val agentId: String? = null,
    val requestId: String? = null,
    val historyId: String? = null
)

@Serializable
data class InlineCompletionResponse(
    val enabled: Boolean = false,
    val text: String = "",
    val completion: String = "",
    val source: String = "empty",
    val cached: Boolean = false,
    val lang: String? = null
)

@Serializable
data class DeletableMessage(
    val id: String = "",
    val kind: String = "message",
    val role: String = "assistant",
    val text: String = "",
    val timestampMs: Long = 0L,
    val senderName: String? = null
)

@Serializable
data class DeleteMessagesListResponse(
    val ok: Boolean = true,
    val agentId: String = "",
    val messages: List<DeletableMessage> = emptyList()
)

@Serializable
data class DeleteMessagesResponse(
    val ok: Boolean = true,
    val agentId: String = "",
    val deletedIds: List<String> = emptyList(),
    val remainingCount: Int = 0
)

@Serializable
data class UploadChunkResponse(
    val committedPath: String? = null
)

@Serializable
data class ReadAttachmentImageResponse(
    val dataUrl: String = ""
)

@Serializable
data class ReadAttachmentChunkResponse(
    val bytesBase64: String = "",
    val totalSize: Long = 0L,
    val mime: String = "application/octet-stream"
)

@Serializable
data class ReadAttachmentTextResponse(
    val text: String = "",
    val truncated: Boolean = false
)

@Serializable
data class LocalFileItem(
    val name: String = "",
    val path: String = "",
    val sizeBytes: Long = 0L,
    val contentType: String = "application/octet-stream",
    val updatedAtMs: Long = 0L,
    val etag: String? = null
)

@Serializable
data class LocalFilesResponse(
    val files: List<LocalFileItem> = emptyList(),
    val totalBytes: Long = 0L,
    val canEdit: Boolean = true
)

@Serializable
data class NotificationItem(
    val id: String = "",
    val type: String = "reply",
    val agentId: String = "",
    val title: String = "",
    val body: String = "",
    val createdAt: String = "",
    val deepLink: String = ""
)

@Serializable
data class SearchAgentHit(
    val agentId: String = "",
    val entryId: String? = null,
    val snippet: String = "",
    val timestampMs: Long = 0L
)

@Serializable
data class SearchAgentsResponse(
    val items: List<SearchAgentHit> = emptyList()
)

@Serializable
data class SearchMediaHit(
    val agentId: String = "",
    val entryId: String = "",
    val path: String = "",
    val fileName: String = "",
    val mimeType: String = "",
    val kind: String = "",
    val timestampMs: Long = 0L
)

@Serializable
data class SearchMediaResponse(
    val items: List<SearchMediaHit> = emptyList(),
    val nextCursor: String? = null
)

@Serializable
data class SearchConversationHit(
    val entryId: String = "",
    val snippet: String = "",
    val timestampMs: Long = 0L
)

@Serializable
data class SearchConversationResponse(
    val items: List<SearchConversationHit> = emptyList()
)

@Serializable
data class AutomationItem(
    val id: String = "",
    val name: String = "",
    val cron: String = "",
    val enabled: Boolean = true,
    val prompt: String = "",
    val lastRunAt: Long? = null,
    val nextRunAt: Long? = null,
    val agentId: String? = null
)

@Serializable
data class WorkflowItem(
    val id: String = "",
    val name: String = "",
    val description: String? = null,
    val publishedByCurrentUser: Boolean = false
)

@Serializable
data class ContextInspectionResponse(
    val agentId: String = "",
    val usedTokens: Long = 0L,
    val contextWindowTokens: Long = 0L,
    val remainingTokens: Long = 0L
)

@Serializable
data class VoiceSessionResponse(
    val clientSecret: String = "",
    val websocketUrl: String = "",
    val model: String = "",
    val expiresAtUnixSeconds: Long = 0L
)

@Serializable
data class VoiceOption(
    val id: String = "",
    val name: String = "",
    val language: String? = null
)

@Serializable
data class VoiceOptionsResponse(
    val voices: List<VoiceOption> = emptyList(),
    val speeds: List<Float> = listOf(0.85f, 1.0f, 1.15f, 1.3f)
)

@Serializable
data class AudioTranscriptionResponse(
    val text: String = "",
    val duration: Double = 0.0,
    val language: String? = null
)

@Serializable
data class AudioSpeechJsonResponse(
    val audio: String = "",
    val mimeType: String = "audio/mpeg"
)

@Serializable
data class AvatarGenerateResponse(
    val imageBase64: String? = null,
    val dataUrl: String? = null
)

@Serializable
data class BoxDiskPressure(
    val level: String = "warn",
    val freeBytes: Long = 0L,
    val totalBytes: Long = 0L
)

@Serializable
data class LocalStatusResponse(
    val ok: Boolean = true,
    val initialized: Boolean = true,
    val needsModel: Boolean = false,
    val canConfigureModel: Boolean = false,
    val hostVersion: String = "",
    val defaultMachineId: String = ""
)

@Serializable
data class ModelProfileInfo(
    val id: String = "",
    val name: String = "",
    val providerId: String = "",
    val model: String = ""
)

@Serializable
data class ModelConfigPublic(
    val version: Int = 1,
    val profiles: List<ModelProfileInfo> = emptyList(),
    val defaultRoute: RouteInfo? = null,
    val botRoutes: Map<String, RouteInfo> = emptyMap()
)

@Serializable
data class RouteInfo(
    val profileId: String = "",
    val effort: String = "default"
)

@Serializable
data class ModelGetResponse(
    val ok: Boolean = true,
    val config: ModelConfigPublic? = null,
    val configured: Boolean = false,
    val needsModel: Boolean = false,
    val canConfigureModel: Boolean = false
)

@Serializable
data class ProfileResponse(
    val displayName: String = "",
    val avatarDataUrl: String? = null,
    val updatedAtMs: Long = 0L
)

@Serializable
data class ConnectorInfo(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val transport: String = "",
    val kind: String = "",
    val category: String = "",
    val url: String? = null,
    val connected: Boolean = false,
    val enabled: Boolean = true,
    val installed: Boolean = false,
    val status: String = "",
    val tools: List<ConnectorToolItem> = emptyList(),
    val accounts: List<ConnectorAccount> = emptyList(),
    val customInstructions: String = "",
    val requiresAuth: Boolean = false,
    val oauthProvider: String? = null
)

@Serializable
data class ConnectorToolItem(
    val name: String = "",
    val description: String = "",
    val disabled: Boolean = false,
    val permission: String = "ask" // allow | ask | deny
)

@Serializable
data class ConnectorAccount(
    val id: String = "",
    val label: String = "",
    val email: String? = null,
    val status: String = "active",
    val isDefault: Boolean = false,
    val demo: Boolean = false
)

@Serializable
data class CuaDriverStatus(
    val available: Boolean = false,
    val installed: Boolean = false,
    val enabled: Boolean = false,
    val connected: Boolean = false,
    val version: String = "",
    val machineName: String = "",
    val capabilities: List<String> = emptyList(),
    val permissionMode: String = "ask"
)

@Serializable
data class SkillItem(
    val id: String = "",
    val name: String = "",
    val description: String? = null,
    val content: String = "",
    val publishedByCurrentUser: Boolean = false,
    val updatedAtMs: Long = 0L
)

@Serializable
data class SkillRevision(
    val id: String = "",
    val summary: String = "",
    val content: String = "",
    val createdAtMs: Long = 0L
)

@Serializable
data class ReactToMessageResponse(
    val ok: Boolean = true,
    val agentId: String = "",
    val entryId: String = "",
    val emoji: String = "",
    val reacted: Boolean = false,
    val reactions: Map<String, List<String>> = emptyMap()
)

@Serializable
data class ConnectorAccountsResponse(
    val ok: Boolean = true,
    val accounts: List<ConnectorAccount> = emptyList()
)

@Serializable
data class ConnectorAccountResponse(
    val ok: Boolean = true,
    val account: ConnectorAccount? = null
)

@Serializable
data class NotificationSettingsResponse(
    val frequency: String = "every-reply"
)
