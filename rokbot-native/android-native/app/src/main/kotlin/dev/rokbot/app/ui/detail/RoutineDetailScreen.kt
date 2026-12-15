package dev.rokbot.app.ui.detail

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.AutomationItem
import dev.rokbot.app.data.model.AutomationWebhookCredential
import dev.rokbot.app.data.model.RoutineRunRecord
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.InsetDivider
import dev.rokbot.app.ui.components.InsetGroup
import dev.rokbot.app.ui.components.InsetToggleRow
import dev.rokbot.app.ui.components.SectionLabel
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

internal sealed interface RoutineTestRunStatus {
    val message: String
    data class Running(override val message: String) : RoutineTestRunStatus
    data class Success(override val message: String) : RoutineTestRunStatus
    data class Error(override val message: String) : RoutineTestRunStatus
}

@Composable
internal fun RoutineDetailScreen(
    agentId: String,
    gatewayUrl: String?,
    routine: AutomationItem,
    repository: ChatRepository,
    isToggling: Boolean,
    isRunning: Boolean,
    isDeleting: Boolean,
    testRunStatus: RoutineTestRunStatus?,
    runHistoryRefreshKey: Int,
    onDismissTestBanner: () -> Unit,
    onBack: () -> Unit,
    onToggleEnabled: (Boolean) -> Unit,
    onTestRun: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onCopy: (label: String, value: String) -> Unit,
    onRerun: (() -> Unit)? = null,
    onSyncTimeZone: ((String) -> Unit)? = null,
    fillFullScreen: Boolean = false
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val isWebhook = routine.triggerType.equals("webhook", ignoreCase = true)
    val isActionBusy = isRunning || isDeleting

    var credential by remember(routine.id, isWebhook) { mutableStateOf<AutomationWebhookCredential?>(null) }
    var credLoading by remember(routine.id, isWebhook) { mutableStateOf(false) }
    var credError by remember(routine.id, isWebhook) { mutableStateOf<String?>(null) }
    var showSecret by remember(routine.id) { mutableStateOf(false) }
    var showHeader by remember(routine.id) { mutableStateOf(false) }
    var reloadKey by remember { mutableIntStateOf(0) }

    var runs by remember(routine.id) { mutableStateOf<List<RoutineRunRecord>>(emptyList()) }
    var runsNextCursor by remember(routine.id) { mutableStateOf<String?>(null) }
    var runsLoading by remember(routine.id) { mutableStateOf(true) }
    var runsLoadingMore by remember(routine.id) { mutableStateOf(false) }
    var rerunning by remember(routine.id) { mutableStateOf(false) }
    var expandedRunIds by remember(routine.id) { mutableStateOf<Set<String>>(emptySet()) }
    val scope = rememberCoroutineScope()
    val deviceTz = remember { TimeZone.getDefault().id }
    val routineTz = routine.timeZone?.takeIf { it.isNotBlank() }
    val hasTzMismatch = !isWebhook &&
        routine.triggerType.equals("cron", ignoreCase = true) &&
        routineTz != null &&
        !routineTz.equals(deviceTz, ignoreCase = true)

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

    LaunchedEffect(routine.id, runHistoryRefreshKey) {
        runsLoading = true
        val page = runCatching { repository.api.getAutomationRunsPage(routine.id, cursor = null, limit = 10) }.getOrNull()
        if (page != null) {
            runs = page.runs
            runsNextCursor = page.nextCursor
        } else {
            runs = runCatching { repository.api.getAutomationRuns(agentId, routine.id, limit = 10) }.getOrDefault(emptyList())
            runsNextCursor = null
        }
        runsLoading = false
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (fillFullScreen) Modifier else Modifier.heightIn(max = 650.dp))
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
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = if (routine.enabled) tr("运行中", "Active") else tr("已暂停", "Paused"),
                        color = if (routine.enabled) colors.success else colors.textMuted,
                        fontSize = 12.sp
                    )
                    if (isToggling) {
                        CircularProgressIndicator(modifier = Modifier.size(11.dp), strokeWidth = 1.6.dp, color = colors.blueAccent)
                    }
                }
            }
        }

        // Active Toggle (always responsive so rapid double-taps serialize via RoutineToggleQueue)
        InsetGroup {
            InsetToggleRow(
                title = tr("启用", "Active"),
                subtitle = if (routine.enabled) tr("任务处于激活状态", "Routine is active") else tr("任务已暂停触发", "Routine is paused"),
                checked = routine.enabled,
                enabled = !isActionBusy,
                onCheckedChange = onToggleEnabled
            )
        }

        if (hasTzMismatch) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.warning.copy(alpha = if (colors.isDark) 0.18f else 0.10f),
                border = BorderStroke(RokBotSize.border, colors.warning.copy(alpha = 0.40f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Schedule,
                        contentDescription = null,
                        tint = colors.warning,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = tr(
                            "时区差异：任务使用 $routineTz，当前设备为 $deviceTz",
                            "Time zone mismatch: routine uses $routineTz, device is $deviceTz"
                        ),
                        color = colors.textPrimary,
                        fontSize = 12.5.sp,
                        modifier = Modifier.weight(1f)
                    )
                    if (onSyncTimeZone != null) {
                        TextButton(
                            onClick = { onSyncTimeZone(deviceTz) },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)
                        ) {
                            Text(tr("同步", "Sync"), color = colors.warning, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        // Live test-run inline status banner
        AnimatedVisibility(visible = testRunStatus != null) {
            testRunStatus?.let { status ->
                val bannerColor = when (status) {
                    is RoutineTestRunStatus.Running -> colors.blueAccent
                    is RoutineTestRunStatus.Success -> colors.success
                    is RoutineTestRunStatus.Error -> colors.danger
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = bannerColor.copy(alpha = if (colors.isDark) 0.18f else 0.10f),
                    border = BorderStroke(RokBotSize.border, bannerColor.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (status is RoutineTestRunStatus.Running) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(15.dp),
                                strokeWidth = 2.dp,
                                color = bannerColor
                            )
                        } else if (status is RoutineTestRunStatus.Success) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = bannerColor,
                                modifier = Modifier.size(16.dp)
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = null,
                                tint = bannerColor,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                        Text(
                            text = status.message,
                            color = colors.textPrimary,
                            fontSize = 13.sp,
                            modifier = Modifier.weight(1f)
                        )
                        if (status !is RoutineTestRunStatus.Running) {
                            IconButton(
                                onClick = onDismissTestBanner,
                                modifier = Modifier.size(24.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = tr("关闭", "Dismiss"),
                                    tint = colors.textMuted,
                                    modifier = Modifier.size(15.dp)
                                )
                            }
                        }
                    }
                }
            }
        }

        // Instructions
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

        // When it runs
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
                        text = when (routine.triggerType.lowercase(Locale.US)) {
                            "webhook" -> tr("当 Webhook 被触发时", "When webhook is triggered")
                            "event" -> routine.triggerDescription?.takeIf { it.isNotBlank() }
                                ?: tr("当事件触发时", "When event occurs")
                            "manual" -> tr("仅手动触发", "Manual trigger only")
                            else -> describeRoutineCron(routine.cron, isZh)
                        },
                        color = colors.textPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium
                    )
                    if (!routineTz.isNullOrBlank() && routine.triggerType.equals("cron", ignoreCase = true)) {
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = tr("时区：$routineTz", "Time zone: $routineTz"),
                            color = colors.textSecondary,
                            fontSize = 12.sp
                        )
                    }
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

        // Conditional Webhook section STRICTLY inside RoutineDetail ONLY when triggerType == "webhook"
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

                    // POST to
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, top = 12.dp, end = 10.dp, bottom = 12.dp),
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
                        Spacer(Modifier.width(6.dp))
                        MorphCopyButton(
                            onCopy = { onCopy(if (isZh) "Webhook 地址" else "POST URL", fullPostUrl) }
                        )
                    }

                    InsetDivider()

                    // Secret
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, top = 10.dp, end = 10.dp, bottom = 10.dp),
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
                        IconButton(onClick = {
                            haptics.tick()
                            showSecret = !showSecret
                        }) {
                            Icon(
                                imageVector = if (showSecret) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = tr("显示/隐藏", "Show/hide"),
                                tint = colors.textSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        MorphCopyButton(
                            onCopy = { onCopy(if (isZh) "密钥" else "Secret", rawKey) }
                        )
                    }

                    InsetDivider()

                    // Header
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, top = 10.dp, end = 10.dp, bottom = 10.dp),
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
                        IconButton(onClick = {
                            haptics.tick()
                            showHeader = !showHeader
                        }) {
                            Icon(
                                imageVector = if (showHeader) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = tr("显示/隐藏", "Show/hide"),
                                tint = colors.textSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        MorphCopyButton(
                            onCopy = { onCopy(if (isZh) "Authorization 标头" else "Header", rawHeader) }
                        )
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

        // Recent Runs (paginated via GET /local/automations/:id/runs + Load More + Rerun)
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            SectionLabel(tr("最近运行", "Recent Runs"), modifier = Modifier.weight(1f))
            TextButton(
                enabled = !rerunning && !isActionBusy,
                onClick = {
                    if (onRerun != null) {
                        onRerun()
                    } else {
                        rerunning = true
                        scope.launch {
                            runCatching { repository.api.rerunAutomation(routine.id) }
                                .onSuccess {
                                    haptics.confirm()
                                    val page = runCatching {
                                        repository.api.getAutomationRunsPage(routine.id, cursor = null, limit = 10)
                                    }.getOrNull()
                                    if (page != null) {
                                        runs = page.runs
                                        runsNextCursor = page.nextCursor
                                    }
                                }
                            rerunning = false
                        }
                    }
                }
            ) {
                if (rerunning) {
                    CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 1.8.dp)
                    Spacer(Modifier.width(4.dp))
                }
                Text(tr("重新运行", "Rerun"), fontSize = 12.5.sp)
            }
        }
        RoutineRunHistoryCard(
            runs = runs,
            loading = runsLoading,
            loadingMore = runsLoadingMore,
            hasMore = runsNextCursor != null,
            expandedIds = expandedRunIds,
            onToggleExpand = { id ->
                haptics.tick()
                expandedRunIds = if (id in expandedRunIds) expandedRunIds - id else expandedRunIds + id
            },
            onLoadMore = {
                val cur = runsNextCursor ?: return@RoutineRunHistoryCard
                if (runsLoadingMore) return@RoutineRunHistoryCard
                runsLoadingMore = true
                scope.launch {
                    val page = runCatching {
                        repository.api.getAutomationRunsPage(routine.id, cursor = cur, limit = 10)
                    }.getOrNull()
                    if (page != null) {
                        val existingIds = runs.map { it.id }.toSet()
                        runs = runs + page.runs.filter { it.id !in existingIds }
                        runsNextCursor = page.nextCursor
                    }
                    runsLoadingMore = false
                }
            }
        )

        // Bottom action bar: Pause/Resume · Test · Edit · Delete
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedButton(
                enabled = !isActionBusy,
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
                enabled = !isActionBusy,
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
                enabled = !isActionBusy,
                onClick = onEdit,
                shape = RoundedCornerShape(RokBotRadius.pill),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Text(tr("编辑", "Edit"), fontSize = 12.5.sp)
            }
            Spacer(Modifier.weight(1f))
            TextButton(
                enabled = !isActionBusy,
                onClick = onDelete,
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
            ) {
                Text(
                    if (isDeleting) tr("删除中…", "Deleting…") else tr("删除", "Delete"),
                    color = if (isActionBusy) colors.textMuted else colors.danger,
                    fontSize = 12.5.sp
                )
            }
        }
        Spacer(Modifier.height(18.dp))
    }
}

