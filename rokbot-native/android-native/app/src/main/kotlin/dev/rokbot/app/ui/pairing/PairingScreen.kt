package dev.rokbot.app.ui.pairing

import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.NativeActivityLauncher
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.nativeapp.ConnectionHistory
import dev.rokbot.nativeapp.HostProfile
import dev.rokbot.nativeapp.LanHostScanner
import dev.rokbot.nativeapp.Storage
import dev.rokbot.nativeapp.TailcatManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

data class ConnectDeepLinkParams(
    val url: String? = null,
    val code: String? = null,
    val autoPair: Boolean = false,
    val tab: String? = null,
    val theme: String? = null
)

object ConnectDeepLink {
    fun parse(rawUri: String?): ConnectDeepLinkParams? {
        if (rawUri.isNullOrBlank()) return null
        val trimmed = rawUri.trim()
        val parsed = runCatching { URI.create(trimmed) }.getOrNull() ?: return null
        val scheme = parsed.scheme?.lowercase().orEmpty()
        if (scheme != "rokbot-local" && scheme != "rokbot") return null
        val host = parsed.host?.lowercase().orEmpty()
        val path = parsed.path?.trim('/')?.lowercase().orEmpty()
        if (host != "connect" && path != "connect") return null

        val params = parseQuery(parsed.rawQuery)
        val url = params["url"]?.trim()?.takeIf { it.isNotBlank() }
        val code = params["code"]?.trim()?.uppercase()?.replace("-", "")?.replace(" ", "")?.takeIf { it.isNotBlank() }
        val autoVal = params["auto"]?.trim()?.lowercase()
        val autoPair = autoVal == "1" || autoVal == "true" || autoVal == "yes"
        val tab = params["tab"]?.trim()?.lowercase()?.takeIf { it.isNotBlank() }
        val theme = params["theme"]?.trim()?.lowercase()?.takeIf { it in setOf("light", "dark", "auto") }
        return ConnectDeepLinkParams(
            url = url,
            code = code,
            autoPair = autoPair,
            tab = tab,
            theme = theme
        )
    }

    private fun parseQuery(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrBlank()) return emptyMap()
        val out = LinkedHashMap<String, String>()
        for (pair in rawQuery.split('&')) {
            if (pair.isBlank()) continue
            val idx = pair.indexOf('=')
            val k = if (idx >= 0) pair.substring(0, idx) else pair
            val v = if (idx >= 0) pair.substring(idx + 1) else ""
            val dk = runCatching { URLDecoder.decode(k, StandardCharsets.UTF_8.name()) }.getOrDefault(k)
            val dv = runCatching { URLDecoder.decode(v, StandardCharsets.UTF_8.name()) }.getOrDefault(v)
            if (dk.isNotBlank()) out[dk] = dv
        }
        return out
    }
}

private enum class HealthProbeState {
    IDLE, PROBING, REACHABLE, UNREACHABLE
}

