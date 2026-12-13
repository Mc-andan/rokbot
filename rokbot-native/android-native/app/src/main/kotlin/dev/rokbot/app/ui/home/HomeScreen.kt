package dev.rokbot.app.ui.home

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.local.DraftEntity
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.NotificationItem
import dev.rokbot.app.data.model.SearchAgentHit
import dev.rokbot.app.data.model.SearchMediaHit
import dev.rokbot.app.data.model.SidebarSection
import dev.rokbot.app.data.remote.StreamConnectionState
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.data.repo.HomeGroupKey
import dev.rokbot.app.data.repo.HomeUiState
import dev.rokbot.app.data.repo.TranscriptNormalizer
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.TimeFormatter
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotPad
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.design.tokens.RokBotType
import dev.rokbot.nativeapp.ConnectionHistory
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun HomeScreen(
    repository: ChatRepository,
    gatewayUrl: String?,
    onOpenChat: (String) -> Unit,
    onOpenSettings: () -> Unit,
    onOpenConnectors: () -> Unit,
    onOpenPairing: () -> Unit,
    onOpenNotificationSettings: () -> Unit = onOpenSettings
) {
    val state by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val rbHaptics = rememberRokBotHaptics()

    var showNewSheet by remember { mutableStateOf(false) }
    var showCreateBotDialog by remember { mutableStateOf(false) }
    var showCreateGroupSheet by remember { mutableStateOf(false) }
    var showCreateSectionSheet by remember { mutableStateOf(false) }
    var createSectionPreselectedAgentId by remember { mutableStateOf<String?>(null) }
    var editingSection by remember { mutableStateOf<SidebarSection?>(null) }
    var renamingSection by remember { mutableStateOf<SidebarSection?>(null) }
    var deletingSection by remember { mutableStateOf<SidebarSection?>(null) }
    var moveToGroupAgent by remember { mutableStateOf<AgentSummary?>(null) }
    var showSearchSheet by remember { mutableStateOf(false) }
    var showNotificationsSheet by remember { mutableStateOf(false) }
    var showAccountSwitcherSheet by remember { mutableStateOf(false) }
    var contextMenuAgent by remember { mutableStateOf<AgentSummary?>(null) }
    var deleteConfirmAgent by remember { mutableStateOf<AgentSummary?>(null) }
    var snackbarMessage by remember { mutableStateOf<String?>(null) }
    var activeToast by remember { mutableStateOf<Toast?>(null) }

    val isStatusGroupedMode = state.listArrangement == "lastMessage"
    val grouped = remember(state.agents, state.hostSettings.pinnedAgentIds) {
        TranscriptNormalizer.groupAgents(state.agents, state.hostSettings.pinnedAgentIds)
    }
    val flatAgents = remember(state.agents, state.hostSettings.pinnedAgentIds) {
        TranscriptNormalizer.flatSortAgents(state.agents, state.hostSettings.pinnedAgentIds)
    }
    val botSections = remember(state.agents, state.hostSettings.pinnedAgentIds, state.hostSettings.sidebarSections, isZh) {
        TranscriptNormalizer.buildBotSections(
            agents = state.agents,
            pinnedIds = state.hostSettings.pinnedAgentIds,
            sidebarSections = state.hostSettings.sidebarSections,
            pinnedTitle = if (isZh) "置顶" else "Pinned",
            otherTitle = if (isZh) "其他 Bot" else "All Bots"
        )
    }
    val hasExplicitBotGroups = state.hostSettings.sidebarSections.isNotEmpty() ||
        botSections.any { it.isPinned }

    val snackbarHostState = remember { SnackbarHostState() }
    LaunchedEffect(snackbarMessage) {
        snackbarMessage?.let {
            snackbarHostState.showSnackbar(it)
            snackbarMessage = null
        }
    }

    Scaffold(
        containerColor = colors.bgPaper,
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = innerPadding.calculateTopPadding())
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                // Top bar
                HomeTopBar(
                    state = state,
                    gatewayUrl = gatewayUrl,
                    onAvatarClick = onOpenSettings,
                    onAvatarLongClick = { showAccountSwitcherSheet = true },
                    onBellClick = {
                        rbHaptics.tick()
                        val nextMode = repository.toggleListArrangement()
                        val msg = if (nextMode == "lastMessage") {
                            zhEn(
                                isZh,
                                "会话列表：待处理 → 进行中 → 未读 → 已读，按最后消息排序",
                                "Chats: needs attention → in progress → unread → read, by last message"
                            )
                        } else {
                            zhEn(isZh, "会话列表：默认 BOT 分组", "Chats: default Bot grouping")
                        }
                        activeToast?.cancel()
                        activeToast = Toast.makeText(context, msg, Toast.LENGTH_SHORT).also { it.show() }
                    },
                    onBellLongClick = {
                        rbHaptics.tick()
                        showNotificationsSheet = true
                    },
                    onPlusClick = { showNewSheet = true }
                )

                // Connection / Model / Disk-pressure banners
                HomeBanners(
                    state = state,
                    onRetryConnect = {
                        repository.eventStream.triggerReconnect()
                        scope.launch { repository.refreshHomeFromHost() }
                    },
                    onOpenModels = { NativeActivityLauncher.launchModels(context) },
                    onSwitchAccount = { showAccountSwitcherSheet = true }
                )

                PullToRefreshBox(
                    isRefreshing = state.isLoading,
                    onRefresh = { scope.launch { repository.refreshHomeFromHost() } },
                    modifier = Modifier.weight(1f).fillMaxWidth()
                ) {
                    val visibleCount = grouped.pending.size + grouped.running.size + grouped.unread.size + grouped.read.size
                    if (visibleCount == 0 && !state.isLoading) {
                        HomeEmptyState(onCreateBot = { showCreateBotDialog = true })
                    } else {
                        val bottomInset = innerPadding.calculateBottomPadding() + 88.dp
                        LazyColumn(
                            modifier = Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(bottom = bottomInset)
                        ) {
                            if (isStatusGroupedMode) {
                                val sections = listOf(
                                    Triple(HomeGroupKey.PENDING, grouped.pending, Pair("待处理", "Needs attention")),
                                    Triple(HomeGroupKey.RUNNING, grouped.running, Pair("进行中", "In progress")),
                                    Triple(HomeGroupKey.UNREAD, grouped.unread, Pair("未读", "Unread")),
                                    Triple(HomeGroupKey.READ, grouped.read, Pair("已读", "Read"))
                                )

                                for ((groupKey, itemsList, labels) in sections) {
                                    if (itemsList.isEmpty()) continue
                                    val collapsed = repository.isSectionCollapsed(groupKey, itemsList.size)

                                    stickyHeader(key = "hdr_${groupKey.name}") {
                                        SectionGroupHeader(
                                            title = if (isZh) labels.first else labels.second,
                                            count = itemsList.size,
                                            collapsed = collapsed,
                                            onToggle = { repository.toggleSectionCollapsed(groupKey, collapsed) }
                                        )
                                    }

                                    if (!collapsed) {
                                        items(
                                            items = itemsList,
                                            key = { "${groupKey.name}:${it.id}" }
                                        ) { agent ->
                                            val isPinned = agent.id in state.hostSettings.pinnedAgentIds
                                            val draft = state.draftsByAgent[agent.id]
                                            val outboxCount = state.outboxCountByAgent[agent.id] ?: 0
                                            HomeAgentRow(
                                                agent = agent,
                                                groupKey = groupKey,
                                                allAgents = state.agents,
                                                gatewayUrl = gatewayUrl,
                                                isPinned = isPinned,
                                                draft = draft,
                                                outboxCount = outboxCount,
                                                isOffline = state.isOffline,
                                                timeZone = state.hostSettings.userTimeZone.takeIf { state.hostSettings.userTimeZoneOverride },
                                                onClick = { onOpenChat(agent.id) },
                                                onLongPress = {
                                                    if (state.hapticsEnabled) {
                                                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                                    }
                                                    contextMenuAgent = agent
                                                },
                                                onToggleRead = {
                                                    scope.launch {
                                                        val makeUnread = groupKey != HomeGroupKey.UNREAD
                                                        runCatching { repository.setAgentUnread(agent.id, makeUnread) }
                                                            .onFailure { snackbarMessage = failMsg(isZh, it) }
                                                    }
                                                },
                                                onDelete = { deleteConfirmAgent = agent },
                                                modifier = Modifier.animateItem()
                                            )
                                        }
                                    }
                                }
                            } else if (hasExplicitBotGroups) {
                                for (group in botSections) {
                                    val collapsed = repository.isCustomSectionCollapsed(
                                        sectionKey = "bot_${group.id}",
                                        defaultCollapsed = group.section?.collapsed == true
                                    )
                                    val customSec = group.section

                                    stickyHeader(key = "bot_hdr_${group.id}") {
                                        SectionGroupHeader(
                                            title = group.name,
                                            count = group.agents.size,
                                            collapsed = collapsed,
                                            alwaysShowCount = customSec != null || group.isPinned,
                                            onToggle = {
                                                repository.toggleCustomSectionCollapsed("bot_${group.id}", collapsed)
                                            },
                                            onRenameSection = customSec?.let { sec -> { renamingSection = sec } },
                                            onEditSectionBots = customSec?.let { sec -> { editingSection = sec } },
                                            onDeleteSection = customSec?.let { sec -> { deletingSection = sec } }
                                        )
                                    }

                                    if (!collapsed) {
                                        if (group.agents.isEmpty() && customSec != null) {
                                            item(key = "bot_empty_${group.id}") {
                                                Row(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clickable { editingSection = customSec }
                                                        .padding(horizontal = 20.dp, vertical = 10.dp),
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Text(
                                                        text = tr("此分组暂无 Bot · 点按添加", "No Bots in this group · Tap to add"),
                                                        color = colors.textMuted,
                                                        fontSize = 13.sp
                                                    )
                                                }
                                            }
                                        } else {
                                            items(
                                                items = group.agents,
                                                key = { "bot:${group.id}:${it.id}" }
                                            ) { agent ->
                                                val groupKey = TranscriptNormalizer.classifyGroup(agent)
                                                val isPinned = agent.id in state.hostSettings.pinnedAgentIds
                                                val draft = state.draftsByAgent[agent.id]
                                                val outboxCount = state.outboxCountByAgent[agent.id] ?: 0
                                                HomeAgentRow(
                                                    agent = agent,
                                                    groupKey = groupKey,
                                                    allAgents = state.agents,
                                                    gatewayUrl = gatewayUrl,
                                                    isPinned = isPinned,
                                                    draft = draft,
                                                    outboxCount = outboxCount,
                                                    isOffline = state.isOffline,
                                                    timeZone = state.hostSettings.userTimeZone.takeIf { state.hostSettings.userTimeZoneOverride },
                                                    onClick = { onOpenChat(agent.id) },
                                                    onLongPress = {
                                                        if (state.hapticsEnabled) {
                                                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                                        }
                                                        contextMenuAgent = agent
                                                    },
                                                    onToggleRead = {
                                                        scope.launch {
                                                            val makeUnread = groupKey != HomeGroupKey.UNREAD
                                                            runCatching { repository.setAgentUnread(agent.id, makeUnread) }
                                                                .onFailure { snackbarMessage = failMsg(isZh, it) }
                                                        }
                                                    },
                                                    onDelete = { deleteConfirmAgent = agent },
                                                    modifier = Modifier.animateItem()
                                                )
                                            }
                                        }
                                    }
                                }
                            } else {
                                items(
                                    items = flatAgents,
                                    key = { "flat:${it.id}" }
                                ) { agent ->
                                    val groupKey = TranscriptNormalizer.classifyGroup(agent)
                                    val isPinned = agent.id in state.hostSettings.pinnedAgentIds
                                    val draft = state.draftsByAgent[agent.id]
                                    val outboxCount = state.outboxCountByAgent[agent.id] ?: 0
                                    HomeAgentRow(
                                        agent = agent,
                                        groupKey = groupKey,
                                        allAgents = state.agents,
                                        gatewayUrl = gatewayUrl,
                                        isPinned = isPinned,
                                        draft = draft,
                                        outboxCount = outboxCount,
                                        isOffline = state.isOffline,
                                        timeZone = state.hostSettings.userTimeZone.takeIf { state.hostSettings.userTimeZoneOverride },
                                        onClick = { onOpenChat(agent.id) },
                                        onLongPress = {
                                            if (state.hapticsEnabled) {
                                                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                            }
                                            contextMenuAgent = agent
                                        },
                                        onToggleRead = {
                                            scope.launch {
                                                val makeUnread = groupKey != HomeGroupKey.UNREAD
                                                runCatching { repository.setAgentUnread(agent.id, makeUnread) }
                                                    .onFailure { snackbarMessage = failMsg(isZh, it) }
                                            }
                                        },
                                        onDelete = { deleteConfirmAgent = agent },
                                        modifier = Modifier.animateItem()
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Bottom floating bar (Connectors 4-squares+ button + Search pill)
            HomeFloatingBottomBar(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(
                        start = 16.dp,
                        end = 16.dp,
                        bottom = innerPadding.calculateBottomPadding() + 14.dp
                    ),
                onConnectorsClick = onOpenConnectors,
                onSearchClick = { showSearchSheet = true }
            )
        }
    }

    if (showNewSheet) {
        NewChatChooserModal(
            onDismiss = { showNewSheet = false },
            onNewBot = {
                showNewSheet = false
                showCreateBotDialog = true
            },
            onNewGroup = {
                showNewSheet = false
                showCreateGroupSheet = true
            },
            onNewSection = {
                showNewSheet = false
                createSectionPreselectedAgentId = null
                showCreateSectionSheet = true
            }
        )
    }

    if (showCreateSectionSheet || editingSection != null) {
        val targetSec = editingSection
        CreateSectionSheet(
            agents = state.agents.filter { !it.isHiddenFromSidebar },
            gatewayUrl = gatewayUrl,
            existingSection = targetSec,
            preselectedAgentIds = targetSec?.agentIds ?: listOfNotNull(createSectionPreselectedAgentId),
            onDismiss = {
                showCreateSectionSheet = false
                editingSection = null
                createSectionPreselectedAgentId = null
            },
            onSave = { sectionName, pickedIds ->
                val secToEdit = targetSec
                showCreateSectionSheet = false
                editingSection = null
                createSectionPreselectedAgentId = null
                scope.launch {
                    runCatching {
                        if (secToEdit == null) {
                            repository.createSidebarSection(sectionName, pickedIds)
                        } else {
                            val updated = state.hostSettings.sidebarSections.map { sec ->
                                if (sec.id == secToEdit.id) {
                                    sec.copy(name = sectionName.trim(), agentIds = pickedIds.distinct())
                                } else {
                                    sec.copy(agentIds = sec.agentIds.filterNot { it in pickedIds })
                                }
                            }
                            repository.saveSidebarSections(updated)
                        }
                    }.onSuccess {
                        rbHaptics.confirm()
                        val toastMsg = if (secToEdit == null) {
                            zhEn(isZh, "已创建分组「$sectionName」", "Created section \"$sectionName\"")
                        } else {
                            zhEn(isZh, "已更新分组「$sectionName」", "Updated section \"$sectionName\"")
                        }
                        activeToast?.cancel()
                        activeToast = Toast.makeText(context, toastMsg, Toast.LENGTH_SHORT).also { it.show() }
                    }.onFailure {
                        rbHaptics.reject()
                        snackbarMessage = failMsg(isZh, it)
                    }
                }
            }
        )
    }

    renamingSection?.let { sec ->
        var nextName by remember(sec.id) { mutableStateOf(sec.name) }
        AlertDialog(
            onDismissRequest = { renamingSection = null },
            containerColor = colors.bgCard,
            title = { Text(tr("重命名分组", "Rename Section"), color = colors.textPrimary) },
            text = {
                OutlinedTextField(
                    value = nextName,
                    onValueChange = { nextName = it.take(40) },
                    label = { Text(tr("分组名称", "Section name")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(
                    enabled = nextName.isNotBlank(),
                    onClick = {
                        val trimmed = nextName.trim()
                        renamingSection = null
                        scope.launch {
                            runCatching { repository.renameSidebarSection(sec.id, trimmed) }
                                .onSuccess {
                                    rbHaptics.confirm()
                                    activeToast?.cancel()
                                    activeToast = Toast.makeText(
                                        context,
                                        zhEn(isZh, "已重命名为「$trimmed」", "Renamed to \"$trimmed\""),
                                        Toast.LENGTH_SHORT
                                    ).also { it.show() }
                                }
                                .onFailure { snackbarMessage = failMsg(isZh, it) }
                        }
                    }
                ) {
                    Text(tr("保存", "Save"))
                }
            },
            dismissButton = {
                TextButton(onClick = { renamingSection = null }) {
                    Text(tr("取消", "Cancel"), color = colors.textPrimary)
                }
            }
        )
    }

    deletingSection?.let { sec ->
        AlertDialog(
            onDismissRequest = { deletingSection = null },
            containerColor = colors.bgCard,
            title = { Text(tr("删除分组？", "Delete section?"), color = colors.textPrimary) },
            text = {
                Text(
                    tr("将删除分组「${sec.name}」，其中的 Bot 会回到「其他 Bot」，不会被删除。", "Section \"${sec.name}\" will be removed. Its Bots stay in \"All Bots\"."),
                    color = colors.textSecondary
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    deletingSection = null
                    scope.launch {
                        runCatching { repository.deleteSidebarSection(sec.id) }
                            .onSuccess {
                                rbHaptics.confirm()
                                activeToast?.cancel()
                                activeToast = Toast.makeText(
                                    context,
                                    zhEn(isZh, "已删除分组「${sec.name}」", "Deleted section \"${sec.name}\""),
                                    Toast.LENGTH_SHORT
                                ).also { it.show() }
                            }
                            .onFailure { snackbarMessage = failMsg(isZh, it) }
                    }
                }) {
                    Text(tr("删除", "Delete"), color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { deletingSection = null }) {
                    Text(tr("取消", "Cancel"), color = colors.textPrimary)
                }
            }
        )
    }

    moveToGroupAgent?.let { target ->
        MoveToGroupSheet(
            agent = target,
            sections = state.hostSettings.sidebarSections,
            onDismiss = { moveToGroupAgent = null },
            onSelectSection = { targetSecId, targetSecName ->
                moveToGroupAgent = null
                scope.launch {
                    runCatching { repository.moveAgentToSection(target.id, targetSecId) }
                        .onSuccess {
                            rbHaptics.confirm()
                            val msg = if (targetSecName != null) {
                                zhEn(isZh, "已将 ${target.name} 移入「$targetSecName」", "Moved ${target.name} to \"$targetSecName\"")
                            } else {
                                zhEn(isZh, "已将 ${target.name} 移回其他 Bot", "Moved ${target.name} out of group")
                            }
                            activeToast?.cancel()
                            activeToast = Toast.makeText(context, msg, Toast.LENGTH_SHORT).also { it.show() }
                        }
                        .onFailure { snackbarMessage = failMsg(isZh, it) }
                }
            },
            onCreateNewSection = {
                moveToGroupAgent = null
                createSectionPreselectedAgentId = target.id
                showCreateSectionSheet = true
            }
        )
    }

    if (showCreateBotDialog) {
        CreateBotSheet(
            repository = repository,
            onDismiss = { showCreateBotDialog = false },
            onCreated = { id ->
                showCreateBotDialog = false
                onOpenChat(id)
            }
        )
    }

    if (showCreateGroupSheet) {
        CreateGroupSheet(
            repository = repository,
            agents = state.agents,
            gatewayUrl = gatewayUrl,
            onDismiss = { showCreateGroupSheet = false },
            onCreated = { id ->
                showCreateGroupSheet = false
                onOpenChat(id)
            }
        )
    }

    contextMenuAgent?.let { target ->
        val isPinned = target.id in state.hostSettings.pinnedAgentIds
        val isUnread = TranscriptNormalizer.classifyGroup(target) == HomeGroupKey.UNREAD
        val currentSectionName = state.hostSettings.sidebarSections.find { target.id in it.agentIds }?.name
        AgentRowActionSheet(
            agent = target,
            isPinned = isPinned,
            isUnread = isUnread,
            currentSectionName = currentSectionName,
            onDismiss = { contextMenuAgent = null },
            onTogglePin = {
                contextMenuAgent = null
                scope.launch {
                    runCatching { repository.togglePinAgent(target.id) }
                        .onSuccess { snackbarMessage = if (isPinned) zhEn(isZh, "已取消置顶", "Unpinned") else zhEn(isZh, "已置顶", "Pinned") }
                        .onFailure { snackbarMessage = failMsg(isZh, it) }
                }
            },
            onMoveToGroup = {
                contextMenuAgent = null
                moveToGroupAgent = target
            },
            onToggleUnread = {
                contextMenuAgent = null
                scope.launch {
                    runCatching { repository.setAgentUnread(target.id, !isUnread) }
                        .onFailure { snackbarMessage = failMsg(isZh, it) }
                }
            },
            onToggleNotify = {
                contextMenuAgent = null
                val nextNotify = !target.notifyOnUpdatesEnabled
                scope.launch {
                    runCatching { repository.setAgentNotify(target.id, nextNotify) }
                        .onSuccess {
                            snackbarMessage = if (nextNotify) zhEn(isZh, "已开启 ${target.name} 的通知", "Notifications on for ${target.name}")
                            else zhEn(isZh, "已静音 ${target.name}", "${target.name} muted")
                        }
                        .onFailure { snackbarMessage = failMsg(isZh, it) }
                }
            },
            onHide = {
                contextMenuAgent = null
                scope.launch {
                    runCatching { repository.hideAgent(target.id) }
                        .onSuccess { snackbarMessage = zhEn(isZh, "已隐藏 ${target.name}", "${target.name} hidden") }
                        .onFailure { snackbarMessage = failMsg(isZh, it) }
                }
            },
            onDelete = {
                contextMenuAgent = null
                deleteConfirmAgent = target
            }
        )
    }

    deleteConfirmAgent?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteConfirmAgent = null },
            containerColor = colors.bgCard,
            title = { Text(tr("删除 Bot？", "Delete Bot?"), color = colors.textPrimary) },
            text = {
                Text(
                    tr("将删除 ${target.name} 及其本地缓存。", "This will delete ${target.name} and its conversation history."),
                    color = colors.textSecondary
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val toDelete = target
                    deleteConfirmAgent = null
                    scope.launch {
                        runCatching { repository.deleteAgent(toDelete.id) }
                            .onSuccess { snackbarMessage = zhEn(isZh, "已删除 ${toDelete.name}", "${toDelete.name} deleted") }
                            .onFailure { snackbarMessage = failMsg(isZh, it) }
                    }
                }) {
                    Text(tr("删除", "Delete"), color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteConfirmAgent = null }) {
                    Text(tr("取消", "Cancel"), color = colors.textPrimary)
                }
            }
        )
    }

    if (showSearchSheet) {
        HomeSearchSheet(
            repository = repository,
            gatewayUrl = gatewayUrl,
            onDismiss = { showSearchSheet = false },
            onOpenAgent = { agentId ->
                showSearchSheet = false
                onOpenChat(agentId)
            }
        )
    }

    if (showNotificationsSheet) {
        NotificationHistorySheet(
            repository = repository,
            gatewayUrl = gatewayUrl,
            onDismiss = { showNotificationsSheet = false },
            onOpenAgent = { agentId ->
                showNotificationsSheet = false
                onOpenChat(agentId)
            },
            onOpenNotificationSettings = {
                showNotificationsSheet = false
                onOpenNotificationSettings()
            }
        )
    }

    if (showAccountSwitcherSheet) {
        AccountSwitcherSheet(
            state = state,
            onDismiss = { showAccountSwitcherSheet = false },
            onAddNewHost = {
                showAccountSwitcherSheet = false
                onOpenPairing()
            },
            onSwitched = {
                showAccountSwitcherSheet = false
                repository.onPairingStateChanged()
            }
        )
    }
}

private fun zhEn(isZh: Boolean, zh: String, en: String): String = if (isZh) zh else en

private fun failMsg(isZh: Boolean, err: Throwable): String =
    (if (isZh) "操作失败：" else "Action failed: ") + (err.message ?: if (isZh) "未知错误" else "unknown error")

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HomeTopBar(
    state: HomeUiState,
    gatewayUrl: String?,
    onAvatarClick: () -> Unit,
    onAvatarLongClick: () -> Unit,
    onBellClick: () -> Unit,
    onBellLongClick: () -> Unit,
    onPlusClick: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(RokBotSize.circleButton)
                .clip(CircleShape)
                .combinedClickable(
                    onClick = onAvatarClick,
                    onLongClick = onAvatarLongClick
                )
        ) {
            val profileUrl = state.profile.avatarDataUrl?.takeIf { it.isNotBlank() }
            SingleAvatarCore(
                id = Storage.getDeviceId(LocalContext.current) ?: "user",
                name = state.profile.displayName.ifBlank { Storage.getAccountDisplayName(LocalContext.current) ?: "Me" },
                avatarUrl = profileUrl,
                size = RokBotSize.circleButton
            )
        }

        Spacer(Modifier.width(10.dp))

        // Subtle connection / host status pill
        Surface(
            onClick = onAvatarLongClick,
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = colors.bgCard,
            border = BorderStroke(RokBotSize.border, colors.border)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                val dotColor = when (state.connectionState) {
                    StreamConnectionState.CONNECTED -> colors.success
                    StreamConnectionState.CONNECTING, StreamConnectionState.RECONNECTING -> colors.warning
                    else -> colors.textMuted
                }
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(dotColor)
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = state.routeLabel?.uppercase() ?: "RokBot",
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1
                )
            }
        }

        Spacer(Modifier.weight(1f))

        NotificationBellButton(
            groupedMode = state.listArrangement == "lastMessage",
            unreadCount = state.unreadNotificationCount,
            onClick = onBellClick,
            onLongClick = onBellLongClick
        )
        Spacer(Modifier.width(6.dp))
        CircleIconButton(
            icon = Icons.Rounded.Add,
            contentDescription = tr("新建", "New"),
            onClick = onPlusClick
        )
    }
}

