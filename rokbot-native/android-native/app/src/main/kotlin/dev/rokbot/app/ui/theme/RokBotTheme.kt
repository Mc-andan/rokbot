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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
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

val LocalReducedMotion = staticCompositionLocalOf { false }

val RokBotPalette: RokBotColors
    @Composable get() = LocalRokBotColors.current

@Composable
fun RokBotTheme(
    appearance: String = "auto",
    content: @Composable () -> Unit
) {
    val systemDark = isSystemInDarkTheme()
    val isDark = when (appearance.lowercase()) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val colors = if (isDark) DarkRokBotColors else LightRokBotColors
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
        LocalReducedMotion provides reducedMotion,
        LocalBotTint provides defaultTint
    ) {
        MaterialTheme(
            colorScheme = m3Scheme,
            typography = m3Typography,
            content = content
        )
    }
}