/**
 * Copy button that morphs into a green `Copied ✓` pill for `1.5s` after copy.
 */
@Composable
private fun MorphCopyButton(
    onCopy: () -> Unit
) {
    val colors = RokBotPalette
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1500L)
            copied = false
        }
    }

    AnimatedContent(
        targetState = copied,
        transitionSpec = { fadeIn() togetherWith fadeOut() },
        label = "webhook_copy_morph"
    ) { isCopied ->
        if (isCopied) {
            Surface(
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.success.copy(alpha = if (colors.isDark) 0.24f else 0.14f),
                border = BorderStroke(RokBotSize.border, colors.success.copy(alpha = 0.45f))
            ) {
                Text(
                    text = tr("已复制 ✓", "Copied ✓"),
                    color = colors.success,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                )
            }
        } else {
            IconButton(
                onClick = {
                    onCopy()
                    copied = true
                },
                modifier = Modifier.size(36.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.ContentCopy,
                    contentDescription = tr("复制", "Copy"),
                    tint = colors.blueAccent,
                    modifier = Modifier.size(18.dp)
                )
            }
        }
    }
}

@Composable
private fun RoutineRunHistoryCard(
    runs: List<RoutineRunRecord>,
    loading: Boolean,
    loadingMore: Boolean = false,
    hasMore: Boolean = false,
    expandedIds: Set<String>,
    onToggleExpand: (String) -> Unit,
    onLoadMore: () -> Unit = {}
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    InsetGroup {
        when {
            loading -> {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Text(tr("正在加载运行记录…", "Loading recent runs…"), color = colors.textSecondary, fontSize = 13.sp)
                }
            }
            runs.isEmpty() -> {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.History,
                        contentDescription = null,
                        tint = colors.textMuted,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = tr("暂无运行记录", "No recent runs yet"),
                        color = colors.textMuted,
                        fontSize = 13.sp
                    )
                }
            }
            else -> {
                runs.forEachIndexed { idx, run ->
                    if (idx > 0) InsetDivider()
                    val rowId = run.id.ifBlank { "run_$idx" }
                    val expanded = rowId in expandedIds
                    val statusLower = run.status.lowercase(Locale.US)
                    val (statusLabel, statusColor) = when {
                        statusLower in setOf("success", "completed", "ok", "succeeded") ->
                            tr("成功", "Success") to colors.success
                        statusLower in setOf("failed", "error", "errored") ->
                            tr("失败", "Failed") to colors.danger
                        statusLower in setOf("running", "pending", "claimed") ->
                            tr("运行中", "Running") to colors.blueAccent
                        else -> run.status.ifBlank { tr("未知", "Unknown") } to colors.textSecondary
                    }
                    val durationText = formatRunDuration(run.effectiveDurationMs)
                    val timeText = formatRunTimestamp(run.startedAtMs)

                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onToggleExpand(rowId) }
                            .padding(horizontal = 14.dp, vertical = 11.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Surface(
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                color = statusColor.copy(alpha = if (colors.isDark) 0.22f else 0.12f)
                            ) {
                                Text(
                                    text = statusLabel,
                                    color = statusColor,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                )
                            }
                            Text(
                                text = timeText,
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.weight(1f),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (durationText != null) {
                                Text(
                                    text = durationText,
                                    color = colors.textMuted,
                                    fontSize = 12.sp
                                )
                            }
                            Icon(
                                imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                contentDescription = null,
                                tint = colors.textMuted,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        AnimatedVisibility(visible = expanded) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                if (!run.trigger.isNullOrBlank()) {
                                    Text(
                                        text = if (isZh) "触发方式：${run.trigger}" else "Trigger: ${run.trigger}",
                                        color = colors.textSecondary,
                                        fontSize = 12.sp
                                    )
                                }
                                val outText = run.effectiveOutput
                                Text(
                                    text = outText ?: tr("无输出详情", "No output recorded"),
                                    color = if (outText != null) colors.textPrimary else colors.textMuted,
                                    fontSize = 12.5.sp,
                                    fontFamily = if (outText != null) FontFamily.Monospace else FontFamily.Default,
                                    lineHeight = 17.sp
                                )
                            }
                        }
                    }
                }
                if (hasMore) {
                    InsetDivider()
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = !loadingMore, onClick = onLoadMore)
                            .padding(vertical = 11.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        if (loadingMore) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        } else {
                            Text(
                                text = tr("加载更多运行记录", "Load more runs"),
                                color = colors.blueAccent,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun formatRunDuration(durationMs: Long?): String? {
    if (durationMs == null || durationMs < 0L) return null
    return when {
        durationMs < 1000L -> "${durationMs}ms"
        durationMs < 60_000L -> String.format(Locale.US, "%.1fs", durationMs / 1000.0)
        else -> "${durationMs / 60_000L}m ${(durationMs % 60_000L) / 1000L}s"
    }
}

private fun formatRunTimestamp(timestampMs: Long): String {
    if (timestampMs <= 0L) return "—"
    return SimpleDateFormat("MM/dd HH:mm:ss", Locale.getDefault()).format(Date(timestampMs))
}
