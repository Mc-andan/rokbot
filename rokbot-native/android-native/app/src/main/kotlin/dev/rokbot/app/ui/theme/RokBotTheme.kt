package dev.rokbot.app.ui.theme

import android.app.Activity
import android.graphics.drawable.ColorDrawable
import android.provider.Settings
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import dev.rokbot.app.ui.components.BotHues
import dev.rokbot.app.ui.components.BotTint
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.design.tokens.DarkRokBotColors
import dev.rokbot.design.tokens.LightRokBotColors
import dev.rokbot.design.tokens.LocalRokBotColors
import dev.rokbot.design.tokens.RokBotColors
import dev.rokbot.design.tokens.RokBotType
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

val LocalReducedMotion = staticCompositionLocalOf { false }
val LocalPluginThemeTokens = staticCompositionLocalOf<Map<String, String>> { emptyMap() }

object PluginThemeTokenBridge {
    private val _tokens = MutableStateFlow<Map<String, String>>(emptyMap())
    val tokens: StateFlow<Map<String, String>> = _tokens.asStateFlow()

    fun update(next: Map<String, String>) {
        if (_tokens.value != next) {
            _tokens.value = next
        }
    }

    fun clear() {
        if (_tokens.value.isNotEmpty()) {
            _tokens.value = emptyMap()
        }
    }
}

internal fun parseHexColorOrNull(raw: String?): Color? {
    val clean = raw?.trim()?.removePrefix("#") ?: return null
    if (clean.isEmpty()) return null
    return runCatching {
        when (clean.length) {
            3 -> {
                val r = clean[0].toString().repeat(2).toInt(16)
                val g = clean[1].toString().repeat(2).toInt(16)
                val b = clean[2].toString().repeat(2).toInt(16)
                Color(r, g, b)
            }
            6 -> {
                val rgb = clean.toLong(16)
                Color(0xFF000000L or rgb)
            }
            8 -> {
                val argb = clean.toLong(16)
                Color(argb)
            }
            else -> null
        }
    }.getOrNull()
}

internal fun applyPluginThemeTokens(
    base: RokBotColors,
    tokens: Map<String, String>,
    isDark: Boolean
): RokBotColors {
    if (tokens.isEmpty()) return base
    val accentColor = parseHexColorOrNull(tokens["--rok-blue-accent"])
        ?: parseHexColorOrNull(tokens["accentHex"])
        ?: parseHexColorOrNull(tokens["--rok-accent"])
    val paperColor = parseHexColorOrNull(tokens["--rok-bg-paper"])
        ?.takeIf { c ->
            val lum = c.luminance()
            if (isDark) lum < 0.25f else lum > 0.65f
        }
    return base.copy(
        blueAccent = accentColor ?: base.blueAccent,
        pendingAccent = accentColor ?: base.pendingAccent,
        bgPaper = paperColor ?: base.bgPaper
    )
}

@Immutable
data class SandPaletteTokens(
    val isDark: Boolean,
    val paper: Color,
    val chrome: Color,
    val bgCard: Color,
    val quaternaryFill: Color,
    val strokeSoft: Color,
    val textTertiary: Color,
    val userBubbleMonochrome: Color,
    val blueAccent: Color
)

val LightSandPaletteTokens = SandPaletteTokens(
    isDark = false,
    paper = Color(0xFFFCFCFC),
    chrome = Color(0xFFF7F7F7),
    bgCard = Color(0x0B101000), // #1010000B (CSS RRGGBBAA)
    quaternaryFill = Color(0x14747480), // #74748014
    strokeSoft = Color(0x14000000),
    textTertiary = Color(0x73141414),
    userBubbleMonochrome = Color(0xFF0B0B0B),
    blueAccent = Color(0xFF006CEB)
)

val DarkSandPaletteTokens = SandPaletteTokens(
    isDark = true,
    paper = Color(0xFF141414),
    chrome = Color(0xFF1E1E1E),
    bgCard = Color(0x0EF7EAEA), // #F7EAEA0E (CSS RRGGBBAA)
    quaternaryFill = Color(0x2E767680), // #7676802E
    strokeSoft = Color(0x1AFFFFFF),
    textTertiary = Color(0x73F5F5F7),
    userBubbleMonochrome = Color(0xFF5C5C5C),
    blueAccent = Color(0xFF006CEB)
)

val SandLightColors: RokBotColors = LightRokBotColors.copy(
    bgPaper = Color(0xFFFCFCFC),
    bgHeader = Color(0xFFF7F7F7),
    blueAccent = Color(0xFF006CEB),
    pendingAccent = Color(0xFF006CEB),
    userBubble = Color(0xFF0B0B0B),
    userBubbleText = Color(0xFFFFFFFF),
    assistantBubble = Color(0xFFF2F2F0)
)

val SandDarkColors: RokBotColors = DarkRokBotColors.copy(
    bgPaper = Color(0xFF141414),
    bgHeader = Color(0xFF1E1E1E),
    blueAccent = Color(0xFF006CEB),
    pendingAccent = Color(0xFF006CEB),
    userBubble = Color(0xFF5C5C5C),
    userBubbleText = Color(0xFFFFFFFF),
    assistantBubble = Color(0xFF212020)
)

object SandChatType {
    @Suppress("DEPRECATION")
    private val noFontPad = PlatformTextStyle(includeFontPadding = false)

    fun body(color: Color): TextStyle = TextStyle(
        color = color,
        fontSize = 17.sp,
        lineHeight = 24.sp,
        letterSpacing = 0.01.em,
        platformStyle = noFontPad
    )

