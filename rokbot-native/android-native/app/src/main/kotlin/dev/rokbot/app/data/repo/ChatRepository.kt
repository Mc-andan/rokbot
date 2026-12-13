package dev.rokbot.app.data.repo

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import dev.rokbot.app.data.local.*
import dev.rokbot.app.data.model.*
import dev.rokbot.app.data.remote.*
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.nativeapp.AppContextHolder
import dev.rokbot.nativeapp.AppUpdater
import dev.rokbot.nativeapp.ConnectionHistory
import dev.rokbot.nativeapp.HostApiClient
import dev.rokbot.nativeapp.HostProfile
import dev.rokbot.nativeapp.Localize
import dev.rokbot.nativeapp.NotificationService
import dev.rokbot.nativeapp.PushManager
import dev.rokbot.nativeapp.RokBotAvatarManager
import dev.rokbot.nativeapp.Storage
import dev.rokbot.nativeapp.TailcatManager
import dev.rokbot.nativeapp.UiChrome
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.min

data class HomeUiState(
    val isPaired: Boolean = false,
    val isLoading: Boolean = false,
    val isOffline: Boolean = false,
    val isStaleSnapshot: Boolean = false,
    val needsModel: Boolean = false,
    val agents: List<AgentSummary> = emptyList(),
    val hostSettings: HostSettings = HostSettings(),
    val profile: ProfileResponse = ProfileResponse(),
    val draftsByAgent: Map<String, DraftEntity> = emptyMap(),
    val outboxCountByAgent: Map<String, Int> = emptyMap(),
    val sectionCollapsed: Map<String, Boolean> = emptyMap(),
    val notifications: List<NotificationItem> = emptyList(),
    val unreadNotificationCount: Int = 0,
    val diskPressure: BoxDiskPressure? = null,
    val connectionState: StreamConnectionState = StreamConnectionState.DISCONNECTED,
    val routeLabel: String? = null,
    val appearance: String = "auto",
    val language: String = "auto",
    val selectedSoundResName: String = "ping_1_open_blip",
    val hapticsEnabled: Boolean = true,
    val avatarStyle: String = BotAvatarStyle.defaultStyle.id,
    val listArrangement: String = "official"
)

data class ChatSessionState(
    val agentId: String = "",
    val entries: List<TranscriptEntry> = emptyList(),
    val normalizedItems: List<NormalizedChatItem> = emptyList(),
    val nextBeforeSeq: Long? = null,
    val isLoadingInitial: Boolean = false,
    val isLoadingOlder: Boolean = false,
    val initialLastViewedAt: Long = 0L,
    val suggestions: SuggestionsResponse? = null,
    val isSuggestionsLoading: Boolean = false,
    val suggestionsDismissed: Boolean = false,
    val inlineCompletion: String = "",
    val isTranscribing: Boolean = false
)

