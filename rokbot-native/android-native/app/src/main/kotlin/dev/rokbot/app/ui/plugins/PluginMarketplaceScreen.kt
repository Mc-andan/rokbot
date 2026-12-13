package dev.rokbot.app.ui.plugins

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.MarketplacePluginItem
import dev.rokbot.app.data.model.PluginRegistryItem
import dev.rokbot.app.data.remote.HostEventDecoder
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.CircleIconButton
import dev.rokbot.app.ui.components.RokBotSwitch
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.parseHexColorOrNull
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

private const val SAMPLE_CUSTOM_MANIFEST_JSON = """{
  "id": "custom-focus-banner",
  "name": { "zh": "专注看板", "en": "Focus Banner" },
  "description": { "zh": "在首页展示今日目标与快捷提醒", "en": "Displays a daily focus stat card on Home" },
  "version": "1.0.0",
  "author": "You",
  "category": "productivity",
  "icon": "sparkles",
  "permissions": ["ui:slots"],
  "ui": {
    "themeTokens": { "--rok-blue-accent": "#0EA5E9" },
    "slots": [
      {
        "id": "focus-home-stat",
        "slot": "home.banner",
        "title": { "zh": "今日专注", "en": "Daily Focus" },
        "kind": "widget",
        "widget": {
          "type": "stat_grid",
          "title": { "zh": "工作区专注面板", "en": "Workspace Focus" },
          "items": [
            { "label": { "zh": "核心目标", "en": "Goal" }, "value": "Ship R16", "tone": "accent" },
            { "label": { "zh": "状态", "en": "Status" }, "value": "On Track", "tone": "success" }
          ]
        }
      }
    ]
  }
}"""

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PluginMarketplaceScreen(
    repository: ChatRepository,
    onBack: () -> Unit,
    onOpenConnectors: (() -> Unit)? = null
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()

    var searchQuery by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf("all") }
    var installedOnly by remember { mutableStateOf(false) }
    var items by remember { mutableStateOf<List<MarketplacePluginItem>>(emptyList()) }
    var categories by remember { mutableStateOf(listOf("all", "ui", "productivity", "development", "automation", "ai")) }
    var registries by remember { mutableStateOf<List<PluginRegistryItem>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var busyPluginId by remember { mutableStateOf<String?>(null) }

    var configuringPlugin by remember { mutableStateOf<MarketplacePluginItem?>(null) }
    var showCustomDialog by remember { mutableStateOf(false) }
    var showRegistriesDialog by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            isLoading = true
            runCatching {
                repository.api.listPluginMarketplace(query = "", category = "all")
            }.onSuccess { res ->
                items = res.items
                if (res.categories.isNotEmpty()) categories = res.categories
                registries = res.registries
                loadError = null
            }.onFailure { err ->
                loadError = err.message ?: (if (isZh) "无法加载插件市场" else "Failed to load plugin marketplace")
            }
            isLoading = false
        }
    }

    LaunchedEffect(Unit) { reload() }

    val filteredItems = remember(items, searchQuery, selectedCategory, installedOnly) {
        val q = searchQuery.trim().lowercase()
        items.filter { item ->
            if (installedOnly && !item.installed) return@filter false
            if (selectedCategory != "all" && !item.category.equals(selectedCategory, ignoreCase = true)) {
                return@filter false
            }
            if (q.isNotEmpty()) {
                val hay = "${item.id} ${item.name.zh} ${item.name.en} ${item.description.zh} ${item.description.en} ${item.category}".lowercase()
                if (!hay.contains(q)) return@filter false
            }
            true
        }
    }

    val pageBg = if (colors.isDark) colors.bgPaper else colors.bgSidebar

    Scaffold(containerColor = pageBg) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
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
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = tr("插件市场与扩展", "Plugin Marketplace"),
                        color = colors.textPrimary,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = tr("UI 主题、斜杠命令、工具与自定义清单", "UI extensions, slash commands & custom manifests"),
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                CircleIconButton(
                    icon = Icons.Rounded.Source,
                    contentDescription = tr("插件源", "Registries"),
                    onClick = { showRegistriesDialog = true }
                )
                Spacer(Modifier.width(6.dp))
                CircleIconButton(
                    icon = Icons.Rounded.Add,
                    contentDescription = tr("自定义插件", "Custom Plugin"),
                    onClick = { showCustomDialog = true }
                )
            }

            // Distinction banner: Plugins vs Connectors
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = colors.blueAccent.copy(alpha = if (colors.isDark) 0.14f else 0.08f),
                border = BorderStroke(RokBotSize.border, colors.blueAccent.copy(alpha = 0.28f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Extension,
                        contentDescription = null,
                        tint = colors.blueAccent,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = tr(
                            "扩展原生界面、主题与斜杠命令；MCP/OAuth 请在「连接应用」管理。",
                            "Extend UI, themes & slash commands. Use Connect Apps for MCP/OAuth."
                        ),
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        modifier = Modifier.weight(1f)
                    )
                    if (onOpenConnectors != null) {
                        TextButton(
                            onClick = onOpenConnectors,
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                        ) {
                            Text(tr("连接应用", "Connectors"), color = colors.blueAccent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            // Search bar
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                placeholder = { Text(tr("搜索插件名称、能力或分类…", "Search plugins, tools or categories…")) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                trailingIcon = {
                    if (searchQuery.isNotEmpty()) {
                        IconButton(onClick = { searchQuery = "" }) {
                            Icon(Icons.Rounded.Close, contentDescription = tr("清除", "Clear"))
                        }
                    }
                },
                singleLine = true,
                shape = RoundedCornerShape(RokBotRadius.pill),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(8.dp))

            // Category chips + Installed toggle
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                FilterChip(
                    selected = installedOnly,
                    onClick = { installedOnly = !installedOnly },
                    label = { Text(tr("已安装", "Installed"), fontSize = 12.sp) },
                    leadingIcon = if (installedOnly) {
                        { Icon(Icons.Rounded.Check, contentDescription = null, modifier = Modifier.size(14.dp)) }
                    } else null,
                    shape = RoundedCornerShape(RokBotRadius.pill)
                )
                categories.forEach { cat ->
                    val label = when (cat.lowercase()) {
                        "all" -> tr("全部", "All")
                        "ui" -> tr("界面 UI", "UI")
                        "productivity" -> tr("效率", "Productivity")
                        "development" -> tr("开发", "Dev")
                        "automation" -> tr("自动化", "Automation")
                        "ai" -> "AI"
                        else -> cat
                    }
                    FilterChip(
                        selected = selectedCategory == cat,
                        onClick = { selectedCategory = cat },
                        label = { Text(label, fontSize = 12.sp) },
                        shape = RoundedCornerShape(RokBotRadius.pill)
                    )
                }
            }

            if (isLoading) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp))
            }

            if (loadError != null) {
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.card),
                    color = colors.danger.copy(alpha = 0.1f),
                    border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)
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

            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(top = 6.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item(key = "settings_panel_slots") {
                    PluginSlotHost(
                        slotName = "settings.panel",
                        repository = repository
                    )
                }

                items(filteredItems, key = { it.id }) { item ->
                    MarketplacePluginCard(
                        item = item,
                        isBusy = busyPluginId == item.id,
                        onInstall = {
                            busyPluginId = item.id
                            scope.launch {
                                runCatching { repository.api.installMarketplacePlugin(item.id) }
                                    .onSuccess {
                                        haptics.confirm()
                                        Toast.makeText(
                                            context,
                                            if (isZh) "已安装 ${item.name.resolve(true)}" else "Installed ${item.name.resolve(false)}",
                                            Toast.LENGTH_SHORT
                                        ).show()
                                        repository.refreshPluginRuntime()
                                        reload()
                                    }
                                    .onFailure { err ->
                                        haptics.reject()
                                        Toast.makeText(context, err.message ?: (if (isZh) "安装失败" else "Install failed"), Toast.LENGTH_SHORT).show()
                                    }
                                busyPluginId = null
                            }
                        },
                        onToggle = { enabled ->
                            busyPluginId = item.id
                            scope.launch {
                                runCatching { repository.api.toggleMarketplacePlugin(item.id, enabled) }
                                    .onSuccess {
                                        haptics.confirm()
                                        repository.refreshPluginRuntime()
                                        reload()
                                    }
                                    .onFailure { err ->
                                        haptics.reject()
                                        Toast.makeText(context, err.message ?: (if (isZh) "操作失败" else "Failed"), Toast.LENGTH_SHORT).show()
                                    }
                                busyPluginId = null
                            }
                        },
                        onConfigure = { configuringPlugin = item },
                        onUninstall = {
                            busyPluginId = item.id
                            scope.launch {
                                runCatching { repository.api.uninstallMarketplacePlugin(item.id) }
                                    .onSuccess {
                                        haptics.confirm()
                                        Toast.makeText(
                                            context,
                                            if (isZh) "已卸载 ${item.name.resolve(true)}" else "Uninstalled ${item.name.resolve(false)}",
                                            Toast.LENGTH_SHORT
                                        ).show()
                                        repository.refreshPluginRuntime()
                                        reload()
                                    }
                                    .onFailure { err ->
                                        haptics.reject()
                                        Toast.makeText(context, err.message ?: (if (isZh) "卸载失败" else "Uninstall failed"), Toast.LENGTH_SHORT).show()
                                    }
                                busyPluginId = null
                            }
                        }
                    )
                }
            }
        }
    }

    configuringPlugin?.let { plugin ->
        PluginConfigSheet(
            plugin = plugin,
            onDismiss = { configuringPlugin = null },
            onSave = { configObj ->
                scope.launch {
                    runCatching { repository.api.updatePluginConfig(plugin.id, configObj) }
                        .onSuccess {
                            haptics.confirm()
                            configuringPlugin = null
                            Toast.makeText(context, if (isZh) "配置已保存" else "Configuration saved", Toast.LENGTH_SHORT).show()
                            repository.refreshPluginRuntime()
                            reload()
                        }
                        .onFailure { err ->
                            haptics.reject()
                            Toast.makeText(context, err.message ?: (if (isZh) "保存失败" else "Save failed"), Toast.LENGTH_LONG).show()
                        }
                }
            }
        )
    }

    if (showCustomDialog) {
        CustomPluginManifestDialog(
            onDismiss = { showCustomDialog = false },
            onCreate = { manifestJson ->
                scope.launch {
                    runCatching { repository.api.createCustomPlugin(manifestJson, enabled = true) }
                        .onSuccess { res ->
                            haptics.confirm()
                            showCustomDialog = false
                            Toast.makeText(
                                context,
                                if (isZh) "已安装自定义插件 ${res.id}" else "Installed custom plugin ${res.id}",
                                Toast.LENGTH_SHORT
                            ).show()
                            repository.refreshPluginRuntime()
                            reload()
                        }
                        .onFailure { err ->
                            haptics.reject()
                            Toast.makeText(context, err.message ?: (if (isZh) "创建失败" else "Create failed"), Toast.LENGTH_LONG).show()
                        }
                }
            }
        )
    }

    if (showRegistriesDialog) {
        PluginRegistriesDialog(
            registries = registries,
            onDismiss = { showRegistriesDialog = false },
            onAdd = { url, name ->
                scope.launch {
                    runCatching { repository.api.addPluginRegistry(url, name) }
                        .onSuccess { next ->
                            registries = next
                            haptics.confirm()
                        }
                        .onFailure { err ->
                            Toast.makeText(context, err.message ?: (if (isZh) "添加源失败" else "Failed to add registry"), Toast.LENGTH_SHORT).show()
                        }
                }
            },
            onRemove = { url ->
                scope.launch {
                    runCatching { repository.api.removePluginRegistry(url) }
                        .onSuccess { next ->
                            registries = next
                            haptics.confirm()
                        }
                }
            }
        )
    }
}

