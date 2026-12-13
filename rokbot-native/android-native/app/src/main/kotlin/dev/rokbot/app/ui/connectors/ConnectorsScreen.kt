package dev.rokbot.app.ui.connectors

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.ConnectorAccount
import dev.rokbot.app.data.model.ConnectorInfo
import dev.rokbot.app.data.model.ConnectorToolItem
import dev.rokbot.app.data.model.CuaDriverStatus
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.plugins.PluginMarketplaceScreen
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch

private enum class ConnectorCategory(val id: String, val zh: String, val en: String) {
    ALL("all", "全部", "All"),
    DESKTOP("desktop", "桌面 CUA", "Desktop CUA"),
    PRODUCTIVITY("productivity", "效率协作", "Productivity"),
    DEVELOPER("developer", "开发工具", "Developer"),
    KNOWLEDGE("knowledge", "知识文档", "Knowledge"),
    COMMUNICATION("communication", "消息沟通", "Messaging"),
    LOCAL_MCP("local", "本地 MCP", "Local MCP")
}

private data class ConnectorCatalogEntry(
    val id: String,
    val name: String,
    val descZh: String,
    val descEn: String,
    val category: ConnectorCategory,
    val transport: String,
    val isLocalPreset: Boolean = false,
    val isOAuthApp: Boolean = false,
    val defaultUrl: String = ""
)

