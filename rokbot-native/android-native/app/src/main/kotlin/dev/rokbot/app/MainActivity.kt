package dev.rokbot.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.zIndex
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.lifecycle.lifecycleScope
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.chat.ChatScreen
import dev.rokbot.app.ui.chat.LocalInAppLinkHandler
import dev.rokbot.app.ui.chat.LocalVoiceCallController
import dev.rokbot.app.ui.chat.VoiceCallSessionController
import dev.rokbot.app.ui.chat.VoiceCallSessionHost
import dev.rokbot.app.ui.chat.isInAppDeepLinkUrl
import dev.rokbot.app.ui.components.LocalAvatarStyle
import dev.rokbot.app.ui.components.RokBotBackSwipeContainer
import dev.rokbot.app.ui.connectors.ConnectorsScreen
import dev.rokbot.app.ui.detail.AvatarStyleScreen
import dev.rokbot.app.ui.detail.BotDetailScreen
import dev.rokbot.app.ui.detail.LibraryScreen
import dev.rokbot.app.ui.home.HomeScreen
import dev.rokbot.app.ui.pairing.ConnectDeepLink
import dev.rokbot.app.ui.pairing.PairingScreen
import dev.rokbot.app.ui.pairing.WelcomeScreen
import dev.rokbot.app.ui.settings.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotTheme
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.nativeapp.AppContextHolder
import dev.rokbot.nativeapp.Localize
import dev.rokbot.nativeapp.Storage
import dev.rokbot.nativeapp.UiChrome
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.util.UUID
import kotlin.math.roundToInt

class MainActivity : ComponentActivity() {
    private val pendingDeepLink = MutableStateFlow<Uri?>(null)
    private var resumeRefreshJob: Job? = null

    private val repository: ChatRepository
        get() = (application as RokBotApp).repository