@Composable
private fun HomeBanners(
    state: HomeUiState,
    onRetryConnect: () -> Unit,
    onOpenModels: () -> Unit,
    onSwitchAccount: () -> Unit
) {
    val colors = RokBotPalette
    AnimatedVisibility(visible = state.isOffline || state.isStaleSnapshot) {
        Surface(
            onClick = onRetryConnect,
            color = colors.bgSurface2,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(RokBotSize.border, colors.border)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.WifiOff,
                    contentDescription = null,
                    tint = colors.warning,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = tr("未连接到 Host · 点按重试", "Not connected · Tap to retry"),
                    color = colors.textPrimary,
                    fontSize = 13.sp,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = tr("切换", "Switch"),
                    color = colors.blueAccent,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clickable(onClick = onSwitchAccount)
                )
            }
        }
    }

    AnimatedVisibility(visible = state.needsModel) {
        Surface(
            onClick = onOpenModels,
            color = colors.bgCard,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            shape = RoundedCornerShape(RokBotRadius.card),
            border = BorderStroke(RokBotSize.border, colors.warning.copy(alpha = 0.55f))
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.AutoAwesome,
                    contentDescription = null,
                    tint = colors.warning,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = tr("尚未配置模型", "Model not configured"),
                    color = colors.textPrimary,
                    fontSize = 14.sp,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = tr("去配置", "Configure"),
                    color = colors.blueAccent,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }

    state.diskPressure?.let { dp ->
        Surface(
            color = if (dp.level == "critical") colors.danger.copy(alpha = 0.14f) else colors.warning.copy(alpha = 0.14f),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            shape = RoundedCornerShape(12.dp)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.Storage,
                    contentDescription = null,
                    tint = if (dp.level == "critical") colors.danger else colors.warning,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(Modifier.width(8.dp))
                val freeMb = dp.freeBytes / (1024 * 1024)
                Text(
                    text = tr("云端存储空间偏低（剩余 ${freeMb} MB）", "Box disk space low (${freeMb} MB free)"),
                    color = colors.textPrimary,
                    fontSize = 13.sp
                )
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SectionGroupHeader(
    title: String,
    count: Int,
    collapsed: Boolean,
    onToggle: () -> Unit,
    alwaysShowCount: Boolean = false,
    onRenameSection: (() -> Unit)? = null,
    onEditSectionBots: (() -> Unit)? = null,
    onDeleteSection: (() -> Unit)? = null
) {
    val colors = RokBotPalette
    val hasMenu = onRenameSection != null || onEditSectionBots != null || onDeleteSection != null
    var showMenu by remember { mutableStateOf(false) }
    val rotation by animateFloatAsState(
        targetValue = if (collapsed) -90f else 0f,
        animationSpec = tween(RokBotMotion.durBaseMs),
        label = "chevron_rot"
    )
    Surface(
        color = colors.bgPaper.copy(alpha = 0.96f),
        modifier = Modifier
            .fillMaxWidth()
            .combinedClickable(
                onClick = onToggle,
                onLongClick = if (hasMenu) ({ showMenu = true }) else null
            )
    ) {
        Row(
            modifier = Modifier.padding(start = 18.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = if (collapsed || alwaysShowCount) "$title · $count" else title,
                color = colors.textSecondary,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false)
            )
            Spacer(Modifier.width(6.dp))
            Icon(
                imageVector = Icons.Rounded.KeyboardArrowDown,
                contentDescription = if (collapsed) "Collapsed" else "Expanded",
                tint = colors.textMuted,
                modifier = Modifier
                    .size(18.dp)
                    .rotate(rotation)
            )
            Spacer(Modifier.weight(1f))
            if (hasMenu) {
                Box {
                    IconButton(
                        onClick = { showMenu = true },
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.MoreHoriz,
                            contentDescription = tr("管理分组", "Manage section"),
                            tint = colors.textMuted,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    DropdownMenu(
                        expanded = showMenu,
                        onDismissRequest = { showMenu = false },
                        containerColor = colors.bgCard
                    ) {
                        onRenameSection?.let { rename ->
                            DropdownMenuItem(
                                text = { Text(tr("重命名分组", "Rename section")) },
                                leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
                                onClick = {
                                    showMenu = false
                                    rename()
                                }
                            )
                        }
                        onEditSectionBots?.let { editBots ->
                            DropdownMenuItem(
                                text = { Text(tr("管理分组 Bot", "Edit Bots in section")) },
                                leadingIcon = { Icon(Icons.Rounded.Checklist, contentDescription = null) },
                                onClick = {
                                    showMenu = false
                                    editBots()
                                }
                            )
                        }
                        onDeleteSection?.let { del ->
                            DropdownMenuItem(
                                text = { Text(tr("删除分组", "Delete section"), color = colors.danger) },
                                leadingIcon = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger) },
                                onClick = {
                                    showMenu = false
                                    del()
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HomeAgentRow(
    agent: AgentSummary,
    groupKey: HomeGroupKey,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    isPinned: Boolean,
    draft: DraftEntity?,
    outboxCount: Int,
    isOffline: Boolean,
    timeZone: String?,
    onClick: () -> Unit,
    onLongPress: () -> Unit,
    onToggleRead: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    var dragOffsetPx by remember { mutableFloatStateOf(0f) }
    val maxSwipePx = 220f

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
    ) {
        // Revealed swipe-left actions
        if (dragOffsetPx < -8f) {
            Row(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .fillMaxHeight()
                    .padding(end = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilledTonalButton(
                    onClick = {
                        dragOffsetPx = 0f
                        onToggleRead()
                    },
                    colors = ButtonDefaults.filledTonalButtonColors(containerColor = colors.blueAccent)
                ) {
                    Text(
                        text = if (groupKey == HomeGroupKey.UNREAD) tr("已读", "Read") else tr("未读", "Unread"),
                        color = Color.White,
                        fontSize = 12.sp
                    )
                }
                FilledTonalButton(
                    onClick = {
                        dragOffsetPx = 0f
                        onDelete()
                    },
                    colors = ButtonDefaults.filledTonalButtonColors(containerColor = colors.danger)
                ) {
                    Text(tr("删除", "Delete"), color = Color.White, fontSize = 12.sp)
                }
            }
        }

        Row(
            modifier = Modifier
                .offset { IntOffset(dragOffsetPx.roundToInt(), 0) }
                .fillMaxWidth()
                .background(colors.bgPaper)
                .pointerInput(agent.id) {
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            dragOffsetPx = if (dragOffsetPx < -100f) -maxSwipePx else 0f
                        },
                        onDragCancel = { dragOffsetPx = 0f },
                        onHorizontalDrag = { _, dragAmount ->
                            dragOffsetPx = (dragOffsetPx + dragAmount).coerceIn(-maxSwipePx, 0f)
                        }
                    )
                }
                .combinedClickable(
                    onClick = {
                        if (dragOffsetPx != 0f) dragOffsetPx = 0f else onClick()
                    },
                    onLongClick = onLongPress
                )
                .defaultMinSize(minHeight = 72.dp)
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            AgentAvatar(
                agent = agent,
                allAgents = allAgents,
                gatewayUrl = gatewayUrl,
                size = RokBotSize.listAvatar,
                showRunningDot = groupKey == HomeGroupKey.RUNNING,
                dimmed = isOffline
            )

            Spacer(Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (isPinned) {
                        Icon(
                            imageVector = Icons.Rounded.PushPin,
                            contentDescription = null,
                            tint = colors.textMuted,
                            modifier = Modifier.size(14.dp).padding(end = 4.dp)
                        )
                    }
                    Text(
                        text = agent.name.ifBlank { agent.id },
                        color = colors.textPrimary,
                        fontSize = RokBotType.listTitleSize,
                        fontWeight = RokBotType.listTitleWeight,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = TimeFormatter.formatListTimestamp(agent.sortTimestamp, isZh, timeZone),
                        color = colors.textMuted,
                        fontSize = RokBotType.timestampSize
                    )
                }

                Spacer(Modifier.height(3.dp))

                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (draft != null && draft.text.isNotBlank()) {
                        val draftAnnotated = buildAnnotatedString {
                            withStyle(SpanStyle(color = colors.danger, fontWeight = FontWeight.Medium)) {
                                append(if (isZh) "[草稿] " else "[Draft] ")
                            }
                            withStyle(SpanStyle(color = colors.textSecondary)) {
                                append(draft.text.replace('\n', ' '))
                            }
                        }
                        Text(
                            text = draftAnnotated,
                            fontSize = RokBotType.listPreviewSize,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                    } else {
                        val preview = buildAgentPreview(agent, groupKey, allAgents, isZh)
                        Text(
                            text = preview,
                            color = if (groupKey == HomeGroupKey.PENDING) colors.warning else colors.textSecondary,
                            fontSize = RokBotType.listPreviewSize,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    if (outboxCount > 0) {
                        Spacer(Modifier.width(6.dp))
                        Icon(
                            imageVector = Icons.Rounded.ErrorOutline,
                            contentDescription = null,
                            tint = colors.danger,
                            modifier = Modifier.size(16.dp)
                        )
                    } else if (groupKey == HomeGroupKey.UNREAD) {
                        Spacer(Modifier.width(8.dp))
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(colors.blueAccent)
                        )
                    }
                }
            }
        }
    }
}

private fun buildAgentPreview(
    agent: AgentSummary,
    groupKey: HomeGroupKey,
    allAgents: List<AgentSummary>,
    isZh: Boolean
): String {
    if (groupKey == HomeGroupKey.PENDING) {
        val kind = agent.pendingAction?.kind
        return when (kind) {
            "approval" -> if (isZh) "需要你审批操作" else "Approval required"
            "question" -> if (isZh) "等待你回答问题" else "Waiting for your answer"
            else -> if (isZh) "需要你的确认" else "Needs your attention"
        }
    }
    if (groupKey == HomeGroupKey.RUNNING) {
        val prog = agent.activeProgress?.currentStep ?: agent.activeProgress?.title
        if (!prog.isNullOrBlank()) return prog
        val streamingPreview = agent.lastMessagePreview?.trim()
        if (!streamingPreview.isNullOrBlank()) return "$streamingPreview…"
        return if (isZh) "正在处理…" else "Working…"
    }

    val memberPrefix = if (agent.isGroup && !agent.lastMessageAuthorId.isNullOrBlank()) {
        val memberName = allAgents.find { it.id == agent.lastMessageAuthorId }?.name
        if (!memberName.isNullOrBlank()) "$memberName: " else ""
    } else ""

    val le = agent.lastEntry
    if (le != null) {
        if (le.kind == "text" && !le.text.isNullOrBlank()) {
            return memberPrefix + le.text.replace('\n', ' ')
        }
        if (le.kind == "attachment") {
            val count = le.count ?: 1
            val firstKind = le.kinds.firstOrNull()?.kind ?: "file"
            val label = when (firstKind) {
                "image" -> if (isZh) "[图片]" else "[Image]"
                "video" -> if (isZh) "[视频]" else "[Video]"
                "audio" -> if (isZh) "[语音]" else "[Audio]"
                else -> if (isZh) "[文件]" else "[File]"
            }
            return memberPrefix + if (count > 1) "$label ×$count" else label
        }
    }
    val raw = agent.lastMessagePreview?.takeIf { it.isNotBlank() }
        ?: agent.title.takeIf { it.isNotBlank() }
        ?: agent.description.takeIf { it.isNotBlank() }
        ?: (if (isZh) "开始对话" else "Start a conversation")
    return memberPrefix + raw.replace('\n', ' ')
}

@Composable
private fun HomeEmptyState(onCreateBot: () -> Unit) {
    val colors = RokBotPalette
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Surface(
            shape = CircleShape,
            color = colors.bgSurface2,
            modifier = Modifier.size(72.dp)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = Icons.Rounded.SmartToy,
                    contentDescription = null,
                    tint = colors.textSecondary,
                    modifier = Modifier.size(34.dp)
                )
            }
        }
        Spacer(Modifier.height(16.dp))
        Text(
            text = tr("还没有 Bot", "No Bots yet"),
            color = colors.textPrimary,
            fontSize = 18.sp,
            fontWeight = FontWeight.SemiBold
        )
        Spacer(Modifier.height(18.dp))
        Button(
            onClick = onCreateBot,
            shape = RoundedCornerShape(RokBotRadius.pill),
            colors = ButtonDefaults.buttonColors(
                containerColor = colors.accent,
                contentColor = colors.accentText
            ),
            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 12.dp)
        ) {
            Text(tr("新建 Bot", "New Bot"), fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun HomeFloatingBottomBar(
    modifier: Modifier = Modifier,
    onConnectorsClick: () -> Unit,
    onSearchClick: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Surface(
            onClick = onConnectorsClick,
            shape = CircleShape,
            color = colors.bgCard,
            border = BorderStroke(RokBotSize.border, colors.border),
            shadowElevation = 3.dp,
            modifier = Modifier.size(48.dp)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Canvas(modifier = Modifier.size(20.dp)) {
                    val strokeW = 1.8.dp.toPx()
                    val sq = size.minDimension * 0.36f
                    val r = CornerRadius(2.5.dp.toPx(), 2.5.dp.toPx())
                    val gap = size.minDimension * 0.56f
                    // Top-left square
                    drawRoundRect(
                        color = colors.textPrimary,
                        topLeft = Offset(size.width * 0.08f, size.height * 0.08f),
                        size = Size(sq, sq),
                        cornerRadius = r,
                        style = Stroke(width = strokeW)
                    )
                    // Top-right square
                    drawRoundRect(
                        color = colors.textPrimary,
                        topLeft = Offset(gap, size.height * 0.08f),
                        size = Size(sq, sq),
                        cornerRadius = r,
                        style = Stroke(width = strokeW)
                    )
                    // Bottom-left square
                    drawRoundRect(
                        color = colors.textPrimary,
                        topLeft = Offset(size.width * 0.08f, gap),
                        size = Size(sq, sq),
                        cornerRadius = r,
                        style = Stroke(width = strokeW)
                    )
                    // Bottom-right +
                    val cx = gap + sq / 2f
                    val cy = gap + sq / 2f
                    val arm = sq * 0.48f
                    drawLine(
                        color = colors.textPrimary,
                        start = Offset(cx - arm, cy),
                        end = Offset(cx + arm, cy),
                        strokeWidth = strokeW,
                        cap = StrokeCap.Round
                    )
                    drawLine(
                        color = colors.textPrimary,
                        start = Offset(cx, cy - arm),
                        end = Offset(cx, cy + arm),
                        strokeWidth = strokeW,
                        cap = StrokeCap.Round
                    )
                }
            }
        }
        Spacer(Modifier.width(10.dp))
        Surface(
            onClick = onSearchClick,
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = colors.bgCard,
            border = BorderStroke(RokBotSize.border, colors.border),
            shadowElevation = 3.dp,
            modifier = Modifier
                .weight(1f)
                .height(48.dp)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.Search,
                    contentDescription = null,
                    tint = colors.textMuted,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = tr("搜索", "Search"),
                    color = colors.textMuted,
                    fontSize = 15.sp
                )
            }
        }
    }
}

@Composable
private fun NewChatChooserModal(
    onDismiss: () -> Unit,
    onNewBot: () -> Unit,
    onNewGroup: () -> Unit,
    onNewSection: () -> Unit
) {
    val colors = RokBotPalette
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(
                text = tr("新建", "New"),
                color = colors.textPrimary,
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 8.dp)
            )
            InsetGroup {
                InsetNavRow(
                    title = tr("新建 Bot", "New Bot"),
                    subtitle = tr("创建一个新的专属 AI 助手", "Create a new personal AI assistant"),
                    leadingIcon = Icons.Rounded.SmartToy,
                    onClick = onNewBot
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("新建群组", "New Group"),
                    subtitle = tr("拉多个 Bot 在同一群聊中协作", "Bring several Bots into one group chat"),
                    leadingIcon = Icons.Rounded.Groups,
                    onClick = onNewGroup
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("新建分组", "New Section"),
                    subtitle = tr("创建自定义 Bot 分组，整理会话列表", "Organize Bots into custom groups"),
                    leadingIcon = Icons.Rounded.CreateNewFolder,
                    onClick = onNewSection
                )
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CreateSectionSheet(
    agents: List<AgentSummary>,
    gatewayUrl: String?,
    existingSection: SidebarSection? = null,
    preselectedAgentIds: List<String> = emptyList(),
    onDismiss: () -> Unit,
    onSave: (name: String, agentIds: List<String>) -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var sectionName by remember(existingSection?.id) { mutableStateOf(existingSection?.name.orEmpty()) }
    val selectedIds = remember(existingSection?.id, preselectedAgentIds) {
        mutableStateListOf<String>().apply { addAll(preselectedAgentIds.distinct()) }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.84f)
                .padding(horizontal = 16.dp)
                .imePadding()
        ) {
            Text(
                text = if (existingSection == null) tr("新建分组", "New Section") else tr("编辑分组", "Edit Section"),
                color = colors.textPrimary,
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp)
            )
            OutlinedTextField(
                value = sectionName,
                onValueChange = { sectionName = it.take(40) },
                label = { Text(tr("分组名称 *", "Section name *")) },
                placeholder = { Text(tr("例如：研发助手、日常效率", "e.g. Engineering, Daily")) },
                singleLine = true,
                shape = RoundedCornerShape(RokBotRadius.input),
                modifier = Modifier.fillMaxWidth()
            )
            SectionLabel(
                tr("选择要包含的 Bot（已选 ${selectedIds.size}）", "Include Bots (${selectedIds.size} selected)"),
                modifier = Modifier.padding(top = 12.dp)
            )
            Surface(
                shape = RoundedCornerShape(RokBotRadius.card),
                color = colors.bgCard,
                border = BorderStroke(RokBotSize.border, colors.border),
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .padding(top = 6.dp)
            ) {
                if (agents.isEmpty()) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text(tr("暂无可选 Bot", "No Bots available"), color = colors.textMuted, fontSize = 14.sp)
                    }
                } else {
                    LazyColumn {
                        items(agents, key = { it.id }) { agent ->
                            val picked = agent.id in selectedIds
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        haptics.tick()
                                        if (picked) selectedIds.remove(agent.id) else selectedIds.add(agent.id)
                                    }
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                AgentAvatar(
                                    agent = agent,
                                    allAgents = agents,
                                    gatewayUrl = gatewayUrl,
                                    size = 38.dp
                                )
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = agent.name.ifBlank { agent.id },
                                        color = colors.textPrimary,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (agent.title.isNotBlank()) {
                                        Text(
                                            text = agent.title,
                                            color = colors.textSecondary,
                                            fontSize = 12.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                                Box(
                                    modifier = Modifier
                                        .size(24.dp)
                                        .clip(CircleShape)
                                        .background(if (picked) colors.blueAccent else colors.bgSurface2),
                                    contentAlignment = Alignment.Center
                                ) {
                                    if (picked) {
                                        Icon(Icons.Rounded.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    val trimmed = sectionName.trim()
                    if (trimmed.isNotEmpty()) onSave(trimmed, selectedIds.toList())
                },
                enabled = sectionName.isNotBlank(),
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
            ) {
                Text(
                    text = if (existingSection == null) tr("创建分组", "Create Section") else tr("保存分组", "Save Section"),
                    fontWeight = FontWeight.SemiBold
                )
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

@Composable
private fun MoveToGroupSheet(
    agent: AgentSummary,
    sections: List<SidebarSection>,
    onDismiss: () -> Unit,
    onSelectSection: (sectionId: String?, sectionName: String?) -> Unit,
    onCreateNewSection: () -> Unit
) {
    val colors = RokBotPalette
    val currentSectionId = sections.find { agent.id in it.agentIds }?.id
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(
                text = tr("移入分组 · ${agent.name}", "Move ${agent.name} to Group"),
                color = colors.textPrimary,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp)
            )
            InsetGroup {
                InsetNavRow(
                    title = tr("其他 Bot（不分组）", "All Bots (Ungrouped)"),
                    leadingIcon = Icons.Rounded.Inbox,
                    trailingIcon = if (currentSectionId == null) Icons.Rounded.Check else null,
                    onClick = { onSelectSection(null, null) }
                )
                sections.forEach { sec ->
                    InsetDivider()
                    InsetNavRow(
                        title = sec.name.ifBlank { sec.id },
                        trailingText = "${sec.agentIds.size}",
                        leadingIcon = Icons.Rounded.Folder,
                        trailingIcon = if (currentSectionId == sec.id) Icons.Rounded.Check else null,
                        onClick = { onSelectSection(sec.id, sec.name) }
                    )
                }
                InsetDivider()
                InsetNavRow(
                    title = tr("新建分组并移入…", "New section & move…"),
                    leadingIcon = Icons.Rounded.CreateNewFolder,
                    titleColor = colors.blueAccent,
                    onClick = onCreateNewSection
                )
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun AgentRowActionSheet(
    agent: AgentSummary,
    isPinned: Boolean,
    isUnread: Boolean,
    currentSectionName: String?,
    onDismiss: () -> Unit,
    onTogglePin: () -> Unit,
    onMoveToGroup: () -> Unit,
    onToggleUnread: () -> Unit,
    onToggleNotify: () -> Unit,
    onHide: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = RokBotPalette
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(
                text = agent.name,
                color = colors.textPrimary,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp)
            )
            InsetGroup {
                InsetNavRow(
                    title = if (isPinned) tr("取消置顶", "Unpin") else tr("置顶", "Pin"),
                    leadingIcon = Icons.Rounded.PushPin,
                    trailingIcon = null,
                    onClick = onTogglePin
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("移入分组", "Move to Group"),
                    trailingText = currentSectionName ?: tr("其他 Bot", "Ungrouped"),
                    leadingIcon = Icons.Rounded.FolderOpen,
                    onClick = onMoveToGroup
                )
                InsetDivider()
                InsetNavRow(
                    title = if (isUnread) tr("标为已读", "Mark read") else tr("标为未读", "Mark unread"),
                    leadingIcon = Icons.Rounded.MarkChatRead,
                    trailingIcon = null,
                    onClick = onToggleUnread
                )
                InsetDivider()
                InsetToggleRow(
                    title = tr("通知", "Notifications"),
                    checked = agent.notifyOnUpdatesEnabled,
                    leadingIcon = Icons.Rounded.NotificationsNone,
                    onCheckedChange = { onToggleNotify() }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("隐藏", "Hide"),
                    leadingIcon = Icons.Rounded.VisibilityOff,
                    trailingIcon = null,
                    onClick = onHide
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("删除", "Delete"),
                    leadingIcon = Icons.Rounded.DeleteOutline,
                    trailingIcon = null,
                    titleColor = colors.danger,
                    onClick = onDelete
                )
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun HomeSearchSheet(
    repository: ChatRepository,
    gatewayUrl: String?,
    onDismiss: () -> Unit,
    onOpenAgent: (String) -> Unit
) {
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var tab by remember { mutableIntStateOf(0) } // 0 = messages, 1 = media
    var agentHits by remember { mutableStateOf<List<SearchAgentHit>>(emptyList()) }
    var mediaHits by remember { mutableStateOf<List<SearchMediaHit>>(emptyList()) }
    var isSearching by remember { mutableStateOf(false) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var searchJob by remember { mutableStateOf<Job?>(null) }
    val state by repository.homeState.collectAsState()

    fun runSearch(q: String) {
        searchJob?.cancel()
        searchJob = scope.launch {
            delay(220)
            if (q.isBlank() && tab == 0) {
                agentHits = emptyList()
                return@launch
            }
            isSearching = true
            searchError = null
            runCatching {
                if (tab == 0) {
                    agentHits = repository.api.searchAgents(q).items
                } else {
                    mediaHits = repository.api.searchMedia(query = q.ifBlank { null }).items
                }
            }.onFailure { err ->
                if (err !is kotlinx.coroutines.CancellationException) {
                    searchError = err.message ?: "error"
                }
            }
            isSearching = false
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.85f)
                .padding(horizontal = 16.dp)
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = {
                    query = it
                    runSearch(it)
                },
                placeholder = { Text(tr("搜索消息或文件…", "Search messages or files…")) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                singleLine = true,
                shape = RoundedCornerShape(RokBotRadius.pill),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = tab == 0,
                    onClick = {
                        tab = 0
                        runSearch(query)
                    },
                    label = { Text(tr("消息", "Messages")) }
                )
                FilterChip(
                    selected = tab == 1,
                    onClick = {
                        tab = 1
                        runSearch(query)
                    },
                    label = { Text(tr("媒体与文件", "Media & Files")) }
                )
            }
            if (isSearching) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp))
            }
            searchError?.let { err ->
                Text(
                    text = tr("搜索失败：$err", "Search failed: $err"),
                    color = colors.danger,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp)
                )
            }
            LazyColumn(modifier = Modifier.weight(1f)) {
                if (tab == 0) {
                    items(agentHits) { hit ->
                        val agent = state.agents.find { it.id == hit.agentId }
                        ListItem(
                            headlineContent = { Text(agent?.name ?: hit.agentId, color = colors.textPrimary) },
                            supportingContent = { Text(hit.snippet, color = colors.textSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis) },
                            modifier = Modifier.clickable { onOpenAgent(hit.agentId) },
                            colors = ListItemDefaults.colors(containerColor = Color.Transparent)
                        )
                    }
                } else {
                    items(mediaHits) { hit ->
                        val agent = state.agents.find { it.id == hit.agentId }
                        ListItem(
                            headlineContent = { Text(hit.fileName, color = colors.textPrimary) },
                            supportingContent = { Text("${agent?.name ?: hit.agentId} · ${hit.kind}", color = colors.textSecondary) },
                            modifier = Modifier.clickable { onOpenAgent(hit.agentId) },
                            colors = ListItemDefaults.colors(containerColor = Color.Transparent)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AccountSwitcherSheet(
    state: HomeUiState,
    onDismiss: () -> Unit,
    onAddNewHost: () -> Unit,
    onSwitched: () -> Unit
) {
    val colors = RokBotPalette
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var switchingId by remember { mutableStateOf<String?>(null) }
    var switchError by remember { mutableStateOf<String?>(null) }
    val accounts = remember {
        runCatching { ConnectionHistory.load(context) }.getOrDefault(emptyList())
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(
                text = tr("切换或添加 Host", "Switch or add Host"),
                color = colors.textPrimary,
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(bottom = 12.dp)
            )
            if (!switchError.isNullOrBlank()) {
                Text(
                    text = switchError.orEmpty(),
                    color = colors.danger,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(bottom = 8.dp)
                )
            }
            InsetGroup {
                accounts.forEachIndexed { idx, entry ->
                    if (idx > 0) InsetDivider()
                    val active = ConnectionHistory.isCurrent(context, entry)
                    InsetNavRow(
                        title = entry.displayName(),
                        subtitle = entry.accountMetaLine(context).ifBlank { entry.address },
                        trailingText = when {
                            switchingId == entry.id -> tr("切换中…", "Switching…")
                            active -> tr("当前", "Active")
                            else -> null
                        },
                        leadingIcon = Icons.Rounded.Dns,
                        trailingIcon = if (active) Icons.Rounded.Check else null,
                        enabled = switchingId == null,
                        onClick = {
                            if (active) {
                                onDismiss()
                            } else {
                                switchingId = entry.id
                                switchError = null
                                scope.launch(kotlinx.coroutines.Dispatchers.IO) {
                                    val res = runCatching { ConnectionHistory.switchTo(context, entry.id) }
                                    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {
                                        switchingId = null
                                        res.onSuccess { onSwitched() }
                                            .onFailure { switchError = it.message ?: "Switch failed" }
                                    }
                                }
                            }
                        }
                    )
                }
                if (accounts.isNotEmpty()) InsetDivider()
                InsetNavRow(
                    title = tr("添加新 Host / 登录其他账号", "Connect New Host"),
                    subtitle = tr("输入 Host 地址与账号密码，或本地 127.0.0.1:18990", "Host URL & username/password, or http://127.0.0.1:18990"),
                    leadingIcon = Icons.Rounded.AddLink,
                    onClick = onAddNewHost
                )
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}