class ChatRepository(
    private val context: Context,
    val api: HostApiService,
    val eventStream: HostEventStream,
    private val db: LocalCacheDb
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val json = HostEventDecoder.json

    private val _homeState = MutableStateFlow(loadInitialPreferences())
    val homeState: StateFlow<HomeUiState> = _homeState.asStateFlow()

    private val _chatState = MutableStateFlow(ChatSessionState())
    val chatState: StateFlow<ChatSessionState> = _chatState.asStateFlow()

    private val _authExpiredEvents = MutableSharedFlow<Unit>(extraBufferCapacity = 4)
    val authExpiredEvents: SharedFlow<Unit> = _authExpiredEvents.asSharedFlow()

    private val _deletedAgentEvents = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val deletedAgentEvents: SharedFlow<String> = _deletedAgentEvents.asSharedFlow()

    // In-memory stream coalescing buffer (16-32ms)
    private val pendingEntriesLock = Any()
    private val pendingTranscriptMap = LinkedHashMap<String, TranscriptEntry>()
    private var coalesceFlushJob: Job? = null
    private var snapshotSaveJob: Job? = null
    private var retryJob: Job? = null
    private val agentTranscriptCache = ConcurrentHashMap<String, List<TranscriptEntry>>()

    @Volatile
    private var activeAgentId: String? = null
    @Volatile
    private var currentHostId: String = "default"

    init {
        observeEventStream()
        observeConnectionState()
        observeNotifications()
    }

    private fun loadInitialPreferences(): HomeUiState {
        val appearance = Storage.getThemePreference(context) ?: "auto"
        val language = Localize.getPreferredLanguage(context) ?: "auto"
        val sound = Storage.getStringPref(context, "notification_sound_key", "ping_1_open_blip")
        val haptics = Storage.getStringPref(context, "haptics_enabled", "1") != "0"
        val avatarStyle = RokBotAvatarManager.getStyle(context) ?: BotAvatarStyle.defaultStyle.id
        val listArrangement = normalizeListArrangement(Storage.getStringPref(context, "listArrangement", "official"))
        return HomeUiState(
            isPaired = Storage.isPaired(context),
            appearance = appearance,
            language = language,
            selectedSoundResName = sound,
            hapticsEnabled = haptics,
            avatarStyle = avatarStyle,
            listArrangement = listArrangement
        )
    }

    fun refreshPreferencesFromStorage() {
        val appearance = Storage.getThemePreference(context) ?: "auto"
        val language = Localize.getPreferredLanguage(context) ?: "auto"
        val avatarStyle = RokBotAvatarManager.getStyle(context) ?: BotAvatarStyle.defaultStyle.id
        val listArrangement = normalizeListArrangement(Storage.getStringPref(context, "listArrangement", "official"))
        _homeState.update {
            it.copy(
                appearance = appearance,
                language = language,
                avatarStyle = avatarStyle,
                listArrangement = listArrangement
            )
        }
    }

    private fun normalizeListArrangement(raw: String?): String =
        if (raw?.trim().equals("lastMessage", ignoreCase = true)) "lastMessage" else "official"

    fun setListArrangement(mode: String) {
        val normalized = normalizeListArrangement(mode)
        Storage.setStringPref(context, "listArrangement", normalized)
        _homeState.update { it.copy(listArrangement = normalized) }
    }

    fun toggleListArrangement(): String {
        val current = _homeState.value.listArrangement
        val next = if (current == "official") "lastMessage" else "official"
        setListArrangement(next)
        return next
    }

    fun refreshHostId(): String {
        val id = HostKeyHelper.hostId(Storage.getGatewayUrl(context), Storage.getDeviceId(context))
        currentHostId = id
        return id
    }

    fun onPairingStateChanged() {
        val paired = Storage.isPaired(context)
        api.invalidateGatewayCache()
        _homeState.update { it.copy(isPaired = paired) }
        if (paired) {
            refreshHostId()
            eventStream.resetSession()
            scope.launch {
                loadSnapshotThenRefresh()
                scheduleOutboxRetrySweep()
            }
        } else {
            eventStream.resetSession()
            _homeState.update {
                it.copy(
                    agents = emptyList(),
                    isOffline = false,
                    needsModel = false,
                    notifications = emptyList(),
                    unreadNotificationCount = 0
                )
            }
        }
    }

    fun setAppearance(mode: String) {
        val normalized = when (mode.lowercase()) {
            "light", "dark", "auto" -> mode.lowercase()
            else -> "auto"
        }
        Storage.setThemePreference(context, normalized)
        UiChrome.setObservedAppearance(context, normalized)
        _homeState.update { it.copy(appearance = normalized) }
    }

    fun setLanguage(lang: String) {
        val normalized = when (lang.lowercase()) {
            "zh", "en", "auto" -> lang.lowercase()
            else -> "auto"
        }
        Localize.setPreferredLanguage(context, normalized)
        Localize.clearObservedLanguage()
        _homeState.update { it.copy(language = normalized) }
    }

    fun setAvatarStyle(styleId: String) {
        val resolved = BotAvatarStyle.fromId(styleId)
        RokBotAvatarManager.setStyle(context, resolved.id)
        _homeState.update { it.copy(avatarStyle = resolved.id) }
    }

    suspend fun updateAgentAppearance(
        agentId: String,
        avatarStyle: String? = null,
        avatarShape: String? = null,
        avatarColor: String? = null
    ) {
        _homeState.update { st ->
            st.copy(
                agents = st.agents.map { a ->
                    if (a.id == agentId) {
                        a.copy(
                            avatarStyle = avatarStyle ?: a.avatarStyle,
                            avatarShape = avatarShape ?: a.avatarShape,
                            avatarColor = avatarColor ?: a.avatarColor
                        )
                    } else a
                }
            )
        }
        api.patchAgentAppearance(
            id = agentId,
            avatarStyle = avatarStyle,
            avatarShape = avatarShape,
            avatarColor = avatarColor
        )
        scheduleHomeSnapshotSave()
    }

    suspend fun pairWithHost(
        rawHost: String,
        username: String = "",
        password: String = "",
        useTailcat: Boolean = false,
        addConnection: Boolean = false
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanHost = rawHost.trim()
            val tc = useTailcat || TailcatManager.looksLikeTailcatInput(cleanHost)
            if (Storage.isPaired(context)) {
                ConnectionHistory.recordCurrent(context)
            }
            val pairCid = ConnectionHistory.chooseClientDeviceIdForPairing(
                context,
                cleanHost,
                tc,
                username.trim(),
                addConnection
            )
            val res = HostApiClient.login(
                context,
                cleanHost,
                username.trim(),
                password,
                tc,
                pairCid
            )
            if (res.tailcat) {
                Storage.saveTailcatCredentials(
                    context,
                    res.token,
                    res.canonicalAddress,
                    res.deviceId,
                    res.networkIdentity,
                    res.reportedGatewayUrl
                )
            } else {
                Storage.saveCredentials(
                    context,
                    res.token,
                    res.gatewayUrl,
                    res.deviceId,
                    res.reportedGatewayUrl
                )
            }
            Storage.setAccountMeta(
                context,
                res.userId,
                res.username,
                res.userDisplayName,
                res.userRole,
                res.clientDeviceId
            )
            ConnectionHistory.recordCurrent(context)
            NotificationService.sync(context, true)
            PushManager.getInstance(context).syncDeviceAsync(AppContextHolder.isForeground(), true)
            HostProfile.clear()
            HostProfile.refresh(context, true)
            AppUpdater.onPairingChanged(context)
            val needsModel = runCatching { api.getLocalStatus().needsModel }.getOrDefault(false)
            withContext(Dispatchers.Main) {
                AppContextHolder.onPairingChanged()
                onPairingStateChanged()
            }
            needsModel
        }
    }

    suspend fun unpairCurrentHost() = withContext(Dispatchers.IO) {
        ConnectionHistory.forgetCurrent(context)
        TailcatManager.get().clear()
        Storage.clearCredentials(context)
        PushManager.getInstance(context).onForegroundChanged(false)
        NotificationService.sync(context)
        withContext(Dispatchers.Main) {
            AppContextHolder.onPairingChanged()
            onPairingStateChanged()
        }
    }

    fun setSelectedSound(resName: String) {
        Storage.setStringPref(context, "notification_sound_key", resName)
        _homeState.update { it.copy(selectedSoundResName = resName) }
    }

    fun setHapticsEnabled(enabled: Boolean) {
        Storage.setStringPref(context, "haptics_enabled", if (enabled) "1" else "0")
        _homeState.update { it.copy(hapticsEnabled = enabled) }
    }

    suspend fun loadSnapshotThenRefresh() {
        val paired = Storage.isPaired(context)
        _homeState.update { it.copy(isPaired = paired) }
        if (!paired) return

        val hostId = refreshHostId()
        observeHostLocalTables(hostId)

        // Synchronous-feel cold start from Room snapshot
        val snap = db.homeSnapshotDao().getSnapshot(hostId)
        if (snap != null) {
            val agents = runCatching { json.decodeFromString<List<AgentSummary>>(snap.agentsJson) }.getOrDefault(emptyList())
            val settings = runCatching { json.decodeFromString<HostSettings>(snap.hostSettingsJson) }.getOrDefault(HostSettings())
            val isStale = (System.currentTimeMillis() - snap.savedAt) > 7L * 24L * 3600L * 1000L
            _homeState.update {
                it.copy(
                    agents = agents,
                    hostSettings = settings,
                    profile = ProfileResponse(
                        displayName = snap.profileName.orEmpty(),
                        avatarDataUrl = snap.profileAvatarUrl
                    ),
                    isStaleSnapshot = isStale,
                    isOffline = isStale
                )
            }
        }

        refreshHomeFromHost()
    }

    private var localObserversJob: Job? = null
    private var observedHostId: String? = null

    private fun observeHostLocalTables(hostId: String) {
        if (observedHostId == hostId && localObserversJob?.isActive == true) return
        observedHostId = hostId
        localObserversJob?.cancel()
        localObserversJob = scope.launch {
            launch {
                db.draftDao().observeDrafts(hostId).collect { list ->
                    _homeState.update { it.copy(draftsByAgent = list.associateBy { d -> d.agentId }) }
                }
            }
            launch {
                db.outboxDao().observeOutbox(hostId).collect { list ->
                    val counts = list.groupingBy { it.agentId }.eachCount()
                    _homeState.update { it.copy(outboxCountByAgent = counts) }
                }
            }
            launch {
                db.sectionCollapseDao().observeSections(hostId).collect { list ->
                    _homeState.update { it.copy(sectionCollapsed = list.associate { s -> s.sectionKey to s.collapsed }) }
                }
            }
        }
    }

    suspend fun refreshHomeFromHost() {
        if (!Storage.isPaired(context)) return
        _homeState.update { it.copy(isLoading = true) }
        try {
            coroutineScope {
                val agentsDeferred = async { api.listAgents() }
                val settingsDeferred = async { runCatching { api.getHostSettings() }.getOrNull() }
                val statusDeferred = async { runCatching { api.getConnectStatus() }.getOrNull() }
                val profileDeferred = async { runCatching { api.getProfile() }.getOrNull() }
                val notifsDeferred = async { runCatching { api.getNotifications() }.getOrNull() }
                val healthDeferred = async { runCatching { api.getHealthWithRoute() }.getOrNull() }

                val agents = agentsDeferred.await()
                val settings = settingsDeferred.await() ?: _homeState.value.hostSettings
                val status = statusDeferred.await()
                val profile = profileDeferred.await() ?: _homeState.value.profile
                val notifs = notifsDeferred.await() ?: _homeState.value.notifications
                val route = healthDeferred.await()?.second

                _homeState.update {
                    it.copy(
                        isLoading = false,
                        isOffline = false,
                        isStaleSnapshot = false,
                        needsModel = status?.needsModel ?: it.needsModel,
                        agents = agents,
                        hostSettings = settings,
                        profile = profile,
                        notifications = notifs,
                        routeLabel = route ?: it.routeLabel
                    )
                }
                scheduleHomeSnapshotSave()
            }
        } catch (e: HostHttpException) {
            if (e.isUnauthorized) {
                _authExpiredEvents.tryEmit(Unit)
            }
            _homeState.update { it.copy(isLoading = false, isOffline = true) }
        } catch (_: Throwable) {
            _homeState.update { it.copy(isLoading = false, isOffline = true) }
        }
    }

    private fun scheduleHomeSnapshotSave() {
        snapshotSaveJob?.cancel()
        snapshotSaveJob = scope.launch {
            delay(1000)
            val st = _homeState.value
            val hostId = currentHostId
            val entity = HomeSnapshotEntity(
                hostId = hostId,
                agentsJson = json.encodeToString(st.agents),
                hostSettingsJson = json.encodeToString(st.hostSettings),
                profileName = st.profile.displayName,
                profileAvatarUrl = st.profile.avatarDataUrl,
                savedAt = System.currentTimeMillis()
            )
            db.homeSnapshotDao().upsertSnapshot(entity)
        }
    }

    // ---- Section Collapse ----

    fun isSectionCollapsed(key: HomeGroupKey, count: Int): Boolean {
        val stored = _homeState.value.sectionCollapsed[key.name.lowercase()]
        if (stored != null) return stored
        return key == HomeGroupKey.READ && count > 20
    }

    fun toggleSectionCollapsed(key: HomeGroupKey, currentCollapsed: Boolean) {
        toggleCustomSectionCollapsed(key.name.lowercase(), currentCollapsed)
    }

    fun isCustomSectionCollapsed(sectionKey: String, defaultCollapsed: Boolean = false): Boolean {
        return _homeState.value.sectionCollapsed[sectionKey] ?: defaultCollapsed
    }

    fun toggleCustomSectionCollapsed(sectionKey: String, currentCollapsed: Boolean) {
        val next = !currentCollapsed
        scope.launch {
            db.sectionCollapseDao().upsertSection(
                SectionCollapseEntity(
                    collapseKey = HostKeyHelper.scopedKey(currentHostId, sectionKey),
                    hostId = currentHostId,
                    sectionKey = sectionKey,
                    collapsed = next
                )
            )
        }
    }

    // ---- Sidebar Custom BOT Sections ----

    suspend fun saveSidebarSections(sections: List<SidebarSection>): HostSettings {
        val before = _homeState.value.hostSettings
        _homeState.update { it.copy(hostSettings = it.hostSettings.copy(sidebarSections = sections)) }
        val patch = buildJsonObject {
            putJsonArray("sidebarSections") {
                sections.forEach { sec ->
                    addJsonObject {
                        put("id", sec.id)
                        put("name", sec.name)
                        putJsonArray("agentIds") { sec.agentIds.forEach { add(it) } }
                        put("collapsed", sec.collapsed)
                    }
                }
            }
        }
        return try {
            val updated = api.setHostSettings(patch)
            val reconciled = when {
                sections.isEmpty() -> updated.copy(sidebarSections = emptyList())
                updated.sidebarSections.isEmpty() -> updated.copy(sidebarSections = sections)
                else -> updated
            }
            _homeState.update { it.copy(hostSettings = reconciled) }
            scheduleHomeSnapshotSave()
            reconciled
        } catch (e: Throwable) {
            _homeState.update { it.copy(hostSettings = before) }
            throw e
        }
    }

    suspend fun createSidebarSection(name: String, agentIds: List<String>): SidebarSection {
        val trimmed = name.trim()
        val id = "sec-${UUID.randomUUID().toString().take(8)}"
        val newSec = SidebarSection(id = id, name = trimmed, agentIds = agentIds.distinct(), collapsed = false)
        val current = _homeState.value.hostSettings.sidebarSections
        // Remove newly-assigned agents from previous sections so each Bot belongs to one custom group
        val cleaned = current.map { sec ->
            sec.copy(agentIds = sec.agentIds.filterNot { it in agentIds })
        }
        saveSidebarSections(cleaned + newSec)
        return newSec
    }

    suspend fun renameSidebarSection(sectionId: String, newName: String) {
        val trimmed = newName.trim()
        if (trimmed.isEmpty()) return
        val updated = _homeState.value.hostSettings.sidebarSections.map { sec ->
            if (sec.id == sectionId) sec.copy(name = trimmed) else sec
        }
        saveSidebarSections(updated)
    }

    suspend fun updateSidebarSectionAgents(sectionId: String, agentIds: List<String>) {
        val distinct = agentIds.distinct()
        val updated = _homeState.value.hostSettings.sidebarSections.map { sec ->
            if (sec.id == sectionId) {
                sec.copy(agentIds = distinct)
            } else {
                sec.copy(agentIds = sec.agentIds.filterNot { it in distinct })
            }
        }
        saveSidebarSections(updated)
    }

    suspend fun deleteSidebarSection(sectionId: String) {
        val updated = _homeState.value.hostSettings.sidebarSections.filterNot { it.id == sectionId }
        saveSidebarSections(updated)
    }

    suspend fun moveAgentToSection(agentId: String, targetSectionId: String?) {
        val updated = _homeState.value.hostSettings.sidebarSections.map { sec ->
            val without = sec.agentIds.filterNot { it == agentId }
            if (sec.id == targetSectionId) {
                sec.copy(agentIds = without + agentId)
            } else {
                sec.copy(agentIds = without)
            }
        }
        saveSidebarSections(updated)
    }

    fun updateAgentAvatarLocal(agentId: String, updated: AgentSummary?) {
        _homeState.update { st ->
            st.copy(
                agents = st.agents.map { a ->
                    if (a.id != agentId) a
                    else if (updated != null) {
                        a.copy(
                            avatarUrl = updated.avatarUrl,
                            avatarDataUrl = updated.avatarDataUrl,
                            avatarVersion = updated.avatarVersion ?: System.currentTimeMillis()
                        )
                    } else {
                        a.copy(avatarUrl = null, avatarDataUrl = null, avatarVersion = null)
                    }
                }
            )
        }
        scheduleHomeSnapshotSave()
    }

    // ---- Home Agent Actions ----

    suspend fun togglePinAgent(agentId: String) {
        val current = _homeState.value.hostSettings.pinnedAgentIds
        val updated = if (agentId in current) current - agentId else current + agentId
        val patch = buildJsonObject {
            putJsonArray("pinnedAgentIds") { updated.forEach { add(it) } }
        }
        val newSettings = api.setHostSettings(patch)
        _homeState.update { it.copy(hostSettings = newSettings) }
        scheduleHomeSnapshotSave()
    }

    suspend fun setAgentUnread(agentId: String, unread: Boolean) {
        if (unread) {
            api.setAgentUnread(agentId, true)
        } else {
            api.markAgentRead(agentId)
        }
        _homeState.update { st ->
            st.copy(
                agents = st.agents.map {
                    if (it.id == agentId) {
                        it.copy(hasUnread = unread, unreadCount = if (unread) maxOf(1, it.unreadCount) else 0)
                    } else it
                }
            )
        }
    }

    suspend fun setAgentNotify(agentId: String, enabled: Boolean) {
        api.setAgentNotifyOnUpdates(agentId, enabled)
        _homeState.update { st ->
            st.copy(agents = st.agents.map { if (it.id == agentId) it.copy(notifyOnUpdatesEnabled = enabled) else it })
        }
    }

    suspend fun hideAgent(agentId: String) {
        api.setAgentHiddenFromSidebar(agentId, true)
        _homeState.update { st ->
            st.copy(agents = st.agents.map { if (it.id == agentId) it.copy(isHiddenFromSidebar = true) else it })
        }
    }

    suspend fun deleteAgent(agentId: String) {
        api.deleteAgents(listOf(agentId))
        purgeAgentLocalState(agentId)
    }

    suspend fun createBot(
        name: String,
        title: String?,
        description: String?,
        avatarShape: String? = null,
        avatarColor: String? = null,
        avatarStyle: String? = null
    ): AgentSummary {
        val res = api.createAgent(name, title, description, avatarShape, avatarColor, avatarStyle)
        val created = res.agent.let { a ->
            a.copy(
                avatarShape = if (a.avatarShape.isBlank() || a.avatarShape == "circle") avatarShape ?: a.avatarShape else a.avatarShape,
                avatarColor = a.avatarColor.ifBlank { avatarColor.orEmpty() },
                avatarStyle = a.avatarStyle ?: avatarStyle
            )
        }
        _homeState.update { st ->
            val without = st.agents.filterNot { it.id == created.id }
            st.copy(agents = listOf(created) + without)
        }
        scheduleHomeSnapshotSave()
        return created
    }

    suspend fun createGroup(name: String?, memberAgentIds: List<String>): AgentSummary {
        val res = api.createGroup(name, memberAgentIds)
        val created = if (res.agent.memberIds.isEmpty()) res.agent.copy(memberIds = memberAgentIds, isGroup = true) else res.agent
        _homeState.update { st ->
            val without = st.agents.filterNot { it.id == created.id }
            st.copy(agents = listOf(created) + without)
        }
        scheduleHomeSnapshotSave()
        return created
    }

    // ---- Global notifications & Notification Center ----

    suspend fun setGlobalNotificationsEnabled(enabled: Boolean): HostSettings {
        val before = _homeState.value.hostSettings
        _homeState.update { it.copy(hostSettings = it.hostSettings.copy(notifications = NotificationsSettings(isEnabled = enabled))) }
        return try {
            val updated = api.setHostSettings(buildJsonObject {
                putJsonObject("notifications") { put("isEnabled", enabled) }
            })
            // Some Hosts echo a stale value for members; trust the explicit user intent locally.
            val reconciled = if (updated.notifications.isEnabled != enabled) {
                updated.copy(notifications = NotificationsSettings(isEnabled = enabled))
            } else updated
            _homeState.update { it.copy(hostSettings = reconciled) }
            scheduleHomeSnapshotSave()
            runCatching { NotificationService.sync(context, true) }
            reconciled
        } catch (e: Throwable) {
            _homeState.update { it.copy(hostSettings = before) }
            throw e
        }
    }

    suspend fun refreshNotifications() {
        val list = api.getNotifications()
        _homeState.update { it.copy(notifications = list) }
    }

    suspend fun markNotificationsReadAll() {
        _homeState.update { it.copy(unreadNotificationCount = 0) }
        runCatching { api.markNotificationsReadAll() }
    }

    suspend fun clearNotifications(): Int {
        val before = _homeState.value
        _homeState.update { it.copy(notifications = emptyList(), unreadNotificationCount = 0) }
        return try {
            api.deleteNotifications()
        } catch (e: Throwable) {
            _homeState.update { it.copy(notifications = before.notifications, unreadNotificationCount = before.unreadNotificationCount) }
            throw e
        }
    }

    suspend fun sendTestNotification(agentId: String? = null) {
        api.sendTestPush(agentId)
    }

    // ---- Reactions & feedback (optimistic + RPC + SSE reconciliation) ----

    fun currentUserId(): String =
        Storage.getAccountUserId(context)?.takeIf { it.isNotBlank() } ?: "me"

    /**
     * Optimistically toggles the current user's [emoji] reaction on [entryId], syncs through
     * `reactToMessage`, and rolls back on failure. A later SSE `transcript` `updated` frame carrying
     * the persisted entry reconciles the final state.
     */
    suspend fun toggleReaction(agentId: String, entryId: String, emoji: String): Result<Map<String, List<String>>> {
        val uid = currentUserId()
        val previous: Map<String, List<String>>?
        synchronized(pendingEntriesLock) {
            val existing = pendingTranscriptMap[entryId]
            previous = existing?.reactions
            if (existing != null) {
                pendingTranscriptMap[entryId] = existing.copy(
                    reactions = TranscriptNormalizer.toggleReaction(existing.reactions, emoji, uid)
                )
            }
        }
        if (activeAgentId == agentId) flushTranscriptState(agentId)
        return try {
            val res = api.reactToMessage(agentId, entryId, emoji, "toggle")
            synchronized(pendingEntriesLock) {
                val existing = pendingTranscriptMap[entryId]
                if (existing != null) pendingTranscriptMap[entryId] = existing.copy(reactions = res.reactions)
            }
            if (activeAgentId == agentId) flushTranscriptState(agentId)
            Result.success(res.reactions)
        } catch (e: Throwable) {
            synchronized(pendingEntriesLock) {
                val existing = pendingTranscriptMap[entryId]
                if (existing != null) pendingTranscriptMap[entryId] = existing.copy(reactions = previous)
            }
            if (activeAgentId == agentId) flushTranscriptState(agentId)
            Result.failure(e)
        }
    }

    suspend fun voteFeedback(agentId: String, entryId: String, vote: String?): Result<Unit> {
        val previous: String?
        synchronized(pendingEntriesLock) {
            val existing = pendingTranscriptMap[entryId]
            previous = existing?.feedback
            if (existing != null) {
                val next = if (existing.feedback == vote) null else vote
                pendingTranscriptMap[entryId] = existing.copy(feedback = next)
            }
        }
        if (activeAgentId == agentId) flushTranscriptState(agentId)
        return runCatching { api.voteFeedback(agentId, entryId, vote) }.onFailure {
            synchronized(pendingEntriesLock) {
                val existing = pendingTranscriptMap[entryId]
                if (existing != null) pendingTranscriptMap[entryId] = existing.copy(feedback = previous)
            }
            if (activeAgentId == agentId) flushTranscriptState(agentId)
        }
    }

    suspend fun updateHostSettingsPatch(patch: JsonObject): HostSettings {
        val updated = api.setHostSettings(patch)
        _homeState.update { it.copy(hostSettings = updated) }
        scheduleHomeSnapshotSave()
        return updated
    }

    fun markAllNotificationsRead() {
        _homeState.update { it.copy(unreadNotificationCount = 0) }
    }

    // ---- Chat Session & Paging ----

    suspend fun openChat(agentId: String) {
        activeAgentId = agentId
        val agent = _homeState.value.agents.find { it.id == agentId }
        val lastViewedAt = agent?.lastViewedAt ?: 0L

        val cacheKey = HostKeyHelper.scopedKey(currentHostId, agentId)
        val cached = agentTranscriptCache[agentId]
            ?: db.transcriptCacheDao().getTranscript(cacheKey)?.let { entity ->
                runCatching { json.decodeFromString<List<TranscriptEntry>>(entity.entriesJson) }.getOrNull()
            }
            ?: emptyList()

        val withOutbox = mergeOutboxEntries(agentId, cached)
        synchronized(pendingEntriesLock) {
            pendingTranscriptMap.clear()
            withOutbox.forEach { pendingTranscriptMap[it.id] = it }
        }

        _chatState.value = ChatSessionState(
            agentId = agentId,
            entries = withOutbox,
            normalizedItems = TranscriptNormalizer.normalizeTranscript(withOutbox),
            isLoadingInitial = withOutbox.isEmpty(),
            initialLastViewedAt = lastViewedAt,
            suggestionsDismissed = isSuggestionsDismissed(agentId)
        )

        // Prefetch suggestions in parallel
        scope.launch {
            runCatching { api.fetchSuggestions(agentId, prefetch = true) }
        }

        try {
            val window = api.openAgentWindowed(agentId, limit = 80)
            if (activeAgentId != agentId) return
            val merged = mergeOutboxEntries(agentId, window.entries)
            synchronized(pendingEntriesLock) {
                pendingTranscriptMap.clear()
                merged.forEach { pendingTranscriptMap[it.id] = it }
            }
            agentTranscriptCache[agentId] = window.entries.takeLast(80)
            _chatState.update {
                it.copy(
                    entries = merged,
                    normalizedItems = TranscriptNormalizer.normalizeTranscript(merged),
                    nextBeforeSeq = window.nextBeforeSeq,
                    isLoadingInitial = false
                )
            }
            persistTranscriptTail(agentId, window.entries.takeLast(80))
            runCatching { api.markAgentViewed(agentId) }
            runCatching { api.markAgentRead(agentId) }
            _homeState.update { st ->
                st.copy(
                    agents = st.agents.map {
                        if (it.id == agentId) {
                            it.copy(hasUnread = false, unreadCount = 0, lastViewedAt = System.currentTimeMillis())
                        } else it
                    }
                )
            }
            loadSuggestions(agentId)
        } catch (_: Throwable) {
            _chatState.update { it.copy(isLoadingInitial = false) }
        }
    }

    fun closeChat() {
        activeAgentId = null
        coalesceFlushJob?.cancel()
        api.cancelInlineCompletion()
    }

    suspend fun loadOlderMessages() {
        val current = _chatState.value
        val beforeSeq = current.nextBeforeSeq ?: return
        if (current.isLoadingOlder || current.agentId.isBlank()) return

        _chatState.update { it.copy(isLoadingOlder = true) }
        try {
            val res = runCatching { api.getAgentTranscriptWindow(current.agentId, beforeSeq = beforeSeq, limit = 80) }
                .getOrElse { api.getAgentTranscriptTail(current.agentId, beforeSeq = beforeSeq, limit = 80) }
            if (activeAgentId != current.agentId) return
            synchronized(pendingEntriesLock) {
                val combined = (res.entries + pendingTranscriptMap.values)
                    .distinctBy { it.id }
                    .sortedBy { it.seq }
                pendingTranscriptMap.clear()
                combined.forEach { pendingTranscriptMap[it.id] = it }
                val list = pendingTranscriptMap.values.toList()
                _chatState.update {
                    it.copy(
                        entries = list,
                        normalizedItems = TranscriptNormalizer.normalizeTranscript(list),
                        nextBeforeSeq = res.nextBeforeSeq,
                        isLoadingOlder = false
                    )
                }
            }
        } catch (_: Throwable) {
            _chatState.update { it.copy(isLoadingOlder = false) }
        }
    }

    private suspend fun mergeOutboxEntries(agentId: String, hostEntries: List<TranscriptEntry>): List<TranscriptEntry> {
        val outbox = db.outboxDao().getOutboxForAgent(currentHostId, agentId)
        if (outbox.isEmpty()) return hostEntries
        val hostNonces = hostEntries.mapNotNull { it.clientNonce }.toSet()
        val extra = mutableListOf<TranscriptEntry>()
        for (item in outbox) {
            if (item.clientNonce in hostNonces) {
                db.outboxDao().deleteItem(item.id)
                continue
            }
            extra.add(
                TranscriptEntry(
                    kind = "message",
                    id = "local-${item.id}",
                    seq = Long.MAX_VALUE - 1000L + extra.size,
                    timestampMs = item.createdAt,
                    clientNonce = item.clientNonce,
                    role = "user",
                    content = item.prompt,
                    localStatus = if (item.attempts == 0 && !item.permanentFailure) "sending" else "failed",
                    localError = item.lastError
                )
            )
        }
        return hostEntries + extra
    }

    // ---- Drafts ----

    suspend fun loadDraft(agentId: String): DraftEntity? {
        return db.draftDao().getDraft(HostKeyHelper.scopedKey(currentHostId, agentId))
    }

    suspend fun saveDraft(
        agentId: String,
        text: String,
        quoteEntryId: String?,
        quoteExcerpt: String?,
        attachments: List<DraftAttachment>
    ) {
        val key = HostKeyHelper.scopedKey(currentHostId, agentId)
        if (text.isBlank() && quoteEntryId == null && attachments.isEmpty()) {
            db.draftDao().deleteDraft(key)
            return
        }
        db.draftDao().upsertDraft(
            DraftEntity(
                draftKey = key,
                hostId = currentHostId,
                agentId = agentId,
                text = text,
                quoteEntryId = quoteEntryId,
                quoteExcerpt = quoteExcerpt,
                attachmentsJson = json.encodeToString(attachments),
                updatedAt = System.currentTimeMillis()
            )
        )
    }

    suspend fun clearDraft(agentId: String) {
        db.draftDao().deleteDraft(HostKeyHelper.scopedKey(currentHostId, agentId))
    }

    // ---- Sending & Outbox Retry ----

    suspend fun sendMessage(
        agentId: String,
        promptText: String,
        attachments: List<DraftAttachment>
    ) {
        val nonce = UUID.randomUUID().toString()
        val outboxId = UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        val committedPaths = attachments.mapNotNull { it.committedPath }
        val names = attachments.map { it.name }

        val optimistic = TranscriptEntry(
            kind = "message",
            id = "local-$outboxId",
            seq = (pendingTranscriptMap.values.maxOfOrNull { it.seq } ?: 0L) + 1L,
            timestampMs = now,
            clientNonce = nonce,
            role = "user",
            content = promptText,
            localStatus = "sending"
        )
        upsertLocalEntry(optimistic)

        val item = OutboxItemEntity(
            id = outboxId,
            hostId = currentHostId,
            agentId = agentId,
            clientNonce = nonce,
            prompt = promptText,
            attachmentPathsJson = json.encodeToString(committedPaths),
            attachmentNamesJson = json.encodeToString(names),
            pendingUploadsJson = json.encodeToString(
                attachments.filter { it.committedPath == null }.map {
                    PendingUploadItem(it.uploadId, it.localUri, it.name, it.size, null)
                }
            ),
            attempts = 0,
            nextAttemptAt = now,
            lastError = null,
            permanentFailure = false,
            createdAt = now
        )
        db.outboxDao().upsertItem(item)

        try {
            val pending = json.decodeFromString<List<PendingUploadItem>>(item.pendingUploadsJson)
            if (pending.isNotEmpty()) {
                throw HostHttpException(400, "Attachments still uploading")
            }
            api.sendPrompt(
                agentId = agentId,
                clientNonce = nonce,
                prompt = promptText,
                attachmentPaths = committedPaths,
                attachmentNames = names
            )
            db.outboxDao().deleteItem(outboxId)
            clearDraft(agentId)
        } catch (e: Throwable) {
            val isPerm = (e as? HostHttpException)?.isPermanentClientError == true
            val failedItem = item.copy(
                attempts = 1,
                nextAttemptAt = now + 2000L,
                lastError = e.message ?: "Send failed",
                permanentFailure = isPerm
            )
            db.outboxDao().upsertItem(failedItem)
            upsertLocalEntry(
                optimistic.copy(
                    localStatus = "failed",
                    localError = failedItem.lastError
                )
            )
            if (!isPerm) {
                scheduleOutboxRetrySweep(2000L)
            }
        }
    }

    suspend fun retryFailedMessage(entryId: String) {
        val outboxId = entryId.removePrefix("local-")
        val items = db.outboxDao().getOutbox(currentHostId)
        val item = items.find { it.id == outboxId } ?: return
        db.outboxDao().upsertItem(item.copy(permanentFailure = false, nextAttemptAt = System.currentTimeMillis()))
        upsertLocalEntry(
            TranscriptEntry(
                kind = "message",
                id = entryId,
                seq = (pendingTranscriptMap[entryId]?.seq ?: 0L),
                timestampMs = item.createdAt,
                clientNonce = item.clientNonce,
                role = "user",
                content = item.prompt,
                localStatus = "sending",
                localError = null
            )
        )
        processOutboxItem(item)
    }

    suspend fun discardFailedMessage(entryId: String) {
        val outboxId = entryId.removePrefix("local-")
        db.outboxDao().deleteItem(outboxId)
        removeEntriesLocally(listOf(entryId))
    }

    private fun scheduleOutboxRetrySweep(delayMs: Long = 500L) {
        retryJob?.cancel()
        retryJob = scope.launch {
            delay(delayMs)
            val all = db.outboxDao().getOutbox(currentHostId)
            val byAgent = all.groupBy { it.agentId }
            for ((_, queue) in byAgent) {
                // FIFO per agent: process head item only
                val head = queue.firstOrNull() ?: continue
                if (head.permanentFailure || head.attempts >= 5) continue
                val wait = head.nextAttemptAt - System.currentTimeMillis()
                if (wait > 0L) continue
                processOutboxItem(head)
            }
        }
    }

    private suspend fun processOutboxItem(item: OutboxItemEntity) {
        try {
            val accepted = api.promptAcceptanceStatus(item.agentId, item.clientNonce)
            if (accepted != null && accepted.accepted) {
                db.outboxDao().deleteItem(item.id)
                clearDraft(item.agentId)
                return
            }
            val paths = json.decodeFromString<List<String>>(item.attachmentPathsJson)
            val names = json.decodeFromString<List<String>>(item.attachmentNamesJson)
            api.sendPrompt(item.agentId, item.clientNonce, item.prompt, paths, names)
            db.outboxDao().deleteItem(item.id)
            clearDraft(item.agentId)
        } catch (e: Throwable) {
            val isPerm = (e as? HostHttpException)?.isPermanentClientError == true
            val attempts = item.attempts + 1
            val backoff = min(60_000L, 2000L * (1L shl min(attempts - 1, 5)))
            val updated = item.copy(
                attempts = attempts,
                nextAttemptAt = System.currentTimeMillis() + backoff,
                lastError = e.message ?: "Send failed",
                permanentFailure = isPerm
            )
            db.outboxDao().upsertItem(updated)
            if (activeAgentId == item.agentId) {
                upsertLocalEntry(
                    TranscriptEntry(
                        kind = "message",
                        id = "local-${item.id}",
                        seq = pendingTranscriptMap["local-${item.id}"]?.seq ?: 0L,
                        timestampMs = item.createdAt,
                        clientNonce = item.clientNonce,
                        role = "user",
                        content = item.prompt,
                        localStatus = "failed",
                        localError = updated.lastError
                    )
                )
            }
            if (!isPerm && attempts < 5) {
                scheduleOutboxRetrySweep(backoff)
            }
        }
    }

    // ---- Delete messages (optimistic collapse + rollback on error) ----

    suspend fun deleteMessages(agentId: String, ids: List<String>): Result<DeleteMessagesResponse> {
        val snapshotBefore: List<TranscriptEntry>
        synchronized(pendingEntriesLock) {
            snapshotBefore = pendingTranscriptMap.values.toList()
        }
        removeEntriesLocally(ids)
        return try {
            val res = api.deleteMessages(agentId, ids)
            Result.success(res)
        } catch (e: Throwable) {
            // Rollback on failure
            synchronized(pendingEntriesLock) {
                pendingTranscriptMap.clear()
                snapshotBefore.forEach { pendingTranscriptMap[it.id] = it }
            }
            _chatState.update {
                it.copy(
                    entries = snapshotBefore,
                    normalizedItems = TranscriptNormalizer.normalizeTranscript(snapshotBefore)
                )
            }
            Result.failure(e)
        }
    }

    // ---- Suggestions ----

    suspend fun loadSuggestions(agentId: String) {
        if (isSuggestionsDismissed(agentId)) return
        _chatState.update { it.copy(isSuggestionsLoading = true) }
        try {
            val locale = if (Localize.isChinese(context)) "zh" else "en"
            val lastId = _chatState.value.entries.lastOrNull()?.id
            val res = api.fetchSuggestions(agentId, lastEntryId = lastId, locale = locale)
            if (activeAgentId == agentId) {
                _chatState.update { it.copy(suggestions = res, isSuggestionsLoading = false) }
            }
        } catch (_: Throwable) {
            _chatState.update { it.copy(isSuggestionsLoading = false) }
        }
    }

    fun dismissSuggestions(agentId: String) {
        Storage.setLongPref(context, "suggestions_dismissed_${currentHostId}_$agentId", System.currentTimeMillis())
        _chatState.update { it.copy(suggestionsDismissed = true) }
    }

    private fun isSuggestionsDismissed(agentId: String): Boolean {
        val dismissedAt = Storage.getLongPref(context, "suggestions_dismissed_${currentHostId}_$agentId", 0L)
        if (dismissedAt <= 0L) return false
        val lastMsg = _homeState.value.agents.find { it.id == agentId }?.lastMessageAt ?: 0L
        return dismissedAt >= lastMsg
    }

    fun clearSuggestionsDismissed(agentId: String) {
        Storage.setLongPref(context, "suggestions_dismissed_${currentHostId}_$agentId", 0L)
        _chatState.update { it.copy(suggestionsDismissed = false) }
    }

    // ---- Attachments helper ----

    suspend fun uploadUriAttachment(
        agentId: String,
        uri: Uri,
        onProgress: (Float) -> Unit
    ): Triple<String, String, Long> = withContext(Dispatchers.IO) {
        val cr = context.contentResolver
        var displayName = "attachment.bin"
        var size = 0L
        cr.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = c.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) displayName = c.getString(nameIdx) ?: displayName
                if (sizeIdx >= 0) size = c.getLong(sizeIdx)
            }
        }
        if (size <= 0L) {
            cr.openAssetFileDescriptor(uri, "r")?.use { afd ->
                if (afd.length > 0) size = afd.length
            }
        }
        val committed = api.uploadAttachmentChunked(
            agentId = agentId,
            filename = displayName,
            totalSize = size,
            streamProvider = { cr.openInputStream(uri) ?: InputStream.nullInputStream() },
            onProgress = onProgress
        )
        Triple(committed, displayName, size)
    }

    // ---- Event Stream Consumption + 16-32ms Stream Coalescing ----

    private fun observeConnectionState() {
        scope.launch {
            eventStream.connectionState.collect { st ->
                val wasOffline = _homeState.value.isOffline
                _homeState.update {
                    it.copy(
                        connectionState = st,
                        isOffline = st == StreamConnectionState.RECONNECTING || st == StreamConnectionState.DISCONNECTED
                    )
                }
                if (st == StreamConnectionState.CONNECTED && wasOffline) {
                    scheduleOutboxRetrySweep(100L)
                }
            }
        }
        scope.launch {
            eventStream.diskPressure.collect { dp ->
                _homeState.update { it.copy(diskPressure = dp) }
            }
        }
    }

    private fun observeNotifications() {
        scope.launch {
            eventStream.notifications.collect { notif ->
                _homeState.update { st ->
                    val deduped = listOf(notif) + st.notifications.filterNot { it.id == notif.id }
                    st.copy(
                        notifications = deduped.take(100),
                        unreadNotificationCount = st.unreadNotificationCount + 1
                    )
                }
            }
        }
    }

    private fun observeEventStream() {
        scope.launch {
            eventStream.events.collect { ev ->
                when (ev) {
                    is HostEvent.AgentsReplaced -> {
                        _homeState.update { it.copy(agents = ev.agents, isOffline = false, isStaleSnapshot = false) }
                        scheduleHomeSnapshotSave()
                    }
                    is HostEvent.AgentUpserted -> {
                        _homeState.update { st ->
                            val idx = st.agents.indexOfFirst { it.id == ev.agent.id }
                            val updated = if (idx >= 0) {
                                st.agents.toMutableList().apply { set(idx, ev.agent) }
                            } else {
                                listOf(ev.agent) + st.agents
                            }
                            st.copy(agents = updated, isOffline = false)
                        }
                        if (!ev.agent.isRunning && activeAgentId == ev.agent.id) {
                            clearSuggestionsDismissed(ev.agent.id)
                            scope.launch { loadSuggestions(ev.agent.id) }
                        }
                        scheduleHomeSnapshotSave()
                    }
                    is HostEvent.AgentDeleted -> {
                        purgeAgentLocalState(ev.id)
                        _deletedAgentEvents.tryEmit(ev.id)
                    }
                    is HostEvent.TranscriptAppended -> {
                        if (activeAgentId == ev.agentId) {
                            applyEntryToActiveTranscript(ev.entry, coalesce = false)
                        }
                    }
                    is HostEvent.TranscriptUpdated -> {
                        if (activeAgentId == ev.agentId) {
                            applyEntryToActiveTranscript(ev.entry, coalesce = true)
                        }
                    }
                    is HostEvent.ReasoningDelta -> {
                        if (activeAgentId == ev.agentId) {
                            synchronized(pendingEntriesLock) {
                                val existing = pendingTranscriptMap[ev.entryId]
                                val updated = if (existing != null) {
                                    existing.copy(text = (existing.text ?: existing.content ?: "") + ev.delta, isStreaming = true)
                                } else {
                                    TranscriptEntry(
                                        kind = "reasoning",
                                        id = ev.entryId,
                                        seq = (pendingTranscriptMap.values.maxOfOrNull { it.seq } ?: 0L) + 1L,
                                        timestampMs = System.currentTimeMillis(),
                                        text = ev.delta,
                                        isStreaming = true
                                    )
                                }
                                pendingTranscriptMap[ev.entryId] = updated
                            }
                            scheduleCoalesceFlush(ev.agentId)
                        }
                    }
                    is HostEvent.TranscriptSnapshot -> {
                        agentTranscriptCache[ev.agentId] = ev.entries.takeLast(80)
                        scope.launch { persistTranscriptTail(ev.agentId, ev.entries.takeLast(80)) }
                        if (activeAgentId == ev.agentId) {
                            val merged = mergeOutboxEntries(ev.agentId, ev.entries)
                            synchronized(pendingEntriesLock) {
                                pendingTranscriptMap.clear()
                                merged.forEach { pendingTranscriptMap[it.id] = it }
                            }
                            _chatState.update {
                                it.copy(
                                    entries = merged,
                                    normalizedItems = TranscriptNormalizer.normalizeTranscript(merged)
                                )
                            }
                        }
                    }
                    is HostEvent.TranscriptRemoved -> {
                        if (activeAgentId == ev.agentId) {
                            removeEntriesLocally(ev.entryIds)
                        }
                    }
                    is HostEvent.HostSettingsChanged -> {
                        if (ev.fullSettings != null) {
                            _homeState.update { it.copy(hostSettings = ev.fullSettings) }
                            scheduleHomeSnapshotSave()
                        } else {
                            scope.launch {
                                runCatching { api.getHostSettings() }.getOrNull()?.let { s ->
                                    _homeState.update { it.copy(hostSettings = s) }
                                    scheduleHomeSnapshotSave()
                                }
                            }
                        }
                    }
                    is HostEvent.TaskProgressUpdated -> {
                        _homeState.update { st ->
                            st.copy(
                                agents = st.agents.map {
                                    if (it.id == ev.agentId) it.copy(activeProgress = ev.progress) else it
                                }
                            )
                        }
                    }
                    else -> Unit
                }
            }
        }
    }

    private fun applyEntryToActiveTranscript(entry: TranscriptEntry, coalesce: Boolean) {
        synchronized(pendingEntriesLock) {
            // Reconcile optimistic send by clientNonce
            val nonce = entry.clientNonce
            if (!nonce.isNullOrBlank()) {
                val localKeys = pendingTranscriptMap.entries
                    .filter { it.key.startsWith("local-") && it.value.clientNonce == nonce }
                    .map { it.key }
                localKeys.forEach { pendingTranscriptMap.remove(it) }
                scope.launch {
                    val outbox = db.outboxDao().getOutboxForAgent(currentHostId, activeAgentId.orEmpty())
                    outbox.filter { it.clientNonce == nonce }.forEach { db.outboxDao().deleteItem(it.id) }
                }
            }
            pendingTranscriptMap[entry.id] = entry
        }
        val agentId = activeAgentId ?: return
        if (coalesce) {
            scheduleCoalesceFlush(agentId)
        } else {
            flushTranscriptState(agentId)
        }
    }

    private fun scheduleCoalesceFlush(agentId: String) {
        if (coalesceFlushJob?.isActive == true) return
        coalesceFlushJob = scope.launch {
            delay(24L) // 16-32ms stream coalescing window
            flushTranscriptState(agentId)
        }
    }

    private fun flushTranscriptState(agentId: String) {
        if (activeAgentId != agentId) return
        val list: List<TranscriptEntry>
        synchronized(pendingEntriesLock) {
            list = pendingTranscriptMap.values.sortedBy { it.seq }
        }
        agentTranscriptCache[agentId] = list.filterNot { it.id.startsWith("local-") }.takeLast(80)
        _chatState.update {
            it.copy(
                entries = list,
                normalizedItems = TranscriptNormalizer.normalizeTranscript(list)
            )
        }
    }

    private fun upsertLocalEntry(entry: TranscriptEntry) {
        synchronized(pendingEntriesLock) {
            pendingTranscriptMap[entry.id] = entry
        }
        activeAgentId?.let { flushTranscriptState(it) }
    }

    private fun removeEntriesLocally(ids: List<String>) {
        val set = ids.toSet()
        synchronized(pendingEntriesLock) {
            set.forEach { pendingTranscriptMap.remove(it) }
        }
        activeAgentId?.let { flushTranscriptState(it) }
    }

    private suspend fun persistTranscriptTail(agentId: String, tail: List<TranscriptEntry>) {
        val hostId = currentHostId
        db.transcriptCacheDao().upsertTranscript(
            CachedTranscriptEntity(
                cacheKey = HostKeyHelper.scopedKey(hostId, agentId),
                hostId = hostId,
                agentId = agentId,
                entriesJson = json.encodeToString(tail),
                updatedAt = System.currentTimeMillis()
            )
        )
        db.transcriptCacheDao().pruneLru(hostId)
    }

    private suspend fun purgeAgentLocalState(agentId: String) {
        _homeState.update { st ->
            st.copy(agents = st.agents.filterNot { it.id == agentId })
        }
        agentTranscriptCache.remove(agentId)
        val key = HostKeyHelper.scopedKey(currentHostId, agentId)
        db.draftDao().deleteDraft(key)
        db.transcriptCacheDao().deleteTranscript(key)
        db.outboxDao().deleteForAgent(currentHostId, agentId)
        scheduleHomeSnapshotSave()
    }
}