@Composable
fun PairingScreen(
    repository: ChatRepository,
    isModal: Boolean = false,
    initialHost: String? = null,
    initialCode: String? = null,
    onPairedSuccess: () -> Unit,
    onBack: (() -> Unit)? = null,
    onOpenAbout: () -> Unit = {}
) {
    val state by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var showPairingForm by remember(state.isPaired, initialHost, initialCode) {
        mutableStateOf(!state.isPaired || !initialHost.isNullOrBlank() || !initialCode.isNullOrBlank())
    }
    var hostInput by remember {
        mutableStateOf(
            initialHost?.takeIf { it.isNotBlank() }
                ?: Storage.getGatewayUrl(context)?.takeIf { it.isNotBlank() }
                ?: Storage.getPreconfiguredHost(context)
        )
    }
    var otpCode by remember {
        mutableStateOf(
            initialCode?.takeIf { it.isNotBlank() }
                ?: Storage.getPreconfiguredPairingCode(context)
        )
    }
    var usePasswordMode by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var useTailcat by remember { mutableStateOf(TailcatManager.looksLikeTailcatInput(hostInput) || Storage.isTailcatEnabled(context)) }
    var showDevOptions by remember { mutableStateOf(false) }
    var isPairing by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var logoState by remember { mutableStateOf(RokBotLogoState.IDLE) }

    var probeState by remember { mutableStateOf(HealthProbeState.IDLE) }
    var probeDetail by remember { mutableStateOf<String?>(null) }
    var discoveredHosts by remember { mutableStateOf<List<LanHostScanner.DiscoveredHost>>(emptyList()) }
    var isScanningLan by remember { mutableStateOf(false) }
    var showUnpairConfirm by remember { mutableStateOf(false) }

    val savedAccounts = remember(state.isPaired) {
        runCatching { ConnectionHistory.load(context) }.getOrDefault(emptyList())
    }

    // Live /health probe as host address settles
    LaunchedEffect(hostInput, showPairingForm) {
        if (!showPairingForm) return@LaunchedEffect
        val trimmed = hostInput.trim()
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            probeState = HealthProbeState.IDLE
            probeDetail = null
            return@LaunchedEffect
        }
        delay(450L)
        probeState = HealthProbeState.PROBING
        val res = repository.api.probeHealth(trimmed)
        res.onSuccess { health ->
            probeState = HealthProbeState.REACHABLE
            probeDetail = if (health.initialized) {
                if (isZh) "Host 可达 · 已就绪" else "Host reachable · Ready"
            } else {
                if (isZh) "Host 可达 · 待初始化" else "Host reachable · Setup needed"
            }
        }.onFailure {
            probeState = HealthProbeState.UNREACHABLE
            probeDetail = if (isZh) "无法访问 /health" else "Host /health unreachable"
        }
    }

    fun startLanScan() {
        if (isScanningLan) return
        isScanningLan = true
        discoveredHosts = emptyList()
        LanHostScanner.scan(context, object : LanHostScanner.ScanCallback {
            override fun onHostFound(host: LanHostScanner.DiscoveredHost) {
                if (discoveredHosts.none { it.url == host.url }) {
                    discoveredHosts = discoveredHosts + host
                }
            }

            override fun onScanFinished(allHosts: List<LanHostScanner.DiscoveredHost>) {
                isScanningLan = false
            }
        })
    }

    fun handleMagicLinkOrPaste(raw: String) {
        val parsed = ConnectDeepLink.parse(raw)
        if (parsed != null) {
            parsed.url?.let { hostInput = it }
            parsed.code?.let {
                otpCode = it.take(6)
                usePasswordMode = false
            }
            parsed.theme?.let { repository.setAppearance(it) }
            Toast.makeText(context, if (isZh) "已解析连接链接" else "Parsed RokBot link", Toast.LENGTH_SHORT).show()
        } else {
            hostInput = raw.trim()
            if (TailcatManager.looksLikeTailcatInput(hostInput)) {
                useTailcat = true
            }
        }
    }

    fun submitPair() {
        val cleanHost = hostInput.trim()
        if (cleanHost.isBlank()) {
            errorMessage = if (isZh) "请输入 Host 地址" else "Please enter a Host address"
            logoState = RokBotLogoState.ERROR
            return
        }
        if (!usePasswordMode && otpCode.trim().length < 6) {
            errorMessage = if (isZh) "请输入完整 6 位配对码" else "Enter the 6-character pairing code"
            logoState = RokBotLogoState.ERROR
            return
        }
        if (usePasswordMode && password.isEmpty()) {
            errorMessage = if (isZh) "请输入密码" else "Please enter your password"
            logoState = RokBotLogoState.ERROR
            return
        }

        isPairing = true
        errorMessage = null
        logoState = RokBotLogoState.CONNECTING
        scope.launch {
            val res = repository.pairWithHost(
                rawHost = cleanHost,
                pairingCode = if (usePasswordMode) "" else otpCode,
                username = if (usePasswordMode) username else "",
                password = if (usePasswordMode) password else "",
                useTailcat = useTailcat,
                addConnection = state.isPaired
            )
            res.onSuccess { needsModel ->
                logoState = RokBotLogoState.SUCCESS
                isPairing = false
                Toast.makeText(context, if (isZh) "配对成功" else "Connected!", Toast.LENGTH_SHORT).show()
                delay(350L)
                if (needsModel) {
                    NativeActivityLauncher.launchModels(context)
                }
                onPairedSuccess()
            }.onFailure { err ->
                isPairing = false
                logoState = RokBotLogoState.ERROR
                errorMessage = err.message ?: (if (isZh) "配对失败" else "Pairing failed")
            }
        }
    }

    val backdropBrush = Brush.radialGradient(
        colors = listOf(
            colors.blueAccent.copy(alpha = if (colors.isDark) 0.14f else 0.08f),
            colors.bgPaper
        )
    )

    Scaffold(containerColor = colors.bgPaper) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(backdropBrush)
                .padding(innerPadding)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Top bar: Back / Theme / Language
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (isModal && onBack != null) {
                        CircleIconButton(
                            icon = Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = tr("返回", "Back"),
                            onClick = onBack
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    // Quick language pill
                    Surface(
                        onClick = {
                            val next = when (state.language) {
                                "auto" -> "zh"
                                "zh" -> "en"
                                else -> "auto"
                            }
                            repository.setLanguage(next)
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border)
                    ) {
                        Text(
                            text = when (state.language) {
                                "zh" -> "中文"
                                "en" -> "EN"
                                else -> tr("中/EN", "EN/中")
                            },
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    // Quick theme toggle
                    CircleIconButton(
                        icon = if (colors.isDark) Icons.Rounded.DarkMode else Icons.Rounded.LightMode,
                        contentDescription = tr("切换外观", "Toggle theme"),
                        onClick = {
                            val next = when (state.appearance) {
                                "auto" -> "light"
                                "light" -> "dark"
                                else -> "auto"
                            }
                            repository.setAppearance(next)
                        }
                    )
                }

                Spacer(Modifier.height(10.dp))

                if (state.isPaired && !showPairingForm) {
                    ConnectedDiagnosticsCard(
                        context = context,
                        gatewayUrl = Storage.getGatewayUrl(context).orEmpty(),
                        routeLabel = state.routeLabel,
                        onEditConnection = { showPairingForm = true },
                        onOpenFullDiagnostics = { NativeActivityLauncher.launchPairing(context, fromModal = true) },
                        onUnpair = { showUnpairConfirm = true }
                    )
                } else {
                    // Flagship Glass Card
                    Surface(
                        shape = RoundedCornerShape(24.dp),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border),
                        shadowElevation = if (colors.isDark) 0.dp else 4.dp,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            RokBotLivingLogo(
                                state = logoState,
                                size = 64.dp
                            )
                            Spacer(Modifier.height(14.dp))
                            Text(
                                text = if (state.isPaired) {
                                    tr("添加或更换 Host", "Connect Another Host")
                                } else {
                                    tr("连接你的 RokBot", "Connect Your RokBot")
                                },
                                color = colors.textPrimary,
                                fontSize = 23.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = tr(
                                    "输入 Host 地址与 6 位配对码，或点击局域网发现的设备。",
                                    "Enter your Host URL and 6-digit pairing code, or tap a discovered Host."
                                ),
                                color = colors.textSecondary,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center
                            )

                            if (probeState != HealthProbeState.IDLE && probeDetail != null) {
                                Spacer(Modifier.height(10.dp))
                                val badgeColor = when (probeState) {
                                    HealthProbeState.REACHABLE -> colors.success
                                    HealthProbeState.UNREACHABLE -> colors.danger
                                    else -> colors.blueAccent
                                }
                                Surface(
                                    shape = RoundedCornerShape(RokBotRadius.pill),
                                    color = badgeColor.copy(alpha = 0.12f)
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(7.dp)
                                                .clip(CircleShape)
                                                .background(badgeColor)
                                        )
                                        Spacer(Modifier.width(6.dp))
                                        Text(
                                            text = probeDetail.orEmpty(),
                                            color = badgeColor,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                            }

                            Spacer(Modifier.height(18.dp))

                            OutlinedTextField(
                                value = hostInput,
                                onValueChange = {
                                    hostInput = it
                                    if (TailcatManager.looksLikeTailcatInput(it)) {
                                        useTailcat = true
                                    }
                                    errorMessage = null
                                    if (logoState == RokBotLogoState.ERROR) logoState = RokBotLogoState.IDLE
                                },
                                label = { Text(tr("Host 地址", "Host address")) },
                                placeholder = { Text("https://bot.example.com") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Uri,
                                    imeAction = ImeAction.Next
                                ),
                                shape = RoundedCornerShape(RokBotRadius.input),
                                modifier = Modifier.fillMaxWidth()
                            )

                            Spacer(Modifier.height(10.dp))

                            // Action chips: Paste / LAN Scan / Tailcat
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                ActionChipPill(
                                    icon = Icons.Rounded.ContentPaste,
                                    label = tr("粘贴链接", "Paste"),
                                    onClick = {
                                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                        val txt = cm?.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString()
                                        if (!txt.isNullOrBlank()) {
                                            handleMagicLinkOrPaste(txt)
                                        } else {
                                            Toast.makeText(context, if (isZh) "剪贴板为空" else "Clipboard is empty", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                )
                                ActionChipPill(
                                    icon = Icons.Rounded.Radar,
                                    label = if (isScanningLan) tr("扫描中…", "Scanning…") else tr("扫描局域网", "Scan LAN"),
                                    onClick = { startLanScan() }
                                )
                            }

                            if (discoveredHosts.isNotEmpty()) {
                                Spacer(Modifier.height(10.dp))
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    discoveredHosts.forEach { dHost ->
                                        Surface(
                                            onClick = { hostInput = dHost.url },
                                            shape = RoundedCornerShape(12.dp),
                                            color = colors.bgSurface2,
                                            border = BorderStroke(RokBotSize.border, colors.border),
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(Icons.Rounded.Dns, contentDescription = null, tint = colors.blueAccent, modifier = Modifier.size(16.dp))
                                                Spacer(Modifier.width(8.dp))
                                                Text(
                                                    text = "${dHost.source} · ${dHost.label}",
                                                    color = colors.textPrimary,
                                                    fontSize = 13.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    modifier = Modifier.weight(1f)
                                                )
                                                Text(tr("填入", "Use"), color = colors.blueAccent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                            }
                                        }
                                    }
                                }
                            }

                            Spacer(Modifier.height(14.dp))

                            // Tailcat toggle with unified RokBotSwitch
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = tr("尝试 Tailcat 直连", "Try Tailcat Direct"),
                                        color = colors.textPrimary,
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Medium
                                    )
                                    Text(
                                        text = tr("失败自动回退公网通道", "Auto-fallback to relay if unavailable"),
                                        color = colors.textMuted,
                                        fontSize = 12.sp
                                    )
                                }
                                RokBotSwitch(
                                    checked = useTailcat,
                                    onCheckedChange = { useTailcat = it }
                                )
                            }

                            Spacer(Modifier.height(16.dp))

                            if (!usePasswordMode) {
                                Text(
                                    text = tr("6 位配对码", "6-character Pairing Code"),
                                    color = colors.textSecondary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.align(Alignment.Start)
                                )
                                Spacer(Modifier.height(8.dp))
                                SixCellOtpInput(
                                    code = otpCode,
                                    onCodeChange = { next ->
                                        otpCode = next
                                        errorMessage = null
                                        if (logoState == RokBotLogoState.ERROR) logoState = RokBotLogoState.IDLE
                                    },
                                    onDone = { submitPair() }
                                )
                            } else {
                                OutlinedTextField(
                                    value = username,
                                    onValueChange = { username = it },
                                    label = { Text(tr("用户名（管理员可留空）", "Username (optional for admin)")) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(RokBotRadius.input),
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Spacer(Modifier.height(10.dp))
                                OutlinedTextField(
                                    value = password,
                                    onValueChange = { password = it },
                                    label = { Text(tr("密码", "Password")) },
                                    visualTransformation = PasswordVisualTransformation(),
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                                    keyboardActions = KeyboardActions(onDone = { submitPair() }),
                                    shape = RoundedCornerShape(RokBotRadius.input),
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }

                            Spacer(Modifier.height(8.dp))
                            TextButton(onClick = { usePasswordMode = !usePasswordMode }) {
                                Text(
                                    text = if (usePasswordMode) {
                                        tr("改用 6 位设备配对码", "Use 6-character pairing code instead")
                                    } else {
                                        tr("改用账号密码登录", "Sign in with password instead")
                                    },
                                    color = colors.blueAccent,
                                    fontSize = 13.sp
                                )
                            }

                            if (!errorMessage.isNullOrBlank()) {
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    text = errorMessage.orEmpty(),
                                    color = colors.danger,
                                    fontSize = 13.sp,
                                    textAlign = TextAlign.Center
                                )
                            }

                            Spacer(Modifier.height(12.dp))
                            Button(
                                onClick = { submitPair() },
                                enabled = !isPairing,
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = colors.accent,
                                    contentColor = colors.accentText
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp)
                            ) {
                                if (isPairing) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        strokeWidth = 2.dp,
                                        color = colors.accentText
                                    )
                                    Spacer(Modifier.width(8.dp))
                                }
                                Text(
                                    text = if (isPairing) tr("正在连接…", "Connecting…") else tr("连接配对", "Connect"),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp
                                )
                            }

                            if (state.isPaired) {
                                Spacer(Modifier.height(8.dp))
                                TextButton(onClick = { showPairingForm = false }) {
                                    Text(tr("返回当前连接诊断", "Back to current connection"), color = colors.textSecondary)
                                }
                            }
                        }
                    }

                    // Collapsible Developer Options
                    Spacer(Modifier.height(12.dp))
                    InsetGroup {
                        InsetNavRow(
                            title = tr("开发者选项", "Developer Options"),
                            leadingIcon = Icons.Rounded.DeveloperMode,
                            trailingIcon = if (showDevOptions) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                            onClick = { showDevOptions = !showDevOptions }
                        )
                        AnimatedVisibility(visible = showDevOptions) {
                            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    ActionChipPill(
                                        icon = Icons.Rounded.Computer,
                                        label = "127.0.0.1:18990",
                                        onClick = {
                                            useTailcat = false
                                            hostInput = "http://127.0.0.1:18990"
                                        }
                                    )
                                    ActionChipPill(
                                        icon = Icons.Rounded.PhoneAndroid,
                                        label = "10.0.2.2:18080",
                                        onClick = {
                                            useTailcat = false
                                            hostInput = "http://10.0.2.2:18080"
                                        }
                                    )
                                }
                                Text(
                                    text = tr(
                                        "支持 Deep Link：rokbot-local://connect?url=...&code=...&auto=1",
                                        "Deep link supported: rokbot-local://connect?url=...&code=...&auto=1"
                                    ),
                                    color = colors.textMuted,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                    }
                }

                // Saved Accounts
                if (savedAccounts.isNotEmpty()) {
                    SectionLabel(tr("已保存的连接", "Saved Connections"))
                    InsetGroup {
                        savedAccounts.forEachIndexed { idx, entry ->
                            if (idx > 0) InsetDivider()
                            val active = ConnectionHistory.isCurrent(context, entry)
                            InsetNavRow(
                                title = entry.displayName(),
                                subtitle = entry.accountMetaLine(context).ifBlank { entry.address },
                                trailingText = if (active) tr("当前", "Active") else null,
                                leadingIcon = Icons.Rounded.Dns,
                                trailingIcon = if (active) Icons.Rounded.Check else null,
                                onClick = {
                                    if (!active) {
                                        scope.launch(Dispatchers.IO) {
                                            runCatching { ConnectionHistory.switchTo(context, entry.id) }
                                                .onSuccess {
                                                    withContext(Dispatchers.Main) {
                                                        repository.onPairingStateChanged()
                                                        onPairedSuccess()
                                                    }
                                                }
                                                .onFailure { err ->
                                                    withContext(Dispatchers.Main) {
                                                        Toast.makeText(context, err.message ?: "Switch failed", Toast.LENGTH_SHORT).show()
                                                    }
                                                }
                                        }
                                    }
                                }
                            )
                        }
                    }
                }

                Spacer(Modifier.height(14.dp))
                TextButton(onClick = onOpenAbout) {
                    Text(tr("关于 RokBot", "About RokBot"), color = colors.textSecondary, fontSize = 13.sp)
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }

    if (showUnpairConfirm) {
        AlertDialog(
            onDismissRequest = { showUnpairConfirm = false },
            containerColor = colors.bgCard,
            title = { Text(tr("断开并解除配对？", "Disconnect & unpair?"), color = colors.textPrimary) },
            text = { Text(tr("将清除本地设备凭证，之后需重新配对。", "Local credentials will be cleared."), color = colors.textSecondary) },
            confirmButton = {
                TextButton(onClick = {
                    showUnpairConfirm = false
                    scope.launch {
                        repository.unpairCurrentHost()
                        showPairingForm = true
                    }
                }) { Text(tr("解除配对", "Unpair"), color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { showUnpairConfirm = false }) { Text(tr("取消", "Cancel")) }
            }
        )
    }
}

