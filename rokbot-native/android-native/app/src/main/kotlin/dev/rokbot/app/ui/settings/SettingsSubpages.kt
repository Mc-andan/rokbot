package dev.rokbot.app.ui.settings

import android.media.MediaPlayer
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.R
import dev.rokbot.app.data.model.ConnectorInfo
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import kotlinx.serialization.json.add
import java.time.ZoneId

enum class SettingsSubpageRoute(val route: String) {
    APPEARANCE("appearance"),
    LANGUAGE("language"),
    TIMEZONE("timezone"),
    SOUND_PREVIEW("sound_preview"),
    HAPTICS("haptics"),
    AUTO_REVIEW("auto_review"),
    CONNECTORS("connectors")
}

@Composable
private fun SubpageScaffold(
    title: String,
    onBack: () -> Unit,
    content: @Composable ColumnScope.() -> Unit
) {
    val colors = RokBotPalette
    Scaffold(containerColor = colors.bgPaper) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = 16.dp)
        ) {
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
                Spacer(Modifier.width(12.dp))
                Text(
                    text = title,
                    color = colors.textPrimary,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            content()
        }
    }
}

@Composable
fun AppearanceSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val options = listOf(
        "auto" to tr("跟随系统", "System"),
        "light" to tr("浅色", "Light"),
        "dark" to tr("深色", "Dark")
    )
    SubpageScaffold(title = tr("外观", "Appearance"), onBack = onBack) {
        Spacer(Modifier.height(8.dp))
        InsetGroup {
            options.forEachIndexed { idx, (key, label) ->
                if (idx > 0) InsetDivider()
                InsetNavRow(
                    title = label,
                    trailingIcon = if (state.appearance == key) Icons.Rounded.Check else null,
                    onClick = { repository.setAppearance(key) }
                )
            }
        }
    }
}

@Composable
fun LanguageSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val options = listOf(
        "auto" to tr("跟随系统", "System"),
        "zh" to "简体中文",
        "en" to "English"
    )
    SubpageScaffold(title = tr("语言", "Language"), onBack = onBack) {
        Spacer(Modifier.height(8.dp))
        InsetGroup {
            options.forEachIndexed { idx, (key, label) ->
                if (idx > 0) InsetDivider()
                InsetNavRow(
                    title = label,
                    trailingIcon = if (state.language == key) Icons.Rounded.Check else null,
                    onClick = { repository.setLanguage(key) }
                )
            }
        }
    }
}

@Composable
fun TimezoneSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val scope = rememberCoroutineScope()
    var search by remember { mutableStateOf("") }
    val allZones = remember { ZoneId.getAvailableZoneIds().sorted() }
    val filteredZones = remember(search) {
        if (search.isBlank()) allZones.take(60)
        else allZones.filter { it.contains(search, ignoreCase = true) }.take(60)
    }

    SubpageScaffold(title = tr("时区", "Time zone"), onBack = onBack) {
        InsetGroup {
            InsetToggleRow(
                title = tr("自动设置时区", "Set time zone automatically"),
                subtitle = tr("Bot 的电脑跟随本设备时区", "Your Bot's computer follows this device's time zone"),
                checked = !state.hostSettings.userTimeZoneOverride,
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
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = search,
            onValueChange = { search = it },
            placeholder = { Text(tr("搜索 IANA 时区…", "Search IANA time zone…")) },
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
            singleLine = true,
            enabled = state.hostSettings.userTimeZoneOverride,
            shape = RoundedCornerShape(RokBotRadius.pill),
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(10.dp))
        LazyColumn(modifier = Modifier.weight(1f)) {
            items(filteredZones) { zone ->
                val selected = state.hostSettings.userTimeZone == zone
                InsetNavRow(
                    title = zone,
                    trailingIcon = if (selected) Icons.Rounded.Check else null,
                    enabled = state.hostSettings.userTimeZoneOverride,
                    onClick = {
                        scope.launch {
                            runCatching {
                                repository.updateHostSettingsPatch(buildJsonObject {
                                    put("userTimeZoneOverride", true)
                                    put("userTimeZone", zone)
                                })
                            }
                        }
                    }
                )
                InsetDivider()
            }
        }
    }
}

