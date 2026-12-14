package dev.rokbot.app.ui.detail

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AutomationItem
import dev.rokbot.app.data.model.AutomationWebhookCredential
import dev.rokbot.app.data.model.ContextInspectionResponse
import dev.rokbot.app.data.model.ForeverBoxStatus
import dev.rokbot.app.data.model.ModelGetResponse
import dev.rokbot.app.data.model.SkillItem
import dev.rokbot.app.data.model.SkillRevision
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.plugins.PluginSlotHost
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * Formats token counts cleanly so sub-1000 values never collapse to `"0k"`:
 * e.g. `457 / 128K (0%)`, `1.2K / 128K (1%)`, `64K / 128K (50%)`.
 */
internal fun formatContextWindowLabel(usedTokens: Long, contextWindowTokens: Long): String {
    val safeUsed = usedTokens.coerceAtLeast(0L)
    val safeWindow = contextWindowTokens.coerceAtLeast(1L)
    val pct = ((safeUsed.toDouble() / safeWindow.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
    return "${formatCompactTokenCount(safeUsed)} / ${formatCompactTokenCount(safeWindow)} ($pct%)"
}

private fun formatCompactTokenCount(tokens: Long): String = when {
    tokens < 1_000L -> tokens.toString()
    tokens < 1_000_000L -> {
        if (tokens % 1_000L == 0L || tokens >= 10_000L) {
            "${tokens / 1_000L}K"
        } else {
            String.format(java.util.Locale.US, "%.1fK", tokens / 1_000.0)
        }
    }
    else -> {
        if (tokens % 1_000_000L == 0L) {
            "${tokens / 1_000_000L}M"
        } else {
            String.format(java.util.Locale.US, "%.1fM", tokens / 1_000_000.0)
        }
    }
}

private data class CronPreset(
    val cron: String,
    val labelZh: String,
    val labelEn: String
)

private val ROUTINE_CRON_PRESETS: List<CronPreset> = listOf(
    CronPreset("0 9 * * *", "每天", "Daily"),
    CronPreset("0 9 * * 1-5", "工作日", "Weekdays"),
    CronPreset("0 9 * * 1", "每周", "Weekly"),
    CronPreset("0 * * * *", "每小时", "Hourly")
)

internal fun describeRoutineCron(cron: String, isZh: Boolean): String {
    val clean = cron.trim()
    val preset = ROUTINE_CRON_PRESETS.find { it.cron == clean }
    return when {
        preset != null -> if (isZh) "${preset.labelZh} ($clean)" else "${preset.labelEn} ($clean)"
        else -> clean
    }
}

@Composable
fun BotDetailScreen(
    agentId: String,
    repository: ChatRepository,
    gatewayUrl: String?,
    onBack: () -> Unit,
    onOpenChat: (String) -> Unit,
    onOpenAvatarStyle: (String) -> Unit,
    onOpenToolsPermissions: (String) -> Unit,
    onDeleted: () -> Unit
) {
    val homeState by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val effectiveGatewayUrl = remember(gatewayUrl, homeState.savedAccounts, homeState.profile) {
        dev.rokbot.nativeapp.Storage.getGatewayUrl(context)?.takeIf { it.isNotBlank() } ?: gatewayUrl
    }

    val agent = remember(homeState.agents, agentId) {
        homeState.agents.find { it.id == agentId } ?: AgentSummary(id = agentId, name = agentId)
    }
    val globalAvatarStyle = remember(homeState.avatarStyle) {
        BotAvatarStyle.fromId(homeState.avatarStyle)
    }
    val resolvedAvatarStyle = remember(agent.avatarStyle, homeState.avatarStyle) {
        BotAvatarStyle.fromId(agent.avatarStyle?.takeIf { it.isNotBlank() } ?: homeState.avatarStyle)
    }
    val hasCustomPhoto = remember(agent.avatarUrl, agent.avatarDataUrl, agent.avatarVersion, gatewayUrl) {
        !resolveAvatarUrl(agent, gatewayUrl).isNullOrBlank()
    }

    var boxStatus by remember { mutableStateOf<ForeverBoxStatus?>(null) }
    var contextInfo by remember { mutableStateOf<ContextInspectionResponse?>(null) }
    var modelConfig by remember { mutableStateOf<ModelGetResponse?>(null) }
    var automations by remember { mutableStateOf<List<AutomationItem>>(emptyList()) }
    var skills by remember { mutableStateOf<List<SkillItem>>(emptyList()) }

    var showMoreMenu by remember { mutableStateOf(false) }
    var showEditSheet by remember { mutableStateOf(false) }
    var savingProfile by remember { mutableStateOf(false) }
    var avatarEditorTab by remember { mutableStateOf<AvatarEditorTab?>(null) }
    var showInstructionsDialog by remember { mutableStateOf(false) }
    var showRoutinesSheet by remember { mutableStateOf(false) }
    var showSkillsSheet by remember { mutableStateOf(false) }
    var showModelRouteSheet by remember { mutableStateOf(false) }
    var showMembersSheet by remember { mutableStateOf(false) }
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showCompactConfirm by remember { mutableStateOf(false) }
    var ensuringBox by remember { mutableStateOf(false) }
    var compacting by remember { mutableStateOf(false) }
    var duplicating by remember { mutableStateOf(false) }

    fun ok(zh: String, en: String) {
        haptics.confirm()
        context.detailToast(if (isZh) zh else en)
    }

    fun fail(err: Throwable?, zh: String, en: String) {
        haptics.reject()
        val prefix = if (isZh) zh else en
        val detail = err?.detailMessage("")?.takeIf { it.isNotBlank() }
        context.detailToast(if (detail != null) "$prefix: $detail" else prefix, long = true)
    }

    LaunchedEffect(agentId) {
        if (!agent.isGroup) {
            launch { boxStatus = runCatching { repository.api.getForeverBoxStatus(agentId) }.getOrNull() }
            launch { modelConfig = runCatching { repository.api.getModelConfig() }.getOrNull() }
        }
        launch { contextInfo = runCatching { repository.api.getContextInspection(agentId) }.getOrNull() }
        launch { automations = runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(emptyList()) }
        launch { skills = runCatching { repository.api.listAgentSkills(agentId) }.getOrDefault(emptyList()) }
        launch { repository.refreshPluginRuntime(agentId) }
    }

    val pageBg = if (colors.isDark) colors.bgPaper else colors.bgSidebar

    Scaffold(containerColor = pageBg) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp)
            ) {
                Spacer(Modifier.height(64.dp))

                // Hero section (1:1 ref-09-bot-detail.png + direct Tap-Avatar-to-Edit shortcut)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp, bottom = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                val editAvatarDesc = tr("编辑头像", "Edit avatar")
                Box(
                    modifier = Modifier
                        .size(RokBotSize.detailAvatar + 8.dp)
                        .clickable {
                            haptics.tick()
                            avatarEditorTab = if (agent.isGroup || hasCustomPhoto) {
                                AvatarEditorTab.UPLOAD
                            } else {
                                AvatarEditorTab.BOT
                            }
                        }
                        .semantics { contentDescription = editAvatarDesc },
                    contentAlignment = Alignment.Center
                ) {
                    AgentAvatar(
                        agent = agent,
                        allAgents = homeState.agents,
                        gatewayUrl = gatewayUrl,
                        size = RokBotSize.detailAvatar,
                        showRunningDot = false,
                        modifier = Modifier.align(Alignment.Center)
                    )
                }
                Spacer(Modifier.height(14.dp))
                Text(
                    text = agent.name.ifBlank { agent.id },
                    color = colors.textPrimary,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold
                )
                if (agent.title.isNotBlank() || agent.isRunning) {
                    Spacer(Modifier.height(4.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (agent.isRunning) {
                            RunningStatusDot()
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = tr("运行中", "Running"),
                                color = colors.success,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium
                            )
                            if (agent.title.isNotBlank()) {
                                Text(" · ", color = colors.textMuted, fontSize = 15.sp)
                            }
                        }
                        if (agent.title.isNotBlank()) {
                            Text(
                                text = agent.title,
                                color = colors.textSecondary,
                                fontSize = 15.sp
                            )
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                Surface(
                    onClick = { showEditSheet = true },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgSurface2
                ) {
                    Text(
                        text = tr("编辑", "Edit"),
                        color = colors.textPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)
                    )
                }
            }

            // Group Members Card (Groups only)
            if (agent.isGroup) {
                InsetGroup {
                    val memberNames = agent.memberIds.mapNotNull { id ->
                        homeState.agents.find { it.id == id }?.name
                    }
                    InsetNavRow(
                        title = tr("群成员 (${agent.memberIds.size}/6)", "Members (${agent.memberIds.size}/6)"),
                        subtitle = memberNames.joinToString(", ").ifBlank { tr("点击管理成员", "Tap to manage members") },
                        leadingIcon = Icons.Rounded.Groups,
                        onClick = { showMembersSheet = true }
                    )
                }
                Spacer(Modifier.height(12.dp))
            }

            // Section 1: Model & Status (1:1 ref-09-bot-detail.png)
            SectionLabel(tr("模型与状态", "Model & Status"))
            InsetGroup {
                if (!agent.isGroup) {
                    val botOverride = modelConfig?.config?.botRoutes?.get(agentId)
                    val route = botOverride ?: modelConfig?.config?.defaultRoute
                    val profileName = modelConfig?.config?.profiles?.find { it.id == route?.profileId }?.name
                    val modelSubtitle = when {
                        botOverride != null && profileName != null -> profileName
                        profileName != null -> tr("跟随默认 ($profileName)", "Follow default ($profileName)")
                        else -> tr("跟随默认", "Follow default")
                    }
                    InsetNavRow(
                        title = tr("模型", "Model"),
                        subtitle = modelSubtitle,
                        onClick = { showModelRouteSheet = true }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("用量", "Usage"),
                        subtitle = tr("查看 Token 用量与请求统计", "View token usage & requests"),
                        onClick = {
                            runCatching { NativeActivityLauncher.launchUsage(context) }
                                .onFailure { fail(it, "无法打开用量统计", "Couldn't open Usage") }
                        }
                    )
                    InsetDivider()
                }

                // Context Window with exact < 1000 token formatting
                val ctx = contextInfo
                val contextSubtitle = if (ctx != null && ctx.contextWindowTokens > 0L) {
                    formatContextWindowLabel(ctx.usedTokens, ctx.contextWindowTokens)
                } else {
                    tr("查看上下文占用与摘要", "Inspect context usage & summary")
                }
                InsetNavRow(
                    title = tr("上下文窗口", "Context Window"),
                    subtitle = contextSubtitle,
                    onClick = {
                        runCatching { NativeActivityLauncher.launchBotContext(context, agentId, agent.name) }
                            .onFailure { fail(it, "无法打开上下文", "Couldn't open Context") }
                    }
                )
                if (ctx != null && ctx.contextWindowTokens > 0L) {
                    val ratio = (ctx.usedTokens.toFloat() / ctx.contextWindowTokens.toFloat()).coerceIn(0f, 1f)
                    LinearProgressIndicator(
                        progress = { ratio },
                        color = if (ratio > 0.85f) colors.warning else colors.blueAccent,
                        trackColor = colors.bgSurface2,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, end = 16.dp, bottom = 10.dp)
                            .height(4.dp)
                    )
                }

                InsetDivider()

                // Task Progress (ref-09!)
                val taskSubtitle = agent.activeProgress?.summary?.takeIf { it.isNotBlank() }
                    ?: agent.activeProgress?.title?.takeIf { it.isNotBlank() }
                    ?: tr("查看任务进度与后台状态", "View task progress & background status")
                InsetNavRow(
                    title = tr("任务进度", "Task Progress"),
                    subtitle = taskSubtitle,
                    onClick = {
                        runCatching { launchTaskProgressFor(context, agentId, agent.name) }
                            .onFailure { fail(it, "无法打开任务进度", "Couldn't open Task Progress") }
                    }
                )

                if (!agent.isGroup) {
                    InsetDivider()
                    // Proactive Interaction (ref-09!)
                    InsetNavRow(
                        title = tr("主动互动", "Proactive Interaction"),
                        subtitle = tr("配置主动关怀、频率与人设", "Configure proactive check-ins & persona"),
                        onClick = {
                            runCatching { launchProactiveSettingsFor(context, agentId, agent.name) }
                                .onFailure { fail(it, "无法打开主动互动设置", "Couldn't open Proactive Interaction") }
                        }
                    )
                }
            }

            Spacer(Modifier.height(16.dp))

            // Card 2 (ref-09): Library, Computer (non-group), Routines
            InsetGroup {
                InsetNavRow(
                    title = tr("资料库", "Library"),
                    leadingIcon = Icons.Rounded.FolderOpen,
                    onClick = {
                        runCatching { launchLibraryFor(context, agentId, agent.name) }
                            .onFailure { fail(it, "无法打开资料库", "Couldn't open Library") }
                    }
                )
                if (!agent.isGroup) {
                    InsetDivider()
                    val boxLabel = when {
                        ensuringBox -> tr("启动中…", "Starting…")
                        boxStatus?.state == "running" -> tr("运行中", "Running")
                        boxStatus?.state == "starting" -> tr("启动中", "Starting")
                        else -> tr("空闲", "Idle")
                    }
                    InsetNavRow(
                        title = tr("电脑", "Computer"),
                        trailingText = boxLabel,
                        leadingIcon = Icons.Rounded.Computer,
                        enabled = !ensuringBox,
                        onClick = {
                            ensuringBox = true
                            scope.launch {
                                runCatching { repository.api.ensureForeverBox(agentId) }
                                    .onSuccess { st ->
                                        boxStatus = st
                                        haptics.confirm()
                                    }
                                    .onFailure {
                                        fail(it, "电脑启动失败，可在查看器中重试", "Couldn't start computer — retry in viewer")
                                    }
                                ensuringBox = false
                                runCatching { NativeActivityLauncher.launchComputerViewer(context, agentId, agent.name) }
                                    .onFailure { fail(it, "无法打开电脑查看器", "Couldn't open computer viewer") }
                            }
                        }
                    )
                    if (ensuringBox) {
                        LinearProgressIndicator(
                            color = colors.blueAccent,
                            trackColor = colors.bgSurface2,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 16.dp, end = 16.dp, bottom = 10.dp)
                                .height(3.dp)
                        )
                    }
                }
                InsetDivider()
                InsetNavRow(
                    title = tr("例行任务", "Routines"),
                    trailingText = if (automations.isNotEmpty()) "${automations.size}" else null,
                    leadingIcon = Icons.Rounded.Schedule,
                    onClick = { showRoutinesSheet = true }
                )
            }

            Spacer(Modifier.height(16.dp))

            // Card 3 (ref-09): Instructions, Skills, Tools & Permissions, Appearance Style (Bots only)
            InsetGroup {
                InsetNavRow(
                    title = tr("指令", "Instructions"),
                    subtitle = agent.description.takeIf { it.isNotBlank() } ?: tr("点击设置 Bot 人设与指令", "Tap to set instructions"),
                    leadingIcon = Icons.Rounded.Description,
                    onClick = { showInstructionsDialog = true }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("技能", "Skills"),
                    trailingText = if (skills.isNotEmpty()) "${skills.size}" else null,
                    leadingIcon = Icons.Rounded.Psychology,
                    onClick = { showSkillsSheet = true }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("工具与权限", "Tools & Permissions"),
                    leadingIcon = Icons.Rounded.Tune,
                    onClick = { onOpenToolsPermissions(agentId) }
                )
                if (!agent.isGroup) {
                    InsetDivider()
                    InsetNavRow(
                        title = tr("外观样式", "Appearance Style"),
                        trailingText = if (isZh) resolvedAvatarStyle.nameZh else resolvedAvatarStyle.nameEn,
                        leadingIcon = Icons.Rounded.Palette,
                        onClick = {
                            haptics.tick()
                            onOpenAvatarStyle(agentId)
                        }
                    )
                }
            }

            Spacer(Modifier.height(16.dp))

            // Card 4: Compact context & Notifications
            InsetGroup {
                InsetNavRow(
                    title = if (compacting) tr("正在压缩上下文…", "Compacting context…") else tr("立即压缩上下文", "Compact context now"),
                    leadingIcon = Icons.Rounded.Compress,
                    trailingIcon = null,
                    enabled = !compacting,
                    onClick = { showCompactConfirm = true }
                )
                if (compacting) {
                    LinearProgressIndicator(
                        color = colors.blueAccent,
                        trackColor = colors.bgSurface2,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, end = 16.dp, bottom = 10.dp)
                            .height(3.dp)
                    )
                }
                InsetDivider()
                InsetToggleRow(
                    title = tr("通知", "Notifications"),
                    subtitle = tr("当 Bot 完成或等待你时通知", "Get notified when this Bot finishes or is waiting for you"),
                    checked = agent.notifyOnUpdatesEnabled,
                    leadingIcon = Icons.Rounded.NotificationsNone,
                    onCheckedChange = { enabled ->
                        scope.launch {
                            runCatching { repository.setAgentNotify(agentId, enabled) }
                                .onSuccess {
                                    if (enabled) ok("已开启此 Bot 的通知", "Notifications on for this Bot")
                                    else ok("已关闭此 Bot 的通知", "Notifications off for this Bot")
                                }
                                .onFailure { fail(it, "通知设置失败", "Couldn't update notifications") }
                        }
                    }
                )
            }

            Spacer(Modifier.height(16.dp))

            PluginSlotHost(
                slotName = "botDetail.sections",
                repository = repository,
                agentId = agentId
            )

            Spacer(Modifier.height(32.dp))
        }

            // Pinned frosted top header bar: [ < Back | ... More ] matching ref-09-bot-detail.png
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                pageBg,
                                pageBg.copy(alpha = 0.92f),
                                Color.Transparent
                            )
                        )
                    )
                    .padding(horizontal = 16.dp, vertical = 10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    CircleIconButton(
                        icon = Icons.AutoMirrored.Rounded.ArrowBack,
                        contentDescription = tr("返回", "Back"),
                        onClick = onBack
                    )
                    Spacer(Modifier.weight(1f))
                    Box {
                        CircleIconButton(
                            icon = Icons.Rounded.MoreHoriz,
                            contentDescription = tr("更多", "More"),
                            onClick = { showMoreMenu = true }
                        )
                        DropdownMenu(
                            expanded = showMoreMenu,
                            onDismissRequest = { showMoreMenu = false },
                            containerColor = colors.bgCard
                        ) {
                            DropdownMenuItem(
                                text = { Text(tr("编辑资料", "Edit profile")) },
                                leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
                                onClick = {
                                    showMoreMenu = false
                                    showEditSheet = true
                                }
                            )
                            if (!agent.isGroup) {
                                DropdownMenuItem(
                                    text = { Text(tr("复制 Bot", "Duplicate")) },
                                    leadingIcon = { Icon(Icons.Rounded.ContentCopy, contentDescription = null) },
                                    enabled = !duplicating,
                                    onClick = {
                                        showMoreMenu = false
                                        duplicating = true
                                        scope.launch {
                                            runCatching { repository.api.duplicateAgent(agentId) }
                                                .onSuccess { dup ->
                                                    runCatching { repository.refreshHomeFromHost() }
                                                    ok(
                                                        "已复制为「${dup.name.ifBlank { dup.id }}」",
                                                        "Duplicated as \"${dup.name.ifBlank { dup.id }}\""
                                                    )
                                                    if (dup.id.isNotBlank()) onOpenChat(dup.id)
                                                }
                                                .onFailure { fail(it, "复制失败", "Duplicate failed") }
                                            duplicating = false
                                        }
                                    }
                                )
                            }
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        if (agent.isGroup) tr("删除群聊", "Delete group") else tr("删除 Bot", "Delete"),
                                        color = colors.danger
                                    )
                                },
                                leadingIcon = {
                                    Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger)
                                },
                                onClick = {
                                    showMoreMenu = false
                                    showDeleteConfirm = true
                                }
                            )
                        }
                    }
                }
            }
        }
    }

    if (showEditSheet) {
        EditBotProfileSheet(
            agent = agent,
            allAgents = homeState.agents,
            gatewayUrl = gatewayUrl,
            repository = repository,
            saving = savingProfile,
            onDismiss = { showEditSheet = false },
            onOpenAvatarEditor = { tab ->
                avatarEditorTab = tab
            },
            onSave = { draft ->
                savingProfile = true
                scope.launch {
                    runCatching {
                        repository.api.saveBotProfileSingleWrite(
                            agentId = agentId,
                            name = draft.name,
                            title = draft.title,
                            description = draft.description
                        )
                        if (!agent.isGroup && draft.voiceChanged) {
                            repository.api.setVoicePreference(
                                agentId = agentId,
                                voiceId = draft.voiceId,
                                speed = draft.voiceSpeed
                            )
                        }
                        repository.refreshHomeFromHost()
                    }.onSuccess {
                        showEditSheet = false
                        ok("资料已保存", "Profile saved")
                    }.onFailure {
                        fail(it, "保存失败", "Save failed")
                    }
                    savingProfile = false
                }
            }
        )
    }

    avatarEditorTab?.let { initialTab ->
        BotAvatarEditorSheet(
            agent = agent,
            allAgents = homeState.agents,
            gatewayUrl = gatewayUrl,
            globalAvatarStyle = globalAvatarStyle,
            repository = repository,
            initialTab = initialTab,
            onDismiss = { avatarEditorTab = null },
            onSaved = { zh, en ->
                avatarEditorTab = null
                ok(zh, en)
            }
        )
    }

    if (showInstructionsDialog) {
        EditInstructionsDialog(
            initial = agent.description,
            onDismiss = { showInstructionsDialog = false },
            onSave = { desc ->
                showInstructionsDialog = false
                scope.launch {
                    runCatching {
                        repository.api.updateAgent(agentId, description = desc)
                        repository.refreshHomeFromHost()
                    }
                        .onSuccess { ok("指令已保存", "Instructions saved") }
                        .onFailure { fail(it, "指令保存失败", "Couldn't save instructions") }
                }
            }
        )
    }

    if (showRoutinesSheet) {
        RoutinesCrudSheet(
            agentId = agentId,
            gatewayUrl = effectiveGatewayUrl,
            automations = automations,
            repository = repository,
            onAutomationsChanged = { automations = it },
            onDismiss = { showRoutinesSheet = false }
        )
    }

    if (showSkillsSheet) {
        SkillsManagementSheet(
            agentId = agentId,
            skills = skills,
            repository = repository,
            onSkillsChanged = { skills = it },
            onDismiss = { showSkillsSheet = false }
        )
    }

    if (showModelRouteSheet) {
        BotModelRouteSheet(
            agentId = agentId,
            modelConfig = modelConfig,
            onSelectRoute = { profileId ->
                scope.launch {
                    val result = runCatching { repository.api.setBotModelRoute(agentId, profileId) }
                    if (result.getOrDefault(false)) {
                        modelConfig = runCatching { repository.api.getModelConfig() }.getOrNull() ?: modelConfig
                        val name = modelConfig?.config?.profiles?.find { it.id == profileId }?.name
                        if (profileId == null) ok("已改为跟随全局默认模型", "Now following global default")
                        else ok("模型已切换为 ${name ?: profileId}", "Model set to ${name ?: profileId}")
                    } else {
                        fail(result.exceptionOrNull(), "模型切换失败（需管理员或受信任设备）", "Couldn't change model (requires admin trust)")
                    }
                    showModelRouteSheet = false
                }
            },
            onOpenGlobalModels = {
                showModelRouteSheet = false
                runCatching { NativeActivityLauncher.launchModels(context) }
                    .onFailure { fail(it, "无法打开模型设置", "Couldn't open model settings") }
            },
            onDismiss = { showModelRouteSheet = false }
        )
    }

    if (showMembersSheet) {
        GroupMembersPickerSheet(
            allBots = homeState.agents.filter { !it.isGroup },
            allAgents = homeState.agents,
            gatewayUrl = gatewayUrl,
            initialMemberIds = agent.memberIds,
            onDismiss = { showMembersSheet = false },
            onSave = { selected ->
                showMembersSheet = false
                scope.launch {
                    runCatching {
                        repository.api.setGroupMembers(agentId, selected)
                        repository.refreshHomeFromHost()
                    }
                        .onSuccess { ok("群成员已更新（${selected.size} 个）", "Members updated (${selected.size})") }
                        .onFailure { fail(it, "群成员更新失败", "Couldn't update members") }
                }
            }
        )
    }

    if (showCompactConfirm) {
        AlertDialog(
            onDismissRequest = { showCompactConfirm = false },
            containerColor = colors.bgCard,
            title = { Text(tr("立即压缩上下文？", "Compact context now?"), color = colors.textPrimary) },
            text = {
                Text(
                    tr(
                        "将立即对此 Bot 的上下文生成摘要（原始对话记录会保留，会消耗少量模型 Token）。",
                        "Summarizes this Bot's context immediately (the original transcript is kept; uses a few model tokens)."
                    ),
                    color = colors.textSecondary
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    showCompactConfirm = false
                    compacting = true
                    scope.launch {
                        runCatching { repository.api.compactContext(agentId) }
                            .onSuccess {
                                contextInfo = runCatching { repository.api.getContextInspection(agentId) }.getOrNull() ?: contextInfo
                                ok("上下文已压缩", "Context compacted")
                            }
                            .onFailure { fail(it, "压缩失败", "Compaction failed") }
                        compacting = false
                    }
                }) { Text(tr("压缩", "Compact")) }
            },
            dismissButton = {
                TextButton(onClick = { showCompactConfirm = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }

    if (showDeleteConfirm) {
        var deleting by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { if (!deleting) showDeleteConfirm = false },
            containerColor = colors.bgCard,
            title = {
                Text(
                    if (agent.isGroup) tr("删除群聊？", "Delete group?") else tr("删除 Bot？", "Delete Bot?"),
                    color = colors.textPrimary
                )
            },
            text = { Text(tr("将永久删除 ${agent.name}。", "This permanently deletes ${agent.name}."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(enabled = !deleting, onClick = {
                    deleting = true
                    scope.launch {
                        runCatching { repository.deleteAgent(agentId) }
                            .onSuccess {
                                showDeleteConfirm = false
                                ok("已删除 ${agent.name}", "Deleted ${agent.name}")
                                onDeleted()
                            }
                            .onFailure {
                                deleting = false
                                fail(it, "删除失败", "Delete failed")
                            }
                    }
                }) { Text(tr("删除", "Delete"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(enabled = !deleting, onClick = { showDeleteConfirm = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}

@Composable
private fun EditInstructionsDialog(
    initial: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit
) {
    var text by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = RokBotPalette.bgCard,
        title = { Text(tr("指令", "Instructions"), color = RokBotPalette.textPrimary) },
        text = {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it.take(1000) },
                minLines = 5,
                maxLines = 10,
                supportingText = { Text("${text.length}/1000") },
                modifier = Modifier.fillMaxWidth()
            )
        },
        confirmButton = {
            Button(onClick = { onSave(text.trim()) }) { Text(tr("保存", "Save")) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(tr("取消", "Cancel")) }
        }
    )
}

@Composable
private fun GroupMembersPickerSheet(
    allBots: List<AgentSummary>,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    initialMemberIds: List<String>,
    onDismiss: () -> Unit,
    onSave: (List<String>) -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val haptics = rememberRokBotHaptics()
    val selected = remember { mutableStateListOf<String>().apply { addAll(initialMemberIds) } }
    val minRequired = if (allBots.size >= 2) 2 else 1
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .heightIn(max = 600.dp)
                .verticalScroll(rememberScrollState())
                .padding(16.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(tr("群成员（${selected.size}/6）", "Members (${selected.size}/6)"), color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    Text(
                        tr("至少 $minRequired 个，最多 6 个 Bot", "Min $minRequired, max 6 Bots"),
                        color = if (selected.size < minRequired) colors.warning else colors.textMuted,
                        fontSize = 12.sp
                    )
                }
                Button(
                    enabled = selected.size in minRequired..6,
                    onClick = { onSave(selected.toList()) }
                ) { Text(tr("保存", "Save")) }
            }
            Spacer(Modifier.height(10.dp))
            allBots.forEach { bot ->
                val isChecked = bot.id in selected
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            if (!isChecked && selected.size < 6) {
                                haptics.tick()
                                selected.add(bot.id)
                            } else if (!isChecked) {
                                haptics.reject()
                                context.detailToast(if (isZh) "群成员最多 6 个" else "A group can have at most 6 members")
                            } else {
                                haptics.tick()
                                selected.remove(bot.id)
                            }
                        }
                        .padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(
                        checked = isChecked,
                        onCheckedChange = { checked ->
                            if (checked && selected.size < 6) {
                                haptics.tick()
                                selected.add(bot.id)
                            } else if (checked) {
                                haptics.reject()
                                context.detailToast(if (isZh) "群成员最多 6 个" else "A group can have at most 6 members")
                            } else {
                                haptics.tick()
                                selected.remove(bot.id)
                            }
                        }
                    )
                    AgentAvatar(
                        agent = bot,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        size = 34.dp
                    )
                    Spacer(Modifier.width(10.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(bot.name.ifBlank { bot.id }, color = colors.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (bot.title.isNotBlank()) {
                            Text(bot.title, color = colors.textSecondary, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

internal fun buildAbsoluteWebhookUrl(gatewayUrl: String?, pathOrUrl: String): String {
    val clean = pathOrUrl.trim()
    if (clean.startsWith("http://") || clean.startsWith("https://")) return clean
    val base = gatewayUrl?.trim()?.trimEnd('/').orEmpty()
    if (base.isEmpty()) return clean
    val rel = if (clean.startsWith("/")) clean else "/$clean"
    return "$base$rel"
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun RoutinesCrudSheet(
    agentId: String,
    gatewayUrl: String?,
    automations: List<AutomationItem>,
    repository: ChatRepository,
    onAutomationsChanged: (List<AutomationItem>) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    var detailRoutineId by remember { mutableStateOf<String?>(null) }
    var fallbackDetailRoutine by remember { mutableStateOf<AutomationItem?>(null) }
    var editing by remember { mutableStateOf<AutomationItem?>(null) }
    var creating by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<AutomationItem?>(null) }

    // In-flight loading state per routine action
    var togglingIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var runningIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var deletingIds by remember { mutableStateOf<Set<String>>(emptySet()) }

    fun ok(zh: String, en: String) {
        haptics.confirm()
        context.detailToast(if (isZh) zh else en)
    }

    fun fail(err: Throwable?, zh: String, en: String) {
        haptics.reject()
        val detail = err?.detailMessage("")?.takeIf { it.isNotBlank() }
        val prefix = if (isZh) zh else en
        context.detailToast(if (detail != null) "$prefix: $detail" else prefix, long = true)
    }

    fun copyToClipboard(label: String, value: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        cm?.setPrimaryClip(ClipData.newPlainText(label, value))
        ok("已复制 $label", "Copied $label")
    }

    suspend fun refresh(fallback: List<AutomationItem>) {
        val next = runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(fallback)
        onAutomationsChanged(next)
        detailRoutineId?.let { id ->
            next.find { it.id == id }?.let { fallbackDetailRoutine = it }
        }
    }

    val activeDetail = detailRoutineId?.let { id ->
        automations.find { it.id == id } ?: fallbackDetailRoutine?.takeIf { it.id == id }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        if (activeDetail != null) {
            BackHandler {
                detailRoutineId = null
                fallbackDetailRoutine = null
            }
            RoutineDetailContent(
                agentId = agentId,
                gatewayUrl = gatewayUrl,
                routine = activeDetail,
                repository = repository,
                isToggling = activeDetail.id in togglingIds,
                isRunning = activeDetail.id in runningIds,
                isDeleting = activeDetail.id in deletingIds,
                onBack = {
                    detailRoutineId = null
                    fallbackDetailRoutine = null
                },
                onToggleEnabled = { enabled ->
                    togglingIds = togglingIds + activeDetail.id
                    scope.launch {
                        runCatching { repository.api.setAgentAutomationEnabled(agentId, activeDetail.id, enabled) }
                            .onSuccess {
                                fallbackDetailRoutine = activeDetail.copy(enabled = enabled)
                                if (enabled) ok("已启用「${activeDetail.name}」", "Enabled \"${activeDetail.name}\"")
                                else ok("已暂停「${activeDetail.name}」", "Paused \"${activeDetail.name}\"")
                            }
                            .onFailure { fail(it, "切换失败", "Couldn't update routine") }
                        refresh(automations)
                        togglingIds = togglingIds - activeDetail.id
                    }
                },
                onTestRun = {
                    runningIds = runningIds + activeDetail.id
                    scope.launch {
                        runCatching { repository.api.runAgentAutomationNow(agentId, activeDetail.id) }
                            .onSuccess { ok("已触发执行「${activeDetail.name}」", "Triggered \"${activeDetail.name}\"") }
                            .onFailure { fail(it, "触发失败", "Run failed") }
                        refresh(automations)
                        runningIds = runningIds - activeDetail.id
                    }
                },
                onEdit = { editing = activeDetail },
                onDelete = { pendingDelete = activeDetail },
                onCopy = ::copyToClipboard
            )
        } else {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 600.dp)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = tr("例行任务", "Routines"),
                        color = colors.textPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = { creating = true },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(tr("新建", "Add"))
                    }
                }

                if (automations.isEmpty()) {
                    Text(
                        tr("暂无例行任务", "No routines configured"),
                        color = colors.textMuted,
                        modifier = Modifier.padding(vertical = 20.dp)
                    )
                } else {
                    automations.forEach { auto ->
                        val isToggling = auto.id in togglingIds
                        val isRunning = auto.id in runningIds
                        val isDeleting = auto.id in deletingIds
                        val isRowBusy = isToggling || isRunning || isDeleting
                        val isWebhook = auto.triggerType.equals("webhook", ignoreCase = true)
                        val scheduleLabel = if (isWebhook) {
                            tr("当 Webhook 被触发时", "When webhook is triggered")
                        } else {
                            describeRoutineCron(auto.cron, isZh)
                        }

                        InsetGroup {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        haptics.tick()
                                        fallbackDetailRoutine = auto
                                        detailRoutineId = auto.id
                                    }
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (isWebhook) Icons.Rounded.Public else Icons.Rounded.Schedule,
                                    contentDescription = null,
                                    tint = if (auto.enabled) colors.blueAccent else colors.textMuted,
                                    modifier = Modifier.size(20.dp)
                                )
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = auto.name,
                                        color = colors.textPrimary,
                                        fontSize = 15.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Spacer(Modifier.height(2.dp))
                                    Text(
                                        text = "$scheduleLabel · ${auto.prompt}",
                                        color = colors.textSecondary,
                                        fontSize = 12.5.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Spacer(Modifier.width(8.dp))
                                RokBotSwitch(
                                    checked = auto.enabled,
                                    enabled = !isRowBusy,
                                    onCheckedChange = { enabled ->
                                        togglingIds = togglingIds + auto.id
                                        scope.launch {
                                            runCatching { repository.api.setAgentAutomationEnabled(agentId, auto.id, enabled) }
                                                .onSuccess {
                                                    if (enabled) ok("已启用「${auto.name}」", "Enabled \"${auto.name}\"")
                                                    else ok("已暂停「${auto.name}」", "Paused \"${auto.name}\"")
                                                }
                                                .onFailure { fail(it, "切换失败", "Couldn't update routine") }
                                            refresh(automations)
                                            togglingIds = togglingIds - auto.id
                                        }
                                    }
                                )
                                Spacer(Modifier.width(4.dp))
                                Icon(
                                    imageVector = Icons.Rounded.ChevronRight,
                                    contentDescription = null,
                                    tint = colors.textMuted,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                            if (isRowBusy) {
                                LinearProgressIndicator(
                                    color = colors.blueAccent,
                                    trackColor = colors.bgSurface2,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 16.dp)
                                        .height(2.dp)
                                )
                            }
                        }
                    }
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }

    pendingDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            containerColor = colors.bgCard,
            title = { Text(tr("删除例行任务？", "Delete routine?"), color = colors.textPrimary) },
            text = { Text(tr("将删除「${target.name}」。", "\"${target.name}\" will be removed."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    pendingDelete = null
                    deletingIds = deletingIds + target.id
                    scope.launch {
                        runCatching { repository.api.deleteAgentAutomation(agentId, target.id) }
                            .onSuccess {
                                ok("已删除「${target.name}」", "Deleted \"${target.name}\"")
                                if (detailRoutineId == target.id) {
                                    detailRoutineId = null
                                    fallbackDetailRoutine = null
                                }
                                refresh(automations.filterNot { it.id == target.id })
                            }
                            .onFailure { fail(it, "删除失败", "Delete failed") }
                        deletingIds = deletingIds - target.id
                    }
                }) { Text(tr("删除", "Delete"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { pendingDelete = null }) { Text(tr("取消", "Cancel")) }
            }
        )
    }

    if (creating || editing != null) {
        val target = editing
        val initialTrigger = target?.triggerType?.trim()?.lowercase()?.takeIf { it == "webhook" } ?: "cron"
        var name by remember(target) { mutableStateOf(target?.name ?: "") }
        var triggerType by remember(target) { mutableStateOf(initialTrigger) }
        var cron by remember(target) { mutableStateOf(target?.cron?.takeIf { it.isNotBlank() } ?: "0 9 * * *") }
        var prompt by remember(target) { mutableStateOf(target?.prompt ?: "") }
        var saving by remember(target) { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { if (!saving) { creating = false; editing = null } },
            containerColor = colors.bgCard,
            title = { Text(if (target == null) tr("新建例行任务", "New Routine") else tr("编辑例行任务", "Edit Routine"), color = colors.textPrimary) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text(tr("名称 *", "Name *")) },
                        singleLine = true,
                        enabled = !saving,
                        modifier = Modifier.fillMaxWidth()
                    )

                    RokBotSegmentedTabs(
                        items = listOf("cron", "webhook"),
                        selectedIndex = if (triggerType == "webhook") 1 else 0,
                        onSelect = { idx ->
                            if (!saving) {
                                triggerType = if (idx == 1) "webhook" else "cron"
                            }
                        },
                        labelProvider = { mode ->
                            if (mode == "webhook") {
                                if (isZh) "Webhook 触发" else "Webhook Trigger"
                            } else {
                                if (isZh) "定时计划" else "Schedule"
                            }
                        }
                    )

                    if (triggerType == "cron") {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            ROUTINE_CRON_PRESETS.forEach { preset ->
                                val selected = cron.trim() == preset.cron
                                Surface(
                                    onClick = {
                                        if (!saving) {
                                            haptics.tick()
                                            cron = preset.cron
                                        }
                                    },
                                    shape = RoundedCornerShape(RokBotRadius.pill),
                                    color = if (selected) colors.accent else colors.bgSurface2,
                                    border = null,
                                    shadowElevation = 0.dp,
                                    tonalElevation = 0.dp
                                ) {
                                    Text(
                                        text = if (isZh) preset.labelZh else preset.labelEn,
                                        color = if (selected) colors.accentText else colors.textPrimary,
                                        fontSize = 12.sp,
                                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                    )
                                }
                            }
                        }
                        OutlinedTextField(
                            value = cron,
                            onValueChange = { cron = it },
                            label = { Text("Cron (e.g. 0 9 * * *)") },
                            singleLine = true,
                            enabled = !saving,
                            modifier = Modifier.fillMaxWidth()
                        )
                    } else {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.bgSurface2,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(Icons.Rounded.Public, contentDescription = null, tint = colors.blueAccent, modifier = Modifier.size(18.dp))
                                Text(
                                    text = tr(
                                        "创建后将自动生成专属 Webhook 地址与 Bearer 密钥。",
                                        "A dedicated Webhook URL and Bearer secret will be generated."
                                    ),
                                    color = colors.textSecondary,
                                    fontSize = 12.sp
                                )
                            }
                        }
                    }

                    OutlinedTextField(
                        value = prompt,
                        onValueChange = { prompt = it },
                        label = { Text(tr("指令 / 提示词 *", "Instructions *")) },
                        minLines = 3,
                        enabled = !saving,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (saving) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = name.isNotBlank() && prompt.isNotBlank() && (triggerType == "webhook" || cron.isNotBlank()) && !saving,
                    onClick = {
                        saving = true
                        val effectiveCron = if (triggerType == "webhook") "" else cron.trim()
                        scope.launch {
                            runCatching {
                                if (target == null) {
                                    repository.api.createAgentAutomation(
                                        agentId = agentId,
                                        name = name.trim(),
                                        cron = effectiveCron,
                                        prompt = prompt.trim(),
                                        triggerType = triggerType
                                    )
                                } else {
                                    repository.api.updateAgentAutomation(
                                        agentId = agentId,
                                        automationId = target.id,
                                        name = name.trim(),
                                        cron = effectiveCron,
                                        prompt = prompt.trim(),
                                        enabled = target.enabled,
                                        triggerType = triggerType
                                    )
                                }
                            }.onSuccess { resultItem ->
                                if (target == null) ok("已创建「${name.trim()}」", "Created \"${name.trim()}\"")
                                else ok("已保存「${name.trim()}」", "Saved \"${name.trim()}\"")
                                if (target == null && (triggerType == "webhook" || resultItem.triggerType == "webhook")) {
                                    fallbackDetailRoutine = resultItem.copy(
                                        triggerType = resultItem.triggerType.ifBlank { triggerType }
                                    )
                                    detailRoutineId = resultItem.id
                                } else if (detailRoutineId == resultItem.id) {
                                    fallbackDetailRoutine = resultItem
                                }
                                refresh(automations)
                                creating = false
                                editing = null
                            }.onFailure { err ->
                                fail(err, "保存失败", "Save failed")
                            }
                            saving = false
                        }
                    }
                ) { Text(tr("保存", "Save")) }
            },
            dismissButton = {
                TextButton(enabled = !saving, onClick = { creating = false; editing = null }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}

@Composable
private fun RoutineDetailContent(
    agentId: String,
    gatewayUrl: String?,
    routine: AutomationItem,
    repository: ChatRepository,
    isToggling: Boolean,
    isRunning: Boolean,
    isDeleting: Boolean,
    onBack: () -> Unit,
    onToggleEnabled: (Boolean) -> Unit,
    onTestRun: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onCopy: (label: String, value: String) -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val isWebhook = routine.triggerType.equals("webhook", ignoreCase = true)
    val isBusy = isToggling || isRunning || isDeleting

    var credential by remember(routine.id, isWebhook) { mutableStateOf<AutomationWebhookCredential?>(null) }
    var credLoading by remember(routine.id, isWebhook) { mutableStateOf(false) }
    var credError by remember(routine.id, isWebhook) { mutableStateOf<String?>(null) }
    var showSecret by remember(routine.id) { mutableStateOf(false) }
    var showHeader by remember(routine.id) { mutableStateOf(false) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(routine.id, isWebhook, reloadKey) {
        if (isWebhook) {
            credLoading = true
            credError = null
            runCatching { repository.api.getAutomationWebhookCredential(agentId, routine.id) }
                .onSuccess { credential = it }
                .onFailure { credError = it.message ?: if (isZh) "无法获取 Webhook 凭据" else "Couldn't load webhook credentials" }
            credLoading = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(max = 640.dp)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Header with Back + Title
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack, modifier = Modifier.size(36.dp)) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = tr("返回", "Back"),
                    tint = colors.textPrimary
                )
            }
            Spacer(Modifier.width(6.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = routine.name,
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = if (routine.enabled) tr("运行中", "Active") else tr("已暂停", "Paused"),
                    color = if (routine.enabled) colors.success else colors.textMuted,
                    fontSize = 12.sp
                )
            }
        }

        // Active Toggle
        InsetGroup {
            InsetToggleRow(
                title = tr("启用", "Active"),
                subtitle = if (routine.enabled) tr("任务处于激活状态", "Routine is active") else tr("任务已暂停触发", "Routine is paused"),
                checked = routine.enabled,
                enabled = !isBusy,
                onCheckedChange = onToggleEnabled
            )
        }

        // Instructions (指令)
        SectionLabel(tr("指令", "Instructions"))
        InsetGroup {
            Text(
                text = routine.prompt.ifBlank { "—" },
                color = colors.textPrimary,
                fontSize = 14.sp,
                lineHeight = 20.sp,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp)
            )
        }

        // When it runs (何时运行)
        SectionLabel(tr("何时运行", "When it runs"))
        InsetGroup {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = if (isWebhook) Icons.Rounded.Public else Icons.Rounded.Schedule,
                    contentDescription = null,
                    tint = colors.blueAccent,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (isWebhook) {
                            tr("当 Webhook 被触发时", "When webhook is triggered")
                        } else {
                            describeRoutineCron(routine.cron, isZh)
                        },
                        color = colors.textPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium
                    )
                    if (!routine.lastStatus.isNullOrBlank()) {
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = tr("上次状态：${routine.lastStatus}", "Last status: ${routine.lastStatus}"),
                            color = colors.textMuted,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }

        // Conditional Webhook section ONLY when triggerType == "webhook"
        if (isWebhook) {
            SectionLabel("Webhook")
            InsetGroup {
                if (credLoading && credential == null) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text(tr("正在加载 Webhook 凭据…", "Loading webhook credentials…"), color = colors.textSecondary, fontSize = 13.sp)
                    }
                } else if (credError != null && credential == null) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(credError.orEmpty(), color = colors.danger, fontSize = 13.sp, modifier = Modifier.weight(1f))
                        TextButton(onClick = { reloadKey++ }) {
                            Text(tr("重试", "Retry"), color = colors.blueAccent)
                        }
                    }
                } else if (credential != null) {
                    val cred = credential!!
                    val fullPostUrl = buildAbsoluteWebhookUrl(gatewayUrl, cred.resolvedUrl)
                    val rawKey = cred.resolvedKey
                    val rawHeader = cred.resolvedHeader

                    // POST 到
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, top = 12.dp, end = 8.dp, bottom = 12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(tr("POST 到", "POST to"), color = colors.textSecondary, fontSize = 12.sp)
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = fullPostUrl,
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        IconButton(onClick = { onCopy(if (isZh) "Webhook 地址" else "POST URL", fullPostUrl) }) {
                            Icon(Icons.Rounded.ContentCopy, contentDescription = tr("复制", "Copy"), tint = colors.blueAccent, modifier = Modifier.size(18.dp))
                        }
                    }

                    InsetDivider()

                    // 密钥
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, top = 10.dp, end = 8.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(tr("密钥", "Secret"), color = colors.textSecondary, fontSize = 12.sp)
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = if (showSecret) rawKey else "••••••••••••••••••••",
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                fontFamily = FontFamily.Monospace,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        IconButton(onClick = { showSecret = !showSecret }) {
                            Icon(
                                imageVector = if (showSecret) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = tr("显示/隐藏", "Show/hide"),
                                tint = colors.textSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        IconButton(onClick = { onCopy(if (isZh) "密钥" else "Secret", rawKey) }) {
                            Icon(Icons.Rounded.ContentCopy, contentDescription = tr("复制", "Copy"), tint = colors.blueAccent, modifier = Modifier.size(18.dp))
                        }
                    }

                    InsetDivider()

                    // 标头 (Authorization: Bearer <key>)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, top = 10.dp, end = 8.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(tr("标头", "Header"), color = colors.textSecondary, fontSize = 12.sp)
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = if (showHeader) rawHeader else "Authorization: Bearer ••••••••••••••••",
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                fontFamily = FontFamily.Monospace,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        IconButton(onClick = { showHeader = !showHeader }) {
                            Icon(
                                imageVector = if (showHeader) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = tr("显示/隐藏", "Show/hide"),
                                tint = colors.textSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        IconButton(onClick = { onCopy(if (isZh) "Authorization 标头" else "Header", rawHeader) }) {
                            Icon(Icons.Rounded.ContentCopy, contentDescription = tr("复制", "Copy"), tint = colors.blueAccent, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
            Text(
                text = tr(
                    "向以上地址发送 HTTP POST 请求并携带 Authorization: Bearer <密钥> 标头即可触发此例行任务。",
                    "Send an HTTP POST request to the URL above with the Authorization: Bearer <key> header to trigger this routine."
                ),
                color = colors.textMuted,
                fontSize = 12.sp,
                lineHeight = 16.sp,
                modifier = Modifier.padding(horizontal = 4.dp)
            )
        }

        // Bottom action bar: 暂停/恢复 · 测试 · 编辑 · 删除
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedButton(
                enabled = !isBusy,
                onClick = { onToggleEnabled(!routine.enabled) },
                shape = RoundedCornerShape(RokBotRadius.pill),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Text(
                    if (routine.enabled) tr("暂停", "Pause") else tr("恢复", "Resume"),
                    fontSize = 12.5.sp
                )
            }
            OutlinedButton(
                enabled = !isBusy,
                onClick = onTestRun,
                shape = RoundedCornerShape(RokBotRadius.pill),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                if (isRunning) {
                    CircularProgressIndicator(modifier = Modifier.size(13.dp), strokeWidth = 1.8.dp)
                    Spacer(Modifier.width(5.dp))
                }
                Text(if (isRunning) tr("测试中…", "Testing…") else tr("测试", "Test"), fontSize = 12.5.sp)
            }
            OutlinedButton(
                enabled = !isBusy,
                onClick = onEdit,
                shape = RoundedCornerShape(RokBotRadius.pill),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Text(tr("编辑", "Edit"), fontSize = 12.5.sp)
            }
            Spacer(Modifier.weight(1f))
            TextButton(
                enabled = !isBusy,
                onClick = onDelete,
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
            ) {
                Text(
                    if (isDeleting) tr("删除中…", "Deleting…") else tr("删除", "Delete"),
                    color = if (isBusy) colors.textMuted else colors.danger,
                    fontSize = 12.5.sp
                )
            }
        }
        Spacer(Modifier.height(18.dp))
    }
}

@Composable
private fun SkillsManagementSheet(
    agentId: String,
    skills: List<SkillItem>,
    repository: ChatRepository,
    onSkillsChanged: (List<SkillItem>) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    var activeSkill by remember { mutableStateOf<SkillItem?>(null) }
    var creating by remember { mutableStateOf(false) }
    var editName by remember { mutableStateOf("") }
    var editDesc by remember { mutableStateOf("") }
    var editContent by remember { mutableStateOf("") }
    var revisions by remember { mutableStateOf<List<SkillRevision>>(emptyList()) }
    var saving by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf<SkillItem?>(null) }

    fun ok(zh: String, en: String) {
        haptics.confirm()
        context.detailToast(if (isZh) zh else en)
    }

    fun fail(err: Throwable?, zh: String, en: String) {
        haptics.reject()
        val detail = err?.detailMessage("")?.takeIf { it.isNotBlank() }
        val prefix = if (isZh) zh else en
        context.detailToast(if (detail != null) "$prefix: $detail" else prefix, long = true)
    }

    suspend fun refresh(fallback: List<SkillItem>) {
        onSkillsChanged(runCatching { repository.api.listAgentSkills(agentId) }.getOrDefault(fallback))
    }

    fun closeEditor() {
        activeSkill = null
        creating = false
        revisions = emptyList()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 560.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(
                    tr("技能与工作流", "Skills & Workflows"),
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                Button(
                    onClick = {
                        editName = ""
                        editDesc = ""
                        editContent = ""
                        revisions = emptyList()
                        activeSkill = null
                        creating = true
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(tr("新建", "New"))
                }
            }
            if (skills.isEmpty()) {
                Text(tr("暂无关联技能，点击「新建」添加", "No skills yet — tap New to add one"), color = colors.textMuted, modifier = Modifier.padding(vertical = 20.dp))
            } else {
                InsetGroup {
                    skills.forEachIndexed { idx, skill ->
                        if (idx > 0) InsetDivider()
                        InsetNavRow(
                            title = skill.name,
                            subtitle = skill.description?.takeIf { it.isNotBlank() } ?: tr("点击查看、编辑或回滚版本", "Tap to edit or restore revisions"),
                            leadingIcon = Icons.Rounded.Psychology,
                            onClick = {
                                creating = false
                                activeSkill = skill
                                editName = skill.name
                                editDesc = skill.description.orEmpty()
                                editContent = skill.content
                                revisions = emptyList()
                                scope.launch {
                                    revisions = runCatching { repository.api.getSkillRevisions(skill.id) }.getOrDefault(emptyList())
                                }
                            }
                        )
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
        }
    }

    if (creating || activeSkill != null) {
        val skill = activeSkill
        AlertDialog(
            onDismissRequest = { if (!saving) closeEditor() },
            containerColor = colors.bgCard,
            title = { Text(if (skill == null) tr("新建技能", "New Skill") else skill.name, color = colors.textPrimary) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedTextField(
                        value = editName,
                        onValueChange = { editName = it },
                        label = { Text(tr("名称 *", "Name *")) },
                        singleLine = true,
                        enabled = !saving,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editDesc,
                        onValueChange = { editDesc = it },
                        label = { Text(tr("简介", "Description")) },
                        singleLine = true,
                        enabled = !saving,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editContent,
                        onValueChange = { editContent = it },
                        label = { Text(tr("技能指令内容", "Skill Instructions")) },
                        minLines = 4,
                        maxLines = 8,
                        enabled = !saving,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (saving) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    if (skill != null && revisions.isNotEmpty()) {
                        Text(tr("历史版本", "Revisions"), color = colors.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        revisions.take(3).forEach { rev ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(rev.summary.ifBlank { rev.id }, color = colors.textSecondary, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                TextButton(enabled = !saving, onClick = {
                                    scope.launch {
                                        val restored = runCatching { repository.api.restoreSkillRevision(skill.id, rev.id) }.getOrDefault(false)
                                        if (restored) {
                                            editContent = rev.content
                                            revisions = runCatching { repository.api.getSkillRevisions(skill.id) }.getOrDefault(revisions)
                                            refresh(skills)
                                            ok("已恢复版本", "Revision restored")
                                        } else {
                                            fail(null, "恢复版本失败", "Couldn't restore revision")
                                        }
                                    }
                                }) {
                                    Text(tr("恢复", "Restore"), fontSize = 12.sp)
                                }
                            }
                        }
                    }
                    if (skill != null) {
                        TextButton(
                            enabled = !saving,
                            onClick = { confirmDelete = skill },
                            modifier = Modifier.align(Alignment.Start)
                        ) {
                            Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(tr("删除技能", "Delete skill"), color = colors.danger)
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = editName.isNotBlank() && !saving,
                    onClick = {
                        saving = true
                        scope.launch {
                            val name = editName.trim()
                            runCatching {
                                if (skill == null) {
                                    repository.api.createLocalSkill(context, agentId, name, editDesc.trim(), editContent)
                                } else {
                                    repository.api.updateLocalSkill(context, skill.id, name, editDesc.trim(), editContent)
                                }
                            }.onSuccess {
                                refresh(skills)
                                if (skill == null) ok("已创建技能「$name」", "Created skill \"$name\"")
                                else ok("已保存「$name」", "Saved \"$name\"")
                                closeEditor()
                            }.onFailure {
                                fail(it, "保存失败", "Save failed")
                            }
                            saving = false
                        }
                    }
                ) { Text(tr("保存", "Save")) }
            },
            dismissButton = {
                TextButton(enabled = !saving, onClick = { closeEditor() }) { Text(tr("关闭", "Close")) }
            }
        )
    }

    confirmDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { confirmDelete = null },
            containerColor = colors.bgCard,
            title = { Text(tr("删除技能？", "Delete skill?"), color = colors.textPrimary) },
            text = { Text(tr("「${target.name}」及其历史版本将被删除。", "\"${target.name}\" and its revisions will be removed."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = null
                    saving = true
                    scope.launch {
                        runCatching { repository.api.deleteLocalSkill(context, target.id) }
                            .onSuccess {
                                refresh(skills.filterNot { it.id == target.id })
                                ok("已删除「${target.name}」", "Deleted \"${target.name}\"")
                                closeEditor()
                            }
                            .onFailure { fail(it, "删除失败", "Delete failed") }
                        saving = false
                    }
                }) { Text(tr("删除", "Delete"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = null }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}

@Composable
private fun BotModelRouteSheet(
    agentId: String,
    modelConfig: ModelGetResponse?,
    onSelectRoute: (String?) -> Unit,
    onOpenGlobalModels: () -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val cfg = modelConfig?.config
    val currentBotRoute = cfg?.botRoutes?.get(agentId)?.profileId
    val profiles = cfg?.profiles.orEmpty()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 600.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(tr("当前 Bot 模型路由", "Model Route for This Bot"), color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            if (modelConfig == null) {
                Text(
                    tr("无法读取模型配置，请检查 Host 连接后重试。", "Couldn't load model config — check the Host connection and retry."),
                    color = colors.textMuted,
                    fontSize = 13.sp
                )
            }
            InsetGroup {
                InsetNavRow(
                    title = tr("跟随全局默认", "Follow Global Default"),
                    subtitle = profiles.find { it.id == cfg?.defaultRoute?.profileId }?.let { "${it.name} · ${it.model}" },
                    trailingIcon = if (currentBotRoute == null) Icons.Rounded.Check else null,
                    onClick = { onSelectRoute(null) }
                )
                profiles.forEach { profile ->
                    InsetDivider()
                    InsetNavRow(
                        title = profile.name,
                        subtitle = "${profile.providerId} · ${profile.model}",
                        trailingIcon = if (currentBotRoute == profile.id) Icons.Rounded.Check else null,
                        onClick = { onSelectRoute(profile.id) }
                    )
                }
            }
            OutlinedButton(
                onClick = onOpenGlobalModels,
                shape = RoundedCornerShape(RokBotRadius.pill),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Rounded.Settings, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(tr("打开全局模型与 API 配置", "Open Global Model Settings"))
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}
