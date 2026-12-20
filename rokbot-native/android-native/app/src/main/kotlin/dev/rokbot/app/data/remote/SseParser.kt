package dev.rokbot.app.data.remote

import android.util.Log
import dev.rokbot.app.data.model.ActiveProgress
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.BoxDiskPressure
import dev.rokbot.app.data.model.HostSettings
import dev.rokbot.app.data.model.LastEntry
import dev.rokbot.app.data.model.NotificationItem
import dev.rokbot.app.data.model.TranscriptEntry
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

data class SseFrame(
    val id: String? = null,
    val event: String? = null,
    val data: String = ""
)

sealed interface SseParserOutput {
    data class Frame(val frame: SseFrame) : SseParserOutput
    data class Retry(val retryMs: Long) : SseParserOutput
    data class Comment(val text: String) : SseParserOutput
}

class SseLineParser {
    private var currentId: String? = null
    private var currentEvent: String? = null
    private val dataLines = mutableListOf<String>()

    fun feedLine(rawLine: String): SseParserOutput? {
        val line = rawLine.trimEnd('\r')
        if (line.isEmpty()) {
            return dispatchFrame()
        }
        if (line.startsWith(':')) {
            return SseParserOutput.Comment(line.drop(1).trim())
        }
        val colonIdx = line.indexOf(':')
        val field = if (colonIdx >= 0) line.substring(0, colonIdx) else line
        val rawValue = if (colonIdx >= 0) line.substring(colonIdx + 1) else ""
        val value = if (rawValue.startsWith(' ')) rawValue.substring(1) else rawValue

        return when (field) {
            "id" -> {
                if (!value.contains('\u0000')) {
                    currentId = value
                }
                null
            }
            "event" -> {
                currentEvent = value
                null
            }
            "data" -> {
                dataLines.add(value)
                null
            }
            "retry" -> {
                val ms = value.toLongOrNull()
                if (ms != null && ms >= 0L) SseParserOutput.Retry(ms) else null
            }
            else -> null
        }
    }

    fun flush(): SseParserOutput? = dispatchFrame()

    private fun dispatchFrame(): SseParserOutput.Frame? {
        if (dataLines.isEmpty()) {
            currentEvent = null
            return null
        }
        val frame = SseParserOutput.Frame(
            SseFrame(
                id = currentId,
                event = currentEvent,
                data = dataLines.joinToString("\n")
            )
        )
        dataLines.clear()
        currentEvent = null
        return frame
    }
}

sealed interface HostEvent {
    data class AgentsReplaced(val agents: List<AgentSummary>, val activeAgentId: String?) : HostEvent
    data class AgentUpserted(val agent: AgentSummary, val activeAgentId: String?) : HostEvent
    data class AgentDeleted(val id: String) : HostEvent
    data class TranscriptAppended(val agentId: String, val entry: TranscriptEntry) : HostEvent
    data class TranscriptUpdated(val agentId: String, val entry: TranscriptEntry) : HostEvent
    data class TranscriptSnapshot(val agentId: String, val entries: List<TranscriptEntry>) : HostEvent
    data class TranscriptRemoved(val agentId: String, val entryIds: List<String>) : HostEvent
    data class HostSettingsChanged(val fields: List<String>, val fullSettings: HostSettings?) : HostEvent
    data class DiskPressureChanged(val pressure: BoxDiskPressure?) : HostEvent
    data class ReasoningDelta(val agentId: String, val entryId: String, val delta: String) : HostEvent
    data class TaskProgressUpdated(val agentId: String, val progress: ActiveProgress?) : HostEvent
    data class ModelConfigChanged(val revision: String?, val updatedAt: String?, val changedAgentId: String?) : HostEvent
    data class AppUpdateAvailable(
        val platform: String?,
        val versionName: String?,
        val versionCode: Long?,
        val downloadUrl: String?,
        val releaseNotes: String?
    ) : HostEvent
    data class ActivityInboxChanged(val action: String?, val itemId: String?, val agentId: String?) : HostEvent
    data class VoiceCallNudge(
        val agentId: String,
        val callId: String?,
        val reason: String?,
        val label: String?
    ) : HostEvent
    data class InvalidateChannel(val channel: String, val agentId: String?) : HostEvent
    data class VoiceTransferred(
        val callId: String,
        val fromAgentId: String,
        val toAgentId: String,
        val toAgentName: String,
        val handoffGreeting: String?
    ) : HostEvent
    data class NotificationReceived(val notification: NotificationItem) : HostEvent
    data class Unknown(val channel: String, val payload: JsonElement?) : HostEvent
}