@Composable
private fun SixCellOtpInput(
    code: String,
    onCodeChange: (String) -> Unit,
    onDone: () -> Unit
) {
    val colors = RokBotPalette
    val focusRequester = remember { FocusRequester() }
    val normalized = code.uppercase().filter { it.isLetterOrDigit() }.take(6)

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { focusRequester.requestFocus() }
    ) {
        // Hidden input capturing keyboard
        BasicTextField(
            value = normalized,
            onValueChange = { raw ->
                val clean = raw.uppercase().filter { it.isLetterOrDigit() }.take(6)
                onCodeChange(clean)
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                keyboardType = KeyboardType.Ascii,
                imeAction = ImeAction.Done
            ),
            keyboardActions = KeyboardActions(onDone = { onDone() }),
            modifier = Modifier
                .size(1.dp)
                .alpha(0f)
                .focusRequester(focusRequester)
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            for (i in 0 until 6) {
                val ch = normalized.getOrNull(i)?.toString().orEmpty()
                val isFocusedCell = i == normalized.length.coerceAtMost(5)
                Surface(
                    onClick = { focusRequester.requestFocus() },
                    shape = RoundedCornerShape(12.dp),
                    color = colors.bgSurface2,
                    border = BorderStroke(
                        width = if (isFocusedCell) 1.6.dp else RokBotSize.border,
                        color = if (isFocusedCell) colors.blueAccent else colors.border
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .height(52.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            text = ch,
                            color = colors.textPrimary,
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ConnectedDiagnosticsCard(
    context: Context,
    gatewayUrl: String,
    routeLabel: String?,
    onEditConnection: () -> Unit,
    onOpenFullDiagnostics: () -> Unit,
    onUnpair: () -> Unit
) {
    val colors = RokBotPalette
    val hostName = remember { HostProfile.hostName(context).orEmpty() }
    val accountName = remember {
        HostProfile.displayName(context)?.takeIf { it.isNotBlank() }
            ?: Storage.getAccountDisplayName(context)?.takeIf { it.isNotBlank() }
            ?: hostName.ifBlank { "RokBot Host" }
    }

    InsetGroup {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                RokBotLivingLogo(state = RokBotLogoState.IDLE, size = 40.dp)
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(accountName, color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    Text(
                        text = listOfNotNull(gatewayUrl.takeIf { it.isNotBlank() }, routeLabel?.uppercase()).joinToString(" · "),
                        color = colors.textSecondary,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Text(
                text = "${tr("设备 ID：", "Device ID: ")}${Storage.getDeviceId(context).orEmpty()}",
                color = colors.textMuted,
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace
            )
        }
        InsetDivider()
        InsetNavRow(
            title = tr("网络诊断与测速", "Diagnostics & Speed Test"),
            leadingIcon = Icons.Rounded.Speed,
            onClick = onOpenFullDiagnostics
        )
        InsetDivider()
        InsetNavRow(
            title = tr("添加或修改 Host 连接", "Add or Edit Host Connection"),
            leadingIcon = Icons.Rounded.Edit,
            onClick = onEditConnection
        )
        InsetDivider()
        InsetNavRow(
            title = tr("断开并解除配对", "Disconnect & Unpair"),
            leadingIcon = Icons.Rounded.LinkOff,
            titleColor = colors.danger,
            trailingIcon = null,
            onClick = onUnpair
        )
    }
}

@Composable
private fun ActionChipPill(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(RokBotRadius.pill),
        color = colors.bgSurface2,
        border = BorderStroke(RokBotSize.border, colors.border)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null, tint = colors.textPrimary, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(6.dp))
            Text(label, color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        }
    }
}