    override fun onCreate(savedInstanceState: Bundle?) {
        UiChrome.applyThemeBeforeCreate(this)
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        handleIncomingIntent(intent)

        setContent {
            val homeState by repository.homeState.collectAsState()
            val context = LocalContext.current
            val scope = rememberCoroutineScope()
            val isChinese = remember(homeState.language, homeState.isPaired) {
                Localize.isChinese(context)
            }
            var resolvedGateway by remember { mutableStateOf(Storage.getGatewayUrl(context)) }
            val navController = rememberNavController()
            val unpairedNavController = rememberNavController()
            val voiceCallController = remember { VoiceCallSessionController() }
            val deepLink by pendingDeepLink.collectAsState()
            val initialConnectParams = remember {
                intent?.data?.toString()?.let { ConnectDeepLink.parse(it) }
            }
            val unpairedStartRoute = remember(initialConnectParams) {
                val hasDirectConnect = initialConnectParams != null && (
                    initialConnectParams.autoPair ||
                        !initialConnectParams.url.isNullOrBlank() ||
                        !initialConnectParams.username.isNullOrBlank()
                    )
                if (hasDirectConnect) "pairing" else "welcome"
            }
            var prefillHost by remember { mutableStateOf<String?>(null) }
            var prefillUsername by remember { mutableStateOf<String?>(null) }
            var prefillPassword by remember { mutableStateOf<String?>(null) }
            var pendingPostPairTab by remember { mutableStateOf<String?>(null) }

            LaunchedEffect(homeState.isPaired) {
                if (homeState.isPaired) {
                    resolvedGateway = repository.api.resolveGatewayUrl(forceRefresh = true)
                    repository.loadSnapshotThenRefresh()
                    val tab = pendingPostPairTab
                    if (tab != null) {
                        pendingPostPairTab = null
                        navigateToTab(navController, tab)
                    }
                } else {
                    resolvedGateway = null
                    voiceCallController.clearSession()
                }
            }

            LaunchedEffect(Unit) {
                repository.authExpiredEvents.collect {
                    if (homeState.isPaired) {
                        navController.navigate("pairing?host=&username=&password=") {
                            launchSingleTop = true
                        }
                    }
                }
            }

            LaunchedEffect(deepLink, homeState.isPaired) {
                val uri = deepLink ?: return@LaunchedEffect
                pendingDeepLink.value = null
                val connectParams = ConnectDeepLink.parse(uri.toString())
                if (connectParams != null) {
                    connectParams.theme?.let { repository.setAppearance(it) }
                    if (connectParams.autoPair && !connectParams.url.isNullOrBlank() && !connectParams.password.isNullOrBlank()) {
                        pendingPostPairTab = connectParams.tab
                        scope.launch {
                            val res = repository.pairWithHost(
                                rawHost = connectParams.url,
                                username = connectParams.username.orEmpty(),
                                password = connectParams.password,
                                addConnection = Storage.isPaired(context)
                            )
                            res.onFailure { err ->
                                pendingPostPairTab = null
                                prefillHost = connectParams.url
                                prefillUsername = connectParams.username
                                prefillPassword = connectParams.password
                                Toast.makeText(context, err.message ?: "Sign in failed", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } else if (connectParams.url == null && connectParams.tab != null && homeState.isPaired) {
                        navigateToTab(navController, connectParams.tab)
                    } else {
                        prefillHost = connectParams.url
                        prefillUsername = connectParams.username
                        prefillPassword = connectParams.password
                        if (homeState.isPaired && (!connectParams.url.isNullOrBlank() || !connectParams.username.isNullOrBlank())) {
                            val encodedHost = Uri.encode(connectParams.url.orEmpty())
                            val encodedUser = Uri.encode(connectParams.username.orEmpty())
                            val encodedPass = Uri.encode(connectParams.password.orEmpty())
                            navController.navigate("pairing?host=$encodedHost&username=$encodedUser&password=$encodedPass")
                        } else if (!homeState.isPaired && (!connectParams.url.isNullOrBlank() || !connectParams.username.isNullOrBlank())) {
                            unpairedNavController.navigate("pairing") {
                                launchSingleTop = true
                            }
                        }
                    }
                    return@LaunchedEffect
                }
                dispatchDeepLink(uri, navController)
            }

            CompositionLocalProvider(
                LocalIsChinese provides isChinese,
                LocalAvatarStyle provides BotAvatarStyle.fromId(homeState.avatarStyle),
                LocalVoiceCallController provides voiceCallController,
                LocalInAppLinkHandler provides { rawUrl ->
                    if (isInAppDeepLinkUrl(rawUrl)) {
                        dispatchDeepLink(Uri.parse(rawUrl), navController)
                        true
                    } else {
                        false
                    }
                }
            ) {
                RokBotTheme(appearance = homeState.appearance) {
                    Surface(
                        modifier = Modifier.fillMaxSize(),
                        color = RokBotPalette.bgPaper
                    ) {
                        AnimatedContent(
                            targetState = homeState.isPaired,
                            transitionSpec = {
                                fadeIn(tween(240, easing = RokNavEasing)) togetherWith
                                    fadeOut(tween(180, easing = RokNavEasing))
                            },
                            label = "root_pairing_transition"
                        ) { paired ->
                            if (!paired) {
                                val isDarkTheme = RokBotPalette.isDark
                                NavHost(
                                    navController = unpairedNavController,
                                    startDestination = unpairedStartRoute,
                                    enterTransition = {
                                        slideInHorizontally(tween(300, easing = RokNavEasing)) { it / 3 } +
                                            fadeIn(tween(260, easing = RokNavEasing))
                                    },
                                    exitTransition = {
                                        slideOutHorizontally(tween(300, easing = RokNavEasing)) { -it / 5 } +
                                            fadeOut(tween(220), targetAlpha = 0.88f)
                                    },
                                    popEnterTransition = {
                                        slideInHorizontally(tween(300, easing = RokNavEasing)) { -it / 5 } +
                                            fadeIn(tween(260), initialAlpha = 0.88f)
                                    },
                                    popExitTransition = {
                                        slideOutHorizontally(tween(300, easing = RokNavEasing)) { it / 3 } +
                                            fadeOut(tween(220))
                                    }
                                ) {
                                    composable("welcome") {
                                        WelcomeScreen(
                                            isDark = isDarkTheme,
                                            isChinese = isChinese,
                                            onGetStarted = {
                                                unpairedNavController.navigate("pairing") {
                                                    launchSingleTop = true
                                                }
                                            },
                                            onToggleAppearance = {
                                                repository.setAppearance(if (isDarkTheme) "light" else "dark")
                                            },
                                            onToggleLanguage = {
                                                repository.setLanguage(if (isChinese) "en" else "zh")
                                            }
                                        )
                                    }
                                    composable("pairing") {
                                        PairingScreen(
                                            repository = repository,
                                            isModal = false,
                                            initialHost = prefillHost,
                                            initialUsername = prefillUsername,
                                            initialPassword = prefillPassword,
                                            onPairedSuccess = {
                                                prefillHost = null
                                                prefillUsername = null
                                                prefillPassword = null
                                                repository.onPairingStateChanged()
                                            },
                                            onBack = if (!homeState.isPaired) {
                                                {
                                                    if (!unpairedNavController.popBackStack()) {
                                                        unpairedNavController.navigate("welcome") {
                                                            launchSingleTop = true
                                                        }
                                                    }
                                                }
                                            } else null,
                                            onOpenAbout = {
                                                NativeActivityLauncher.launchAbout(this@MainActivity)
                                            }
                                        )
                                    }
                                }
                            } else {
                                RokBotNavHost(
                                    navController = navController,
                                    repository = repository,
                                    gatewayUrl = resolvedGateway,
                                    voiceCallController = voiceCallController,
                                    onSignedOut = {
                                        voiceCallController.clearSession()
                                        repository.onPairingStateChanged()
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        repository.refreshPreferencesFromStorage()
        val pairedNow = Storage.isPaired(this)
        if (pairedNow != repository.homeState.value.isPaired) {
            repository.onPairingStateChanged()
        } else if (pairedNow) {
            resumeRefreshJob?.cancel()
            resumeRefreshJob = lifecycleScope.launch(Dispatchers.IO) {
                runCatching { repository.refreshHomeFromHost() }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        val data = intent?.data ?: return
        pendingDeepLink.value = data
    }

    private fun isAboutDeepLink(uri: Uri?): Boolean {
        if (uri == null) return false
        val normalized = AppContextHolder.normalizeDeepLink(uri.toString()) ?: return false
        return normalized.contains("/about")
    }

    private fun navigateToTab(navController: NavHostController, tab: String) {
        when (tab.lowercase()) {
            "home" -> navController.navigate("home") {
                popUpTo(navController.graph.startDestinationId) { inclusive = false }
                launchSingleTop = true
            }
            "connectors" -> navController.navigate("connectors?agentId=") { launchSingleTop = true }
            "avatar" -> navController.navigate("avatar-style?agentId=") { launchSingleTop = true }
            "settings" -> navController.navigate("settings?anchor=") { launchSingleTop = true }
            "chat" -> {
                val firstAgent = repository.homeState.value.agents.firstOrNull()?.id
                if (!firstAgent.isNullOrBlank()) {
                    navController.navigate("chat/${Uri.encode(firstAgent)}") { launchSingleTop = true }
                }
            }
        }
    }

    private fun dispatchDeepLink(uri: Uri, navController: NavHostController) {
        if (uri.scheme?.equals("rokbot", ignoreCase = true) == true &&
            uri.host?.equals("oauth", ignoreCase = true) == true
        ) {
            val status = uri.getQueryParameter("status") ?: "ok"
            val connectorId = uri.getQueryParameter("connectorId")
            val error = uri.getQueryParameter("error")
            repository.emitOAuthCallback(
                ChatRepository.OAuthCallbackEvent(status = status, connectorId = connectorId, error = error)
            )
            return
        }
        val raw = uri.toString()
        val normalized = AppContextHolder.normalizeDeepLink(raw) ?: raw
        val parsed = Uri.parse(normalized)
        val host = parsed.host?.lowercase().orEmpty()

        if (!Storage.isPaired(this)) {
            if (isAboutDeepLink(parsed)) {
                NativeActivityLauncher.launchAbout(this)
            }
            return
        }

        if (host == "agent") {
            val agentId = AppContextHolder.parseAgentId(parsed) ?: parsed.pathSegments.firstOrNull()
            if (!agentId.isNullOrBlank()) {
                navController.navigate("home") {
                    popUpTo(navController.graph.startDestinationId) { inclusive = false }
                    launchSingleTop = true
                }
                navController.navigate("chat/${Uri.encode(agentId)}")
            }
            return
        }

        if (host == "settings") {
            val anchor = parsed.pathSegments.firstOrNull()?.lowercase().orEmpty()
            when (anchor) {
                "connectors" -> {
                    navController.navigate("connectors?agentId=")
                    return
                }
                "avatar-style" -> {
                    navController.navigate("avatar-style?agentId=")
                    return
                }
                "connection" -> {
                    navController.navigate("pairing?host=&username=&password=")
                    return
                }
                "appearance", "theme" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.APPEARANCE.route}")
                    return
                }
                "language" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.LANGUAGE.route}")
                    return
                }
                "timezone" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.TIMEZONE.route}")
                    return
                }
                "notification-sound", "sound" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.SOUND_PREVIEW.route}")
                    return
                }
                "auto-review" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.AUTO_REVIEW.route}")
                    return
                }
                "haptics" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.HAPTICS.route}")
                    return
                }
                "input-suggestions", "suggestions" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.INPUT_SUGGESTIONS.route}")
                    return
                }
                "account", "profile" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.ACCOUNT_PROFILE.route}")
                    return
                }
                "usage" -> {
                    navController.navigate("usage?agentId=")
                    return
                }
                "computers" -> {
                    navController.navigate("computers")
                    return
                }
                "push", "push-settings" -> {
                    navController.navigate("push-settings")
                    return
                }
            }
            if (NativeActivityLauncher.launchSettingsDeepLink(this, normalized)) {
                return
            }
            navController.navigate("settings?anchor=$anchor")
        }
    }
}

