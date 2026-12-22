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
val LocalLocaleCode = staticCompositionLocalOf { "zh-CN" }

@Composable
fun tr(zh: String, en: String): String {
    val code = LocalLocaleCode.current
    if (code == "zh-CN" || code == "zh") return zh
    if (code == "en") return en
    val context = LocalContext.current
    return Localize.t(context, zh, en)
}

fun trCtx(context: Context, zh: String, en: String): String {
    return Localize.t(context, zh, en)
}

data class AvatarColorSwatch(
    val id: String,
    val labelZh: String,
    val labelEn: String,
    val color: Color,
    val darkColor: Color = color,
    val legacyHexAliases: List<String> = emptyList()
)

object AvatarHelpers {
    /** Canonical 7 core RokBot avatar swatches with exact reference hexes + Tailwind aliases. */
    val corePalette: List<AvatarColorSwatch> = listOf(
        AvatarColorSwatch("blue", "海蓝", "Blue", Color(0xFF1084FE), Color(0xFF2A92FE), listOf("#1084FE", "#2A92FE", "#3B82F6", "#2563EB")),
        AvatarColorSwatch("violet", "星紫", "Violet", Color(0xFF9159FE), Color(0xFF9159FE), listOf("#9159FE", "#8B5CF6", "#7C3AED")),
        AvatarColorSwatch("magenta", "玫红", "Magenta", Color(0xFFFF309B), Color(0xFFFF47A6), listOf("#FF309B", "#FF47A6", "#EC4899", "#DB2777")),
        AvatarColorSwatch("orange", "暖橙", "Orange", Color(0xFFFF6700), Color(0xFFFF781C), listOf("#FF6700", "#FF781C", "#F59E0B", "#EA580C")),
        AvatarColorSwatch("green", "翠绿", "Green", Color(0xFF00C972), Color(0xFF00C972), listOf("#00C972", "#10B981", "#059669")),
        AvatarColorSwatch("cyan", "青碧", "Cyan", Color(0xFF00BCA6), Color(0xFF1CC3B0), listOf("#00BCA6", "#1CC3B0", "#06B6D4", "#0891B2")),
        AvatarColorSwatch("red", "绯红", "Red", Color(0xFFFF263C), Color(0xFFFF3E51), listOf("#FF263C", "#FF3E51", "#EF4444", "#DC2626"))
    )

    /** Extended 5 canonical swatches (12-color reference set). */
    val extendedPalette: List<AvatarColorSwatch> = listOf(
        AvatarColorSwatch("yellow", "琥珀黄", "Yellow", Color(0xFFFF9800), Color(0xFFFFA31C), listOf("#FF9800", "#FFA31C", "#EAB308")),
        AvatarColorSwatch("lemon", "柠檬黄", "Lemon", Color(0xFFFFD400), Color(0xFFFFD91C), listOf("#FFD400", "#FFD91C", "#FACC15")),
        AvatarColorSwatch("brown", "暖棕", "Brown", Color(0xFF936439), Color(0xFFA27952), listOf("#936439", "#A27952", "#92400E")),
        AvatarColorSwatch("black", "曜黑", "Black", Color(0xFF141414), Color(0xFFFFFFFF), listOf("#141414", "#000000", "#111827")),
        AvatarColorSwatch("gray", "岩灰", "Gray", Color(0xFF777777), Color(0xFFB7B7B7), listOf("#777777", "#B7B7B7", "#6B7280", "#64748B"))
    )

    val allPalette: List<AvatarColorSwatch> = corePalette + extendedPalette

    val namedColors: Map<String, Color> = mapOf(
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
        "lemon" to Color(0xFFFFD400),
        "black" to Color(0xFF141414),
        "gray" to Color(0xFF777777),
        "grey" to Color(0xFF777777),
        "brown" to Color(0xFF936439)
    )

    private val nameAliases: Map<String, String> = mapOf(
        "purple" to "violet",
        "pink" to "magenta",
        "teal" to "cyan",
        "emerald" to "green",
        "grey" to "gray"
    )

    private val hexToCanonicalId: Map<String, String> = buildMap {
        for (swatch in allPalette) {
            for (hex in swatch.legacyHexAliases) {
                put(hex.uppercase(Locale.US), swatch.id)
            }
        }
    }

    /**
     * Resolves any named color, canonical hex, or legacy Tailwind hex to its canonical swatch ID
     * (`blue`, `violet`, `magenta`, `orange`, `green`, `cyan`, `red`, `yellow`, `lemon`, `brown`,
     * `black`, `gray`) so swatch selection rings always stay in sync.
     */
    fun canonicalColorId(raw: String?): String? {
        val cleaned = raw?.trim().orEmpty()
        if (cleaned.isEmpty()) return null
        val lower = cleaned.lowercase(Locale.US)
        if (allPalette.any { it.id == lower }) return lower
        nameAliases[lower]?.let { return it }
        if (cleaned.startsWith("#")) {
            val upperHex = cleaned.uppercase(Locale.US)
            hexToCanonicalId[upperHex]?.let { return it }
            // Also normalize 8-digit #FFRRGGBB to #RRGGBB
            if (upperHex.length == 9 && upperHex.startsWith("#FF")) {
                hexToCanonicalId["#" + upperHex.substring(3)]?.let { return it }
            }
        }
        return null
    }

    fun swatchFor(raw: String?): AvatarColorSwatch? {
        val id = canonicalColorId(raw) ?: return null
        return allPalette.find { it.id == id }
    }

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
