package dev.rokbot.app.ui.theme

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import dev.rokbot.design.tokens.RokBotAvatarPalette
import dev.rokbot.nativeapp.Localize
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

val LocalIsChinese = staticCompositionLocalOf { false }

@Composable
fun tr(zh: String, en: String): String {
    return if (LocalIsChinese.current) zh else en
}

fun trCtx(context: Context, zh: String, en: String): String {
    return if (Localize.isChinese(context)) zh else en
}

object AvatarHelpers {
    private val namedColors: Map<String, Color> = mapOf(
        "blue" to Color(0xFF1084FE),
        "violet" to Color(0xFF9159FE),
        "purple" to Color(0xFF9159FE),
        "orange" to Color(0xFFFF6700),
        "magenta" to Color(0xFFFF309B),
        "pink" to Color(0xFFFF309B),
        "cyan" to Color(0xFF00BCA6),
        "teal" to Color(0xFF00BCA6),
        "green" to Color(0xFF00C972),
        "emerald" to Color(0xFF00C972),
        "red" to Color(0xFFFF263C),
        "yellow" to Color(0xFFFF9800),
        "black" to Color(0xFF141414),
        "gray" to Color(0xFF777777),
        "grey" to Color(0xFF777777),
        "brown" to Color(0xFF936439)
    )

    fun parseColor(raw: String?): Color? {
        val cleaned = raw?.trim().orEmpty()
        if (cleaned.isEmpty()) return null
        namedColors[cleaned.lowercase(Locale.US)]?.let { return it }
        if (!cleaned.startsWith("#")) return null
        val hex = cleaned.substring(1)
        return when (hex.length) {
            6 -> hex.toLongOrNull(16)?.let { Color(0xFF000000L or it) }
            8 -> hex.toLongOrNull(16)?.let { Color(it) }
            3 -> {
                val r = hex[0].digitToIntOrNull(16) ?: return null
                val g = hex[1].digitToIntOrNull(16) ?: return null
                val b = hex[2].digitToIntOrNull(16) ?: return null
                val rgb = ((r * 17) shl 16) or ((g * 17) shl 8) or (b * 17)
                Color(0xFF000000L or rgb.toLong())
            }
            else -> null
        }
    }

    fun colorFor(agentId: String): Color {
        val colors = RokBotAvatarPalette.colors
        if (agentId.isEmpty()) return colors.first()
        var hash = 0
        for (ch in agentId) {
            hash = (hash * 31 + ch.code)
        }
        val idx = ((hash % colors.size) + colors.size) % colors.size
        return colors[idx]
    }

    fun initials(name: String): String {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return "B"
        val first = trimmed[0]
        if (isCjk(first)) {
            return first.toString()
        }
        val parts = trimmed.split(Regex("\\s+")).filter { it.isNotEmpty() }
        return when {
            parts.size >= 2 -> "${parts[0][0].uppercaseChar()}${parts[1][0].uppercaseChar()}"
            parts.size == 1 -> parts[0].take(2).uppercase(Locale.US)
            else -> "B"
        }
    }

    private fun isCjk(ch: Char): Boolean {
        val block = Character.UnicodeBlock.of(ch)
        return block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS ||
            block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS_EXTENSION_A ||
            block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS_EXTENSION_B ||
            block == Character.UnicodeBlock.HIRAGANA ||
            block == Character.UnicodeBlock.KATAKANA ||
            block == Character.UnicodeBlock.HANGUL_SYLLABLES
    }
}

object TimeFormatter {
    fun formatListTimestamp(epochMs: Long, isZh: Boolean, timeZoneId: String? = null): String {
        if (epochMs <= 0L) return ""
        val tz = resolveTimeZone(timeZoneId)
        val calMsg = Calendar.getInstance(tz).apply { timeInMillis = epochMs }
        val calNow = Calendar.getInstance(tz)

        val sameYear = calMsg.get(Calendar.YEAR) == calNow.get(Calendar.YEAR)
        val sameDay = sameYear && calMsg.get(Calendar.DAY_OF_YEAR) == calNow.get(Calendar.DAY_OF_YEAR)
        if (sameDay) {
            return formatPattern("HH:mm", epochMs, tz)
        }
        val calYest = (calNow.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, -1) }
        if (calMsg.get(Calendar.YEAR) == calYest.get(Calendar.YEAR) &&
            calMsg.get(Calendar.DAY_OF_YEAR) == calYest.get(Calendar.DAY_OF_YEAR)
        ) {
            return if (isZh) "昨天" else "Yesterday"
        }
        val diffDays = ((calNow.timeInMillis - calMsg.timeInMillis) / 86_400_000L)
        if (diffDays in 0..6) {
            return formatPattern("EEE", epochMs, tz, if (isZh) Locale.SIMPLIFIED_CHINESE else Locale.ENGLISH)
        }
        return if (sameYear) {
            formatPattern("M/d", epochMs, tz)
        } else {
            formatPattern("yyyy/M/d", epochMs, tz)
        }
    }

    fun formatSeparatorTimestamp(epochMs: Long, isZh: Boolean, timeZoneId: String? = null): String {
        if (epochMs <= 0L) return ""
        val tz = resolveTimeZone(timeZoneId)
        val calMsg = Calendar.getInstance(tz).apply { timeInMillis = epochMs }
        val calNow = Calendar.getInstance(tz)
        val hm = formatPattern("HH:mm", epochMs, tz)
        val sameYear = calMsg.get(Calendar.YEAR) == calNow.get(Calendar.YEAR)
        val sameDay = sameYear && calMsg.get(Calendar.DAY_OF_YEAR) == calNow.get(Calendar.DAY_OF_YEAR)
        if (sameDay) {
            return if (isZh) "今天 $hm" else "Today $hm"
        }
        val calYest = (calNow.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, -1) }
        if (calMsg.get(Calendar.YEAR) == calYest.get(Calendar.YEAR) &&
            calMsg.get(Calendar.DAY_OF_YEAR) == calYest.get(Calendar.DAY_OF_YEAR)
        ) {
            return if (isZh) "昨天 $hm" else "Yesterday $hm"
        }
        return if (sameYear) {
            formatPattern(if (isZh) "M月d日 HH:mm" else "MMM d, HH:mm", epochMs, tz, if (isZh) Locale.SIMPLIFIED_CHINESE else Locale.ENGLISH)
        } else {
            formatPattern(if (isZh) "yyyy年M月d日 HH:mm" else "yyyy/M/d HH:mm", epochMs, tz)
        }
    }

    fun formatClock(epochMs: Long, timeZoneId: String? = null): String {
        if (epochMs <= 0L) return ""
        return formatPattern("HH:mm", epochMs, resolveTimeZone(timeZoneId))
    }

    private fun resolveTimeZone(id: String?): TimeZone {
        if (id.isNullOrBlank()) return TimeZone.getDefault()
        return runCatching { TimeZone.getTimeZone(id) }.getOrDefault(TimeZone.getDefault())
    }

    private fun formatPattern(pattern: String, epochMs: Long, tz: TimeZone, locale: Locale = Locale.getDefault()): String {
        val sdf = SimpleDateFormat(pattern, locale)
        sdf.timeZone = tz
        return sdf.format(Date(epochMs))
    }
}
