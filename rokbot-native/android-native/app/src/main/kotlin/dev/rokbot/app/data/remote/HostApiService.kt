package dev.rokbot.app.data.remote

import android.content.Context
import android.util.Base64
import dev.rokbot.app.data.model.*
import dev.rokbot.nativeapp.HostApiClient
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.io.InputStream
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.TimeUnit

class HostHttpException(
    val statusCode: Int,
    override val message: String
) : IOException("HTTP $statusCode: $message") {
    val isPermanentClientError: Boolean
        get() = statusCode in setOf(400, 403, 404, 413)
    val isUnauthorized: Boolean
        get() = statusCode == 401
}

class HostApiService(
    private val context: Context,
    val okHttpClient: OkHttpClient
) {
    private val json = HostEventDecoder.json
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val completionCallLock = Any()
    @Volatile
    private var activeCompletionCall: Call? = null
    private val gatewayLock = Mutex()
    @Volatile
    private var cachedResolvedGateway: String? = null
    @Volatile
    private var cachedResolvedAtMs: Long = 0L

    suspend fun resolveGatewayUrl(forceRefresh: Boolean = false): String? = withContext(Dispatchers.IO) {
        if (!Storage.isPaired(context)) return@withContext null
        val now = System.currentTimeMillis()
        if (!forceRefresh && cachedResolvedGateway != null && now - cachedResolvedAtMs < 15_000L) {
            return@withContext cachedResolvedGateway
        }
        gatewayLock.withLock {
            val freshNow = System.currentTimeMillis()
            if (!forceRefresh && cachedResolvedGateway != null && freshNow - cachedResolvedAtMs < 15_000L) {
                return@withLock cachedResolvedGateway
            }
            val resolved = runCatching { HostApiClient.resolveServer(context) }.getOrNull()
                ?.trimEnd('/')
                ?.takeIf { it.isNotBlank() }
                ?: Storage.getGatewayUrl(context)?.trimEnd('/')
            cachedResolvedGateway = resolved
            cachedResolvedAtMs = System.currentTimeMillis()
            resolved
        }
    }

    fun invalidateGatewayCache() {
        cachedResolvedGateway = null
        cachedResolvedAtMs = 0L
    }

    // ---- Health & Connection ----

    suspend fun getHealthWithRoute(gatewayUrl: String? = null): Pair<HealthResponse, String?> = withContext(Dispatchers.IO) {
        val base = (gatewayUrl ?: resolveGatewayUrl())?.trimEnd('/') ?: throw HostHttpException(0, "Not paired")
        val req = Request.Builder().url("$base/health").get().build()
        okHttpClient.newCall(req).execute().use { resp ->
            val route = resp.header("X-RokBot-Route")
            val bodyStr = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) throw HostHttpException(resp.code, parseErrorMessage(resp.code, bodyStr))
            json.decodeFromString<HealthResponse>(bodyStr) to route
        }
    }

    suspend fun getConnectStatus(): ConnectStatusResponse = getJson("/connect/status")
    suspend fun getLocalStatus(): LocalStatusResponse = getJson("/local/status")
    suspend fun getHostStatus(): HostStatusResponse = rpc("getHostStatus", JsonObject(emptyMap()))
    suspend fun getHostSettings(): HostSettings = rpc("getHostSettings", JsonObject(emptyMap()))

    suspend fun setHostSettings(patch: JsonObject): HostSettings = rpc("setHostSettings", patch)

    // ---- Agents & Groups ----

    suspend fun listAgents(): List<AgentSummary> = withContext(Dispatchers.IO) {
        val raw = rpcRaw("listAgents", JsonObject(emptyMap()))
        val elem = json.parseToJsonElement(raw)
        if (elem is JsonArray) {
            json.decodeFromJsonElement<List<AgentSummary>>(elem)
        } else {
            json.decodeFromJsonElement<AgentsEnvelope>(elem).agents
        }
    }

    suspend fun getAgent(id: String): AgentSummary = rpc("getAgent", buildJsonObject { put("id", id) })

    suspend fun createAgent(
        name: String,
        title: String? = null,
        description: String? = null
    ): CreateAgentResponse = rpc(
        "createAgent",
        buildJsonObject {
            put("name", name)
            if (!title.isNullOrBlank()) put("title", title)
            if (!description.isNullOrBlank()) put("description", description)
        }
    )

    suspend fun duplicateAgent(id: String): AgentSummary {
        val raw = rpcRaw("duplicateAgent", buildJsonObject { put("id", id) })
        val obj = json.parseToJsonElement(raw).jsonObject
        val agentElem = obj["agent"] ?: obj
        return json.decodeFromJsonElement(agentElem)
    }

    suspend fun updateAgent(id: String, name: String? = null, title: String? = null, description: String? = null): AgentSummary {
        return rpc(
            "updateAgent",
            buildJsonObject {
                put("id", id)
                putJsonObject("profile") {
                    if (name != null) put("name", name)
                    if (title != null) put("title", title)
                    if (description != null) put("description", description)
                }
            }
        )
    }

    suspend fun setAgentAvatarBytes(id: String, pngBase64: String): AgentSummary {
        return rpc("setAgentAvatarBytes", buildJsonObject {
            put("id", id)
            put("pngBase64", pngBase64)
        })
    }

    suspend fun deleteAgents(ids: List<String>): DeleteAgentsResponse {
        return rpc("deleteAgents", buildJsonObject {
            putJsonArray("ids") { ids.forEach { add(it) } }
        })
    }

    suspend fun setGroupMembers(id: String, memberAgentIds: List<String>): AgentWrapperResponse {
        return rpc("setGroupMembers", buildJsonObject {
            put("id", id)
            putJsonArray("memberAgentIds") { memberAgentIds.forEach { add(it) } }
        })
    }

    suspend fun markAgentRead(id: String) {
        rpcUnit("markAgentRead", buildJsonObject { put("id", id) })
    }

    suspend fun setAgentUnread(id: String, unread: Boolean) {
        rpcUnit("setAgentUnread", buildJsonObject {
            put("id", id)
            put("unread", unread)
        })
    }

    suspend fun setAgentHiddenFromSidebar(id: String, hidden: Boolean) {
        rpcUnit("setAgentHiddenFromSidebar", buildJsonObject {
            put("id", id)
            put("hidden", hidden)
        })
    }

    suspend fun setAgentNotifyOnUpdates(id: String, enabled: Boolean) {
        rpcUnit("setAgentNotifyOnUpdates", buildJsonObject {
            put("id", id)
            put("enabled", enabled)
        })
    }

    suspend fun markAgentViewed(id: String) {
        rpcUnit("markAgentViewed", buildJsonObject { put("id", id) })
    }

    suspend fun searchAgents(query: String, limit: Int = 30): SearchAgentsResponse {
        return rpc("searchAgents", buildJsonObject {
            put("query", query)
            put("limit", limit)
        })
    }

    suspend fun searchMedia(query: String? = null, agentId: String? = null, limit: Int = 40): SearchMediaResponse {
        return rpc("searchMedia", buildJsonObject {
            if (!query.isNullOrBlank()) put("query", query)
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
            put("limit", limit)
        })
    }

    suspend fun searchConversation(agentId: String, query: String): SearchConversationResponse {
        return rpc("searchConversation", buildJsonObject {
            put("agentId", agentId)
            put("query", query)
        })
    }

    // ---- Transcript ----

    suspend fun openAgentWindowed(id: String, beforeSeq: Long? = null, limit: Int = 80): TranscriptWindowResponse {
        return rpc("openAgentWindowed", buildJsonObject {
            put("id", id)
            if (beforeSeq != null) put("beforeSeq", beforeSeq)
            put("limit", limit)
        })
    }

    suspend fun getAgentTranscriptWindow(id: String, beforeSeq: Long? = null, limit: Int = 80): TranscriptWindowResponse {
        return rpc("getAgentTranscriptWindow", buildJsonObject {
            put("id", id)
            if (beforeSeq != null) put("beforeSeq", beforeSeq)
            put("limit", limit)
        })
    }

    suspend fun getAgentTranscriptTail(id: String, beforeSeq: Long? = null, limit: Int = 80): TranscriptWindowResponse {
        return rpc("getAgentTranscriptTail", buildJsonObject {
            put("id", id)
            if (beforeSeq != null) put("beforeSeq", beforeSeq)
            put("limit", limit)
        })
    }

    // ---- Sending & Run Control ----

    suspend fun sendPrompt(
        agentId: String,
        clientNonce: String,
        prompt: String,
        attachmentPaths: List<String> = emptyList(),
        attachmentNames: List<String> = emptyList()
    ): SendPromptResponse {
        return rpc("sendPrompt", buildJsonObject {
            put("agentId", agentId)
            put("clientNonce", clientNonce)
            put("prompt", prompt)
            if (attachmentPaths.isNotEmpty()) {
                putJsonArray("attachmentPaths") { attachmentPaths.forEach { add(it) } }
            }
            if (attachmentNames.isNotEmpty()) {
                putJsonArray("attachmentNames") { attachmentNames.forEach { add(it) } }
            }
            put("directAddressedAcceptance", true)
        })
    }

    suspend fun promptAcceptanceStatus(agentId: String?, clientNonce: String): SendPromptResponse? {
        return try {
            rpc("promptAcceptanceStatus", buildJsonObject {
                if (!agentId.isNullOrBlank()) put("agentId", agentId)
                put("clientNonce", clientNonce)
            })
        } catch (e: HostHttpException) {
            if (e.statusCode == 404) null else throw e
        }
    }

    suspend fun interruptAgentRun(id: String) {
        rpcUnit("interruptAgentRun", buildJsonObject { put("id", id) })
    }

    suspend fun startFreshConversation(id: String) {
        rpcUnit("startFreshConversation", buildJsonObject { put("id", id) })
    }

    suspend fun voteFeedback(agentId: String, entryId: String, vote: String) {
        rpcUnit("voteFeedback", buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
            put("vote", vote)
        })
    }

    // ---- Cards: Approvals, Widgets, Forms, Secrets ----

    suspend fun resolveApproval(agentId: String, entryId: String, approvalType: String, decision: String) {
        val method = when (approvalType) {
            "local-tool-permission" -> "resolveLocalToolPermission"
            "connector-grant" -> "resolveConnectorGrant"
            "virtual-card-approval" -> "resolveVirtualCardApproval"
            else -> "resolveAutoReviewApproval"
        }
        val mappedDecision = when (method) {
            "resolveAutoReviewApproval" -> when (decision) {
                "allow-once" -> "allow"
                else -> decision
            }
            else -> decision
        }
        rpcUnit(method, buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
            put("decision", mappedDecision)
        })
    }

    suspend fun respondToWidget(agentId: String, entryId: String, value: JsonElement) {
        rpcUnit("respondToWidget", buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
            put("value", value)
        })
    }

    suspend fun dismissWidget(agentId: String, entryId: String) {
        rpcUnit("dismissWidget", buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
        })
    }

    suspend fun submitUserForm(agentId: String, entryId: String, values: JsonObject) {
        rpcUnit("submitUserForm", buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
            put("values", values)
        })
    }

    suspend fun dismissUserForm(agentId: String, entryId: String) {
        rpcUnit("dismissUserForm", buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
        })
    }

    suspend fun submitSecret(agentId: String, entryId: String, value: String) {
        rpcUnit("submitSecret", buildJsonObject {
            put("agentId", agentId)
            put("entryId", entryId)
            put("value", value)
        })
    }

    // ---- Attachments ----

    suspend fun uploadAttachmentChunked(
        agentId: String,
        filename: String,
        totalSize: Long,
        streamProvider: () -> InputStream,
        uploadId: String = UUID.randomUUID().toString(),
        onProgress: (Float) -> Unit
    ): String = withContext(Dispatchers.IO) {
        val sanitizedName = sanitizeUploadFilename(filename)
        val chunkSize = 512 * 1024
        val buf = ByteArray(chunkSize)
        var offset = 0L
        var committedPath: String? = null
        streamProvider().use { input ->
            while (true) {
                var readTotal = 0
                while (readTotal < chunkSize) {
                    val r = input.read(buf, readTotal, chunkSize - readTotal)
                    if (r < 0) break
                    readTotal += r
                }
                if (readTotal <= 0 && offset > 0L) break
                val slice = if (readTotal == buf.size) buf else buf.copyOf(readTotal)
                val b64 = Base64.encodeToString(slice, Base64.NO_WRAP)
                val resp = rpc<UploadChunkResponse>(
                    "uploadAttachmentChunk",
                    buildJsonObject {
                        put("agentId", agentId)
                        put("uploadId", uploadId)
                        put("filename", sanitizedName)
                        put("offset", offset)
                        put("totalSize", totalSize)
                        put("bytesBase64", b64)
                    }
                )
                offset += readTotal
                if (totalSize > 0L) {
                    onProgress((offset.toFloat() / totalSize.toFloat()).coerceIn(0f, 1f))
                }
                if (!resp.committedPath.isNullOrBlank()) {
                    committedPath = resp.committedPath
                    break
                }
                if (readTotal == 0) break
            }
        }
        committedPath ?: throw HostHttpException(500, "Upload completed without committedPath")
    }

    suspend fun readAttachmentImage(path: String): String {
        val resp: ReadAttachmentImageResponse = rpc(
            "readAttachmentImage",
            buildJsonObject { put("path", path) }
        )
        return resp.dataUrl
    }

    suspend fun readAttachmentText(agentId: String, path: String, maxBytes: Int = 65536): ReadAttachmentTextResponse {
        return rpc("readAttachmentText", buildJsonObject {
            put("agentId", agentId)
            put("path", path)
            put("maxBytes", maxBytes)
        })
    }

    suspend fun readAttachmentBytes(agentId: String, path: String): Pair<ByteArray, String> = withContext(Dispatchers.IO) {
        var offset = 0L
        val chunks = mutableListOf<ByteArray>()
        var mime = "application/octet-stream"
        while (true) {
            val res: ReadAttachmentChunkResponse = rpc(
                "readAttachmentChunk",
                buildJsonObject {
                    put("agentId", agentId)
                    put("path", path)
                    put("offset", offset)
                    put("length", 512 * 1024)
                }
            )
            mime = res.mime
            val decoded = Base64.decode(res.bytesBase64, Base64.DEFAULT)
            if (decoded.isEmpty()) break
            chunks.add(decoded)
            offset += decoded.size
            if (offset >= res.totalSize) break
        }
        val out = ByteArray(chunks.sumOf { it.size })
        var pos = 0
        for (c in chunks) {
            System.arraycopy(c, 0, out, pos, c.size)
            pos += c.size
        }
        out to mime
    }

    // ---- Delete messages ----

    suspend fun listDeletableMessages(agentId: String, limit: Int = 200): List<DeletableMessage> {
        val res = postJson<DeleteMessagesListResponse>(
            "/local/messages/list",
            buildJsonObject {
                put("agentId", agentId)
                put("limit", limit.coerceIn(1, 500))
            }
        )
        return res.messages
    }

    suspend fun deleteMessages(agentId: String, ids: List<String>): DeleteMessagesResponse {
        return postJson(
            "/local/messages/delete",
            buildJsonObject {
                put("agentId", agentId)
                putJsonArray("ids") { ids.forEach { add(it) } }
            }
        )
    }

    // ---- Suggestions & Completion ----

    suspend fun fetchSuggestions(
        agentId: String,
        lastEntryId: String? = null,
        locale: String? = null,
        prefetch: Boolean = false
    ): SuggestionsResponse {
        return postJson(
            "/local/suggestions",
            buildJsonObject {
                put("agentId", agentId)
                if (!lastEntryId.isNullOrBlank()) put("lastEntryId", lastEntryId)
                if (!locale.isNullOrBlank()) put("locale", locale)
                if (prefetch) put("prefetch", true)
            }
        )
    }

    suspend fun postSuggestionFeedback(agentId: String, action: String, text: String, shown: List<String>) {
        runCatching {
            postJsonRaw(
                "/local/suggestions/feedback",
                buildJsonObject {
                    put("agentId", agentId)
                    put("action", action)
                    put("text", text)
                    putJsonArray("shown") { shown.forEach { add(it) } }
                }
            )
        }
    }

    suspend fun fetchInlineCompletion(agentId: String, text: String, locale: String? = null): InlineCompletionResponse =
        withContext(Dispatchers.IO) {
            val base = resolveGatewayUrl()?.trimEnd('/') ?: throw HostHttpException(0, "Not paired")
            val token = Storage.getToken(context) ?: throw HostHttpException(401, "Missing token")
            val payload = buildJsonObject {
                put("agentId", agentId)
                put("text", text)
                if (!locale.isNullOrBlank()) put("locale", locale)
            }.toString()
            val req = Request.Builder()
                .url("$base/local/suggestions/complete")
                .header("Authorization", "Bearer $token")
                .post(payload.toRequestBody(jsonMediaType))
                .build()
            val call = okHttpClient.newCall(req)
            synchronized(completionCallLock) {
                activeCompletionCall?.cancel()
                activeCompletionCall = call
            }
            try {
                call.execute().use { resp ->
                    val bodyStr = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) throw HostHttpException(resp.code, parseErrorMessage(resp.code, bodyStr))
                    json.decodeFromString<InlineCompletionResponse>(bodyStr)
                }
            } finally {
                synchronized(completionCallLock) {
                    if (activeCompletionCall === call) activeCompletionCall = null
                }
            }
        }

    fun cancelInlineCompletion() {
        synchronized(completionCallLock) {
            activeCompletionCall?.cancel()
            activeCompletionCall = null
        }
    }

    // ---- Notifications & Device ----

    suspend fun getNotifications(): List<NotificationItem> = getJson("/notifications")

    suspend fun getNotificationSettings(): NotificationSettingsResponse = getJson("/local/notification-settings")

    suspend fun updateNotificationSettings(frequency: String): NotificationSettingsResponse {
        return putJson("/local/notification-settings", buildJsonObject { put("frequency", frequency) })
    }

    suspend fun revokeDevice() {
        postJsonRaw("/local/device/revoke", JsonObject(emptyMap()))
    }

    // ---- Bot detail, Automations, Context, Forever Box, Avatar ----

    suspend fun getForeverBoxStatus(agentId: String): ForeverBoxStatus {
        return rpc("getForeverBoxStatus", buildJsonObject { put("id", agentId) })
    }

    suspend fun ensureForeverBox(agentId: String): ForeverBoxStatus {
        return rpc("ensureForeverBox", buildJsonObject { put("id", agentId) }, timeoutSeconds = 65L)
    }

    suspend fun getAgentAutomations(agentId: String): List<AutomationItem> {
        return rpc("getAgentAutomations", buildJsonObject { put("id", agentId) })
    }

    suspend fun setAgentAutomationEnabled(agentId: String, automationId: String, enabled: Boolean) {
        rpcUnit("setAgentAutomationEnabled", buildJsonObject {
            put("id", agentId)
            put("automationId", automationId)
            put("enabled", enabled)
        })
    }

    suspend fun runAgentAutomationNow(agentId: String, automationId: String) {
        rpcUnit("runAgentAutomationNow", buildJsonObject {
            put("id", agentId)
            put("automationId", automationId)
        })
    }

    suspend fun createAgentAutomation(agentId: String, name: String, cron: String, prompt: String): AutomationItem {
        return rpc("createAgentAutomation", buildJsonObject {
            put("id", agentId)
            putJsonObject("automation") {
                put("name", name)
                put("cron", cron)
                put("prompt", prompt)
                put("enabled", true)
            }
        })
    }

    suspend fun getAgentWorkflows(agentId: String): List<WorkflowItem> {
        return rpc("getAgentWorkflows", buildJsonObject { put("id", agentId) })
    }

    suspend fun getContextInspection(agentId: String): ContextInspectionResponse {
        return getJson("/local/context/${encodeSegment(agentId)}?includeItems=0")
    }

    suspend fun compactContext(agentId: String): JsonObject {
        return postJson("/local/context/${encodeSegment(agentId)}/compact", buildJsonObject { put("force", true) })
    }

    suspend fun getModelConfig(): ModelGetResponse = getJson("/local/model")

    suspend fun getProfile(): ProfileResponse = getJson("/local/profile")

    suspend fun generateAvatar(prompt: String, agentId: String? = null): AvatarGenerateResponse {
        return postJson("/local/avatar/generate", buildJsonObject {
            put("prompt", prompt)
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
        }, timeoutSeconds = 90L)
    }

    // ---- Audio & Realtime Voice ----

    suspend fun transcribeAudio(audioBytes: ByteArray, mimeType: String = "audio/wav", language: String? = null): AudioTranscriptionResponse {
        val b64 = Base64.encodeToString(audioBytes, Base64.NO_WRAP)
        return postJson(
            "/local/audio/transcriptions",
            buildJsonObject {
                put("audioBase64", b64)
                put("mimeType", mimeType)
                if (!language.isNullOrBlank()) put("language", language)
            },
            timeoutSeconds = 125L
        )
    }

    suspend fun synthesizeSpeech(text: String, voiceId: String? = null, agentId: String? = null): Pair<ByteArray, String> =
        withContext(Dispatchers.IO) {
            val base = resolveGatewayUrl()?.trimEnd('/') ?: throw HostHttpException(0, "Not paired")
            val token = Storage.getToken(context) ?: throw HostHttpException(401, "Missing token")
            val payload = buildJsonObject {
                put("text", text)
                if (!voiceId.isNullOrBlank()) put("voiceId", voiceId)
                if (!agentId.isNullOrBlank()) put("agentId", agentId)
            }.toString()
            val req = Request.Builder()
                .url("$base/local/audio/speech")
                .header("Authorization", "Bearer $token")
                .post(payload.toRequestBody(jsonMediaType))
                .build()
            okHttpClient.newBuilder().readTimeout(60, TimeUnit.SECONDS).build().newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val errStr = resp.body?.string().orEmpty()
                    throw HostHttpException(resp.code, parseErrorMessage(resp.code, errStr))
                }
                val contentType = resp.header("Content-Type") ?: "audio/mpeg"
                val raw = resp.body?.bytes() ?: ByteArray(0)
                if (contentType.contains("application/json", ignoreCase = true)) {
                    val parsed = json.decodeFromString<AudioSpeechJsonResponse>(String(raw, StandardCharsets.UTF_8))
                    Base64.decode(parsed.audio, Base64.DEFAULT) to parsed.mimeType
                } else {
                    raw to contentType
                }
            }
        }

    suspend fun createVoiceSession(agentId: String): VoiceSessionResponse {
        return postJson("/local/voice/session", buildJsonObject {
            put("agentId", agentId)
            put("audioProcessing", "native-aec-v1")
        })
    }

    suspend fun getVoiceOptions(): VoiceOptionsResponse = getJson("/local/voice/options")

    suspend fun setVoicePreference(agentId: String, voiceId: String?, speed: Float?) {
        putJson<JsonElement>("/local/voice/preference", buildJsonObject {
            put("agentId", agentId)
            putJsonObject("voice") {
                if (!voiceId.isNullOrBlank()) put("voiceId", voiceId)
                if (speed != null) put("speed", speed)
            }
        })
    }

    // ---- Connectors ----

    suspend fun listConnectors(): List<ConnectorInfo> = withContext(Dispatchers.IO) {
        val raw = runCatching { getRaw("/local/connectors") }.getOrNull()
        if (raw != null) {
            val elem = json.parseToJsonElement(raw)
            val arr = when (elem) {
                is JsonArray -> elem
                is JsonObject -> elem["connectors"] as? JsonArray ?: elem["items"] as? JsonArray ?: JsonArray(emptyList())
                else -> JsonArray(emptyList())
            }
            return@withContext arr.mapNotNull { runCatching { json.decodeFromJsonElement<ConnectorInfo>(it) }.getOrNull() }
        }
        emptyList()
    }

    // ---- Core HTTP helpers ----

    private suspend inline fun <reified T> rpc(method: String, args: JsonObject, timeoutSeconds: Long = 30L): T {
        val raw = rpcRaw(method, args, timeoutSeconds)
        return json.decodeFromString(raw)
    }

    private suspend fun rpcUnit(method: String, args: JsonObject) {
        rpcRaw(method, args)
    }

    private suspend fun rpcRaw(method: String, args: JsonObject, timeoutSeconds: Long = 30L): String =
        requestRaw("POST", "/api/$method", args.toString(), timeoutSeconds)

    private suspend inline fun <reified T> getJson(path: String): T {
        val raw = getRaw(path)
        return json.decodeFromString(raw)
    }

    private suspend fun getRaw(path: String): String = requestRaw("GET", path, null, 30L)

    private suspend inline fun <reified T> postJson(path: String, body: JsonObject, timeoutSeconds: Long = 30L): T {
        val raw = postJsonRaw(path, body, timeoutSeconds)
        return json.decodeFromString(raw)
    }

    private suspend fun postJsonRaw(path: String, body: JsonObject, timeoutSeconds: Long = 30L): String =
        requestRaw("POST", path, body.toString(), timeoutSeconds)

    private suspend inline fun <reified T> putJson(path: String, body: JsonObject): T {
        val raw = requestRaw("PUT", path, body.toString(), 30L)
        return json.decodeFromString(raw)
    }

    private suspend fun requestRaw(method: String, path: String, jsonBody: String?, timeoutSeconds: Long): String =
        withContext(Dispatchers.IO) {
            val base = resolveGatewayUrl()?.trimEnd('/') ?: throw HostHttpException(0, "Not paired")
            val token = Storage.getToken(context) ?: throw HostHttpException(401, "Missing token")
            val reqBuilder = Request.Builder()
                .url("$base$path")
                .header("Authorization", "Bearer $token")
                .header("x-sand-slim-avatars", "1")
                .header("x-rokbot-client", "rokbot-android-native/0.1.0")
            when (method) {
                "GET" -> reqBuilder.get()
                "POST" -> reqBuilder.post((jsonBody ?: "{}").toRequestBody(jsonMediaType))
                "PUT" -> reqBuilder.put((jsonBody ?: "{}").toRequestBody(jsonMediaType))
                "DELETE" -> reqBuilder.delete(jsonBody?.toRequestBody(jsonMediaType))
                else -> reqBuilder.method(method, jsonBody?.toRequestBody(jsonMediaType))
            }
            val client = if (timeoutSeconds == 30L) {
                okHttpClient
            } else {
                okHttpClient.newBuilder().readTimeout(timeoutSeconds, TimeUnit.SECONDS).build()
            }
            client.newCall(reqBuilder.build()).execute().use { resp ->
                val bodyStr = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    if (resp.code == 401) {
                        invalidateGatewayCache()
                    }
                    throw HostHttpException(resp.code, parseErrorMessage(resp.code, bodyStr))
                }
                bodyStr
            }
        }

    fun parseErrorMessage(code: Int, rawBody: String): String {
        if (rawBody.isNotBlank()) {
            runCatching {
                val obj = json.parseToJsonElement(rawBody).jsonObject
                val errElem = obj["error"]
                when (errElem) {
                    is JsonPrimitive -> return errElem.content
                    is JsonObject -> errElem["error"]?.str?.let { return it }
                    else -> Unit
                }
                obj["message"]?.str?.let { return it }
            }
        }
        return when (code) {
            401 -> "Unauthorized (401)"
            403 -> "Permission denied (403)"
            404 -> "Not found (404)"
            413 -> "Payload too large (413)"
            429 -> "Rate limited (429)"
            else -> "Request failed ($code)"
        }
    }

    private fun sanitizeUploadFilename(raw: String): String {
        val cleaned = raw.replace(Regex("[/\\\\\\u0000-\\u001F]"), "_").trim()
        val safe = if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") "attachment.bin" else cleaned
        return safe.take(220)
    }

    private fun encodeSegment(value: String): String =
        URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")
}