private val RokNavEasing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)

internal fun buildChatNavRoute(
    agentId: String,
    jumpEntryId: String? = null,
    jumpToken: String? = null,
    openSearch: Boolean = false
): String {
    val encodedAgent = Uri.encode(agentId)
    val params = mutableListOf<String>()
    if (!jumpEntryId.isNullOrBlank()) {
        val token = jumpToken?.takeIf { it.isNotBlank() } ?: UUID.randomUUID().toString()
        params += "jumpEntryId=${Uri.encode(jumpEntryId)}"
        params += "jumpToken=${Uri.encode(token)}"
    }
    if (openSearch) {
        params += "openSearch=true"
    }
    return if (params.isEmpty()) "chat/$encodedAgent" else "chat/$encodedAgent?${params.joinToString("&")}"
}

@Composable
private fun RokBotNavHost(
    navController: NavHostController,
    repository: ChatRepository,
    gatewayUrl: String?,
    voiceCallController: VoiceCallSessionController,
    onSignedOut: () -> Unit
) {
    var consumedInteractivePop by remember { mutableStateOf(false) }
    LaunchedEffect(consumedInteractivePop) {
        if (consumedInteractivePop) {
            delay(160L)
            consumedInteractivePop = false
        }
    }
    val currentBackStackEntry by navController.currentBackStackEntryAsState()
    val currentRoutePattern = currentBackStackEntry?.destination?.route.orEmpty()
    val isOnChatOrDetailRoute = currentRoutePattern.startsWith("chat/") || currentRoutePattern.startsWith("detail/")

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(RokBotPalette.bgPaper)
    ) {
        NavHost(
            navController = navController,
            startDestination = "home",
            enterTransition = {
                consumedInteractivePop = false
                slideInHorizontally(animationSpec = tween(320, easing = RokNavEasing)) { it }
            },
            exitTransition = {
                slideOutHorizontally(animationSpec = tween(320, easing = RokNavEasing)) {
                    -(it * 0.28f).roundToInt()
                } + fadeOut(animationSpec = tween(320, easing = RokNavEasing), targetAlpha = 0.86f)
            },
            popEnterTransition = {
                if (consumedInteractivePop) {
                    EnterTransition.None
                } else {
                    slideInHorizontally(animationSpec = tween(280, easing = RokNavEasing)) {
                        -(it * 0.28f).roundToInt()
                    } + fadeIn(animationSpec = tween(280, easing = RokNavEasing), initialAlpha = 0.86f)
                }
            },
            popExitTransition = {
                if (consumedInteractivePop) {
                    ExitTransition.None
                } else {
                    slideOutHorizontally(animationSpec = tween(280, easing = RokNavEasing)) { it }
                }
            }
        ) {
        composable("home") {
            HomeScreen(
                repository = repository,
                gatewayUrl = gatewayUrl,
                onOpenChat = { agentId ->
                    navController.navigate(buildChatNavRoute(agentId))
                },
                onOpenSettings = {
                    navController.navigate("settings?anchor=")
                },
                onOpenConnectors = {
                    navController.navigate("connectors?agentId=")
                },
                onOpenPairing = {
                    navController.navigate("pairing?host=&username=&password=")
                },
                onOpenNotificationSettings = {
                    // Settings home, highlighting the Notifications section (master switch,
                    // frequency, sound preview, push provider).
                    navController.navigate("settings?anchor=notifications") { launchSingleTop = true }
                },
                onOpenChatEntry = { agentId, entryId ->
                    navController.navigate(buildChatNavRoute(agentId, jumpEntryId = entryId))
                },
                onOpenBotDetail = { agentId ->
                    navController.navigate("detail/${Uri.encode(agentId)}")
                }
            )
        }

        composable(
            route = "chat/{agentId}?jumpEntryId={jumpEntryId}&jumpToken={jumpToken}&openSearch={openSearch}",
            arguments = listOf(
                navArgument("agentId") { type = NavType.StringType },
                navArgument("jumpEntryId") { type = NavType.StringType; defaultValue = "" },
                navArgument("jumpToken") { type = NavType.StringType; defaultValue = "" },
                navArgument("openSearch") { type = NavType.BoolType; defaultValue = false }
            )
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty())
            val jumpEntryId = Uri.decode(entry.arguments?.getString("jumpEntryId").orEmpty()).takeIf { it.isNotBlank() }
            val jumpToken = Uri.decode(entry.arguments?.getString("jumpToken").orEmpty()).takeIf { it.isNotBlank() }
            val openSearch = entry.arguments?.getBoolean("openSearch") ?: false
            val consumedTokenInSavedState = entry.savedStateHandle.get<String>("consumed_jump_token")
            val effectiveJumpToken = jumpToken ?: jumpEntryId
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                ChatScreen(
                    agentId = agentId,
                    repository = repository,
                    gatewayUrl = gatewayUrl,
                    onBack = buttonOrSystemBack,
                    onOpenBotDetail = { id ->
                        navController.navigate("detail/${Uri.encode(id)}")
                    },
                    onOpenBotChat = { id ->
                        navController.navigate(buildChatNavRoute(id))
                    },
                    initialJumpEntryId = if (effectiveJumpToken != null && consumedTokenInSavedState == effectiveJumpToken) null else jumpEntryId,
                    initialJumpToken = effectiveJumpToken,
                    initialOpenSearch = openSearch,
                    onConsumeJump = { token ->
                        entry.savedStateHandle["consumed_jump_token"] = token
                    }
                )
            }
        }

        composable(
            route = "detail/{agentId}",
            arguments = listOf(navArgument("agentId") { type = NavType.StringType })
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty())
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                BotDetailScreen(
                    agentId = agentId,
                    repository = repository,
                    gatewayUrl = gatewayUrl,
                    onBack = buttonOrSystemBack,
                    onOpenChat = { newId ->
                        navController.navigate(buildChatNavRoute(newId)) {
                            popUpTo("home") { inclusive = false }
                        }
                    },
                    onOpenAvatarStyle = { id ->
                        navController.navigate("avatar-style?agentId=${Uri.encode(id)}")
                    },
                    onOpenToolsPermissions = { id ->
                        navController.navigate("connectors?agentId=${Uri.encode(id)}")
                    },
                    onOpenUsage = { id ->
                        navController.navigate("usage?agentId=${Uri.encode(id)}")
                    },
                    onOpenLibrary = { id, name ->
                        navController.navigate("library/${Uri.encode(id)}?agentName=${Uri.encode(name)}")
                    },
                    onOpenSearch = { id ->
                        navController.navigate(buildChatNavRoute(id, openSearch = true))
                    },
                    onDeleted = {
                        navController.popBackStack("home", inclusive = false)
                    }
                )
            }
        }

        composable(
            route = "settings?anchor={anchor}",
            arguments = listOf(navArgument("anchor") { type = NavType.StringType; defaultValue = "" })
        ) { entry ->
            val anchor = entry.arguments?.getString("anchor")?.takeIf { it.isNotBlank() }
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                SettingsHomeScreen(
                    repository = repository,
                    gatewayUrl = gatewayUrl,
                    initialAnchor = anchor,
                    onClose = buttonOrSystemBack,
                    onOpenSubpage = { sub ->
                        navController.navigate("settings/sub/${sub.route}")
                    },
                    onOpenConnectors = {
                        navController.navigate("connectors?agentId=")
                    },
                    onOpenAvatarStyle = {
                        navController.navigate("avatar-style?agentId=")
                    },
                    onOpenPairing = {
                        navController.navigate("pairing?host=&username=&password=")
                    },
                    onOpenUsage = {
                        navController.navigate("usage?agentId=")
                    },
                    onOpenComputers = {
                        navController.navigate("computers")
                    },
                    onOpenPushSettings = {
                        navController.navigate("push-settings")
                    },
                    onSignedOut = onSignedOut
                )
            }
        }

        composable(
            route = "connectors?agentId={agentId}",
            arguments = listOf(navArgument("agentId") { type = NavType.StringType; defaultValue = "" })
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty()).takeIf { it.isNotBlank() }
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                ConnectorsScreen(
                    repository = repository,
                    initialAgentId = agentId,
                    onBack = buttonOrSystemBack,
                    onOpenComputers = {
                        navController.navigate("computers")
                    }
                )
            }
        }

        composable(
            route = "avatar-style?agentId={agentId}",
            arguments = listOf(navArgument("agentId") { type = NavType.StringType; defaultValue = "" })
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty()).takeIf { it.isNotBlank() }
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                AvatarStyleScreen(
                    repository = repository,
                    agentId = agentId,
                    onBack = buttonOrSystemBack
                )
            }
        }

        composable(
            route = "pairing?host={host}&username={username}&password={password}",
            arguments = listOf(
                navArgument("host") { type = NavType.StringType; defaultValue = "" },
                navArgument("username") { type = NavType.StringType; defaultValue = "" },
                navArgument("password") { type = NavType.StringType; defaultValue = "" }
            )
        ) { entry ->
            val context = LocalContext.current
            val host = Uri.decode(entry.arguments?.getString("host").orEmpty()).takeIf { it.isNotBlank() }
            val user = Uri.decode(entry.arguments?.getString("username").orEmpty()).takeIf { it.isNotBlank() }
            val pass = Uri.decode(entry.arguments?.getString("password").orEmpty()).takeIf { it.isNotBlank() }
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                PairingScreen(
                    repository = repository,
                    isModal = true,
                    initialHost = host,
                    initialUsername = user,
                    initialPassword = pass,
                    onPairedSuccess = buttonOrSystemBack,
                    onBack = buttonOrSystemBack,
                    onOpenAbout = { NativeActivityLauncher.launchAbout(context) }
                )
            }
        }

        composable(
            route = "settings/sub/{route}",
            arguments = listOf(navArgument("route") { type = NavType.StringType })
        ) { entry ->
            val route = entry.arguments?.getString("route").orEmpty()
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            val hapticsEnabled by remember {
                derivedStateOf { repository.homeState.value.hapticsEnabled }
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ ->
                    UnderlyingRoutePreview(previousEntry, repository, gatewayUrl)
                }
            ) {
                when (route) {
                    SettingsSubpageRoute.APPEARANCE.route -> AppearanceSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.LANGUAGE.route -> LanguageSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.TIMEZONE.route -> TimezoneSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.SOUND_PREVIEW.route -> SoundPreviewSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.HAPTICS.route -> HapticsSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.AUTO_REVIEW.route -> AutoReviewRulesSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.CONNECTORS.route -> ConnectorsSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.INPUT_SUGGESTIONS.route -> InputSuggestionsSubpage(repository, buttonOrSystemBack)
                    SettingsSubpageRoute.ACCOUNT_PROFILE.route -> AccountProfileSubpage(repository, buttonOrSystemBack)
                }
            }
        }

        composable(
            route = "usage?agentId={agentId}",
            arguments = listOf(navArgument("agentId") { type = NavType.StringType; defaultValue = "" })
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty()).takeIf { it.isNotBlank() }
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember { derivedStateOf { repository.homeState.value.hapticsEnabled } }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ -> UnderlyingRoutePreview(previousEntry, repository, gatewayUrl) }
            ) {
                UsageScreen(
                    repository = repository,
                    initialAgentId = agentId,
                    onBack = buttonOrSystemBack
                )
            }
        }

        composable(route = "push-settings") { entry ->
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember { derivedStateOf { repository.homeState.value.hapticsEnabled } }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ -> UnderlyingRoutePreview(previousEntry, repository, gatewayUrl) }
            ) {
                PushSettingsScreen(
                    repository = repository,
                    onBack = buttonOrSystemBack
                )
            }
        }

        composable(
            route = "library/{agentId}?agentName={agentName}",
            arguments = listOf(
                navArgument("agentId") { type = NavType.StringType },
                navArgument("agentName") { type = NavType.StringType; defaultValue = "" }
            )
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty())
            val agentName = Uri.decode(entry.arguments?.getString("agentName").orEmpty())
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember { derivedStateOf { repository.homeState.value.hapticsEnabled } }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ -> UnderlyingRoutePreview(previousEntry, repository, gatewayUrl) }
            ) {
                LibraryScreen(
                    agentId = agentId,
                    agentName = agentName,
                    repository = repository,
                    onBack = buttonOrSystemBack
                )
            }
        }

        composable(route = "computers") { entry ->
            val previousEntry = remember(entry.id) { navController.previousBackStackEntry }
            val hapticsEnabled by remember { derivedStateOf { repository.homeState.value.hapticsEnabled } }
            val interactiveBack: () -> Unit = {
                consumedInteractivePop = true
                if (!navController.popBackStack()) {
                    consumedInteractivePop = false
                }
            }
            val buttonOrSystemBack: () -> Unit = {
                consumedInteractivePop = false
                navController.popBackStack()
            }
            RokBotBackSwipeContainer(
                onBack = interactiveBack,
                onNonInteractiveBack = buttonOrSystemBack,
                hapticsEnabled = hapticsEnabled,
                underlyingContent = { _, _ -> UnderlyingRoutePreview(previousEntry, repository, gatewayUrl) }
            ) {
                ComputersScreen(
                    repository = repository,
                    onBack = buttonOrSystemBack
                )
            }
        }
        }

        VoiceCallSessionHost(
            controller = voiceCallController,
            repository = repository,
            isOnChatOrDetailRoute = isOnChatOrDetailRoute,
            modifier = Modifier.zIndex(50f)
        )
    }
}