@Composable
private fun MarketplacePluginCard(
    item: MarketplacePluginItem,
    isBusy: Boolean,
    onInstall: () -> Unit,
    onToggle: (Boolean) -> Unit,
    onConfigure: () -> Unit,
    onUninstall: () -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val accentHint = remember(item.themeTokens) {
        parseHexColorOrNull(item.themeTokens["--rok-blue-accent"] ?: item.themeTokens["accentHex"])
    }

    Surface(
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(
            if (item.installed && item.enabled) 1.3.dp else RokBotSize.border,
            if (item.installed && item.enabled) colors.blueAccent.copy(alpha = 0.45f) else colors.border
        ),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = (accentHint ?: colors.blueAccent).copy(alpha = 0.14f),
                    modifier = Modifier.size(42.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = resolvePluginIcon(item.icon),
                            contentDescription = null,
                            tint = accentHint ?: colors.blueAccent,
                            modifier = Modifier.size(22.dp)
                        )
                    }
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = item.name.resolve(isZh),
                            color = colors.textPrimary,
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = colors.bgSurface2
                        ) {
                            Text(
                                text = "v${item.version}",
                                color = colors.textMuted,
                                fontSize = 10.5.sp,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }
                    Text(
                        text = "${item.author.ifBlank { "RokBot" }} · ${item.category}",
                        color = colors.textMuted,
                        fontSize = 12.sp
                    )
                }

                if (item.installed) {
                    RokBotSwitch(
                        checked = item.enabled,
                        enabled = !isBusy,
                        onCheckedChange = onToggle
                    )
                }
            }

            Text(
                text = item.description.resolve(isZh),
                color = colors.textSecondary,
                fontSize = 13.sp,
                lineHeight = 18.sp
            )

            // Capability badges
            val caps = buildList {
                if (item.slots.isNotEmpty()) add(tr("${item.slots.size} 个界面插槽", "${item.slots.size} UI slots"))
                if (item.tools.isNotEmpty()) add(tr("${item.tools.size} 个工具", "${item.tools.size} tools"))
                if (item.slashCommands.isNotEmpty()) {
                    add(item.slashCommands.joinToString(" ") { it.command })
                }
                if (item.themeTokens.isNotEmpty()) add(tr("主题覆盖", "Theme tokens"))
            }
            if (caps.isNotEmpty()) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    caps.forEach { cap ->
                        Surface(
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = colors.bgSurface2
                        ) {
                            Text(
                                text = cap,
                                color = colors.textSecondary,
                                fontSize = 11.sp,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }

            // Action row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (!item.installed) {
                    Button(
                        onClick = onInstall,
                        enabled = !isBusy,
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.accent,
                            contentColor = colors.accentText
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (isBusy) {
                            CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(15.dp), color = colors.accentText)
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(tr("安装插件", "Install"), fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp)
                    }
                } else {
                    if (item.configSchema.isNotEmpty()) {
                        OutlinedButton(
                            onClick = onConfigure,
                            enabled = !isBusy,
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            border = BorderStroke(RokBotSize.border, colors.border),
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Rounded.Tune, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(5.dp))
                            Text(tr("配置", "Configure"), fontSize = 13.sp)
                        }
                    }
                    if (!item.builtin) {
                        OutlinedButton(
                            onClick = onUninstall,
                            enabled = !isBusy,
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.45f)),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.danger),
                            modifier = if (item.configSchema.isEmpty()) Modifier.fillMaxWidth() else Modifier.weight(1f)
                        ) {
                            Text(tr("卸载", "Uninstall"), fontSize = 13.sp)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PluginConfigSheet(
    plugin: MarketplacePluginItem,
    onDismiss: () -> Unit,
    onSave: (JsonObject) -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val textValues = remember(plugin) {
        mutableStateMapOf<String, String>().apply {
            plugin.configSchema.forEach { f ->
                if (f.type != "boolean") {
                    val cur = (plugin.config[f.key] as? JsonPrimitive)?.contentOrNull
                        ?: (f.defaultValue as? JsonPrimitive)?.contentOrNull
                        ?: f.options.firstOrNull().orEmpty()
                    put(f.key, cur)
                }
            }
        }
    }
    val boolValues = remember(plugin) {
        mutableStateMapOf<String, Boolean>().apply {
            plugin.configSchema.forEach { f ->
                if (f.type == "boolean") {
                    val cur = (plugin.config[f.key] as? JsonPrimitive)?.booleanOrNull
                        ?: (f.defaultValue as? JsonPrimitive)?.booleanOrNull
                        ?: false
                    put(f.key, cur)
                }
            }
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
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "${plugin.name.resolve(isZh)} · ${tr("配置", "Configure")}",
                color = colors.textPrimary,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold
            )

            plugin.configSchema.forEach { field ->
                when (field.type) {
                    "boolean" -> {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = field.label.resolve(isZh),
                                color = colors.textPrimary,
                                fontSize = 14.sp,
                                modifier = Modifier.weight(1f)
                            )
                            RokBotSwitch(
                                checked = boolValues[field.key] == true,
                                onCheckedChange = { boolValues[field.key] = it }
                            )
                        }
                    }
                    "select" -> {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(field.label.resolve(isZh), color = colors.textSecondary, fontSize = 12.5.sp)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                field.options.forEach { opt ->
                                    FilterChip(
                                        selected = textValues[field.key] == opt,
                                        onClick = { textValues[field.key] = opt },
                                        label = { Text(opt, fontSize = 12.sp) },
                                        shape = RoundedCornerShape(RokBotRadius.pill)
                                    )
                                }
                            }
                        }
                    }
                    else -> {
                        OutlinedTextField(
                            value = textValues[field.key].orEmpty(),
                            onValueChange = { textValues[field.key] = it },
                            label = { Text(field.label.resolve(isZh)) },
                            singleLine = true,
                            shape = RoundedCornerShape(RokBotRadius.input),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            }

            Button(
                onClick = {
                    val cfg = buildJsonObject {
                        plugin.configSchema.forEach { f ->
                            if (f.type == "boolean") {
                                put(f.key, boolValues[f.key] == true)
                            } else {
                                put(f.key, textValues[f.key].orEmpty())
                            }
                        }
                    }
                    onSave(cfg)
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(
                    containerColor = colors.accent,
                    contentColor = colors.accentText
                ),
                modifier = Modifier.fillMaxWidth().height(46.dp)
            ) {
                Text(tr("保存配置", "Save Configuration"), fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun CustomPluginManifestDialog(
    onDismiss: () -> Unit,
    onCreate: (JsonObject) -> Unit
) {
    val colors = RokBotPalette
    var rawJson by remember { mutableStateOf(SAMPLE_CUSTOM_MANIFEST_JSON) }
    var parseError by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.bgCard,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = tr("导入自定义插件清单", "Custom Plugin Manifest"),
                    color = colors.textPrimary,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                TextButton(onClick = {
                    rawJson = SAMPLE_CUSTOM_MANIFEST_JSON
                    parseError = null
                }) {
                    Text(tr("重置示例", "Sample"), fontSize = 12.sp, color = colors.blueAccent)
                }
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = tr(
                        "输入符合 PluginManifest 规范的 JSON（支持 ui.themeTokens、ui.slots 与 slashCommands）。",
                        "Paste a valid PluginManifest JSON with ui.themeTokens, ui.slots & slashCommands."
                    ),
                    color = colors.textSecondary,
                    fontSize = 12.sp
                )
                OutlinedTextField(
                    value = rawJson,
                    onValueChange = {
                        rawJson = it
                        parseError = null
                    },
                    textStyle = LocalTextStyle.current.copy(
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.5.sp
                    ),
                    shape = RoundedCornerShape(RokBotRadius.input),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(230.dp)
                )
                if (!parseError.isNullOrBlank()) {
                    Text(parseError.orEmpty(), color = colors.danger, fontSize = 12.sp)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    runCatching { HostEventDecoder.json.parseToJsonElement(rawJson).jsonObject }
                        .onSuccess { obj -> onCreate(obj) }
                        .onFailure { err -> parseError = err.message ?: "Invalid JSON" }
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(
                    containerColor = colors.accent,
                    contentColor = colors.accentText
                )
            ) {
                Text(tr("安装", "Install"))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(tr("取消", "Cancel"), color = colors.textSecondary)
            }
        }
    )
}

@Composable
private fun PluginRegistriesDialog(
    registries: List<PluginRegistryItem>,
    onDismiss: () -> Unit,
    onAdd: (url: String, name: String) -> Unit,
    onRemove: (url: String) -> Unit
) {
    val colors = RokBotPalette
    var url by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.bgCard,
        title = { Text(tr("第三方插件源", "Plugin Registries"), color = colors.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (registries.isEmpty()) {
                    Text(tr("暂无自定义插件源", "No custom registries added"), color = colors.textMuted, fontSize = 13.sp)
                } else {
                    registries.forEach { reg ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(reg.name.ifBlank { "Registry" }, color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                Text(reg.url, color = colors.textSecondary, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            IconButton(onClick = { onRemove(reg.url) }, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text(tr("名称", "Name")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = url,
                    onValueChange = { url = it },
                    label = { Text(tr("源地址 (https://...)", "Registry URL")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = url.trim().startsWith("http"),
                onClick = {
                    onAdd(url.trim(), name.trim())
                    url = ""
                    name = ""
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
            ) {
                Text(tr("添加", "Add"))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(tr("关闭", "Close"), color = colors.textSecondary)
            }
        }
    )
}