object HostEventDecoder {
    val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        isLenient = true
        explicitNulls = false
    }

    fun decodeAgentSummaryLenient(element: JsonElement): AgentSummary? {
        runCatching { json.decodeFromJsonElement<AgentSummary>(element) }.getOrNull()?.let { return it }
        val obj = element as? JsonObject ?: return null
        val id = obj["id"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        if (id.isEmpty()) return null
        Log.w("HostEventDecoder", "Falling back to lenient AgentSummary decoding for agentId=$id")
        fun str(key: String): String? =
            (obj[key] as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() && !it.equals("null", true) }
        fun lng(key: String): Long? =
            (obj[key] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() ?: it.contentOrNull?.toLongOrNull() }
        fun bool(key: String): Boolean? =
            (obj[key] as? JsonPrimitive)?.let { p ->
                p.booleanOrNull ?: when (p.contentOrNull?.trim()?.lowercase()) {
                    "1", "true", "yes" -> true
                    "0", "false", "no", "" -> false
                    else -> null
                }
            }
        val memberIds = (obj["memberIds"] as? JsonArray)?.mapNotNull {
            (it as? JsonPrimitive)?.contentOrNull?.takeIf { s -> s.isNotBlank() }
        } ?: emptyList()
        val lastEntry = obj["lastEntry"]?.let {
            runCatching { json.decodeFromJsonElement<LastEntry>(it) }.getOrNull()
        }
        val activeProgress = obj["activeProgress"]?.let {
            runCatching { json.decodeFromJsonElement<ActiveProgress>(it) }.getOrNull()
        }
        val awaiting = obj["awaitingUserResponse"]?.takeUnless { it is JsonNull }
        return AgentSummary(
            id = id,
            name = str("name") ?: id,
            title = str("title") ?: "",
            description = str("description") ?: "",
            role = str("role") ?: "assistant",
            avatarUrl = str("avatarUrl"),
            avatarDataUrl = str("avatarDataUrl"),
            avatarVersion = str("avatarVersion"),
            avatarShape = str("avatarShape") ?: "circle",
            avatarColor = str("avatarColor") ?: "",
            avatarStyle = str("avatarStyle"),
            createdAt = lng("createdAt") ?: lng("createdAtMs") ?: 0L,
            createdAtMs = lng("createdAtMs") ?: lng("createdAt") ?: 0L,
            updatedAt = lng("updatedAt") ?: lng("updatedAtMs") ?: 0L,
            updatedAtMs = lng("updatedAtMs") ?: lng("updatedAt") ?: 0L,
            isActive = bool("isActive") ?: false,
            isRunning = bool("isRunning") ?: false,
            isComposingMessage = bool("isComposingMessage") ?: false,
            lastEntry = lastEntry,
            lastMessageId = str("lastMessageId"),
            lastMessagePreview = str("lastMessagePreview"),
            lastMessagePreviewSource = str("lastMessagePreviewSource"),
            lastMessageAuthorId = str("lastMessageAuthorId"),
            newestEntryId = str("newestEntryId"),
            hasUnread = bool("hasUnread") ?: false,
            unreadCount = lng("unreadCount")?.toInt() ?: 0,
            lastViewedAt = lng("lastViewedAt") ?: 0L,
            lastActivityAt = lng("lastActivityAt") ?: 0L,
            awaitingUserResponse = awaiting,
            notificationsEnabled = bool("notificationsEnabled") ?: true,
            notifyOnUpdatesEnabled = bool("notifyOnUpdatesEnabled") ?: true,
            isHiddenFromSidebar = bool("isHiddenFromSidebar") ?: false,
            origin = str("origin") ?: "user",
            isGroup = bool("isGroup") ?: false,
            memberIds = memberIds,
            lastMessageAt = lng("lastMessageAt"),
            activeProgress = activeProgress,
            isMain = bool("isMain") ?: false
        )
    }

    fun decodeEventFrame(frame: SseFrame): HostEvent? {
        if (frame.data.isBlank()) return null
        val root = runCatching { json.parseToJsonElement(frame.data).jsonObject }.getOrNull() ?: return null
        val channel = root["channel"]?.jsonPrimitive?.contentOrNull ?: frame.event ?: return null
        val payload = root["payload"]

        return when (channel) {
            "agents" -> {
                val obj = payload as? JsonObject ?: return null
                val list = (obj["agents"] as? JsonArray)?.mapNotNull { decodeAgentSummaryLenient(it) } ?: emptyList()
                val activeId = obj["activeAgentId"]?.jsonPrimitive?.contentOrNull
                HostEvent.AgentsReplaced(list, activeId)
            }
            "agent-upserted" -> {
                val obj = payload as? JsonObject ?: return null
                val agentElem = obj["agent"] ?: return null
                val agent = decodeAgentSummaryLenient(agentElem) ?: return null
                val activeId = obj["activeAgentId"]?.jsonPrimitive?.contentOrNull
                HostEvent.AgentUpserted(agent, activeId)
            }
            "agent-deleted" -> {
                val obj = payload as? JsonObject ?: return null
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return null
                HostEvent.AgentDeleted(id)
            }
            "transcript" -> decodeTranscript(payload as? JsonObject ?: return null)
            "host-settings" -> {
                val obj = payload as? JsonObject ?: return null
                val fieldsArr = obj["fields"] as? JsonArray
                if (fieldsArr != null) {
                    val fields = fieldsArr.mapNotNull { it.jsonPrimitive.contentOrNull }
                    HostEvent.HostSettingsChanged(fields, null)
                } else {
                    val full = runCatching { json.decodeFromJsonElement<HostSettings>(obj) }.getOrNull()
                    HostEvent.HostSettingsChanged(emptyList(), full)
                }
            }
            "box-disk-pressure" -> {
                HostEvent.DiskPressureChanged(parseDiskPressurePayload(payload))
            }
            "reasoning" -> {
                val obj = payload as? JsonObject ?: return null
                val agentId = obj["agentId"]?.jsonPrimitive?.contentOrNull ?: return null
                val entryId = obj["entryId"]?.jsonPrimitive?.contentOrNull ?: return null
                val delta = obj["delta"]?.jsonPrimitive?.contentOrNull ?: ""
                HostEvent.ReasoningDelta(agentId, entryId, delta)
            }
            "task-progress" -> {
                val obj = payload as? JsonObject ?: return null
                val agentId = obj["agentId"]?.jsonPrimitive?.contentOrNull ?: return null
                val snap = obj["snapshot"]?.let {
                    runCatching { json.decodeFromJsonElement<ActiveProgress>(it) }.getOrNull()
                }
                HostEvent.TaskProgressUpdated(agentId, snap)
            }
            "model-config" -> {
                val obj = payload as? JsonObject
                val revision = obj?.get("revision")?.jsonPrimitive?.contentOrNull
                val updatedAt = obj?.get("updatedAt")?.jsonPrimitive?.contentOrNull
                val changedAgentId = obj?.get("changedAgentId")?.jsonPrimitive?.contentOrNull
                HostEvent.ModelConfigChanged(revision, updatedAt, changedAgentId)
            }
            "app-update" -> {
                val obj = payload as? JsonObject
                val platform = obj?.get("platform")?.jsonPrimitive?.contentOrNull
                val versionName = obj?.get("versionName")?.jsonPrimitive?.contentOrNull
                    ?: obj?.get("version")?.jsonPrimitive?.contentOrNull
                val versionCode = obj?.get("versionCode")?.jsonPrimitive?.longOrNull
                val downloadUrl = obj?.get("downloadUrl")?.jsonPrimitive?.contentOrNull
                    ?: obj?.get("apkUrl")?.jsonPrimitive?.contentOrNull
                    ?: obj?.get("url")?.jsonPrimitive?.contentOrNull
                val releaseNotes = obj?.get("releaseNotes")?.jsonPrimitive?.contentOrNull
                    ?: obj?.get("notes")?.jsonPrimitive?.contentOrNull
                HostEvent.AppUpdateAvailable(platform, versionName, versionCode, downloadUrl, releaseNotes)
            }
            "activity-inbox" -> {
                val obj = payload as? JsonObject
                val action = obj?.get("action")?.jsonPrimitive?.contentOrNull
                val itemId = obj?.get("itemId")?.jsonPrimitive?.contentOrNull
                val agentId = obj?.get("agentId")?.jsonPrimitive?.contentOrNull
                HostEvent.ActivityInboxChanged(action, itemId, agentId)
            }
            "voice-call-nudge" -> {
                val obj = payload as? JsonObject ?: return null
                val agentId = obj["agentId"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: return null
                val callId = obj["callId"]?.jsonPrimitive?.contentOrNull
                val reason = obj["reason"]?.jsonPrimitive?.contentOrNull
                val label = obj["label"]?.jsonPrimitive?.contentOrNull
                HostEvent.VoiceCallNudge(agentId, callId, reason, label)
            }
            "forever-box", "automations", "workflows", "outline", "todos", "mcp-servers", "mcp-auth", "tray", "skills-review", "main-agent" -> {
                val obj = payload as? JsonObject
                val agentId = obj?.get("agentId")?.jsonPrimitive?.contentOrNull
                HostEvent.InvalidateChannel(channel, agentId)
            }
            "voice.transferred", "voice-transfer" -> {
                val obj = payload as? JsonObject ?: return null
                val callId = obj["callId"]?.jsonPrimitive?.contentOrNull ?: return null
                val fromAgentId = obj["fromAgentId"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val toAgentId = obj["toAgentId"]?.jsonPrimitive?.contentOrNull ?: return null
                val toAgentName = obj["toAgentName"]?.jsonPrimitive?.contentOrNull ?: toAgentId
                val handoffGreeting = obj["handoffGreeting"]?.jsonPrimitive?.contentOrNull
                HostEvent.VoiceTransferred(callId, fromAgentId, toAgentId, toAgentName, handoffGreeting)
            }
            else -> HostEvent.Unknown(channel, payload)
        }
    }

    private fun decodeTranscript(obj: JsonObject): HostEvent? {
        val type = obj["type"]?.jsonPrimitive?.contentOrNull ?: return null
        return when (type) {
            "appended" -> {
                val agentId = obj["agentId"]?.jsonPrimitive?.contentOrNull
                    ?: obj["activeAgentId"]?.jsonPrimitive?.contentOrNull
                    ?: return null
                val entry = json.decodeFromJsonElement<TranscriptEntry>(obj["entry"] ?: return null)
                HostEvent.TranscriptAppended(agentId, entry)
            }
            "updated" -> {
                val agentId = obj["agentId"]?.jsonPrimitive?.contentOrNull
                    ?: obj["activeAgentId"]?.jsonPrimitive?.contentOrNull
                    ?: return null
                val entry = json.decodeFromJsonElement<TranscriptEntry>(obj["entry"] ?: return null)
                HostEvent.TranscriptUpdated(agentId, entry)
            }
            "snapshot" -> {
                // Note API_CONTRACT §7.2: snapshot names its Bot in activeAgentId (or fallback agentId)
                val agentId = obj["activeAgentId"]?.jsonPrimitive?.contentOrNull
                    ?: obj["agentId"]?.jsonPrimitive?.contentOrNull
                    ?: return null
                val entries = obj["entries"]?.jsonArray?.mapNotNull {
                    runCatching { json.decodeFromJsonElement<TranscriptEntry>(it) }.getOrNull()
                } ?: emptyList()
                HostEvent.TranscriptSnapshot(agentId, entries)
            }
            "removed" -> {
                val agentId = obj["agentId"]?.jsonPrimitive?.contentOrNull ?: return null
                val entryIds = obj["entryIds"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
                HostEvent.TranscriptRemoved(agentId, entryIds)
            }
            else -> null
        }
    }

    fun decodeNotificationFrame(frame: SseFrame): NotificationItem? {
        if (frame.data.isBlank()) return null
        return runCatching { json.decodeFromString<NotificationItem>(frame.data) }.getOrNull()
    }

    fun parseDiskPressurePayload(payload: JsonElement?): BoxDiskPressure? {
        val obj = payload as? JsonObject ?: return null
        if (obj["active"]?.jsonPrimitive?.booleanOrNull == false) return null
        if (obj["isLow"]?.jsonPrimitive?.booleanOrNull == false) return null
        val level = (obj["level"] ?: obj["severity"] ?: obj["state"])
            ?.jsonPrimitive?.contentOrNull?.trim()?.lowercase()
            ?: return null
        if (level !in setOf("warn", "warning", "critical")) return null

        fun positiveBytes(key: String, multiplier: Long = 1L): Long {
            val raw = obj[key]?.jsonPrimitive?.doubleOrNull ?: obj[key]?.jsonPrimitive?.longOrNull?.toDouble() ?: return 0L
            if (!raw.isFinite() || raw <= 0.0) return 0L
            return (raw * multiplier).toLong().coerceAtLeast(0L)
        }

        val freeBytes = listOf(
            positiveBytes("freeBytes"),
            positiveBytes("availableBytes"),
            positiveBytes("diskFreeBytes"),
            positiveBytes("freeMb", 1024L * 1024L),
            positiveBytes("availableMb", 1024L * 1024L)
        ).firstOrNull { it > 0L } ?: 0L

        val totalBytes = listOf(
            positiveBytes("totalBytes"),
            positiveBytes("diskTotalBytes"),
            positiveBytes("totalMb", 1024L * 1024L)
        ).firstOrNull { it > 0L } ?: 0L

        if (freeBytes <= 0L && totalBytes <= 0L) return null
        return BoxDiskPressure(level = level, freeBytes = freeBytes, totalBytes = totalBytes)
    }
}
