package dev.rokbot.app.ui.settings

import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.nativeapp.AppContextHolder
import dev.rokbot.nativeapp.ConnectionHistory
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.time.ZoneId

@Composable
fun SettingsHomeScreen(
    repository: ChatRepository,
    gatewayUrl: String?,
    initialAnchor: String? = null,
    onClose: () -> Unit,
    onOpenSubpage: (SettingsSubpageRoute) -> Unit,
    onOpenConnectors: () -> Unit,
    onOpenAvatarStyle: () -> Unit,
    onOpenPairing: () -> Unit,
    onSignedOut: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var notifFreq by remember { mutableStateOf("every-reply") }
    var showNotifFreqSheet by remember { mutableStateOf(false) }
    var showRevokeConfirm by remember { mutableStateOf(false) }
    var showSignOutConfirm by remember { mutableStateOf(false) }
    var highlightedSection by remember(initialAnchor) { mutableStateOf(initialAnchor?.lowercase()) }

    LaunchedEffect(initialAnchor) {
        if (!initialAnchor.isNullOrBlank()) {
            delay(1200L)
            highlightedSection = null
        }
    }

    LaunchedEffect(Unit) {
        runCatching { repository.api.getNotificationSettings() }
            .onSuccess { notifFreq = it.frequency }
    }

    Scaffold(containerColor = colors.bgPaper) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
        ) {
            // Top bar with close X circle
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CircleIconButton(
                    icon = Icons.Rounded.Close,
                    contentDescription = tr("关闭", "Close"),
                    onClick = onClose
                )
                Spacer(Modifier.width(12.dp))
                Text(
                    text = tr("设置", "Settings"),
                    color = colors.textPrimary,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            // 1. Account & Usage
            InsetGroup(highlighted = highlightedSection == "account" || highlightedSection == "usage") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { NativeActivityLauncher.launchProfile(context) }
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val profileUrl = state.profile.avatarDataUrl?.takeIf { it.isNotBlank() }
                    Box(modifier = Modifier.size(48.dp).clip(CircleShape)) {
                        SingleAvatarCore(
                            id = Storage.getDeviceId(context) ?: "user",
                            name = state.profile.displayName.ifBlank { Storage.getAccountDisplayName(context) ?: "RokBot User" },
                            avatarUrl = profileUrl,
                            size = 48.dp
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = state.profile.displayName.ifBlank { Storage.getAccountDisplayName(context) ?: "RokBot" },
                            color = colors.textPrimary,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = gatewayUrl ?: "RokBot Host",
                            color = colors.textSecondary,
                            fontSize = 13.sp
                        )
                    }
                    Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = colors.textMuted)
                }
                InsetDivider()
                InsetNavRow(
                    title = tr("用量", "Usage"),
                    leadingIcon = Icons.Rounded.BarChart,
                    onClick = { NativeActivityLauncher.launchUsage(context) }
                )
            }

            // 2. Connect apps, Plugins Marketplace & Coding Workbench
            SectionLabel(tr("应用与插件", "Integrations"))
            InsetGroup(highlighted = highlightedSection == "plugins" || highlightedSection == "connectors") {
                InsetNavRow(
                    title = tr("连接应用", "Connect apps"),
                    subtitle = tr("MCP、CUA 桌面操控与 OAuth 连接器", "MCP, Desktop CUA & OAuth connectors"),
                    leadingIcon = Icons.Rounded.Hub,
                    onClick = onOpenConnectors
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("插件市场", "Plugins Marketplace"),
                    subtitle = tr("浏览、安装与管理本地插件", "Browse and manage plugins"),
                    leadingIcon = Icons.Rounded.Extension,
                    onClick = { NativeActivityLauncher.launchPlugins(context) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("编程工作台", "Coding workbench"),
                    leadingIcon = Icons.Rounded.Code,
                    onClick = { NativeActivityLauncher.launchPluginWorkbench(context) }
                )
            }

            // 3. Bot
            SectionLabel("Bot")
            InsetGroup(highlighted = highlightedSection == "computers" || highlightedSection == "migrate") {
                InsetToggleRow(
                    title = tr("自动设置时区", "Set time zone automatically"),
                    subtitle = tr("Bot 的电脑跟随本设备时区", "Your Bot's computer follows this device's time zone"),
                    checked = !state.hostSettings.userTimeZoneOverride,
                    leadingIcon = Icons.Rounded.Schedule,
                    onCheckedChange = { auto ->
                        val tz = ZoneId.systemDefault().id
                        scope.launch {
                            runCatching {
                                repository.updateHostSettingsPatch(buildJsonObject {
                                    put("userTimeZoneOverride", !auto)
                                    if (auto) put("userTimeZone", tz)
                                })
                            }
                        }
                    }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("时区", "Time zone"),
                    trailingText = state.hostSettings.userTimeZone.ifBlank { ZoneId.systemDefault().id },
                    leadingIcon = Icons.Rounded.Public,
                    enabled = state.hostSettings.userTimeZoneOverride,
                    onClick = { onOpenSubpage(SettingsSubpageRoute.TIMEZONE) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("Bot 的电脑", "Bot computer"),
                    leadingIcon = Icons.Rounded.Computer,
                    onClick = { NativeActivityLauncher.launchComputers(context) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("导入记忆", "Import memory"),
                    leadingIcon = Icons.Rounded.MoveToInbox,
                    onClick = { NativeActivityLauncher.launchMigrate(context) }
                )
            }

            // 4. AI
            SectionLabel("AI")
            InsetGroup(highlighted = highlightedSection == "model") {
                val isMember = Storage.getAccountRole(context).equals("member", ignoreCase = true)
                InsetNavRow(
                    title = tr("模型", "Model"),
                    leadingIcon = Icons.Rounded.AutoAwesome,
                    trailingIcon = if (isMember) Icons.Rounded.Lock else Icons.Rounded.ChevronRight,
                    onClick = { NativeActivityLauncher.launchModels(context) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("输入建议", "Input suggestions"),
                    leadingIcon = Icons.Rounded.TipsAndUpdates,
                    onClick = { NativeActivityLauncher.launchSuggestionsSettings(context) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("主动互动", "Proactive interaction"),
                    leadingIcon = Icons.Rounded.Bolt,
                    onClick = { NativeActivityLauncher.launchProactiveSettings(context) }
                )
                InsetDivider()
                InsetToggleRow(
                    title = tr("自动审查", "Auto review"),
                    checked = state.hostSettings.autoReviewInstructions.isEnabled,
                    leadingIcon = Icons.Rounded.VerifiedUser,
                    onCheckedChange = { enabled ->
                        scope.launch {
                            runCatching {
                                repository.updateHostSettingsPatch(buildJsonObject {
                                    putJsonObject("autoReviewInstructions") {
                                        put("isEnabled", enabled)
                                    }
                                })
                            }
                        }
                    }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("自动审查规则与权限", "Auto-review rules & permissions"),
                    trailingText = state.hostSettings.localToolPermission,
                    leadingIcon = Icons.Rounded.Rule,
                    onClick = { onOpenSubpage(SettingsSubpageRoute.AUTO_REVIEW) }
                )
            }

            // 5. Notifications
            SectionLabel(tr("通知", "Notifications"))
            InsetGroup(highlighted = highlightedSection == "notifications") {
                InsetToggleRow(
                    title = tr("通知", "Notifications"),
                    checked = state.hostSettings.notifications.isEnabled,
                    leadingIcon = Icons.Rounded.NotificationsNone,
                    onCheckedChange = { enabled ->
                        scope.launch {
                            runCatching {
                                repository.updateHostSettingsPatch(buildJsonObject {
                                    putJsonObject("notifications") { put("isEnabled", enabled) }
                                })
                            }
                        }
                    }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("通知频率", "Frequency"),
                    trailingText = when (notifFreq) {
                        "task-complete" -> tr("仅任务完成", "Task complete only")
                        "attention-only" -> tr("仅需处理", "Needs attention only")
                        else -> tr("每条回复", "Every reply")
                    },
                    leadingIcon = Icons.Rounded.FilterList,
                    onClick = { showNotifFreqSheet = true }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("提示音预览", "Notification sound"),
                    trailingText = state.selectedSoundResName.removePrefix("ping_"),
                    leadingIcon = Icons.Rounded.MusicNote,
                    onClick = { onOpenSubpage(SettingsSubpageRoute.SOUND_PREVIEW) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("推送方式", "Push provider"),
                    leadingIcon = Icons.Rounded.NotificationsActive,
                    onClick = { NativeActivityLauncher.launchPushSettings(context) }
                )
            }

            // 6. Appearance & Personalization
            SectionLabel(tr("外观与交互", "Appearance"))
            InsetGroup {
                InsetNavRow(
                    title = tr("外观", "Appearance"),
                    trailingText = when (state.appearance) {
                        "light" -> tr("浅色", "Light")
                        "dark" -> tr("深色", "Dark")
                        else -> tr("跟随系统", "System")
                    },
                    leadingIcon = Icons.Rounded.Contrast,
                    onClick = { onOpenSubpage(SettingsSubpageRoute.APPEARANCE) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("语言", "Language"),
                    trailingText = when (state.language) {
                        "zh" -> "简体中文"
                        "en" -> "English"
                        else -> tr("跟随系统", "System")
                    },
                    leadingIcon = Icons.Rounded.Translate,
                    onClick = { onOpenSubpage(SettingsSubpageRoute.LANGUAGE) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("触感反馈", "Haptics"),
                    trailingText = if (state.hapticsEnabled) tr("开", "On") else tr("关", "Off"),
                    leadingIcon = Icons.Rounded.Vibration,
                    onClick = { onOpenSubpage(SettingsSubpageRoute.HAPTICS) }
                )
                InsetDivider()
                val curAvatarStyle = BotAvatarStyle.fromId(state.avatarStyle)
                InsetNavRow(
                    title = tr("Bot 图标样式", "Bot Icon Style"),
                    trailingText = if (isZh) curAvatarStyle.nameZh else curAvatarStyle.nameEn,
                    leadingIcon = Icons.Rounded.Style,
                    onClick = onOpenAvatarStyle
                )
            }

            // 7. System
            SectionLabel(tr("系统", "System"))
            InsetGroup(highlighted = highlightedSection == "connection" || highlightedSection == "updates" || highlightedSection == "about") {
                InsetNavRow(
                    title = tr("连接与登录", "Connect & Sign In"),
                    subtitle = listOfNotNull(gatewayUrl, state.routeLabel).joinToString(" · "),
                    leadingIcon = Icons.Rounded.Link,
                    onClick = onOpenPairing
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("撤销本设备", "Revoke this device"),
                    leadingIcon = Icons.Rounded.PhonelinkErase,
                    titleColor = colors.danger,
                    trailingIcon = null,
                    onClick = { showRevokeConfirm = true }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("更新", "Updates"),
                    leadingIcon = Icons.Rounded.SystemUpdate,
                    onClick = { NativeActivityLauncher.launchUpdates(context) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("关于", "About"),
                    leadingIcon = Icons.Rounded.Info,
                    onClick = { NativeActivityLauncher.launchAbout(context) }
                )
                InsetDivider()
                InsetNavRow(
                    title = tr("退出登录", "Sign out"),
                    leadingIcon = Icons.Rounded.Logout,
                    titleColor = colors.danger,
                    trailingIcon = null,
                    onClick = { showSignOutConfirm = true }
                )
            }

            Spacer(Modifier.height(32.dp))
        }
    }

    if (showNotifFreqSheet) {
        ModalBottomSheet(
            onDismissRequest = { showNotifFreqSheet = false },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Text(
                    text = tr("通知频率", "Notification Frequency"),
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(bottom = 12.dp)
                )
                InsetGroup {
                    val options = listOf(
                        Triple("every-reply", tr("每条回复", "Every reply"), tr("Bot 每次回复都提醒", "Notify on every Bot reply")),
                        Triple("task-complete", tr("仅任务完成", "Task complete only"), tr("仅在长任务或回合完成时提醒", "Notify only when a task completes")),
                        Triple("attention-only", tr("仅需处理", "Needs attention only"), tr("仅在需要你审批或回答时提醒", "Notify only for approvals or questions"))
                    )
                    options.forEachIndexed { idx, (key, label, sub) ->
                        if (idx > 0) InsetDivider()
                        InsetNavRow(
                            title = label,
                            subtitle = sub,
                            trailingIcon = if (notifFreq == key) Icons.Rounded.Check else null,
                            onClick = {
                                showNotifFreqSheet = false
                                notifFreq = key
                                scope.launch {
                                    runCatching { repository.api.updateNotificationSettings(key) }
                                        .onSuccess { notifFreq = it.frequency }
                                }
                            }
                        )
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }

    if (showRevokeConfirm) {
        AlertDialog(
            onDismissRequest = { showRevokeConfirm = false },
            containerColor = colors.bgCard,
            title = { Text(tr("撤销本设备？", "Revoke this device?"), color = colors.textPrimary) },
            text = { Text(tr("设备令牌将立即失效，需重新配对。", "Token becomes invalid immediately."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    showRevokeConfirm = false
                    scope.launch {
                        runCatching { repository.api.revokeDevice() }
                            .onFailure { Toast.makeText(context, it.message ?: "Revoke failed", Toast.LENGTH_SHORT).show() }
                        ConnectionHistory.forgetCurrent(context)
                        Storage.clearCredentials(context)
                        AppContextHolder.onPairingChanged()
                        onSignedOut()
                    }
                }) { Text(tr("撤销", "Revoke"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { showRevokeConfirm = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }

    if (showSignOutConfirm) {
        AlertDialog(
            onDismissRequest = { showSignOutConfirm = false },
            containerColor = colors.bgCard,
            title = { Text(tr("退出登录？", "Sign out?"), color = colors.textPrimary) },
            text = { Text(tr("将清除本地设备凭证并返回配对页。", "Clears local credentials and returns to pairing."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    showSignOutConfirm = false
                    ConnectionHistory.forgetCurrent(context)
                    Storage.clearCredentials(context)
                    AppContextHolder.onPairingChanged()
                    onSignedOut()
                }) { Text(tr("退出", "Sign out"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { showSignOutConfirm = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}
