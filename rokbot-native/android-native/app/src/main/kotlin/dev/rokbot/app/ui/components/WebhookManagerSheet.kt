package dev.rokbot.app.ui.components

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.WebhookDeliveryLog
import dev.rokbot.app.data.model.WebhookRecord
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.TimeFormatter
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch

private val AVAILABLE_WEBHOOK_EVENTS = listOf(
    "message.created",
    "reply.completed",
    "approval.requested",
    "task.completed"
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WebhookManagerSheet(
    repository: ChatRepository,
    gatewayUrl: String?,
    agentId: String? = null,
    agentName: String? = null,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val haptics = rememberRokBotHaptics()
    val scope = rememberCoroutineScope()

    var webhooks by remember { mutableStateOf<List<WebhookRecord>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var busyId by remember { mutableStateOf<String?>(null) }

    var showCreateEditDialog by remember { mutableStateOf(false) }
    var editingWebhook by remember { mutableStateOf<WebhookRecord?>(null) }
    var createdSecretBanner by remember { mutableStateOf<Pair<String, String>?>(null) } // (name, secret)
    var logsTarget by remember { mutableStateOf<WebhookRecord?>(null) }
    var logs by remember { mutableStateOf<List<WebhookDeliveryLog>>(emptyList()) }
    var loadingLogs by remember { mutableStateOf(false) }
    var deleteConfirmTarget by remember { mutableStateOf<WebhookRecord?>(null) }

    fun copyText(label: String, text: String, toastZh: String, toastEn: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        cm?.setPrimaryClip(ClipData.newPlainText(label, text))
        haptics.confirm()
        Toast.makeText(context, if (isZh) toastZh else toastEn, Toast.LENGTH_SHORT).show()
    }

    fun reload() {
        scope.launch {
            isLoading = true
            runCatching { repository.api.listWebhooks(agentId) }
                .onSuccess { list ->
                    webhooks = list
                    loadError = null
                }
                .onFailure { err ->
                    loadError = err.message ?: (if (isZh) "加载 Webhooks 失败" else "Failed to load webhooks")
                }
            isLoading = false
        }
    }

    LaunchedEffect(agentId) { reload() }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = tr("Webhooks 管理", "Webhooks Manager"),
                        color = colors.textPrimary,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = if (!agentId.isNullOrBlank()) {
                            tr("作用域：${agentName ?: agentId}", "Scoped to ${agentName ?: agentId}")
                        } else {
                            tr("全局与 Bot 入站/出站 HMAC Webhooks", "Global & Bot inbound/outbound HMAC webhooks")
                        },
                        color = colors.textSecondary,
                        fontSize = 12.5.sp
                    )
                }
                Button(
                    onClick = {
                        editingWebhook = null
                        showCreateEditDialog = true
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.accent,
                        contentColor = colors.accentText
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(tr("新建", "New"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            createdSecretBanner?.let { (hookName, secret) ->
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = colors.success.copy(alpha = if (colors.isDark) 0.16f else 0.1f),
                    border = BorderStroke(RokBotSize.border, colors.success.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = tr("已创建「$hookName」· 请保存 HMAC 密钥（仅显示一次）", "Created \"$hookName\" · Save HMAC Secret"),
                            color = colors.textPrimary,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = secret,
                                color = colors.textSecondary,
                                fontSize = 11.5.sp,
                                fontFamily = FontFamily.Monospace,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = {
                                copyText("webhook_secret", secret, "已复制 HMAC 密钥", "Copied HMAC secret")
                            }) {
                                Text(tr("复制密钥", "Copy"), color = colors.blueAccent, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }

            if (isLoading) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }

            if (loadError != null) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.danger.copy(alpha = 0.1f),
                    border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(loadError.orEmpty(), color = colors.danger, fontSize = 13.sp, modifier = Modifier.weight(1f))
                        TextButton(onClick = { reload() }) {
                            Text(tr("重试", "Retry"), color = colors.blueAccent)
                        }
                    }
                }
            }

            if (!isLoading && webhooks.isEmpty() && loadError == null) {
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.card),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(20.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(Icons.Rounded.Webhook, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(30.dp))
                        Text(tr("暂无 Webhook", "No webhooks configured"), color = colors.textPrimary, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = tr("创建双向 Webhook 以接收事件推送或从外部系统触发 Bot。", "Create inbound or outbound webhooks to connect external workflows."),
                            color = colors.textSecondary,
                            fontSize = 12.5.sp
                        )
                    }
                }
            }

            webhooks.forEach { hook ->
                val fullInboundUrl = remember(gatewayUrl, hook.inboundUrl) {
                    val base = gatewayUrl?.trimEnd('/').orEmpty()
                    if (base.isNotBlank()) "$base${hook.inboundUrl}" else hook.inboundUrl
                }
                val isBusy = busyId == hook.id
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.card),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(
                                        text = hook.name,
                                        color = colors.textPrimary,
                                        fontSize = 15.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    Surface(
                                        shape = RoundedCornerShape(6.dp),
                                        color = colors.blueAccent.copy(alpha = 0.12f)
                                    ) {
                                        Text(
                                            text = when (hook.direction) {
                                                "outbound" -> tr("出站", "Outbound")
                                                "inbound" -> tr("入站", "Inbound")
                                                else -> tr("双向", "Both")
                                            },
                                            color = colors.blueAccent,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                    hook.lastStatus?.let { st ->
                                        val okStatus = st in 200..299
                                        Surface(
                                            shape = RoundedCornerShape(6.dp),
                                            color = (if (okStatus) colors.success else colors.danger).copy(alpha = 0.14f)
                                        ) {
                                            Text(
                                                text = "HTTP $st",
                                                color = if (okStatus) colors.success else colors.danger,
                                                fontSize = 10.5.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                            )
                                        }
                                    }
                                }
                                if (hook.targetUrl.isNotBlank()) {
                                    Text(
                                        text = hook.targetUrl,
                                        color = colors.textSecondary,
                                        fontSize = 12.sp,
                                        fontFamily = FontFamily.Monospace,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Text(
                                    text = "${tr("入站：", "Inbound: ")}$fullInboundUrl",
                                    color = colors.textMuted,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            RokBotSwitch(
                                checked = hook.enabled,
                                enabled = !isBusy,
                                onCheckedChange = { enabled ->
                                    busyId = hook.id
                                    scope.launch {
                                        runCatching { repository.api.updateWebhook(hook.id, enabled = enabled) }
                                            .onSuccess {
                                                haptics.confirm()
                                                reload()
                                            }
                                            .onFailure { err ->
                                                haptics.reject()
                                                Toast.makeText(context, err.message ?: (if (isZh) "更新失败" else "Update failed"), Toast.LENGTH_SHORT).show()
                                            }
                                        busyId = null
                                    }
                                }
                            )
                        }

                        if (hook.events.isNotEmpty()) {
                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                hook.events.forEach { ev ->
                                    Surface(
                                        shape = RoundedCornerShape(RokBotRadius.pill),
                                        color = colors.bgSurface2
                                    ) {
                                        Text(
                                            text = ev,
                                            color = colors.textSecondary,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                            }
                        }

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            OutlinedButton(
                                onClick = {
                                    copyText("inbound_webhook_url", fullInboundUrl, "已复制入站 URL", "Copied inbound URL")
                                },
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                border = BorderStroke(RokBotSize.border, colors.border),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(14.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(tr("复制入站", "Copy URL"), fontSize = 11.5.sp)
                            }
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    busyId = hook.id
                                    scope.launch {
                                        runCatching { repository.api.testWebhook(hook.id) }
                                            .onSuccess { res ->
                                                val code = res.delivery?.statusCode ?: 0
                                                val ms = res.delivery?.latencyMs ?: 0L
                                                if (res.ok) {
                                                    haptics.confirm()
                                                    Toast.makeText(
                                                        context,
                                                        if (isZh) "测试投递成功 (HTTP $code · ${ms}ms)" else "Test delivered (HTTP $code · ${ms}ms)",
                                                        Toast.LENGTH_SHORT
                                                    ).show()
                                                } else {
                                                    haptics.reject()
                                                    Toast.makeText(
                                                        context,
                                                        res.delivery?.error ?: (if (isZh) "测试投递失败 ($code)" else "Test delivery failed ($code)"),
                                                        Toast.LENGTH_LONG
                                                    ).show()
                                                }
                                                reload()
                                            }
                                            .onFailure { err ->
                                                haptics.reject()
                                                Toast.makeText(context, err.message ?: (if (isZh) "测试失败" else "Test failed"), Toast.LENGTH_LONG).show()
                                            }
                                        busyId = null
                                    }
                                },
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                border = BorderStroke(RokBotSize.border, colors.border),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null, modifier = Modifier.size(14.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(tr("测试", "Test"), fontSize = 11.5.sp)
                            }
                            OutlinedButton(
                                onClick = {
                                    logsTarget = hook
                                    loadingLogs = true
                                    logs = emptyList()
                                    scope.launch {
                                        logs = runCatching { repository.api.getWebhookLogs(hook.id) }.getOrDefault(emptyList())
                                        loadingLogs = false
                                    }
                                },
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                border = BorderStroke(RokBotSize.border, colors.border),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.Rounded.History, contentDescription = null, modifier = Modifier.size(14.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(tr("日志", "Logs"), fontSize = 11.5.sp)
                            }
                            OutlinedButton(
                                onClick = {
                                    editingWebhook = hook
                                    showCreateEditDialog = true
                                },
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                border = BorderStroke(RokBotSize.border, colors.border),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Text(tr("编辑", "Edit"), fontSize = 11.5.sp)
                            }
                            IconButton(
                                enabled = !isBusy,
                                onClick = { deleteConfirmTarget = hook },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(Icons.Rounded.DeleteOutline, contentDescription = tr("删除", "Delete"), tint = colors.danger, modifier = Modifier.size(17.dp))
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }

    if (showCreateEditDialog) {
        WebhookEditorDialog(
            existing = editingWebhook,
            onDismiss = { showCreateEditDialog = false },
            onSave = { name, direction, targetUrl, events ->
                val cur = editingWebhook
                showCreateEditDialog = false
                scope.launch {
                    if (cur == null) {
                        runCatching {
                            repository.api.createWebhook(
                                name = name,
                                agentId = agentId,
                                direction = direction,
                                targetUrl = targetUrl,
                                events = events,
                                enabled = true
                            )
                        }.onSuccess { res ->
                            haptics.confirm()
                            if (res.secret.isNotBlank()) {
                                createdSecretBanner = name to res.secret
                            }
                            reload()
                        }.onFailure { err ->
                            haptics.reject()
                            Toast.makeText(context, err.message ?: (if (isZh) "创建失败" else "Create failed"), Toast.LENGTH_LONG).show()
                        }
                    } else {
                        runCatching {
                            repository.api.updateWebhook(
                                id = cur.id,
                                name = name,
                                direction = direction,
                                targetUrl = targetUrl,
                                events = events
                            )
                        }.onSuccess {
                            haptics.confirm()
                            reload()
                        }.onFailure { err ->
                            haptics.reject()
                            Toast.makeText(context, err.message ?: (if (isZh) "更新失败" else "Update failed"), Toast.LENGTH_LONG).show()
                        }
                    }
                }
            }
        )
    }

    logsTarget?.let { hook ->
        AlertDialog(
            onDismissRequest = { logsTarget = null },
            containerColor = colors.bgCard,
            title = { Text("${hook.name} · ${tr("投递日志", "Delivery Logs")}", color = colors.textPrimary, fontSize = 16.sp) },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 340.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (loadingLogs) {
                        CircularProgressIndicator(modifier = Modifier.align(Alignment.CenterHorizontally))
                    } else if (logs.isEmpty()) {
                        Text(tr("暂无投递记录", "No delivery logs yet"), color = colors.textMuted, fontSize = 13.sp)
                    } else {
                        logs.forEach { log ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.bgSurface2,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            text = "HTTP ${log.statusCode}",
                                            color = if (log.ok) colors.success else colors.danger,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.weight(1f)
                                        )
                                        log.latencyMs?.let { ms ->
                                            Text("${ms}ms", color = colors.textMuted, fontSize = 11.sp)
                                        }
                                    }
                                    Text(
                                        text = TimeFormatter.formatSeparatorTimestamp(log.receivedAtMs, isZh),
                                        color = colors.textMuted,
                                        fontSize = 11.sp
                                    )
                                    if (!log.error.isNullOrBlank()) {
                                        Text(log.error, color = colors.danger, fontSize = 11.5.sp)
                                    }
                                    if (!log.payloadJson.isNullOrBlank()) {
                                        Text(
                                            text = log.payloadJson.take(180),
                                            color = colors.textSecondary,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace,
                                            maxLines = 3,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { logsTarget = null }) {
                    Text(tr("关闭", "Close"), color = colors.blueAccent)
                }
            }
        )
    }

    deleteConfirmTarget?.let { hook ->
        AlertDialog(
            onDismissRequest = { deleteConfirmTarget = null },
            containerColor = colors.bgCard,
            title = { Text(tr("删除 Webhook？", "Delete Webhook?"), color = colors.textPrimary) },
            text = { Text(tr("确定删除「${hook.name}」吗？", "Delete \"${hook.name}\"?"), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    val id = hook.id
                    deleteConfirmTarget = null
                    scope.launch {
                        runCatching { repository.api.deleteWebhook(id) }
                            .onSuccess {
                                haptics.confirm()
                                reload()
                            }
                            .onFailure { err ->
                                Toast.makeText(context, err.message ?: (if (isZh) "删除失败" else "Delete failed"), Toast.LENGTH_SHORT).show()
                            }
                    }
                }) {
                    Text(tr("删除", "Delete"), color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteConfirmTarget = null }) {
                    Text(tr("取消", "Cancel"), color = colors.textSecondary)
                }
            }
        )
    }
}

@Composable
private fun WebhookEditorDialog(
    existing: WebhookRecord?,
    onDismiss: () -> Unit,
    onSave: (name: String, direction: String, targetUrl: String, events: List<String>) -> Unit
) {
    val colors = RokBotPalette
    var name by remember(existing) { mutableStateOf(existing?.name.orEmpty()) }
    var direction by remember(existing) { mutableStateOf(existing?.direction?.ifBlank { "both" } ?: "both") }
    var targetUrl by remember(existing) { mutableStateOf(existing?.targetUrl.orEmpty()) }
    val selectedEvents = remember(existing) {
        mutableStateListOf<String>().apply {
            addAll(existing?.events?.ifEmpty { AVAILABLE_WEBHOOK_EVENTS } ?: AVAILABLE_WEBHOOK_EVENTS)
        }
    }

    val needsTargetUrl = direction == "outbound"
    val valid = name.trim().isNotEmpty() && (!needsTargetUrl || targetUrl.trim().startsWith("http"))

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.bgCard,
        title = {
            Text(
                text = if (existing == null) tr("新建 Webhook", "New Webhook") else tr("编辑 Webhook", "Edit Webhook"),
                color = colors.textPrimary
            )
        },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text(tr("名称", "Name")) },
                    placeholder = { Text("Slack / CI / Zapier") },
                    singleLine = true,
                    shape = RoundedCornerShape(RokBotRadius.input),
                    modifier = Modifier.fillMaxWidth()
                )

                Text(tr("方向", "Direction"), color = colors.textSecondary, fontSize = 12.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(
                        "both" to tr("双向", "Both"),
                        "outbound" to tr("出站", "Outbound"),
                        "inbound" to tr("入站", "Inbound")
                    ).forEach { (key, label) ->
                        FilterChip(
                            selected = direction == key,
                            onClick = { direction = key },
                            label = { Text(label, fontSize = 12.sp) },
                            shape = RoundedCornerShape(RokBotRadius.pill)
                        )
                    }
                }

                if (direction != "inbound") {
                    OutlinedTextField(
                        value = targetUrl,
                        onValueChange = { targetUrl = it },
                        label = { Text(tr("目标回调 URL", "Target URL")) },
                        placeholder = { Text("https://example.com/webhook") },
                        singleLine = true,
                        shape = RoundedCornerShape(RokBotRadius.input),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                Text(tr("订阅事件", "Events"), color = colors.textSecondary, fontSize = 12.sp)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    AVAILABLE_WEBHOOK_EVENTS.forEach { ev ->
                        val checked = ev in selectedEvents
                        FilterChip(
                            selected = checked,
                            onClick = {
                                if (checked) selectedEvents.remove(ev) else selectedEvents.add(ev)
                            },
                            label = { Text(ev, fontSize = 11.sp) },
                            shape = RoundedCornerShape(RokBotRadius.pill)
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = valid,
                onClick = { onSave(name.trim(), direction, targetUrl.trim(), selectedEvents.toList()) },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
            ) {
                Text(tr("保存", "Save"))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(tr("取消", "Cancel"), color = colors.textSecondary)
            }
        }
    )
}