@Composable
private fun UnderlyingRoutePreview(
    previousEntry: NavBackStackEntry?,
    repository: ChatRepository,
    gatewayUrl: String?
) {
    val routePattern = previousEntry?.destination?.route.orEmpty()
    when {
        routePattern.startsWith("chat/") -> {
            val agentId = Uri.decode(previousEntry?.arguments?.getString("agentId").orEmpty())
            ChatScreen(
                agentId = agentId,
                repository = repository,
                gatewayUrl = gatewayUrl,
                onBack = {},
                onOpenBotDetail = {},
                onOpenBotChat = {}
            )
        }
        routePattern.startsWith("detail/") -> {
            val agentId = Uri.decode(previousEntry?.arguments?.getString("agentId").orEmpty())
            BotDetailScreen(
                agentId = agentId,
                repository = repository,
                gatewayUrl = gatewayUrl,
                onBack = {},
                onOpenChat = {},
                onOpenAvatarStyle = {},
                onOpenToolsPermissions = {},
                onDeleted = {}
            )
        }
        routePattern.startsWith("settings/sub/") -> {
            val subRoute = previousEntry?.arguments?.getString("route").orEmpty()
            when (subRoute) {
                SettingsSubpageRoute.APPEARANCE.route -> AppearanceSubpage(repository) {}
                SettingsSubpageRoute.LANGUAGE.route -> LanguageSubpage(repository) {}
                SettingsSubpageRoute.TIMEZONE.route -> TimezoneSubpage(repository) {}
                SettingsSubpageRoute.SOUND_PREVIEW.route -> SoundPreviewSubpage(repository) {}
                SettingsSubpageRoute.HAPTICS.route -> HapticsSubpage(repository) {}
                SettingsSubpageRoute.AUTO_REVIEW.route -> AutoReviewRulesSubpage(repository) {}
                SettingsSubpageRoute.CONNECTORS.route -> ConnectorsSubpage(repository) {}
                SettingsSubpageRoute.INPUT_SUGGESTIONS.route -> InputSuggestionsSubpage(repository) {}
                SettingsSubpageRoute.ACCOUNT_PROFILE.route -> AccountProfileSubpage(repository) {}
            }
        }
        routePattern.startsWith("usage") -> {
            val agentId = Uri.decode(previousEntry?.arguments?.getString("agentId").orEmpty()).takeIf { it.isNotBlank() }
            UsageScreen(repository = repository, initialAgentId = agentId, onBack = {})
        }
        routePattern.startsWith("push-settings") -> {
            PushSettingsScreen(repository = repository, onBack = {})
        }
        routePattern.startsWith("library/") -> {
            val agentId = Uri.decode(previousEntry?.arguments?.getString("agentId").orEmpty())
            val agentName = Uri.decode(previousEntry?.arguments?.getString("agentName").orEmpty())
            LibraryScreen(agentId = agentId, agentName = agentName, repository = repository, onBack = {})
        }
        routePattern.startsWith("computers") -> {
            ComputersScreen(repository = repository, onBack = {})
        }
        routePattern.startsWith("settings") -> {
            val anchor = previousEntry?.arguments?.getString("anchor")?.takeIf { it.isNotBlank() }
            SettingsHomeScreen(
                repository = repository,
                gatewayUrl = gatewayUrl,
                initialAnchor = anchor,
                onClose = {},
                onOpenSubpage = {},
                onOpenConnectors = {},
                onOpenAvatarStyle = {},
                onOpenPairing = {},
                onSignedOut = {}
            )
        }
        routePattern.startsWith("connectors") -> {
            val agentId = Uri.decode(previousEntry?.arguments?.getString("agentId").orEmpty()).takeIf { it.isNotBlank() }
            ConnectorsScreen(
                repository = repository,
                initialAgentId = agentId,
                onBack = {}
            )
        }
        routePattern.startsWith("avatar-style") -> {
            val agentId = Uri.decode(previousEntry?.arguments?.getString("agentId").orEmpty()).takeIf { it.isNotBlank() }
            AvatarStyleScreen(
                repository = repository,
                agentId = agentId,
                onBack = {}
            )
        }
        routePattern.startsWith("pairing") -> {
            val host = Uri.decode(previousEntry?.arguments?.getString("host").orEmpty()).takeIf { it.isNotBlank() }
            val user = Uri.decode(previousEntry?.arguments?.getString("username").orEmpty()).takeIf { it.isNotBlank() }
            val pass = Uri.decode(previousEntry?.arguments?.getString("password").orEmpty()).takeIf { it.isNotBlank() }
            PairingScreen(
                repository = repository,
                isModal = true,
                initialHost = host,
                initialUsername = user,
                initialPassword = pass,
                onPairedSuccess = {},
                onBack = {},
                onOpenAbout = {}
            )
        }
        else -> {
            HomeScreen(
                repository = repository,
                gatewayUrl = gatewayUrl,
                onOpenChat = {},
                onOpenSettings = {},
                onOpenConnectors = {},
                onOpenPairing = {}
            )
        }
    }
}
