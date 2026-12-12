package dev.rokbot.app.ui.detail

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.AutomationItem
import dev.rokbot.app.data.model.ContextInspectionResponse
import dev.rokbot.app.data.model.ForeverBoxStatus
import dev.rokbot.app.data.model.ModelGetResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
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
    onDeleted: () -> Unit
) {
    val homeState by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val agent = remember(homeState.agents, agentId) {
        homeState.agents.find { it.id == agentId } ?: AgentSummary(id = agentId, name = agentId)
    }

    var boxStatus by remember { mutableStateOf<ForeverBoxStatus?>(null) }
    var contextInfo by remember { mutableStateOf<ContextInspectionResponse?>(null) }
    var modelConfig by remember { mutableStateOf<ModelGetResponse?>(null) }
    var automations by remember { mutableStateOf<List<AutomationItem>>(emptyList()) }

    var showMoreMenu by remember { mutableStateOf(false) }
    var showEditDialog by remember { mutableStateOf(false) }
    var showInstructionsDialog by remember { mutableStateOf(false) }
    var showAvatarSheet by remember { mutableStateOf(false) }
    var showAiAvatarDialog by remember { mutableStateOf(false) }
    var showRoutinesSheet by remember { mutableStateOf(false) }
    var showMembersSheet by remember { mutableStateOf(false) }
    var showDeleteConfirm by remember { mutableStateOf(false) }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch {
                val b64 = withContext(Dispatchers.IO) {
                    runCatching {
                        context.contentResolver.openInputStream(uri)?.use { inp ->
                            val bmp = BitmapFactory.decodeStream(inp) ?: return@runCatching null
                            val scaled = Bitmap.createScaledBitmap(bmp, 256, 256, true)
                            val out = ByteArrayOutputStream()
                            scaled.compress(Bitmap.CompressFormat.PNG, 95, out)
                            Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                        }
                    }.getOrNull()
                }
                if (!b64.isNullOrBlank()) {
                    runCatching { repository.api.setAgentAvatarBytes(agentId, b64) }
                        .onSuccess { repository.refreshHomeFromHost() }
                }
            }
        }
    }

    LaunchedEffect(agentId) {
        if (!agent.isGroup) {
            launch { boxStatus = runCatching { repository.api.getForeverBoxStatus(agentId) }.getOrNull() }
            launch { modelConfig = runCatching { repository.api.getModelConfig() }.getOrNull() }
        }
        launch { contextInfo = runCatching { repository.api.getContextInspection(agentId) }.getOrNull() }
        launch { automations = runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(emptyList()) }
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
                            text = { Text(tr("复制 Bot", "Duplicate")) },
                            leadingIcon = { Icon(Icons.Rounded.ContentCopy, contentDescription = null) },
                            onClick = {
                                showMoreMenu = false
                                scope.launch {
                                    runCatching { repository.api.duplicateAgent(agentId) }
                                        .onSuccess { dup ->
                                            repository.refreshHomeFromHost()
                                            onOpenChat(dup.id)
                                        }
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
                AgentAvatar(
                    agent = agent,
                    allAgents = homeState.agents,
                    gatewayUrl = gatewayUrl,
                    size = RokBotSize.detailAvatar,
                    showRunningDot = agent.isRunning
                )
                Spacer(Modifier.height(14.dp))
                Text(
                    text = agent.name.ifBlank { agent.id },
                    color = colors.textPrimary,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold
                )
                if (agent.title.isNotBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = agent.title,
                        color = colors.textSecondary,
                        fontSize = 15.sp
                    )
                }
                Spacer(Modifier.height(12.dp))
                Surface(
                    onClick = { showEditDialog = true },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgSurface2
                ) {
                    Text(
                        text = tr("编辑", "Edit"),
                        color = colors.textPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 18.dp, vertical = 7.dp)
                    )
                }
            }

            Spacer(Modifier.height(10.dp))

            // Card 1: Routines, Library, Computer (or Members for groups)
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
                    onClick = { NativeActivityLauncher.launchLibrary(context, agentId) }
                )
                if (!agent.isGroup) {
                    InsetDivider()
                    val boxLabel = when (boxStatus?.state) {
                        "running" -> tr("运行中", "Running")
                        "starting" -> tr("启动中", "Starting")
                        else -> tr("空闲", "Idle")
                    }
                    InsetNavRow(
                        title = tr("电脑", "Computer"),
                        trailingText = boxLabel,
                        leadingIcon = Icons.Rounded.Computer,
                        onClick = {
                            scope.launch {
                                runCatching { repository.api.ensureForeverBox(agentId) }
                                NativeActivityLauncher.launchComputerViewer(context, agentId, agent.name)
                            }
                        }
                    )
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

            // Card 2: Instructions
            InsetGroup {
                InsetNavRow(
                    title = tr("指令", "Instructions"),
                    subtitle = agent.description.takeIf { it.isNotBlank() } ?: tr("点击设置 Bot 人设与指令", "Tap to set instructions"),
                    leadingIcon = Icons.Rounded.Description,
                    onClick = { showInstructionsDialog = true }
                )
            }

            if (!agent.isGroup) {
                Spacer(Modifier.height(14.dp))

                // Card 3: Model
                val route = modelConfig?.config?.botRoutes?.get(agentId) ?: modelConfig?.config?.defaultRoute
                val profileName = modelConfig?.config?.profiles?.find { it.id == route?.profileId }?.name
                InsetGroup {
                    InsetNavRow(
                        title = tr("模型", "Model"),
                        trailingText = profileName ?: tr("默认", "Default"),
                        leadingIcon = Icons.Rounded.AutoAwesome,
                        onClick = { NativeActivityLauncher.launchModels(context) }
                    )
                }
            }

            Spacer(Modifier.height(14.dp))

            // Card 4: Context
            InsetGroup {
                val ctx = contextInfo
                val usedLabel = if (ctx != null && ctx.contextWindowTokens > 0L) {
                    "${ctx.usedTokens / 1000}k / ${ctx.contextWindowTokens / 1000}k"
                } else null
                InsetNavRow(
                    title = tr("上下文", "Context"),
                    trailingText = usedLabel,
                    leadingIcon = Icons.Rounded.DataUsage,
                    onClick = { NativeActivityLauncher.launchBotContext(context, agentId, agent.name) }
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
                        scope.launch { runCatching { repository.setAgentNotify(agentId, enabled) } }
                    }
                )
            }

            Spacer(Modifier.height(28.dp))
        }
    }

    if (showEditDialog) {
        EditBotProfileDialog(
            agent = agent,
            onDismiss = { showEditDialog = false },
            onSave = { name, title, desc ->
                showEditDialog = false
                scope.launch {
                    runCatching { repository.api.updateAgent(agentId, name, title, desc) }
                        .onSuccess { repository.refreshHomeFromHost() }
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
                    runCatching { repository.api.updateAgent(agentId, description = desc) }
                        .onSuccess { repository.refreshHomeFromHost() }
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
                InsetGroup {
                    InsetNavRow(
                        title = tr("从相册选择", "Choose photo"),
                        leadingIcon = Icons.Rounded.PhotoLibrary,
                        onClick = {
                            showAvatarSheet = false
                            photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("AI 生成头像", "Generate with AI"),
                        leadingIcon = Icons.Rounded.AutoAwesome,
                        onClick = {
                            showAvatarSheet = false
                            showAiAvatarDialog = true
                        }
                    )
                    InsetDivider()
                    InsetNavRow(
                        title = tr("清除头像", "Clear avatar"),
                        leadingIcon = Icons.Rounded.Clear,
                        titleColor = colors.danger,
                        onClick = {
                            showAvatarSheet = false
                            scope.launch {
                                runCatching { repository.api.setAgentAvatarBytes(agentId, "") }
                                    .onSuccess { repository.refreshHomeFromHost() }
                            }
                        }
                    )
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }

    if (showAiAvatarDialog) {
        var prompt by remember { mutableStateOf("") }
        var generating by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { if (!generating) showAiAvatarDialog = false },
            containerColor = colors.bgCard,
            title = { Text(tr("AI 生成头像", "Generate Avatar"), color = colors.textPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = prompt,
                        onValueChange = { prompt = it },
                        label = { Text(tr("描述头像风格", "Describe the avatar")) },
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (generating) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = prompt.isNotBlank() && !generating,
                    onClick = {
                        generating = true
                        scope.launch {
                            runCatching {
                                val gen = repository.api.generateAvatar(prompt, agentId)
                                val b64 = gen.imageBase64
                                    ?: gen.dataUrl?.substringAfter("base64,", "")
                                if (!b64.isNullOrBlank()) {
                                    repository.api.setAgentAvatarBytes(agentId, b64)
                                    repository.refreshHomeFromHost()
                                }
                            }.onFailure { err ->
                                Toast.makeText(context, err.message ?: "Failed", Toast.LENGTH_SHORT).show()
                            }
                            generating = false
                            showAiAvatarDialog = false
                        }
                    }
                ) { Text(tr("生成", "Generate")) }
            },
            dismissButton = {
                TextButton(onClick = { if (!generating) showAiAvatarDialog = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }

    if (showRoutinesSheet) {
        ModalBottomSheet(
            onDismissRequest = { showRoutinesSheet = false },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Text(tr("例行任务", "Routines"), color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(10.dp))
                if (automations.isEmpty()) {
                    Text(tr("暂无例行任务", "No routines configured"), color = colors.textMuted, modifier = Modifier.padding(vertical = 20.dp))
                } else {
                    InsetGroup {
                        automations.forEachIndexed { idx, auto ->
                            if (idx > 0) InsetDivider()
                            InsetToggleRow(
                                title = auto.name,
                                subtitle = "${auto.cron} · ${auto.prompt}",
                                checked = auto.enabled,
                                onCheckedChange = { enabled ->
                                    scope.launch {
                                        runCatching { repository.api.setAgentAutomationEnabled(agentId, auto.id, enabled) }
                                        automations = runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(automations)
                                    }
                                }
                            )
                        }
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }

    if (showMembersSheet) {
        GroupMembersPickerSheet(
            allBots = homeState.agents.filter { !it.isGroup },
            initialMemberIds = agent.memberIds,
            onDismiss = { showMembersSheet = false },
            onSave = { selected ->
                showMembersSheet = false
                scope.launch {
                    runCatching { repository.api.setGroupMembers(agentId, selected) }
                        .onSuccess { repository.refreshHomeFromHost() }
                        .onFailure { Toast.makeText(context, it.message ?: "Failed", Toast.LENGTH_SHORT).show() }
                }
            }
        )
    }

    if (showDeleteConfirm) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            containerColor = colors.bgCard,
            title = { Text(tr("删除 Bot？", "Delete Bot?"), color = colors.textPrimary) },
            text = { Text(tr("将永久删除 ${agent.name}。", "This permanently deletes ${agent.name}."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    showDeleteConfirm = false
                    scope.launch {
                        runCatching { repository.deleteAgent(agentId) }
                            .onSuccess { onDeleted() }
                    }
                }) { Text(tr("删除", "Delete"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteConfirm = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}

@Composable
private fun EditBotProfileDialog(
    agent: AgentSummary,
    onDismiss: () -> Unit,
    onSave: (name: String, title: String, desc: String) -> Unit
) {
    var name by remember { mutableStateOf(agent.name) }
    var title by remember { mutableStateOf(agent.title) }
    var desc by remember { mutableStateOf(agent.description) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = RokBotPalette.bgCard,
        title = { Text(tr("编辑资料", "Edit Bot"), color = RokBotPalette.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(tr("名称", "Name")) }, singleLine = true)
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text(tr("标题", "Title")) }, singleLine = true)
                OutlinedTextField(value = desc, onValueChange = { desc = it }, label = { Text(tr("指令", "Instructions")) }, minLines = 3)
            }
        },
        confirmButton = {
            Button(enabled = name.isNotBlank(), onClick = { onSave(name.trim(), title.trim(), desc.trim()) }) {
                Text(tr("保存", "Save"))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(tr("取消", "Cancel")) }
        }
    )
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
                onValueChange = { text = it },
                minLines = 5,
                maxLines = 10,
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
    initialMemberIds: List<String>,
    onDismiss: () -> Unit,
    onSave: (List<String>) -> Unit
) {
    val colors = RokBotPalette
    val selected = remember { mutableStateListOf<String>().apply { addAll(initialMemberIds) } }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(tr("群成员（最多 6 个）", "Members (max 6)"), color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Button(
                    enabled = selected.isNotEmpty(),
                    onClick = { onSave(selected.toList()) }
                ) { Text(tr("保存", "Save")) }
            }
            Spacer(Modifier.height(10.dp))
            allBots.forEach { bot ->
                val isChecked = bot.id in selected
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(
                        checked = isChecked,
                        onCheckedChange = { checked ->
                            if (checked && selected.size < 6) selected.add(bot.id)
                            else if (!checked) selected.remove(bot.id)
                        }
                    )
                    Text(bot.name, color = colors.textPrimary, fontSize = 15.sp)
                }
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}