private val BUILTIN_CATALOG: List<ConnectorCatalogEntry> = listOf(
    // 4 Local MCP Presets
    ConnectorCatalogEntry("mcp-filesystem", "Filesystem MCP", "安全读写本地或沙盒项目目录文件", "Read/write workspace files safely", ConnectorCategory.LOCAL_MCP, "stdio", isLocalPreset = true),
    ConnectorCatalogEntry("mcp-git", "Git & Repo MCP", "查看 Git 历史、分支 diff 与提交变更", "Inspect git status, diffs & commits", ConnectorCategory.LOCAL_MCP, "stdio", isLocalPreset = true),
    ConnectorCatalogEntry("mcp-shell", "Terminal Shell MCP", "受控命令执行与构建测试工具", "Controlled shell & build runner", ConnectorCategory.LOCAL_MCP, "stdio", isLocalPreset = true),
    ConnectorCatalogEntry("mcp-playwright", "Browser Automation", "无头浏览器抓取、截图与页面交互", "Headless browser navigation & capture", ConnectorCategory.LOCAL_MCP, "stdio", isLocalPreset = true),
    // 18 OAuth & Cloud Connectors
    ConnectorCatalogEntry("github", "GitHub", "代码仓库、Issue、Pull Request 与 Actions", "Repos, issues, PRs & Actions", ConnectorCategory.DEVELOPER, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("linear", "Linear", "研发项目排期、Issue 与 Sprint 同步", "Issues, cycles & roadmap sync", ConnectorCategory.DEVELOPER, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("vercel", "Vercel", "站点部署状态、预览链接与构建日志", "Deployments, previews & build logs", ConnectorCategory.DEVELOPER, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("cloudflare", "Cloudflare", "Workers、KV 存储与边缘路由管理", "Workers, KV & edge routing", ConnectorCategory.DEVELOPER, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("supabase", "Supabase", "Postgres 数据库查询、Auth 与存储桶", "Postgres queries, auth & storage", ConnectorCategory.DEVELOPER, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("sentry", "Sentry", "线上异常追踪与崩溃堆栈分析", "Error tracking & stack traces", ConnectorCategory.DEVELOPER, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("notion", "Notion", "知识库页面、数据库检索与文档编辑", "Pages, databases & knowledge sync", ConnectorCategory.KNOWLEDGE, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("google-drive", "Google Drive", "云端硬盘文件检索与共享读取", "Search and read Drive files", ConnectorCategory.KNOWLEDGE, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("google-docs", "Google Docs", "阅读、起草与协同编辑文档", "Read, draft & edit Docs", ConnectorCategory.KNOWLEDGE, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("confluence", "Confluence", "团队 Wiki 空间与技术文档检索", "Team wiki spaces & tech docs", ConnectorCategory.KNOWLEDGE, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("figma", "Figma", "设计稿组件标注、Token 与切图读取", "Design tokens, frames & specs", ConnectorCategory.PRODUCTIVITY, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("google-calendar", "Google Calendar", "日程查询、会议预约与空闲时段分析", "Events, scheduling & free slots", ConnectorCategory.PRODUCTIVITY, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("jira", "Jira", "研发工单流转与看板状态更新", "Tickets, sprints & workflows", ConnectorCategory.PRODUCTIVITY, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("airtable", "Airtable", "多维表格记录读写与视图查询", "Bases, tables & records", ConnectorCategory.PRODUCTIVITY, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("stripe", "Stripe", "账单、订阅状态与付款记录查询", "Customers, invoices & payments", ConnectorCategory.PRODUCTIVITY, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("slack", "Slack", "频道消息读取、线程摘要与发送", "Channels, threads & notifications", ConnectorCategory.COMMUNICATION, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("gmail", "Gmail", "邮件摘要、草稿撰写与智能检索", "Search mail, drafts & threads", ConnectorCategory.COMMUNICATION, "oauth", isOAuthApp = true),
    ConnectorCatalogEntry("discord", "Discord", "服务器频道消息读取与自动化通知", "Guild channels & bot webhooks", ConnectorCategory.COMMUNICATION, "oauth", isOAuthApp = true)
)

@Composable
fun ConnectorsScreen(
    repository: ChatRepository,
    initialAgentId: String? = null,
    onBack: () -> Unit
) {
    val homeState by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()

    var selectedCategory by remember { mutableStateOf(ConnectorCategory.ALL) }
    var searchQuery by remember { mutableStateOf("") }
    var liveConnectors by remember { mutableStateOf<List<ConnectorInfo>>(emptyList()) }
    var catalogConnectors by remember { mutableStateOf<List<ConnectorInfo>>(emptyList()) }
    var cuaStatus by remember { mutableStateOf(CuaDriverStatus()) }
    var customPermissionIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var isLoading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }

    var activeConnectorDetail by remember { mutableStateOf<ConnectorInfo?>(null) }
    var showCustomMcpSheet by remember { mutableStateOf(false) }
    var showPluginMarketplace by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            isLoading = true
            val liveRes = runCatching { repository.api.listConnectorsStrict(context) }
            val catalog = runCatching { repository.api.listAvailableMcpServers() }.getOrDefault(emptyList())
            val cua = runCatching { repository.api.getCuaDriverStatus() }.getOrDefault(CuaDriverStatus())
            liveRes.onSuccess { live ->
                liveConnectors = live
                loadError = null
            }.onFailure { err ->
                loadError = err.message?.takeIf { it.isNotBlank() }
                    ?: if (isZh) "无法从 Host 加载连接器列表" else "Could not load connectors from Host"
            }
            catalogConnectors = catalog
            cuaStatus = cua
            if (!initialAgentId.isNullOrBlank()) {
                val hostCustom = repository.api.listBotCustomPermissionConnectorIds(context, initialAgentId)
                val toolCustom = liveConnectors
                    .filter { c -> c.tools.any { t -> t.disabled || (t.permission.isNotBlank() && t.permission != "ask") } }
                    .map { it.id.lowercase() }
                customPermissionIds = customPermissionIds + hostCustom + toolCustom
            }
            isLoading = false
        }
    }

    LaunchedEffect(Unit) { reload() }

    val mergedItems = remember(liveConnectors, catalogConnectors, selectedCategory, searchQuery, isZh, initialAgentId, customPermissionIds) {
        val liveById = liveConnectors.associateBy { it.id.lowercase() }
        val result = mutableListOf<ConnectorInfo>()
        val seenIds = HashSet<String>()

        liveConnectors.forEach { c ->
            seenIds.add(c.id.lowercase())
            result.add(c.copy(installed = true))
        }
        catalogConnectors.forEach { c ->
            if (seenIds.add(c.id.lowercase())) {
                result.add(c)
            }
        }
        BUILTIN_CATALOG.forEach { entry ->
            if (seenIds.add(entry.id.lowercase())) {
                val live = liveById[entry.id.lowercase()]
                result.add(
                    live ?: ConnectorInfo(
                        id = entry.id,
                        name = entry.name,
                        description = if (isZh) entry.descZh else entry.descEn,
                        transport = entry.transport,
                        category = entry.category.id,
                        url = entry.defaultUrl.ifBlank { null },
                        connected = false,
                        enabled = false,
                        installed = false,
                        requiresAuth = entry.isOAuthApp,
                        oauthProvider = if (entry.isOAuthApp) entry.id else null
                    )
                )
            }
        }

        val filtered = result.filter { item ->
            val catMatch = when (selectedCategory) {
                ConnectorCategory.ALL -> true
                ConnectorCategory.LOCAL_MCP -> item.transport == "stdio" || item.category == "local"
                else -> {
                    val builtinCat = BUILTIN_CATALOG.find { it.id == item.id }?.category
                    item.category.equals(selectedCategory.id, ignoreCase = true) || builtinCat == selectedCategory
                }
            }
            val qMatch = searchQuery.isBlank() ||
                item.name.contains(searchQuery, ignoreCase = true) ||
                item.description.contains(searchQuery, ignoreCase = true) ||
                item.id.contains(searchQuery, ignoreCase = true)
            catMatch && qMatch
        }
        if (initialAgentId != null) {
            filtered.sortedByDescending { item ->
                val lowId = item.id.lowercase()
                when {
                    lowId in customPermissionIds -> 3
                    item.connected -> 2
                    item.installed -> 1
                    else -> 0
                }
            }
        } else {
            filtered
        }
    }

    Scaffold(containerColor = colors.bgPaper) { innerPadding ->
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
                        text = if (initialAgentId != null) tr("工具与权限", "Tools & Permissions") else tr("连接应用与 MCP", "Connectors & Apps"),
                        color = colors.textPrimary,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Bold
                    )
                    if (initialAgentId != null) {
                        val botName = homeState.agents.find { it.id == initialAgentId }?.name ?: initialAgentId
                        Text(botName, color = colors.textSecondary, fontSize = 12.sp)
                    }
                }
                CircleIconButton(
                    icon = Icons.Rounded.Add,
                    contentDescription = tr("添加自定义 MCP", "Add Custom MCP"),
                    onClick = { showCustomMcpSheet = true }
                )
            }

            // Distinction banner: Connectors (MCP / OAuth / CUA) vs Plugin Marketplace
            if (initialAgentId == null) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = colors.bgSurface2,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Hub,
                            contentDescription = null,
                            tint = colors.blueAccent,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = tr(
                                "管理 MCP、OAuth 应用与桌面 CUA；UI 扩展与命令在插件市场。",
                                "MCP, OAuth & Desktop CUA; UI & slash extensions are in Plugins."
                            ),
                            color = colors.textSecondary,
                            fontSize = 11.5.sp,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(
                            onClick = { showPluginMarketplace = true },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = tr("插件市场", "Plugins"),
                                color = colors.blueAccent,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
            }

            // Search bar
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                placeholder = { Text(tr("搜索 MCP、OAuth 应用或 CUA 能力…", "Search MCP, OAuth apps or CUA…")) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                singleLine = true,
                shape = RoundedCornerShape(RokBotRadius.pill),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(10.dp))

            // 7 Category Filter Chips
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ConnectorCategory.entries.forEach { cat ->
                    val selected = cat == selectedCategory
                    FilterChip(
                        selected = selected,
                        onClick = { selectedCategory = cat },
                        label = { Text(if (isZh) cat.zh else cat.en, fontSize = 12.sp) },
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
                    color = colors.danger.copy(alpha = if (colors.isDark) 0.16f else 0.08f),
                    border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.35f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 6.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.CloudOff,
                            contentDescription = null,
                            tint = colors.danger,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = tr("无法连接 Host", "Host unreachable"),
                                color = colors.textPrimary,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = loadError.orEmpty(),
                                color = colors.textSecondary,
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Button(
                            onClick = { reload() },
                            enabled = !isLoading,
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = colors.accent,
                                contentColor = colors.accentText
                            ),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                        ) {
                            Text(tr("重试", "Retry"), fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                // Featured Desktop CUA Driver card
                if (selectedCategory == ConnectorCategory.ALL || selectedCategory == ConnectorCategory.DESKTOP) {
                    item(key = "cua_driver_card") {
                        CuaDriverFeaturedCard(
                            status = cuaStatus,
                            onToggle = { enabled ->
                                scope.launch {
                                    val ok = runCatching { repository.api.toggleCuaDriver(enabled) }.getOrDefault(false)
                                    if (ok) {
                                        haptics.confirm()
                                        cuaStatus = cuaStatus.copy(enabled = enabled, installed = true)
                                        Toast.makeText(
                                            context,
                                            if (enabled) (if (isZh) "已启用桌面 CUA" else "Desktop CUA enabled")
                                            else (if (isZh) "已停用桌面 CUA" else "Desktop CUA disabled"),
                                            Toast.LENGTH_SHORT
                                        ).show()
                                    } else {
                                        haptics.reject()
                                        Toast.makeText(context, if (isZh) "操作失败，请检查桌面端连接" else "Failed to toggle CUA driver", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                            onOpenComputers = { NativeActivityLauncher.launchComputers(context) }
                        )
                    }
                }

                // Custom HTTP/SSE MCP Quick Card
                if (selectedCategory == ConnectorCategory.ALL || selectedCategory == ConnectorCategory.LOCAL_MCP) {
                    item(key = "custom_mcp_banner") {
                        Surface(
                            onClick = { showCustomMcpSheet = true },
                            shape = RoundedCornerShape(RokBotRadius.card),
                            color = colors.bgCard,
                            border = BorderStroke(RokBotSize.border, colors.border)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = colors.bgSurface2,
                                    modifier = Modifier.size(40.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(Icons.Rounded.AddLink, contentDescription = null, tint = colors.blueAccent)
                                    }
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(tr("添加自定义 MCP 服务器", "Add Custom MCP Server"), color = colors.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                                    Text(tr("接入 HTTP / SSE 协议的自建工具服务", "Connect custom HTTP or SSE endpoints"), color = colors.textSecondary, fontSize = 12.sp)
                                }
                                Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = colors.textMuted)
                            }
                        }
                    }
                }

                items(mergedItems, key = { it.id }) { item ->
                    ConnectorRowCard(
                        connector = item,
                        hasCustomBotPermissions = initialAgentId != null && item.id.lowercase() in customPermissionIds,
                        onClick = { activeConnectorDetail = item }
                    )
                }
            }
        }
    }

    activeConnectorDetail?.let { connector ->
        ConnectorDetailSheet(
            connector = connector,
            repository = repository,
            agents = homeState.agents.filter { !it.isGroup },
            initialAgentId = initialAgentId,
            onDismiss = { activeConnectorDetail = null },
            onRefresh = { reload() },
            onCustomPermissionSaved = { cid ->
                customPermissionIds = customPermissionIds + cid.lowercase()
            }
        )
    }

    if (showCustomMcpSheet) {
        CustomMcpInstallSheet(
            onDismiss = { showCustomMcpSheet = false },
            onInstall = { name, url, transport, desc ->
                scope.launch {
                    val res = repository.api.installCustomMcpConnector(name, url, transport, desc)
                    res.onSuccess {
                        haptics.confirm()
                        showCustomMcpSheet = false
                        Toast.makeText(context, if (isZh) "已添加 $name" else "Added $name", Toast.LENGTH_SHORT).show()
                        reload()
                    }.onFailure { err ->
                        haptics.reject()
                        Toast.makeText(context, (if (isZh) "添加失败: " else "Add failed: ") + (err.message ?: ""), Toast.LENGTH_LONG).show()
                    }
                }
            }
        )
    }

    if (showPluginMarketplace) {
        BackHandler { showPluginMarketplace = false }
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = colors.bgPaper
        ) {
            PluginMarketplaceScreen(
                repository = repository,
                onBack = { showPluginMarketplace = false },
                onOpenConnectors = { showPluginMarketplace = false }
            )
        }
    }
}

@Composable
private fun CuaDriverFeaturedCard(
    status: CuaDriverStatus,
    onToggle: (Boolean) -> Unit,
    onOpenComputers: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(1.5.dp, if (status.connected) colors.blueAccent.copy(alpha = 0.6f) else colors.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.blueAccent.copy(alpha = 0.14f),
                    modifier = Modifier.size(44.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.DesktopMac, contentDescription = null, tint = colors.blueAccent, modifier = Modifier.size(24.dp))
                    }
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Desktop CUA (cua-driver)", color = colors.textPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Spacer(Modifier.width(6.dp))
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = if (status.connected) colors.success.copy(alpha = 0.14f) else colors.bgSurface2
                        ) {
                            Text(
                                text = if (status.connected) tr("在线", "Online") else if (status.installed) tr("已安装", "Installed") else tr("可启用", "Available"),
                                color = if (status.connected) colors.success else colors.textSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }
                    Text(
                        text = tr("桌面屏幕观察、键鼠操控与跨窗口自动化能力", "Desktop screen, mouse & keyboard automation"),
                        color = colors.textSecondary,
                        fontSize = 12.sp
                    )
                }
                RokBotSwitch(
                    checked = status.enabled,
                    onCheckedChange = onToggle
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = status.machineName.ifBlank { tr("配对桌面节点", "Paired Desktop") },
                    color = colors.textMuted,
                    fontSize = 12.sp
                )
                TextButton(onClick = onOpenComputers) {
                    Text(tr("管理桌面设备 →", "Manage Computers →"), color = colors.blueAccent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun ConnectorRowCard(
    connector: ConnectorInfo,
    hasCustomBotPermissions: Boolean = false,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.bgSurface2,
                modifier = Modifier.size(40.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = iconForConnector(connector.id, connector.transport),
                        contentDescription = null,
                        tint = if (connector.connected) colors.blueAccent else colors.textPrimary,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = connector.name.ifBlank { connector.id },
                        color = colors.textPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (connector.transport.isNotBlank()) {
                        Spacer(Modifier.width(6.dp))
                        Surface(shape = RoundedCornerShape(6.dp), color = colors.bgSurface2) {
                            Text(
                                text = connector.transport.uppercase(),
                                color = colors.textMuted,
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                            )
                        }
                    }
                    if (hasCustomBotPermissions) {
                        Spacer(Modifier.width(6.dp))
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = colors.accent.copy(alpha = 0.12f),
                            border = BorderStroke(RokBotSize.border, colors.border)
                        ) {
                            Text(
                                text = tr("已自定义", "Custom"),
                                color = colors.textPrimary,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }
                }
                if (connector.description.isNotBlank()) {
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = connector.description,
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            val statusText = when {
                connector.connected -> tr("已连接", "Connected")
                connector.installed && connector.enabled -> tr("已启用", "Enabled")
                connector.installed -> tr("已暂停", "Paused")
                else -> tr("配置", "Setup")
            }
            Text(
                text = statusText,
                color = if (connector.connected) colors.success else colors.textMuted,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium
            )
            Spacer(Modifier.width(4.dp))
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(18.dp))
        }
    }
}

@Composable
private fun ConnectorDetailSheet(
    connector: ConnectorInfo,
    repository: ChatRepository,
    agents: List<AgentSummary>,
    initialAgentId: String?,
    onDismiss: () -> Unit,
    onRefresh: () -> Unit,
    onCustomPermissionSaved: (connectorId: String) -> Unit = {}
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()

    var installed by remember(connector) { mutableStateOf(connector.installed) }
    var enabled by remember(connector) { mutableStateOf(connector.installed && connector.enabled) }
    var togglingEnabled by remember { mutableStateOf(false) }
    var testResult by remember(connector) { mutableStateOf<String?>(null) }
    var isTesting by remember { mutableStateOf(false) }
    var tools by remember(connector) { mutableStateOf(connector.tools) }
    var selectedBotId by remember { mutableStateOf(initialAgentId ?: agents.firstOrNull()?.id.orEmpty()) }
    val permState = remember(connector.id, selectedBotId) { mutableStateMapOf<String, String>() }

    var accounts by remember(connector) { mutableStateOf(connector.accounts) }
    var accountsLoading by remember { mutableStateOf(false) }
    var showAddAccount by remember { mutableStateOf(false) }
    var addingAccount by remember { mutableStateOf(false) }
    var managingAccount by remember { mutableStateOf<ConnectorAccount?>(null) }
    var accountBusy by remember { mutableStateOf(false) }
    var confirmRemoveConnector by remember { mutableStateOf(false) }
    var removingConnector by remember { mutableStateOf(false) }

    fun ok(zh: String, en: String) {
        haptics.confirm()
        Toast.makeText(context, if (isZh) zh else en, Toast.LENGTH_SHORT).show()
    }

    fun fail(err: Throwable?, zh: String, en: String) {
        haptics.reject()
        val prefix = if (isZh) zh else en
        val detail = err?.message?.takeIf { it.isNotBlank() }
        Toast.makeText(context, if (detail != null) "$prefix: $detail" else prefix, Toast.LENGTH_LONG).show()
    }

    suspend fun reloadAccounts() {
        if (!installed) return
        accountsLoading = true
        runCatching { repository.api.listConnectorAccounts(connector.id) }
            .onSuccess { accounts = it }
        accountsLoading = false
    }

    LaunchedEffect(connector.id) {
        launch { reloadAccounts() }
        val loadedTools = runCatching { repository.api.listConnectorTools(connector.id) }.getOrDefault(emptyList())
        if (loadedTools.isNotEmpty()) {
            tools = loadedTools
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
                .heightIn(max = 600.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(iconForConnector(connector.id, connector.transport), contentDescription = null, tint = colors.blueAccent, modifier = Modifier.size(26.dp))
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(connector.name, color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    if (!connector.url.isNullOrBlank()) {
                        Text(connector.url, color = colors.textMuted, fontSize = 12.sp, fontFamily = FontFamily.Monospace)
                    } else if (!installed) {
                        Text(tr("未安装 · 打开开关即可安装", "Not installed · switch on to install"), color = colors.textMuted, fontSize = 12.sp)
                    }
                }
                if (togglingEnabled) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                }
                RokBotSwitch(
                    checked = enabled,
                    enabled = !togglingEnabled,
                    onCheckedChange = { next ->
                        val wasInstalled = installed
                        enabled = next
                        togglingEnabled = true
                        scope.launch {
                            runCatching {
                                if (!wasInstalled) {
                                    if (next) repository.api.installConnectorStrict(context, connector, enabled = true)
                                } else {
                                    repository.api.setConnectorEnabledStrict(context, connector.id, next)
                                }
                            }.onSuccess {
                                if (!wasInstalled && next) {
                                    installed = true
                                    ok("已安装并启用 ${connector.name}", "Installed & enabled ${connector.name}")
                                    reloadAccounts()
                                } else if (next) {
                                    ok("已启用 ${connector.name}", "Enabled ${connector.name}")
                                } else {
                                    ok("已暂停 ${connector.name}", "Paused ${connector.name}")
                                }
                                onRefresh()
                            }.onFailure {
                                enabled = !next
                                fail(it, "操作失败", "Couldn't update connector")
                            }
                            togglingEnabled = false
                        }
                    }
                )
            }

            if (connector.description.isNotBlank()) {
                Text(connector.description, color = colors.textSecondary, fontSize = 13.sp)
            }

            // Test Connection & Remove
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        isTesting = true
                        testResult = null
                        scope.launch {
                            val res = repository.api.testConnectorConnection(connector.id, connector.url)
                            isTesting = false
                            res.onSuccess { haptics.confirm() }.onFailure { haptics.reject() }
                            testResult = res.fold(
                                onSuccess = { msg -> "✓ ${if (isZh) "连接正常" else "Healthy"}: $msg" },
                                onFailure = { err -> "✕ ${err.message ?: "Error"}" }
                            )
                        }
                    },
                    enabled = !isTesting,
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                ) {
                    Text(if (isTesting) tr("测试中…", "Testing…") else tr("测试连接", "Test Connection"))
                }
                if (installed) {
                    OutlinedButton(
                        onClick = { confirmRemoveConnector = true },
                        enabled = !removingConnector,
                        shape = RoundedCornerShape(RokBotRadius.pill)
                    ) {
                        Text(tr("移除", "Remove"), color = colors.danger)
                    }
                }
            }

            testResult?.let { msg ->
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = msg,
                        color = if (msg.startsWith("✓")) colors.success else colors.danger,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }

            if (connector.requiresAuth || accounts.isNotEmpty() || installed) {
                SectionLabel(if (connector.requiresAuth) tr("OAuth 账号", "OAuth Accounts") else tr("账号", "Accounts"))
                InsetGroup {
                    if (accountsLoading && accounts.isEmpty()) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth().padding(16.dp))
                    }
                    if (accounts.isEmpty()) {
                        InsetNavRow(
                            title = tr("尚未绑定账号", "No account linked"),
                            subtitle = tr("点击添加账号（可填写 API Key）", "Tap to add an account (API key optional)"),
                            leadingIcon = Icons.Rounded.AccountCircle,
                            trailingIcon = Icons.Rounded.Add,
                            onClick = { showAddAccount = true }
                        )
                    } else {
                        accounts.forEachIndexed { idx, acct ->
                            if (idx > 0) InsetDivider()
                            InsetNavRow(
                                title = acct.label.ifBlank { acct.id },
                                subtitle = listOfNotNull(
                                    acct.email?.takeIf { it.isNotBlank() },
                                    if (acct.demo) tr("演示", "Demo") else null
                                ).joinToString(" · ").ifBlank { null },
                                trailingText = if (acct.isDefault) tr("默认", "Default") else acct.status,
                                leadingIcon = if (acct.isDefault) Icons.Rounded.Star else Icons.Rounded.AccountCircle,
                                onClick = { managingAccount = acct }
                            )
                        }
                        InsetDivider()
                        InsetNavRow(
                            title = tr("添加账号", "Add account"),
                            leadingIcon = Icons.Rounded.PersonAdd,
                            trailingIcon = null,
                            titleColor = colors.blueAccent,
                            onClick = { showAddAccount = true }
                        )
                    }
                }
            }

            // Per-Bot tool permissions (allow / ask / deny)
            if (agents.isNotEmpty()) {
                SectionLabel(tr("Bot 工具权限 (允许 / 询问 / 禁止)", "Per-Bot Tool Permissions"))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    agents.forEach { bot ->
                        FilterChip(
                            selected = bot.id == selectedBotId,
                            onClick = { selectedBotId = bot.id },
                            label = { Text(bot.name, fontSize = 12.sp) },
                            shape = RoundedCornerShape(RokBotRadius.pill)
                        )
                    }
                }

                InsetGroup {
                    if (tools.isEmpty()) {
                        Text(
                            text = tr("该连接器暂未上报可用工具列表，启用并连接后将自动同步。", "No tools reported by this connector yet. Enable and connect to sync available tools."),
                            color = colors.textMuted,
                            fontSize = 13.sp,
                            modifier = Modifier.fillMaxWidth().padding(16.dp)
                        )
                    } else {
                        tools.forEachIndexed { idx, tool ->
                            if (idx > 0) InsetDivider()
                            val curPerm = permState[tool.name] ?: tool.permission.ifBlank { "ask" }
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(tool.name, color = colors.textPrimary, fontWeight = FontWeight.Medium, fontSize = 14.sp, fontFamily = FontFamily.Monospace)
                                if (tool.description.isNotBlank()) {
                                    Text(tool.description, color = colors.textSecondary, fontSize = 12.sp)
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    listOf(
                                        "allow" to tr("允许", "Allow"),
                                        "ask" to tr("询问", "Ask"),
                                        "deny" to tr("禁止", "Deny")
                                    ).forEach { (key, label) ->
                                        val selected = curPerm == key
                                        Surface(
                                            onClick = {
                                                if (selectedBotId.isBlank()) {
                                                    fail(null, "请先选择一个 Bot", "Pick a Bot first")
                                                    return@Surface
                                                }
                                                val previous = curPerm
                                                permState[tool.name] = key
                                                haptics.tick()
                                                scope.launch {
                                                    val saved = runCatching {
                                                        repository.api.setBotConnectorToolPermission(
                                                            agentId = selectedBotId,
                                                            connectorId = connector.id,
                                                            toolName = tool.name,
                                                            permission = key
                                                        )
                                                    }
                                                    if (saved.getOrDefault(false)) {
                                                        onCustomPermissionSaved(connector.id)
                                                        ok("$label · ${tool.name}", "$label · ${tool.name}")
                                                    } else {
                                                        permState[tool.name] = previous
                                                        fail(saved.exceptionOrNull(), "权限保存失败", "Couldn't save permission")
                                                    }
                                                }
                                            },
                                            shape = RoundedCornerShape(RokBotRadius.pill),
                                            color = if (selected) colors.accent else colors.bgSurface2
                                        ) {
                                            Text(
                                                text = label,
                                                color = if (selected) colors.accentText else colors.textSecondary,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(20.dp))
        }
    }

    if (showAddAccount) {
        AddConnectorAccountDialog(
            connectorName = connector.name.ifBlank { connector.id },
            isFirstAccount = accounts.isEmpty(),
            saving = addingAccount,
            onDismiss = { showAddAccount = false },
            onSubmit = { label, email, apiKey, setDefault ->
                addingAccount = true
                scope.launch {
                    runCatching {
                        if (!installed) {
                            // Catalog entry not on the Host yet: install it together with the account.
                            repository.api.installConnectorStrict(
                                context, connector, enabled = true,
                                accountLabel = label, accountEmail = email, accountApiKey = apiKey
                            )
                            installed = true
                            enabled = true
                        } else {
                            repository.api.addConnectorAccount(
                                connectorId = connector.id,
                                label = label,
                                email = email.ifBlank { null },
                                apiKey = apiKey.ifBlank { null },
                                setDefault = setDefault
                            )
                        }
                    }.onSuccess {
                        showAddAccount = false
                        reloadAccounts()
                        onRefresh()
                        ok("已添加账号「$label」", "Added account \"$label\"")
                    }.onFailure {
                        fail(it, "添加账号失败", "Couldn't add account")
                    }
                    addingAccount = false
                }
            }
        )
    }

    managingAccount?.let { acct ->
        ManageConnectorAccountDialog(
            account = acct,
            busy = accountBusy,
            onDismiss = { managingAccount = null },
            onRename = { newLabel ->
                accountBusy = true
                scope.launch {
                    runCatching { repository.api.updateConnectorAccount(connector.id, acct.id, label = newLabel) }
                        .onSuccess {
                            managingAccount = null
                            reloadAccounts()
                            ok("已重命名为「$newLabel」", "Renamed to \"$newLabel\"")
                        }
                        .onFailure { fail(it, "重命名失败", "Rename failed") }
                    accountBusy = false
                }
            },
            onSetDefault = {
                accountBusy = true
                scope.launch {
                    runCatching { repository.api.updateConnectorAccount(connector.id, acct.id, makeDefault = true) }
                        .onSuccess {
                            managingAccount = null
                            reloadAccounts()
                            ok("已设为默认账号", "Set as default account")
                        }
                        .onFailure { fail(it, "设置默认失败", "Couldn't set default") }
                    accountBusy = false
                }
            },
            onRemove = {
                accountBusy = true
                scope.launch {
                    runCatching { repository.api.removeConnectorAccount(connector.id, acct.id) }
                        .onSuccess {
                            managingAccount = null
                            accounts = accounts.filterNot { it.id == acct.id }
                            reloadAccounts()
                            onRefresh()
                            ok("已移除账号「${acct.label.ifBlank { acct.id }}」", "Removed \"${acct.label.ifBlank { acct.id }}\"")
                        }
                        .onFailure { fail(it, "移除账号失败", "Couldn't remove account") }
                    accountBusy = false
                }
            }
        )
    }

    if (confirmRemoveConnector) {
        AlertDialog(
            onDismissRequest = { if (!removingConnector) confirmRemoveConnector = false },
            containerColor = colors.bgCard,
            title = { Text(tr("移除 ${connector.name}？", "Remove ${connector.name}?"), color = colors.textPrimary) },
            text = {
                Text(
                    tr("连接器及其账号与工具权限将从 Host 移除。", "The connector, its accounts and tool permissions will be removed from the Host."),
                    color = colors.textSecondary
                )
            },
            confirmButton = {
                TextButton(enabled = !removingConnector, onClick = {
                    removingConnector = true
                    scope.launch {
                        val removed = runCatching { repository.api.removeConnector(connector.id) }
                        if (removed.getOrDefault(false)) {
                            confirmRemoveConnector = false
                            ok("已移除 ${connector.name}", "Removed ${connector.name}")
                            onRefresh()
                            onDismiss()
                        } else {
                            fail(removed.exceptionOrNull(), "移除失败", "Remove failed")
                        }
                        removingConnector = false
                    }
                }) { Text(tr("移除", "Remove"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(enabled = !removingConnector, onClick = { confirmRemoveConnector = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}

@Composable
private fun CustomMcpInstallSheet(
    onDismiss: () -> Unit,
    onInstall: (name: String, url: String, transport: String, desc: String) -> Unit
) {
    val colors = RokBotPalette
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var transport by remember { mutableStateOf("http") }
    var desc by remember { mutableStateOf("") }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(tr("添加自定义 MCP", "Add Custom MCP"), color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text(tr("名称 *", "Name *")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = url,
                onValueChange = { url = it },
                label = { Text(tr("服务地址 URL *", "Endpoint URL *")) },
                placeholder = { Text("https://mcp.example.com/sse") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("http", "sse").forEach { mode ->
                    FilterChip(
                        selected = transport == mode,
                        onClick = { transport = mode },
                        label = { Text(mode.uppercase()) }
                    )
                }
            }
            OutlinedTextField(
                value = desc,
                onValueChange = { desc = it },
                label = { Text(tr("说明（可选）", "Description (optional)")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Button(
                onClick = { onInstall(name.trim(), url.trim(), transport, desc.trim()) },
                enabled = name.isNotBlank() && url.isNotBlank(),
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                modifier = Modifier.fillMaxWidth().height(46.dp)
            ) {
                Text(tr("安装并连接", "Install & Connect"), fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

private fun iconForConnector(id: String, transport: String): ImageVector {
    val low = id.lowercase()
    return when {
        "github" in low || "git" in low -> Icons.Rounded.Code
        "shell" in low || "terminal" in low -> Icons.Rounded.Terminal
        "browser" in low || "playwright" in low -> Icons.Rounded.Public
        "file" in low || "drive" in low -> Icons.Rounded.FolderOpen
        "calendar" in low -> Icons.Rounded.CalendarMonth
        "mail" in low || "slack" in low || "discord" in low -> Icons.Rounded.Forum
        "figma" in low -> Icons.Rounded.DesignServices
        "notion" in low || "docs" in low || "confluence" in low -> Icons.Rounded.Description
        transport == "stdio" -> Icons.Rounded.Memory
        else -> Icons.Rounded.Hub
    }
}
