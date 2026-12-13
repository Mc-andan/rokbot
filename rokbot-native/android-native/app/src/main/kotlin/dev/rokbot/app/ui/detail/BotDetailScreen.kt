package dev.rokbot.app.ui.detail

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AutomationItem
import dev.rokbot.app.data.model.ContextInspectionResponse
import dev.rokbot.app.data.model.ForeverBoxStatus
import dev.rokbot.app.data.model.ModelGetResponse
import dev.rokbot.app.data.model.SkillItem
import dev.rokbot.app.data.model.SkillRevision
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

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

    val agent = remember(homeState.agents, agentId) {
        homeState.agents.find { it.id == agentId } ?: AgentSummary(id = agentId, name = agentId)
    }
    val resolvedAvatarStyle = remember(agent.avatarStyle, homeState.avatarStyle) {
        BotAvatarStyle.fromId(agent.avatarStyle ?: homeState.avatarStyle)
    }

    var boxStatus by remember { mutableStateOf<ForeverBoxStatus?>(null) }
    var contextInfo by remember { mutableStateOf<ContextInspectionResponse?>(null) }
    var modelConfig by remember { mutableStateOf<ModelGetResponse?>(null) }
    var automations by remember { mutableStateOf<List<AutomationItem>>(emptyList()) }
    var skills by remember { mutableStateOf<List<SkillItem>>(emptyList()) }

    var showMoreMenu by remember { mutableStateOf(false) }
    var showEditSheet by remember { mutableStateOf(false) }
    var savingProfile by remember { mutableStateOf(false) }
    var showInstructionsDialog by remember { mutableStateOf(false) }
    var showAvatarSheet by remember { mutableStateOf(false) }
    var showAiAvatarDialog by remember { mutableStateOf(false) }
    var showRoutinesSheet by remember { mutableStateOf(false) }
    var showSkillsSheet by remember { mutableStateOf(false) }
    var showModelRouteSheet by remember { mutableStateOf(false) }
    var showMembersSheet by remember { mutableStateOf(false) }
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showCompactConfirm by remember { mutableStateOf(false) }
    var avatarBusy by remember { mutableStateOf(false) }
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

    fun handlePickedAvatarUri(uri: Uri?) {
        if (uri == null) {
            context.detailToast(if (isZh) "未选择照片" else "No photo selected")
            return
        }
        scope.launch {
            avatarBusy = true
            val decoded = withContext(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openInputStream(uri)?.use { inp ->
                        val bmp = BitmapFactory.decodeStream(inp) ?: return@use null
                        val side = minOf(bmp.width, bmp.height).coerceAtLeast(1)
                        val x = ((bmp.width - side) / 2).coerceAtLeast(0)
                        val y = ((bmp.height - side) / 2).coerceAtLeast(0)
                        val square = Bitmap.createBitmap(bmp, x, y, side, side)
                        val scaled = Bitmap.createScaledBitmap(square, 256, 256, true)
                        val out = ByteArrayOutputStream()
                        scaled.compress(Bitmap.CompressFormat.PNG, 95, out)
                        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    }
                }
            }
            val b64 = decoded.getOrNull()
            if (b64.isNullOrBlank()) {
                avatarBusy = false
                fail(decoded.exceptionOrNull(), "无法读取所选照片", "Couldn't read that photo")
                return@launch
            }
            runCatching {
                val updated = repository.api.setAgentAvatarBytes(agentId, b64)
                repository.updateAgentAvatarLocal(agentId, updated)
                repository.refreshHomeFromHost()
            }.onSuccess {
                ok("头像已更新", "Avatar updated")
            }.onFailure {
                fail(it, "头像上传失败", "Avatar upload failed")
            }
            avatarBusy = false
        }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        handlePickedAvatarUri(uri)
    }
    val legacyImagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        handlePickedAvatarUri(uri)
    }

    LaunchedEffect(agentId) {
        if (!agent.isGroup) {
            launch { boxStatus = runCatching { repository.api.getForeverBoxStatus(agentId) }.getOrNull() }
            launch { modelConfig = runCatching { repository.api.getModelConfig() }.getOrNull() }
        }
        launch { contextInfo = runCatching { repository.api.getContextInspection(agentId) }.getOrNull() }
        launch { automations = runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(emptyList()) }
        launch { skills = runCatching { repository.api.listAgentSkills(agentId) }.getOrDefault(emptyList()) }
    }

    Scaffold(containerColor = colors.bgPaper) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
        ) {
            // Top bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 10.dp),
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
                                            ok("已复制为「${dup.name.ifBlank { dup.id }}」", "Duplicated as \"${dup.name.ifBlank { dup.id }}\"")
                                            if (dup.id.isNotBlank()) onOpenChat(dup.id)
                                        }
                                        .onFailure { fail(it, "复制失败", "Duplicate failed") }
                                    duplicating = false
                                }
                            }
                        )
                        DropdownMenuItem(
                            text = { Text(tr("更换头像", "Change avatar")) },
                            leadingIcon = { Icon(Icons.Rounded.Face, contentDescription = null) },
                            onClick = {
                                showMoreMenu = false
                                showAvatarSheet = true
                            }
                        )
                        DropdownMenuItem(
                            text = { Text(tr("删除 Bot", "Delete"), color = colors.danger) },
                            leadingIcon = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger) },
                            onClick = {
                                showMoreMenu = false
                                showDeleteConfirm = true
                            }
                        )
                    }
                }
            }

            // Hero section
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(
                    modifier = Modifier
                        .size(RokBotSize.detailAvatar + 12.dp)
                        .clickable(enabled = !avatarBusy) {
                            haptics.tick()
                            showAvatarSheet = true
                        }
                        .semantics { contentDescription = if (isZh) "更换头像" else "Change avatar" },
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
                    if (avatarBusy) {
                        Box(
                            modifier = Modifier
                                .size(RokBotSize.detailAvatar)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.35f)),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator(color = Color.White, strokeWidth = 2.5.dp, modifier = Modifier.size(28.dp))
                        }
                    }
                    // Unclipped bottom-right camera / edit badge
                    Surface(
                        shape = CircleShape,
                        color = colors.bgCard,
                        border = BorderStroke(1.dp, colors.border),
                        shadowElevation = 3.dp,
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(2.dp)
                            .size(30.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.PhotoCamera,
                                contentDescription = null,
                                tint = colors.textPrimary,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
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
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.Edit, contentDescription = null, tint = colors.textPrimary, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = tr("编辑", "Edit"),
                            color = colors.textPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            // Card 1: Routines, Library, Computer
            InsetGroup {
                InsetNavRow(
                    title = tr("例行任务", "Routines"),
                    trailingText = if (automations.isNotEmpty()) "${automations.size}" else null,
                    leadingIcon = Icons.Rounded.Schedule,
                    onClick = { showRoutinesSheet = true }
                )
                InsetDivider()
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
            }

            Spacer(Modifier.height(14.dp))

            // Group Members card (replaces Model card for groups)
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
                Spacer(Modifier.height(14.dp))
            }

            // Card 2: Appearance Style, Instructions, Skills, Tools & Permissions
            InsetGroup {
                InsetNavRow(
                    title = tr("外观样式", "Appearance Style"),
                    trailingText = if (isZh) resolvedAvatarStyle.nameZh else resolvedAvatarStyle.nameEn,
                    leadingIcon = Icons.Rounded.Palette,
                    onClick = { onOpenAvatarStyle(agentId) }
                )
                InsetDivider()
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
            }

            if (!agent.isGroup) {
                Spacer(Modifier.height(14.dp))

                // Card 3: Per-Bot Model Route
                val botOverride = modelConfig?.config?.botRoutes?.get(agentId)
                val route = botOverride ?: modelConfig?.config?.defaultRoute
                val profileName = modelConfig?.config?.profiles?.find { it.id == route?.profileId }?.name
                InsetGroup {
                    InsetNavRow(
                        title = tr("模型", "Model"),
                        trailingText = if (botOverride != null && profileName != null) {
                            profileName
                        } else if (profileName != null) {
                            "${tr("默认", "Default")} ($profileName)"
                        } else {
                            tr("默认", "Default")
                        },
                        leadingIcon = Icons.Rounded.AutoAwesome,
                        onClick = { showModelRouteSheet = true }
                    )
                }
            }

            Spacer(Modifier.height(14.dp))

            // Card 4: Context (+ compact now)
            InsetGroup {
                val ctx = contextInfo
                val usedLabel = if (ctx != null && ctx.contextWindowTokens > 0L) {
                    "${ctx.usedTokens / 1000}k / ${ctx.contextWindowTokens / 1000}k"
                } else null
                InsetNavRow(
                    title = tr("上下文", "Context"),
                    trailingText = usedLabel,
                    leadingIcon = Icons.Rounded.DataUsage,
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
                            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp)
                            .height(5.dp)
                    )
                }
                InsetDivider()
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
            }

            Spacer(Modifier.height(14.dp))

            // Card 5: Notifications toggle
            InsetGroup {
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

            Spacer(Modifier.height(28.dp))
        }
    }

    if (showEditSheet) {
        EditBotProfileSheet(
            agent = agent,
            avatarStyle = resolvedAvatarStyle,
            saving = savingProfile,
            onDismiss = { showEditSheet = false },
            onSave = { draft ->
                savingProfile = true
                scope.launch {
                    runCatching {
                        repository.api.updateAgent(
                            id = agentId,
                            name = draft.name,
                            title = draft.title,
                            description = draft.description,
                            avatarStyle = draft.avatarStyle,
                            avatarShape = draft.avatarShape,
                            avatarColor = draft.avatarColor
                        )
                        repository.updateAgentAppearance(
                            agentId = agentId,
                            avatarStyle = draft.avatarStyle,
                            avatarShape = draft.avatarShape,
                            avatarColor = draft.avatarColor
                        )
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

    if (showAvatarSheet) {
        ModalBottomSheet(
            onDismissRequest = { showAvatarSheet = false },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    tr("头像工作室", "Avatar Studio"),
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(start = 4.dp, bottom = 10.dp)
                )
                InsetGroup {
                    InsetNavRow(
                        title = tr("外观样式与轮廓配色", "Style, shape & color"),
                        subtitle = tr(
                            "6 种轮廓 · 7 种配色 · 5 种灵动样式（当前：${resolvedAvatarStyle.nameZh}）",
                            "6 shapes · 7 colors · 5 styles (${resolvedAvatarStyle.nameEn})"
                        ),
                        leadingIcon = Icons.Rounded.Palette,
                        onClick = {
                            showAvatarSheet = false
                            showEditSheet = true
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("灵动样式画廊", "Living style gallery"),
                        trailingText = if (isZh) resolvedAvatarStyle.nameZh else resolvedAvatarStyle.nameEn,
                        leadingIcon = Icons.Rounded.Style,
                        onClick = {
                            showAvatarSheet = false
                            onOpenAvatarStyle(agentId)
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("从相册选择 / 上传图片", "Choose / Upload photo"),
                        subtitle = tr("自动裁剪为 256×256 并贴合轮廓", "Cropped to 256×256 and clipped to shape"),
                        leadingIcon = Icons.Rounded.PhotoLibrary,
                        onClick = {
                            showAvatarSheet = false
                            runCatching {
                                photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            }.onFailure {
                                runCatching {
                                    legacyImagePicker.launch("image/*")
                                }.onFailure { err ->
                                    fail(err, "无法打开相册", "Couldn't open photo picker")
                                }
                            }
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("AI 自动生成头像", "AI Generate Avatar"),
                        subtitle = tr("输入描述或选预设风格，先预览再设为头像", "Prompt or presets with live preview"),
                        leadingIcon = Icons.Rounded.AutoAwesome,
                        onClick = {
                            showAvatarSheet = false
                            showAiAvatarDialog = true
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("清除自定义头像", "Clear custom avatar"),
                        subtitle = tr("恢复默认灵动有机头像", "Restore default living organic avatar"),
                        leadingIcon = Icons.Rounded.Clear,
                        titleColor = colors.danger,
                        trailingIcon = null,
                        onClick = {
                            showAvatarSheet = false
                            avatarBusy = true
                            scope.launch {
                                runCatching {
                                    repository.api.setAgentAvatarBytes(agentId, "")
                                    repository.updateAgentAvatarLocal(agentId, null)
                                    repository.refreshHomeFromHost()
                                }
                                    .onSuccess { ok("已清除自定义头像", "Custom avatar cleared") }
                                    .onFailure { fail(it, "清除头像失败", "Couldn't clear avatar") }
                                avatarBusy = false
                            }
                        }
                    )
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }

    if (showAiAvatarDialog) {
        AiAvatarGenerateDialog(
            agent = agent,
            repository = repository,
            onDismiss = { showAiAvatarDialog = false },
            onApplied = {
                showAiAvatarDialog = false
                ok("AI 头像已设为头像", "AI avatar applied")
            },
            onError = { err, zh, en -> fail(err, zh, en) }
        )
    }

    if (showRoutinesSheet) {
        RoutinesCrudSheet(
            agentId = agentId,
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
            title = { Text(tr("删除 Bot？", "Delete Bot?"), color = colors.textPrimary) },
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AiAvatarGenerateDialog(
    agent: AgentSummary,
    repository: ChatRepository,
    onDismiss: () -> Unit,
    onApplied: () -> Unit,
    onError: (Throwable?, String, String) -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    var prompt by remember { mutableStateOf("") }
    var generating by remember { mutableStateOf(false) }
    var applying by remember { mutableStateOf(false) }
    var previewBase64 by remember { mutableStateOf<String?>(null) }
    var previewBitmap by remember { mutableStateOf<Bitmap?>(null) }

    val quickChips = remember(isZh) {
        if (isZh) {
            listOf(
                "赛博工程师" to "赛博工程师，霓虹蓝紫光影，极简头像",
                "星空猫咪" to "星空猫咪，柔和夜空星云背景，可爱扁平插画",
                "温暖柴犬" to "温暖柴犬，暖橙阳光配色，圆润现代图标",
                "极简几何" to "极简几何，清新高级渐变立体图形"
            )
        } else {
            listOf(
                "Cyber Engineer" to "Cyber engineer portrait, neon blue violet lighting, clean avatar",
                "Starry Cat" to "Starry cat in soft nebula night sky, cute modern flat illustration",
                "Warm Shiba" to "Warm shiba inu dog, sunny amber palette, clean rounded emblem",
                "Minimal Geo" to "Minimal geometric 3D gradient emblem, crisp modern avatar"
            )
        }
    }
    val clipShape = remember(agent.avatarShape) {
        BotAvatarClipShape(normalizeProfileShape(agent.avatarShape))
    }

    AlertDialog(
        onDismissRequest = { if (!generating && !applying) onDismiss() },
        containerColor = colors.bgCard,
        title = { Text(tr("AI 自动生成头像", "AI Generate Avatar"), color = colors.textPrimary) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = prompt,
                    onValueChange = { prompt = it },
                    label = { Text(tr("描述头像风格", "Describe the avatar")) },
                    placeholder = { Text(tr("例如：赛博工程师、星空猫咪…", "e.g. Cyber engineer, Starry cat…")) },
                    enabled = !generating && !applying,
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    quickChips.forEach { (label, fullPrompt) ->
                        val active = prompt.trim() == fullPrompt
                        Surface(
                            onClick = {
                                if (!generating && !applying) {
                                    haptics.tick()
                                    prompt = fullPrompt
                                }
                            },
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = if (active) colors.accent else colors.bgSurface2,
                            border = BorderStroke(RokBotSize.border, if (active) colors.accent else colors.border)
                        ) {
                            Text(
                                text = label,
                                color = if (active) colors.accentText else colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                            )
                        }
                    }
                }
                if (generating || applying) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
                previewBitmap?.let { bmp ->
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Spacer(Modifier.height(4.dp))
                        Image(
                            bitmap = bmp.asImageBitmap(),
                            contentDescription = tr("生成的头像预览", "Generated avatar preview"),
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(132.dp)
                                .clip(clipShape)
                                .background(colors.bgSurface2)
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = tr("256×256 实时预览 · 点击「设为头像」立即生效", "256×256 live preview · Tap Set as Avatar to apply"),
                            color = colors.textMuted,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (previewBase64 != null) {
                    OutlinedButton(
                        enabled = prompt.isNotBlank() && !generating && !applying,
                        onClick = {
                            generating = true
                            scope.launch {
                                runCatching {
                                    val gen = repository.api.generateAvatar(prompt.trim(), agent.id)
                                    val b64 = gen.imageBase64?.takeIf { it.isNotBlank() }
                                        ?: gen.dataUrl?.substringAfter("base64,", "")
                                    if (b64.isNullOrBlank()) error(if (isZh) "未返回图片" else "No image returned")
                                    val bmp = withContext(Dispatchers.IO) {
                                        val bytes = Base64.decode(b64, Base64.DEFAULT)
                                        val raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: error("Invalid image")
                                        Bitmap.createScaledBitmap(raw, 256, 256, true)
                                    }
                                    val normalizedB64 = withContext(Dispatchers.IO) {
                                        val out = ByteArrayOutputStream()
                                        bmp.compress(Bitmap.CompressFormat.PNG, 95, out)
                                        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                                    }
                                    normalizedB64 to bmp
                                }.onSuccess { (b64, bmp) ->
                                    haptics.tick()
                                    previewBase64 = b64
                                    previewBitmap = bmp
                                }.onFailure { err ->
                                    onError(err, "生成失败", "Generation failed")
                                }
                                generating = false
                            }
                        }
                    ) {
                        Text(tr("重生成", "Retry"))
                    }
                    Button(
                        enabled = !generating && !applying,
                        onClick = {
                            val b64 = previewBase64 ?: return@Button
                            applying = true
                            scope.launch {
                                runCatching {
                                    val updated = repository.api.setAgentAvatarBytes(agent.id, b64)
                                    repository.updateAgentAvatarLocal(agent.id, updated)
                                    repository.refreshHomeFromHost()
                                }.onSuccess {
                                    onApplied()
                                }.onFailure { err ->
                                    onError(err, "设为头像失败", "Failed to apply avatar")
                                }
                                applying = false
                            }
                        }
                    ) {
                        Text(tr("设为头像", "Set as Avatar"))
                    }
                } else {
                    Button(
                        enabled = prompt.isNotBlank() && !generating,
                        onClick = {
                            generating = true
                            scope.launch {
                                runCatching {
                                    val gen = repository.api.generateAvatar(prompt.trim(), agent.id)
                                    val b64 = gen.imageBase64?.takeIf { it.isNotBlank() }
                                        ?: gen.dataUrl?.substringAfter("base64,", "")
                                    if (b64.isNullOrBlank()) error(if (isZh) "未返回图片" else "No image returned")
                                    val bmp = withContext(Dispatchers.IO) {
                                        val bytes = Base64.decode(b64, Base64.DEFAULT)
                                        val raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: error("Invalid image")
                                        Bitmap.createScaledBitmap(raw, 256, 256, true)
                                    }
                                    val normalizedB64 = withContext(Dispatchers.IO) {
                                        val out = ByteArrayOutputStream()
                                        bmp.compress(Bitmap.CompressFormat.PNG, 95, out)
                                        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                                    }
                                    normalizedB64 to bmp
                                }.onSuccess { (b64, bmp) ->
                                    haptics.confirm()
                                    previewBase64 = b64
                                    previewBitmap = bmp
                                }.onFailure { err ->
                                    onError(err, "生成失败", "Generation failed")
                                }
                                generating = false
                            }
                        }
                    ) {
                        Text(tr("生成预览", "Generate"))
                    }
                }
            }
        },
        dismissButton = {
            TextButton(enabled = !generating && !applying, onClick = onDismiss) {
                Text(tr("取消", "Cancel"))
            }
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

@Composable
private fun RoutinesCrudSheet(
    agentId: String,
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
    var editing by remember { mutableStateOf<AutomationItem?>(null) }
    var creating by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<AutomationItem?>(null) }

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

    suspend fun refresh(fallback: List<AutomationItem>) {
        onAutomationsChanged(runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(fallback))
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 580.dp)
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
                Text(tr("暂无例行任务", "No routines configured"), color = colors.textMuted, modifier = Modifier.padding(vertical = 20.dp))
            } else {
                automations.forEach { auto ->
                    InsetGroup {
                        InsetToggleRow(
                            title = auto.name,
                            subtitle = "${auto.cron} · ${auto.prompt}",
                            checked = auto.enabled,
                            onCheckedChange = { enabled ->
                                scope.launch {
                                    runCatching { repository.api.setAgentAutomationEnabled(agentId, auto.id, enabled) }
                                        .onSuccess {
                                            if (enabled) ok("已启用「${auto.name}」", "Enabled \"${auto.name}\"")
                                            else ok("已暂停「${auto.name}」", "Paused \"${auto.name}\"")
                                        }
                                        .onFailure { fail(it, "切换失败", "Couldn't update routine") }
                                    refresh(automations)
                                }
                            }
                        )
                        InsetDivider()
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        runCatching { repository.api.runAgentAutomationNow(agentId, auto.id) }
                                            .onSuccess { ok("已触发执行「${auto.name}」", "Triggered \"${auto.name}\"") }
                                            .onFailure { fail(it, "触发失败", "Run failed") }
                                    }
                                },
                                shape = RoundedCornerShape(RokBotRadius.pill)
                            ) {
                                Text(tr("立即运行", "Run Now"), fontSize = 12.sp)
                            }
                            OutlinedButton(
                                onClick = { editing = auto },
                                shape = RoundedCornerShape(RokBotRadius.pill)
                            ) {
                                Text(tr("编辑", "Edit"), fontSize = 12.sp)
                            }
                            Spacer(Modifier.weight(1f))
                            TextButton(onClick = { pendingDelete = auto }) {
                                Text(tr("删除", "Delete"), color = colors.danger, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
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
                    scope.launch {
                        runCatching { repository.api.deleteAgentAutomation(agentId, target.id) }
                            .onSuccess {
                                ok("已删除「${target.name}」", "Deleted \"${target.name}\"")
                                refresh(automations.filterNot { it.id == target.id })
                            }
                            .onFailure { fail(it, "删除失败", "Delete failed") }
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
        var name by remember(target) { mutableStateOf(target?.name ?: "") }
        var cron by remember(target) { mutableStateOf(target?.cron ?: "0 9 * * *") }
        var prompt by remember(target) { mutableStateOf(target?.prompt ?: "") }
        var saving by remember(target) { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { if (!saving) { creating = false; editing = null } },
            containerColor = colors.bgCard,
            title = { Text(if (target == null) tr("新建例行任务", "New Routine") else tr("编辑例行任务", "Edit Routine"), color = colors.textPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(tr("名称 *", "Name *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = cron, onValueChange = { cron = it }, label = { Text("Cron (e.g. 0 9 * * *)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = prompt, onValueChange = { prompt = it }, label = { Text(tr("提示词 *", "Prompt *")) }, minLines = 3, modifier = Modifier.fillMaxWidth())
                    if (saving) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = name.isNotBlank() && cron.isNotBlank() && prompt.isNotBlank() && !saving,
                    onClick = {
                        saving = true
                        scope.launch {
                            runCatching {
                                if (target == null) {
                                    repository.api.createAgentAutomation(agentId, name.trim(), cron.trim(), prompt.trim())
                                } else {
                                    repository.api.updateAgentAutomation(agentId, target.id, name.trim(), cron.trim(), prompt.trim(), target.enabled)
                                }
                            }.onSuccess {
                                refresh(automations)
                                if (target == null) ok("已创建「${name.trim()}」", "Created \"${name.trim()}\"")
                                else ok("已保存「${name.trim()}」", "Saved \"${name.trim()}\"")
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