    fun h1ToH3(color: Color): TextStyle = TextStyle(
        color = color,
        fontSize = 20.sp,
        lineHeight = 25.sp,
        fontWeight = FontWeight.SemiBold,
        platformStyle = noFontPad
    )

    fun h4(color: Color): TextStyle = TextStyle(
        color = color,
        fontSize = 17.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.SemiBold,
        platformStyle = noFontPad
    )

    fun h5ToH6(color: Color): TextStyle = TextStyle(
        color = color,
        fontSize = 15.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.SemiBold,
        platformStyle = noFontPad
    )

    fun codeBlock(color: Color): TextStyle = TextStyle(
        color = color,
        fontSize = 14.sp,
        lineHeight = 20.sp,
        fontFamily = FontFamily.Monospace,
        platformStyle = noFontPad
    )
}

val LocalSandTokens = staticCompositionLocalOf { LightSandPaletteTokens }
val RokBotSandTokens: SandPaletteTokens
    @Composable get() = LocalSandTokens.current

val RokBotPalette: RokBotColors
    @Composable get() = LocalRokBotColors.current

@Composable
fun RokBotTheme(
    appearance: String = "auto",
    themeTokens: Map<String, String>? = null,
    content: @Composable () -> Unit
) {
    val systemDark = isSystemInDarkTheme()
    val isDark = when (appearance.lowercase()) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val bridgeTokens by PluginThemeTokenBridge.tokens.collectAsState()
    val effectiveTokens = remember(bridgeTokens, themeTokens) {
        if (themeTokens.isNullOrEmpty()) bridgeTokens else bridgeTokens + themeTokens
    }
    val baseColors = if (isDark) SandDarkColors else SandLightColors
    val colors = remember(baseColors, effectiveTokens, isDark) {
        applyPluginThemeTokens(baseColors, effectiveTokens, isDark)
    }
    val sandTokens = remember(isDark, colors.blueAccent, colors.bgPaper) {
        val baseSand = if (isDark) DarkSandPaletteTokens else LightSandPaletteTokens
        baseSand.copy(paper = colors.bgPaper, blueAccent = colors.blueAccent)
    }
    val context = LocalContext.current
    val reducedMotion = remember(context) {
        try {
            Settings.Global.getFloat(
                context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,
                1f
            ) == 0f
        } catch (_: Throwable) {
            false
        }
    }

    val m3Scheme = if (isDark) {
        darkColorScheme(
            primary = colors.accent,
            onPrimary = colors.accentText,
            secondary = colors.blueAccent,
            onSecondary = colors.userBubbleText,
            background = colors.bgPaper,
            onBackground = colors.textPrimary,
            surface = colors.bgCard,
            onSurface = colors.textPrimary,
            surfaceVariant = colors.bgSurface2,
            onSurfaceVariant = colors.textSecondary,
            outline = colors.border,
            error = colors.danger
        )
    } else {
        lightColorScheme(
            primary = colors.accent,
            onPrimary = colors.accentText,
            secondary = colors.blueAccent,
            onSecondary = colors.userBubbleText,
            background = colors.bgPaper,
            onBackground = colors.textPrimary,
            surface = colors.bgCard,
            onSurface = colors.textPrimary,
            surfaceVariant = colors.bgSurface2,
            onSurfaceVariant = colors.textSecondary,
            outline = colors.border,
            error = colors.danger
        )
    }

    val m3Typography = Typography(
        titleLarge = TextStyle(
            fontSize = RokBotType.headerTitleSize,
            fontWeight = RokBotType.headerTitleWeight
        ),
        titleMedium = TextStyle(
            fontSize = RokBotType.listTitleSize,
            fontWeight = RokBotType.listTitleWeight
        ),
        bodyLarge = TextStyle(
            fontSize = RokBotType.navRowSize,
            fontWeight = RokBotType.navRowWeight
        ),
        bodyMedium = TextStyle(
            fontSize = RokBotType.listPreviewSize,
            fontWeight = RokBotType.listPreviewWeight
        ),
        labelMedium = TextStyle(
            fontSize = RokBotType.sectionLabelSize,
            fontWeight = RokBotType.sectionLabelWeight
        ),
        labelSmall = TextStyle(
            fontSize = RokBotType.timestampSize,
            fontWeight = RokBotType.timestampWeight,
            lineHeight = 16.sp
        )
    )

    val view = LocalView.current
    if (!view.isInEditMode) {
        val paperColor = colors.bgPaper.toArgb()
        LaunchedEffect(isDark, paperColor) {
            val window = (view.context as? Activity)?.window ?: return@LaunchedEffect
            window.setBackgroundDrawable(ColorDrawable(paperColor))
            val insetsController = WindowCompat.getInsetsController(window, view)
            insetsController.isAppearanceLightStatusBars = !isDark
            insetsController.isAppearanceLightNavigationBars = !isDark
        }
    }

    val defaultTint = remember(isDark) {
        val pair = BotHues.forHue("blue", isDark)
        BotTint(
            hueId = pair.id,
            strong = pair.strong,
            onSolid = pair.onSolid,
            pale = pair.pale,
            enabled = false
        )
    }

    CompositionLocalProvider(
        LocalRokBotColors provides colors,
        LocalSandTokens provides sandTokens,
        LocalReducedMotion provides reducedMotion,
        LocalBotTint provides defaultTint,
        LocalPluginThemeTokens provides effectiveTokens
    ) {
        MaterialTheme(
            colorScheme = m3Scheme,
            typography = m3Typography,
            content = content
        )
    }
}
