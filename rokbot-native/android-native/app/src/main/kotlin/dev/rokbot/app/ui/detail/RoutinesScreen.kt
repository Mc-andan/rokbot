package dev.rokbot.app.ui.detail

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.AutomationItem
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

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

internal fun buildAbsoluteWebhookUrl(gatewayUrl: String?, pathOrUrl: String): String {
    val clean = pathOrUrl.trim()
    if (clean.startsWith("http://") || clean.startsWith("https://")) return clean
    val base = gatewayUrl?.trim()?.trimEnd('/').orEmpty()
    if (base.isEmpty()) return clean
    val rel = if (clean.startsWith("/")) clean else "/$clean"
    return "$base$rel"
}

/**
 * Serializes per-routine optimistic enabled/paused toggle mutations behind a [Mutex] so rapid
 * double-taps cannot interleave out-of-order network responses or lose the user's latest intent.
 */
internal class RoutineToggleQueue {
    private val mutex = Mutex()

    suspend fun enqueue(
        routineId: String,
        targetEnabled: Boolean,
        onOptimistic: (String, Boolean) -> Unit,
        remoteCall: suspend (String, Boolean) -> Unit,
        onSuccess: suspend (String, Boolean) -> Unit = { _, _ -> },
        onFailure: suspend (String, Boolean, Throwable) -> Unit = { _, _, _ -> }
    ) {
        onOptimistic(routineId, targetEnabled)
        mutex.withLock {
            runCatching { remoteCall(routineId, targetEnabled) }
                .onSuccess { onSuccess(routineId, targetEnabled) }
                .onFailure { err -> onFailure(routineId, targetEnabled, err) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun RoutinesCrudSheet(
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
    val toggleQueue = remember(agentId) { RoutineToggleQueue() }

    var detailRoutineId by remember { mutableStateOf<String?>(null) }
    var fallbackDetailRoutine by remember { mutableStateOf<AutomationItem?>(null) }
    var editing by remember { mutableStateOf<AutomationItem?>(null) }
    var creating by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<AutomationItem?>(null) }

    // Optimistic toggle map + in-flight loading state per routine action
    val optimisticEnabled = remember { mutableStateMapOf<String, Boolean>() }
    val pendingToggleCount = remember { mutableStateMapOf<String, Int>() }
    var runningIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var deletingIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var testRunBannerById by remember { mutableStateOf<Map<String, RoutineTestRunStatus>>(emptyMap()) }
    var runHistoryRefreshKey by remember { mutableIntStateOf(0) }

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
        haptics.confirm()
    }

    suspend fun refresh(fallback: List<AutomationItem>) {
        val next = runCatching { repository.api.getAgentAutomations(agentId) }.getOrDefault(fallback)
        onAutomationsChanged(next)
        detailRoutineId?.let { id ->
            next.find { it.id == id }?.let { fallbackDetailRoutine = it }
        }
    }

    fun submitToggle(item: AutomationItem, targetEnabled: Boolean) {
        val previousConfirmed = item.enabled
        haptics.tick()
        pendingToggleCount[item.id] = (pendingToggleCount[item.id] ?: 0) + 1
        scope.launch {
            toggleQueue.enqueue(
                routineId = item.id,
                targetEnabled = targetEnabled,
                onOptimistic = { id, enabled ->
                    optimisticEnabled[id] = enabled
                    if (detailRoutineId == id) {
                        fallbackDetailRoutine = (fallbackDetailRoutine ?: item).copy(enabled = enabled)
                    }
                    onAutomationsChanged(
                        automations.map { if (it.id == id) it.copy(enabled = enabled) else it }
                    )
                },
                remoteCall = { id, enabled ->
                    repository.api.setAgentAutomationEnabled(agentId, id, enabled)
                },
                onSuccess = { id, enabled ->
                    val remaining = ((pendingToggleCount[id] ?: 1) - 1).coerceAtLeast(0)
                    pendingToggleCount[id] = remaining
                    if (remaining == 0) {
                        optimisticEnabled.remove(id)
                        refresh(automations)
                        if (enabled) ok("已启用「${item.name}」", "Enabled \"${item.name}\"")
                        else ok("已暂停「${item.name}」", "Paused \"${item.name}\"")
                    }
                },
                onFailure = { id, _, err ->
                    val remaining = ((pendingToggleCount[id] ?: 1) - 1).coerceAtLeast(0)
                    pendingToggleCount[id] = remaining
                    if (remaining == 0) {
                        optimisticEnabled.remove(id)
                        onAutomationsChanged(
                            automations.map { if (it.id == id) it.copy(enabled = previousConfirmed) else it }
                        )
                        if (detailRoutineId == id) {
                            fallbackDetailRoutine = (fallbackDetailRoutine ?: item).copy(enabled = previousConfirmed)
                        }
                    }
                    fail(err, "切换失败", "Couldn't update routine")
                }
            )
        }
    }

    val rawActiveDetail = detailRoutineId?.let { id ->
        automations.find { it.id == id } ?: fallbackDetailRoutine?.takeIf { it.id == id }
    }
    val activeDetail = rawActiveDetail?.let { r ->
        val opt = optimisticEnabled[r.id]
        if (opt != null) r.copy(enabled = opt) else r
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
            RoutineDetailScreen(
                agentId = agentId,
                gatewayUrl = gatewayUrl,
                routine = activeDetail,
                repository = repository,
                isToggling = (pendingToggleCount[activeDetail.id] ?: 0) > 0,
                isRunning = activeDetail.id in runningIds,
                isDeleting = activeDetail.id in deletingIds,
                testRunStatus = testRunBannerById[activeDetail.id],
                runHistoryRefreshKey = runHistoryRefreshKey,
                onDismissTestBanner = {
                    testRunBannerById = testRunBannerById - activeDetail.id
                },
                onBack = {
                    detailRoutineId = null
                    fallbackDetailRoutine = null
                },
                onToggleEnabled = { enabled -> submitToggle(activeDetail, enabled) },
                onTestRun = {
                    runningIds = runningIds + activeDetail.id
                    testRunBannerById = testRunBannerById + (
                        activeDetail.id to RoutineTestRunStatus.Running(
                            if (isZh) "正在执行测试运行…" else "Running test…"
                        )
                        )
                    scope.launch {
                        runCatching { repository.api.runAgentAutomationNow(agentId, activeDetail.id) }
                            .onSuccess {
                                haptics.confirm()
                                testRunBannerById = testRunBannerById + (
                                    activeDetail.id to RoutineTestRunStatus.Success(
                                        if (isZh) "已触发执行「${activeDetail.name}」" else "Test run triggered for \"${activeDetail.name}\""
                                    )
                                    )
                                runHistoryRefreshKey += 1
                            }
                            .onFailure { err ->
                                haptics.reject()
                                val detail = err.detailMessage("").takeIf { it.isNotBlank() }
                                testRunBannerById = testRunBannerById + (
                                    activeDetail.id to RoutineTestRunStatus.Error(
                                        if (detail != null) {
                                            if (isZh) "触发失败：$detail" else "Run failed: $detail"
                                        } else {
                                            if (isZh) "触发失败" else "Run failed"
                                        }
                                    )
                                    )
                            }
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
                        val effectiveEnabled = optimisticEnabled[auto.id] ?: auto.enabled
                        val isToggling = (pendingToggleCount[auto.id] ?: 0) > 0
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
                                        fallbackDetailRoutine = auto.copy(enabled = effectiveEnabled)
                                        detailRoutineId = auto.id
                                    }
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (isWebhook) Icons.Rounded.Public else Icons.Rounded.Schedule,
                                    contentDescription = null,
                                    tint = if (effectiveEnabled) colors.blueAccent else colors.textMuted,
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
                                // Keep switch enabled during serialized queue writes so rapid double-taps queue cleanly
                                RokBotSwitch(
                                    checked = effectiveEnabled,
                                    enabled = !isRunning && !isDeleting,
                                    onCheckedChange = { enabled -> submitToggle(auto, enabled) }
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
