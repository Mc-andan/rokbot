package dev.rokbot.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.chat.ChatScreen
import dev.rokbot.app.ui.detail.BotDetailScreen
import dev.rokbot.app.ui.home.HomeScreen
import dev.rokbot.app.ui.settings.*
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotTheme
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.nativeapp.AppContextHolder
import dev.rokbot.nativeapp.Localize
import dev.rokbot.nativeapp.PairingActivity
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val pendingDeepLink = MutableStateFlow<Uri?>(null)
    private var launchedInitialPairing = false

    private val repository: ChatRepository
        get() = (application as RokBotApp).repository

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        handleIncomingIntent(intent)

        if (!Storage.isPaired(this) && !isAboutDeepLink(intent?.data)) {
            launchedInitialPairing = true
            startActivity(Intent(this, PairingActivity::class.java))
        }

        setContent {
            val homeState by repository.homeState.collectAsState()
            val context = LocalContext.current
            val isChinese = remember(homeState.language, homeState.isPaired) {
                Localize.isChinese(context)
            }
            var resolvedGateway by remember { mutableStateOf(Storage.getGatewayUrl(context)) }
            val navController = rememberNavController()
            val deepLink by pendingDeepLink.collectAsState()

            LaunchedEffect(homeState.isPaired) {
                if (homeState.isPaired) {
                    resolvedGateway = repository.api.resolveGatewayUrl()
                    repository.loadSnapshotThenRefresh()
                } else {
                    resolvedGateway = null
                }
            }

            LaunchedEffect(Unit) {
                repository.authExpiredEvents.collect {
                    NativeActivityLauncher.launchPairing(this@MainActivity, fromModal = false)
                }
            }

            LaunchedEffect(deepLink, homeState.isPaired) {
                val uri = deepLink ?: return@LaunchedEffect
                pendingDeepLink.value = null
                dispatchDeepLink(uri, navController)
            }

            CompositionLocalProvider(LocalIsChinese provides isChinese) {
                RokBotTheme(appearance = homeState.appearance) {
                    if (!homeState.isPaired) {
                        UnpairedLandingScreen(
                            onPairNow = {
                                NativeActivityLauncher.launchPairing(this@MainActivity, fromModal = false)
                            },
                            onAbout = {
                                NativeActivityLauncher.launchAbout(this@MainActivity)
                            }
                        )
                    } else {
                        RokBotNavHost(
                            navController = navController,
                            repository = repository,
                            gatewayUrl = resolvedGateway,
                            onSignedOut = {
                                NativeActivityLauncher.launchPairing(this@MainActivity, fromModal = false)
                            }
                        )
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        val pairedNow = Storage.isPaired(this)
        if (pairedNow != repository.homeState.value.isPaired) {
            repository.onPairingStateChanged()
        } else if (pairedNow) {
            // Refresh if returning from CreateGroupActivity / PairingActivity / Settings Activities
            val scope = kotlinx.coroutines.MainScope()
            scope.launch { repository.refreshHomeFromHost() }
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

    private fun dispatchDeepLink(uri: Uri, navController: NavHostController) {
        val raw = uri.toString()
        val normalized = AppContextHolder.normalizeDeepLink(raw) ?: raw
        val parsed = Uri.parse(normalized)
        val host = parsed.host?.lowercase().orEmpty()

        if (!Storage.isPaired(this)) {
            if (isAboutDeepLink(parsed)) {
                NativeActivityLauncher.launchAbout(this)
            } else if (!launchedInitialPairing) {
                NativeActivityLauncher.launchPairing(this, fromModal = false)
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
            if (NativeActivityLauncher.launchSettingsDeepLink(this, normalized)) {
                return
            }
            when (anchor) {
                "appearance", "theme" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.APPEARANCE.route}")
                }
                "language" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.LANGUAGE.route}")
                }
                "timezone" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.TIMEZONE.route}")
                }
                "notification-sound", "sound" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.SOUND_PREVIEW.route}")
                }
                "auto-review" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.AUTO_REVIEW.route}")
                }
                "connectors" -> {
                    navController.navigate("settings?anchor=$anchor")
                    navController.navigate("settings/sub/${SettingsSubpageRoute.CONNECTORS.route}")
                }
                else -> {
                    navController.navigate("settings?anchor=$anchor")
                }
            }
        }
    }
}