@Composable
fun SoundPreviewSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val context = LocalContext.current
    var activePlayer by remember { mutableStateOf<MediaPlayer?>(null) }

    DisposableEffect(Unit) {
        onDispose { activePlayer?.release() }
    }

    val sounds = remember {
        listOf(
            Triple("ping_1_open_blip", R.raw.ping_1_open_blip, "Open Blip (1)"),
            Triple("ping_2_tick", R.raw.ping_2_tick, "Soft Tick (2)"),
            Triple("ping_3_double_tick", R.raw.ping_3_double_tick, "Double Tick (3)"),
            Triple("ping_4_chime_a", R.raw.ping_4_chime_a, "Chime A (4)"),
            Triple("ping_5_chime_b", R.raw.ping_5_chime_b, "Chime B (5)")
        )
    }

    SubpageScaffold(title = tr("提示音预览", "Notification sounds"), onBack = onBack) {
        Spacer(Modifier.height(8.dp))
        InsetGroup {
            sounds.forEachIndexed { idx, (key, resId, label) ->
                if (idx > 0) InsetDivider()
                val selected = state.selectedSoundResName == key
                InsetNavRow(
                    title = label,
                    leadingIcon = Icons.Rounded.MusicNote,
                    trailingText = if (selected) tr("已选", "Selected") else tr("试听", "Play"),
                    trailingIcon = if (selected) Icons.Rounded.Check else Icons.Rounded.PlayArrow,
                    onClick = {
                        repository.setSelectedSound(key)
                        runCatching {
                            activePlayer?.release()
                            activePlayer = MediaPlayer.create(context, resId)?.apply {
                                setOnCompletionListener { mp ->
                                    mp.release()
                                    if (activePlayer === mp) activePlayer = null
                                }
                                start()
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
fun HapticsSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val haptics = LocalHapticFeedback.current
    SubpageScaffold(title = tr("触感反馈", "Haptics"), onBack = onBack) {
        Spacer(Modifier.height(8.dp))
        InsetGroup {
            InsetToggleRow(
                title = tr("启用触感反馈", "Enable haptic feedback"),
                subtitle = tr("长按消息和滑动引用时触发震动反馈", "Vibrate on long-press and swipe-to-quote"),
                checked = state.hapticsEnabled,
                onCheckedChange = { enabled ->
                    repository.setHapticsEnabled(enabled)
                    if (enabled) haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                }
            )
            InsetDivider()
            InsetNavRow(
                title = tr("测试长按触感", "Test long-press pulse"),
                leadingIcon = Icons.Rounded.Vibration,
                trailingIcon = null,
                onClick = { haptics.performHapticFeedback(HapticFeedbackType.LongPress) }
            )
            InsetDivider()
            InsetNavRow(
                title = tr("测试滑动阈值触感", "Test quote threshold tick"),
                leadingIcon = Icons.Rounded.TouchApp,
                trailingIcon = null,
                onClick = { haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
            )
        }
    }
}

@Composable
fun AutoReviewRulesSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()
    var newAllowRule by remember { mutableStateOf("") }
    var newBlockRule by remember { mutableStateOf("") }

    val rules = state.hostSettings.autoReviewInstructions
    val perm = state.hostSettings.localToolPermission

    fun savePatch(
        enabled: Boolean = rules.isEnabled,
        allow: List<String> = rules.allowInstructions,
        block: List<String> = rules.blockInstructions,
        toolPerm: String = perm
    ) {
        scope.launch {
            runCatching {
                repository.updateHostSettingsPatch(buildJsonObject {
                    put("localToolPermission", toolPerm)
                    putJsonObject("autoReviewInstructions") {
                        put("isEnabled", enabled)
                        putJsonArray("allowInstructions") { allow.forEach { add(it) } }
                        putJsonArray("blockInstructions") { block.forEach { add(it) } }
                    }
                })
            }
        }
    }

    SubpageScaffold(title = tr("自动审查规则", "Auto-review rules"), onBack = onBack) {
        Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
            Spacer(Modifier.height(8.dp))
            InsetGroup {
                InsetToggleRow(
                    title = tr("启用自动审查", "Enable auto-review"),
                    checked = rules.isEnabled,
                    onCheckedChange = { savePatch(enabled = it) }
                )
            }
            SectionLabel(tr("本地工具权限", "Local tool permission"))
            InsetGroup {
                listOf(
                    "always" to tr("始终允许", "Always allow"),
                    "ask" to tr("每次询问", "Ask every time"),
                    "never" to tr("禁止", "Never")
                ).forEachIndexed { idx, (key, label) ->
                    if (idx > 0) InsetDivider()
                    InsetNavRow(
                        title = label,
                        trailingIcon = if (perm == key) Icons.Rounded.Check else null,
                        onClick = { savePatch(toolPerm = key) }
                    )
                }
            }

            SectionLabel(tr("允许规则", "Allow rules"))
            InsetGroup {
                rules.allowInstructions.forEachIndexed { idx, rule ->
                    if (idx > 0) InsetDivider()
                    InsetNavRow(
                        title = rule,
                        trailingIcon = Icons.Rounded.Close,
                        onClick = { savePatch(allow = rules.allowInstructions - rule) }
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = newAllowRule,
                        onValueChange = { newAllowRule = it },
                        placeholder = { Text(tr("新增允许规则…", "Add allow rule…")) },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(
                        enabled = newAllowRule.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                        onClick = {
                            val r = newAllowRule.trim()
                            newAllowRule = ""
                            savePatch(allow = rules.allowInstructions + r)
                        }
                    ) { Text(tr("添加", "Add")) }
                }
            }

            SectionLabel(tr("拦截规则", "Block rules"))
            InsetGroup {
                rules.blockInstructions.forEachIndexed { idx, rule ->
                    if (idx > 0) InsetDivider()
                    InsetNavRow(
                        title = rule,
                        trailingIcon = Icons.Rounded.Close,
                        onClick = { savePatch(block = rules.blockInstructions - rule) }
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = newBlockRule,
                        onValueChange = { newBlockRule = it },
                        placeholder = { Text(tr("新增拦截规则…", "Add block rule…")) },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(
                        enabled = newBlockRule.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                        onClick = {
                            val r = newBlockRule.trim()
                            newBlockRule = ""
                            savePatch(block = rules.blockInstructions + r)
                        }
                    ) { Text(tr("添加", "Add")) }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
fun ConnectorsSubpage(
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val colors = RokBotPalette
    var connectors by remember { mutableStateOf<List<ConnectorInfo>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        loading = true
        connectors = runCatching { repository.api.listConnectors() }.getOrDefault(emptyList())
        loading = false
    }

    SubpageScaffold(title = tr("连接器 (MCP)", "Connectors"), onBack = onBack) {
        if (loading) {
            LinearProgressIndicator(modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp))
        } else if (connectors.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(tr("暂无已配置的连接器", "No connectors configured"), color = colors.textMuted)
            }
        } else {
            Spacer(Modifier.height(8.dp))
            InsetGroup {
                connectors.forEachIndexed { idx, c ->
                    if (idx > 0) InsetDivider()
                    InsetNavRow(
                        title = c.name.ifBlank { c.id },
                        subtitle = c.description.ifBlank { c.url ?: c.transport },
                        trailingText = if (c.connected) tr("已连接", "Connected") else c.status,
                        leadingIcon = Icons.Rounded.Hub,
                        trailingIcon = null,
                        onClick = {}
                    )
                }
            }
        }
    }
}
