package dev.rokbot.app.ui.components

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalView
import dev.rokbot.nativeapp.Storage

/**
 * Layered tactile haptics for RokBot.
 *
 * Every preset respects the user's `haptics_enabled` preference (Settings -> 触感反馈) and degrades
 * gracefully:
 *  - API 29+: crisp predefined hardware effects via [Vibrator] + [VibrationEffect.createPredefined].
 *  - API 30+: semantic `CONFIRM` / `REJECT` view constants.
 *  - Older devices / missing vibrator / SecurityException: [View.performHapticFeedback] fallbacks.
 */
object RokBotHaptics {

    private const val PREF_KEY = "haptics_enabled"

    fun isEnabled(context: Context): Boolean =
        runCatching { Storage.getStringPref(context, PREF_KEY, "1") != "0" }.getOrDefault(true)

    /** Heavy click when a long-press is recognised (message overlay lift). */
    fun heavyClick(view: View) =
        play(view, predefined = EFFECT_HEAVY_CLICK, fallback = HapticFeedbackConstants.LONG_PRESS)

    fun longPressTrigger(view: View) = heavyClick(view)

    /** Light click for subtle taps, emoji pops, and menu selections. */
    fun lightClick(view: View) =
        play(view, predefined = EFFECT_CLICK, fallback = HapticFeedbackConstants.VIRTUAL_KEY)

    /** Crisp click for emoji reaction pops. */
    fun emojiPop(view: View) = lightClick(view)

    /** Click for selecting an item in a menu / action card. */
    fun menuSelect(view: View) =
        play(view, predefined = EFFECT_CLICK, fallback = HapticFeedbackConstants.CONTEXT_CLICK)

    /** Light tick for thresholds (swipe-to-quote), switch toggles and the bell. */
    fun tick(view: View) =
        play(view, predefined = EFFECT_TICK, fallback = HapticFeedbackConstants.CLOCK_TICK)

    fun selection(view: View) = tick(view)
    fun detent(view: View) = tick(view)
    fun lightTap(view: View) = lightClick(view)
    fun swipeThreshold(view: View) = tick(view)
    fun switchToggle(view: View) = tick(view)
    fun bellToggle(view: View) = tick(view)

    /** Success confirmation (API 30+ CONFIRM, else a click). */
    fun confirm(view: View) {
        if (!isEnabled(view.context)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)) return
        }
        play(view, predefined = EFFECT_CLICK, fallback = HapticFeedbackConstants.VIRTUAL_KEY)
    }

    /** Failure / destructive rejection (API 30+ REJECT, else a double click). */
    fun reject(view: View) {
        if (!isEnabled(view.context)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (view.performHapticFeedback(HapticFeedbackConstants.REJECT)) return
        }
        play(view, predefined = EFFECT_DOUBLE_CLICK, fallback = HapticFeedbackConstants.LONG_PRESS)
    }

    /** Destructive confirmation pulse (Sign Out / Remove / Delete). */
    fun destructiveConfirm(view: View) {
        if (!isEnabled(view.context)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (view.performHapticFeedback(HapticFeedbackConstants.REJECT)) return
        }
        heavyClick(view)
    }

    // VibrationEffect.EFFECT_* constants (API 29); duplicated so call sites compile on minSdk 28.
    private const val EFFECT_CLICK = 0
    private const val EFFECT_DOUBLE_CLICK = 1
    private const val EFFECT_TICK = 2
    private const val EFFECT_HEAVY_CLICK = 5

    private fun play(view: View, predefined: Int, fallback: Int) {
        val ctx = view.context ?: return
        if (!isEnabled(ctx)) return
        if (runCatching { view.performHapticFeedback(fallback) }.getOrDefault(false)) {
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val vib = vibrator(ctx)
            if (vib != null && vib.hasVibrator()) {
                runCatching {
                    vib.vibrate(VibrationEffect.createPredefined(predefined))
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun vibrator(ctx: Context): Vibrator? = runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }.getOrNull()
}

/** Compose convenience: binds [RokBotHaptics] presets to the current host [View]. */
class BoundRokBotHaptics internal constructor(private val view: View) {
    fun heavyClick() = RokBotHaptics.heavyClick(view)
    fun lightClick() = RokBotHaptics.lightClick(view)
    fun longPressTrigger() = RokBotHaptics.longPressTrigger(view)
    fun emojiPop() = RokBotHaptics.emojiPop(view)
    fun menuSelect() = RokBotHaptics.menuSelect(view)
    fun tick() = RokBotHaptics.tick(view)
    fun selection() = RokBotHaptics.selection(view)
    fun detent() = RokBotHaptics.detent(view)
    fun lightTap() = RokBotHaptics.lightTap(view)
    fun switchToggle() = RokBotHaptics.switchToggle(view)
    fun confirm() = RokBotHaptics.confirm(view)
    fun reject() = RokBotHaptics.reject(view)
    fun destructiveConfirm() = RokBotHaptics.destructiveConfirm(view)
}

@Composable
fun rememberRokBotHaptics(): BoundRokBotHaptics {
    val view = LocalView.current
    return remember(view) { BoundRokBotHaptics(view) }
}