@Composable
private fun RokBotNavHost(
    navController: NavHostController,
    repository: ChatRepository,
    gatewayUrl: String?,
    onSignedOut: () -> Unit
) {
    NavHost(
        navController = navController,
        startDestination = "home",
        enterTransition = { slideInHorizontally { it / 4 } + fadeIn() },
        exitTransition = { fadeOut() },
        popEnterTransition = { fadeIn() },
        popExitTransition = { slideOutHorizontally { it / 4 } + fadeOut() }
    ) {
        composable("home") {
            HomeScreen(
                repository = repository,
                gatewayUrl = gatewayUrl,
                onOpenChat = { agentId ->
                    navController.navigate("chat/${Uri.encode(agentId)}")
                },
                onOpenSettings = {
                    navController.navigate("settings?anchor=")
                }
            )
        }

        composable(
            route = "chat/{agentId}",
            arguments = listOf(navArgument("agentId") { type = NavType.StringType })
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty())
            ChatScreen(
                agentId = agentId,
                repository = repository,
                gatewayUrl = gatewayUrl,
                onBack = { navController.popBackStack() },
                onOpenBotDetail = { id ->
                    navController.navigate("detail/${Uri.encode(id)}")
                }
            )
        }

        composable(
            route = "detail/{agentId}",
            arguments = listOf(navArgument("agentId") { type = NavType.StringType })
        ) { entry ->
            val agentId = Uri.decode(entry.arguments?.getString("agentId").orEmpty())
            BotDetailScreen(
                agentId = agentId,
                repository = repository,
                gatewayUrl = gatewayUrl,
                onBack = { navController.popBackStack() },
                onOpenChat = { newId ->
                    navController.navigate("chat/${Uri.encode(newId)}") {
                        popUpTo("home") { inclusive = false }
                    }
                },
                onDeleted = {
                    navController.popBackStack("home", inclusive = false)
                }
            )
        }

        composable(
            route = "settings?anchor={anchor}",
            arguments = listOf(navArgument("anchor") { type = NavType.StringType; defaultValue = "" })
        ) { entry ->
            val anchor = entry.arguments?.getString("anchor")?.takeIf { it.isNotBlank() }
            SettingsHomeScreen(
                repository = repository,
                gatewayUrl = gatewayUrl,
                initialAnchor = anchor,
                onClose = { navController.popBackStack() },
                onOpenSubpage = { sub ->
                    navController.navigate("settings/sub/${sub.route}")
                },
                onSignedOut = onSignedOut
            )
        }

        composable(
            route = "settings/sub/{route}",
            arguments = listOf(navArgument("route") { type = NavType.StringType })
        ) { entry ->
            val route = entry.arguments?.getString("route").orEmpty()
            val back: () -> Unit = { navController.popBackStack() }
            when (route) {
                SettingsSubpageRoute.APPEARANCE.route -> AppearanceSubpage(repository, back)
                SettingsSubpageRoute.LANGUAGE.route -> LanguageSubpage(repository, back)
                SettingsSubpageRoute.TIMEZONE.route -> TimezoneSubpage(repository, back)
                SettingsSubpageRoute.SOUND_PREVIEW.route -> SoundPreviewSubpage(repository, back)
                SettingsSubpageRoute.HAPTICS.route -> HapticsSubpage(repository, back)
                SettingsSubpageRoute.AUTO_REVIEW.route -> AutoReviewRulesSubpage(repository, back)
                SettingsSubpageRoute.CONNECTORS.route -> ConnectorsSubpage(repository, back)
            }
        }
    }
}

@Composable
private fun UnpairedLandingScreen(
    onPairNow: () -> Unit,
    onAbout: () -> Unit
) {
    val colors = RokBotPalette
    Surface(modifier = Modifier.fillMaxSize(), color = colors.bgPaper) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = colors.bgSurface2,
                modifier = Modifier.size(72.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.Link,
                        contentDescription = null,
                        tint = colors.textPrimary,
                        modifier = Modifier.size(34.dp)
                    )
                }
            }
            Spacer(Modifier.height(18.dp))
            Text("RokBot", color = colors.textPrimary, fontSize = 26.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            Text(
                text = tr("配对你的 RokBot Host 开始使用", "Pair with your RokBot Host to get started"),
                color = colors.textSecondary,
                fontSize = 15.sp
            )
            Spacer(Modifier.height(24.dp))
            Button(
                onClick = onPairNow,
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                contentPadding = PaddingValues(horizontal = 28.dp, vertical = 14.dp)
            ) {
                Text(tr("配对 Host", "Pair Host"), fontWeight = FontWeight.SemiBold)
            }
            Spacer(Modifier.height(12.dp))
            TextButton(onClick = onAbout) {
                Text(tr("关于 RokBot", "About RokBot"), color = colors.textSecondary)
            }
        }
    }
}
