package dev.rokbot.app.ui.connectors

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.ui.theme.RokBotPalette
import kotlin.math.abs

/**
 * Upstream Sand-style squircle brand tile rendered natively on Android Compose
 * so apps, MCP servers, CUA & plugins read icon-first cleanly.
 */
@Composable
fun ConnectorBrandTile(
    id: String,
    name: String = "",
    size: Dp = 44.dp,
    fallbackIcon: ImageVector? = null,
    fallbackTint: Color? = null,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val key = id.trim().lowercase().replace('_', '-').replace(' ', '-')
    val cornerRadius = size * 0.27f

    val spec = resolveBrandTileSpec(key, name, fallbackTint)
    val ringColor = if (spec.isDarkTile) {
        Color.White.copy(alpha = 0.16f)
    } else {
        if (colors.isDark) Color.White.copy(alpha = 0.16f) else Color.Black.copy(alpha = 0.08f)
    }

    Surface(
        shape = RoundedCornerShape(cornerRadius),
        color = Color.Transparent,
        border = BorderStroke(0.75.dp, ringColor),
        modifier = modifier.size(size)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(cornerRadius))
                .background(spec.background),
            contentAlignment = Alignment.Center
        ) {
            when (key) {
                "cua-driver", "cua", "desktop-cua" -> DrawCuaGlyph(Modifier.size(size * 0.56f))
                "gmail" -> DrawGmailGlyph(Modifier.size(size * 0.58f))
                "google-calendar", "calendar" -> DrawCalendarGlyph(size)
                "google-drive", "gdrive" -> DrawDriveGlyph(Modifier.size(size * 0.58f))
                "google-docs", "gdocs" -> DrawDocsGlyph(Modifier.size(size * 0.56f))
                "google-sheets", "gsheets" -> DrawSheetsGlyph(Modifier.size(size * 0.56f))
                "slack" -> DrawSlackGlyph(Modifier.size(size * 0.58f))
                "notion" -> DrawNotionGlyph(Modifier.size(size * 0.56f))
                "github" -> DrawGitHubGlyph(Modifier.size(size * 0.60f))
                "linear" -> DrawLinearGlyph(Modifier.size(size * 0.58f))
                "figma" -> DrawFigmaGlyph(Modifier.size(size * 0.58f))
                "discord" -> DrawDiscordGlyph(Modifier.size(size * 0.58f))
                "stripe" -> Text("S", color = Color.White, fontSize = (size.value * 0.48f).sp, fontWeight = FontWeight.ExtraBold)
                "vercel" -> DrawVercelGlyph(Modifier.size(size * 0.52f))
                "supabase" -> DrawSupabaseGlyph(Modifier.size(size * 0.54f))
                "cloudflare" -> DrawCloudflareGlyph(Modifier.size(size * 0.60f))
                "mcp-git", "git" -> DrawGitGlyph(Modifier.size(size * 0.56f))
                "mcp-filesystem", "filesystem" -> DrawFolderGlyph(Modifier.size(size * 0.56f))
                "mcp-shell", "terminal" -> DrawTerminalGlyph(Modifier.size(size * 0.54f))
                "mcp-playwright", "browser" -> DrawGlobeGlyph(Modifier.size(size * 0.56f))
                else -> {
                    if (fallbackIcon != null) {
                        Icon(
                            imageVector = fallbackIcon,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(size * 0.50f)
                        )
                    } else {
                        val ch = (name.ifBlank { id }.trim().firstOrNull() ?: 'M').uppercaseChar()
                        Text(
                            text = ch.toString(),
                            color = Color.White,
                            fontSize = (size.value * 0.42f).sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

private data class BrandTileSpec(
    val background: Brush,
    val isDarkTile: Boolean
)

private fun solidBrush(c: Color) = Brush.linearGradient(listOf(c, c))

private fun resolveBrandTileSpec(key: String, name: String, fallbackTint: Color?): BrandTileSpec {
    return when (key) {
        "cua-driver", "cua", "desktop-cua" -> BrandTileSpec(
            Brush.linearGradient(listOf(Color(0xFF2B7BFF), Color(0xFF4F46E5))),
            true
        )
        "gmail", "google-calendar", "calendar", "google-drive", "gdrive",
        "slack", "notion", "cloudflare", "airtable" -> BrandTileSpec(solidBrush(Color.White), false)
        "google-docs", "gdocs" -> BrandTileSpec(solidBrush(Color(0xFF3B82F6)), true)
        "google-sheets", "gsheets" -> BrandTileSpec(solidBrush(Color(0xFF0F9D58)), true)
        "github", "vercel", "figma" -> BrandTileSpec(solidBrush(Color(0xFF18181B)), true)
        "linear" -> BrandTileSpec(solidBrush(Color(0xFF5E6AD2)), true)
        "discord" -> BrandTileSpec(solidBrush(Color(0xFF5865F2)), true)
        "stripe" -> BrandTileSpec(solidBrush(Color(0xFF635BFF)), true)
        "jira" -> BrandTileSpec(solidBrush(Color(0xFF0052CC)), true)
        "confluence" -> BrandTileSpec(solidBrush(Color(0xFF2684FF)), true)
        "supabase" -> BrandTileSpec(solidBrush(Color(0xFF18181B)), true)
        "sentry" -> BrandTileSpec(solidBrush(Color(0xFF362D59)), true)
        "telegram" -> BrandTileSpec(
            Brush.linearGradient(listOf(Color(0xFF37AEE2), Color(0xFF1E96C8))),
            true
        )
        "feishu", "lark" -> BrandTileSpec(
            Brush.linearGradient(listOf(Color(0xFF00D6B9), Color(0xFF3370FF))),
            true
        )
        "mcp-git", "git" -> BrandTileSpec(solidBrush(Color(0xFFF05032)), true)
        "mcp-filesystem", "filesystem" -> BrandTileSpec(
            Brush.linearGradient(listOf(Color(0xFF3B82F6), Color(0xFF2563EB))),
            true
        )
        "mcp-shell", "terminal" -> BrandTileSpec(solidBrush(Color(0xFF1E293B)), true)
        "mcp-playwright", "browser" -> BrandTileSpec(
            Brush.linearGradient(listOf(Color(0xFF10B981), Color(0xFF059669))),
            true
        )
        "mcp-sqlite", "sqlite" -> BrandTileSpec(solidBrush(Color(0xFF0F80CC)), true)
        "mcp-fetch", "fetch" -> BrandTileSpec(
            Brush.linearGradient(listOf(Color(0xFF06B6D4), Color(0xFF0E7490))),
            true
        )
        else -> {
            if (fallbackTint != null) {
                BrandTileSpec(
                    Brush.linearGradient(
                        listOf(fallbackTint, fallbackTint.copy(alpha = 0.82f))
                    ),
                    true
                )
            } else {
                val palettes = listOf(
                    Color(0xFF3B82F6) to Color(0xFF1D4ED8),
                    Color(0xFF6366F1) to Color(0xFF4338CA),
                    Color(0xFF10B981) to Color(0xFF047857),
                    Color(0xFFF59E0B) to Color(0xFFD97706),
                    Color(0xFFEC4899) to Color(0xFFBE185D),
                    Color(0xFF06B6D4) to Color(0xFF0E7490)
                )
                val pair = palettes[abs((key + name).hashCode()) % palettes.size]
                BrandTileSpec(Brush.linearGradient(listOf(pair.first, pair.second)), true)
            }
        }
    }
}

@Composable
private fun DrawCuaGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val stroke = w * 0.09f
        drawRoundRect(
            color = Color.White.copy(alpha = 0.22f),
            topLeft = Offset(w * 0.06f, h * 0.12f),
            size = Size(w * 0.88f, h * 0.58f),
            cornerRadius = CornerRadius(w * 0.12f, w * 0.12f)
        )
        drawRoundRect(
            color = Color.White,
            topLeft = Offset(w * 0.06f, h * 0.12f),
            size = Size(w * 0.88f, h * 0.58f),
            cornerRadius = CornerRadius(w * 0.12f, w * 0.12f),
            style = Stroke(width = stroke)
        )
        drawLine(Color.White, Offset(w * 0.50f, h * 0.70f), Offset(w * 0.50f, h * 0.86f), strokeWidth = stroke, cap = StrokeCap.Round)
        drawLine(Color.White, Offset(w * 0.30f, h * 0.86f), Offset(w * 0.70f, h * 0.86f), strokeWidth = stroke, cap = StrokeCap.Round)
    }
}

@Composable
private fun DrawGmailGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = Color(0xFF4285F4),
            topLeft = Offset(w * 0.06f, h * 0.22f),
            size = Size(w * 0.18f, h * 0.60f),
            cornerRadius = CornerRadius(w * 0.04f)
        )
        drawRoundRect(
            color = Color(0xFF34A853),
            topLeft = Offset(w * 0.76f, h * 0.22f),
            size = Size(w * 0.18f, h * 0.60f),
            cornerRadius = CornerRadius(w * 0.04f)
        )
        val stroke = w * 0.16f
        val p = Path().apply {
            moveTo(w * 0.14f, h * 0.26f)
            lineTo(w * 0.50f, h * 0.54f)
            lineTo(w * 0.86f, h * 0.26f)
        }
        drawPath(p, Color(0xFFEA4335), style = Stroke(width = stroke, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

@Composable
private fun DrawCalendarGlyph(tileSize: Dp) {
    Box(modifier = Modifier.size(tileSize * 0.66f), contentAlignment = Alignment.Center) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            drawRoundRect(
                color = Color(0xFF4285F4),
                topLeft = Offset(0f, 0f),
                size = Size(w, h * 0.24f),
                cornerRadius = CornerRadius(w * 0.14f)
            )
            drawRoundRect(
                color = Color(0xFF34A853),
                topLeft = Offset(w * 0.78f, h * 0.24f),
                size = Size(w * 0.22f, h * 0.54f)
            )
            drawRoundRect(
                color = Color(0xFFFBBC04),
                topLeft = Offset(w * 0.18f, h * 0.78f),
                size = Size(w * 0.60f, h * 0.22f)
            )
            drawRoundRect(
                color = Color(0xFFEA4335),
                topLeft = Offset(w * 0.78f, h * 0.78f),
                size = Size(w * 0.22f, h * 0.22f)
            )
            drawRect(Color.White, topLeft = Offset(w * 0.14f, h * 0.22f), size = Size(w * 0.66f, h * 0.58f))
        }
        Text(
            text = "31",
            color = Color(0xFF1A73E8),
            fontSize = (tileSize.value * 0.27f).sp,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
private fun DrawDriveGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val yellow = Path().apply {
            moveTo(w * 0.36f, h * 0.12f)
            lineTo(w * 0.64f, h * 0.12f)
            lineTo(w * 0.92f, h * 0.62f)
            lineTo(w * 0.64f, h * 0.62f)
            close()
        }
        val green = Path().apply {
            moveTo(w * 0.36f, h * 0.12f)
            lineTo(w * 0.08f, h * 0.62f)
            lineTo(w * 0.22f, h * 0.86f)
            lineTo(w * 0.50f, h * 0.36f)
            close()
        }
        val blue = Path().apply {
            moveTo(w * 0.22f, h * 0.86f)
            lineTo(w * 0.78f, h * 0.86f)
            lineTo(w * 0.92f, h * 0.62f)
            lineTo(w * 0.36f, h * 0.62f)
            close()
        }
        drawPath(yellow, Color(0xFFFBBC04))
        drawPath(green, Color(0xFF34A853))
        drawPath(blue, Color(0xFF4285F4))
    }
}

@Composable
private fun DrawDocsGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawRoundRect(Color.White, topLeft = Offset(w * 0.16f, h * 0.10f), size = Size(w * 0.68f, h * 0.80f), cornerRadius = CornerRadius(w * 0.10f))
        val s = w * 0.09f
        drawLine(Color(0xFF2563EB), Offset(w * 0.28f, h * 0.38f), Offset(w * 0.72f, h * 0.38f), s, StrokeCap.Round)
        drawLine(Color(0xFF2563EB), Offset(w * 0.28f, h * 0.54f), Offset(w * 0.72f, h * 0.54f), s, StrokeCap.Round)
        drawLine(Color(0xFF2563EB), Offset(w * 0.28f, h * 0.70f), Offset(w * 0.56f, h * 0.70f), s, StrokeCap.Round)
    }
}

@Composable
private fun DrawSheetsGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawRoundRect(Color.White, topLeft = Offset(w * 0.14f, h * 0.10f), size = Size(w * 0.72f, h * 0.80f), cornerRadius = CornerRadius(w * 0.10f))
        val s = w * 0.08f
        drawRect(Color(0xFF0F9D58), topLeft = Offset(w * 0.26f, h * 0.34f), size = Size(w * 0.48f, h * 0.42f), style = Stroke(width = s))
        drawLine(Color(0xFF0F9D58), Offset(w * 0.26f, h * 0.55f), Offset(w * 0.74f, h * 0.55f), s)
        drawLine(Color(0xFF0F9D58), Offset(w * 0.48f, h * 0.34f), Offset(w * 0.48f, h * 0.76f), s)
    }
}

@Composable
private fun DrawSlackGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val bar = w * 0.14f
        val cr = CornerRadius(bar / 2f)
        drawRoundRect(Color(0xFF36C5F0), Offset(w * 0.34f, h * 0.08f), Size(bar, h * 0.34f), cr)
        drawRoundRect(Color(0xFF36C5F0), Offset(w * 0.08f, h * 0.34f), Size(w * 0.34f, bar), cr)
        drawRoundRect(Color(0xFF2EB67D), Offset(w * 0.58f, h * 0.34f), Size(w * 0.34f, bar), cr)
        drawRoundRect(Color(0xFF2EB67D), Offset(w * 0.52f, h * 0.08f), Size(bar, h * 0.34f), cr)
        drawRoundRect(Color(0xFFECB22E), Offset(w * 0.52f, h * 0.58f), Size(bar, h * 0.34f), cr)
        drawRoundRect(Color(0xFFECB22E), Offset(w * 0.58f, h * 0.52f), Size(w * 0.34f, bar), cr)
        drawRoundRect(Color(0xFFE01E5A), Offset(w * 0.08f, h * 0.52f), Size(w * 0.34f, bar), cr)
        drawRoundRect(Color(0xFFE01E5A), Offset(w * 0.34f, h * 0.58f), Size(bar, h * 0.34f), cr)
    }
}

@Composable
private fun DrawNotionGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val s = w * 0.09f
        drawRoundRect(Color(0xFF18181B), Offset(w * 0.14f, h * 0.12f), Size(w * 0.72f, h * 0.76f), CornerRadius(w * 0.08f), style = Stroke(width = s))
        val p = Path().apply {
            moveTo(w * 0.34f, h * 0.72f)
            lineTo(w * 0.34f, h * 0.28f)
            lineTo(w * 0.66f, h * 0.72f)
            lineTo(w * 0.66f, h * 0.28f)
        }
        drawPath(p, Color(0xFF18181B), style = Stroke(width = w * 0.11f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

@Composable
private fun DrawGitHubGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawCircle(Color.White, radius = w * 0.40f, center = Offset(w * 0.50f, h * 0.54f))
        val earL = Path().apply {
            moveTo(w * 0.18f, h * 0.42f)
            lineTo(w * 0.22f, h * 0.14f)
            lineTo(w * 0.42f, h * 0.26f)
            close()
        }
        val earR = Path().apply {
            moveTo(w * 0.82f, h * 0.42f)
            lineTo(w * 0.78f, h * 0.14f)
            lineTo(w * 0.58f, h * 0.26f)
            close()
        }
        drawPath(earL, Color.White)
        drawPath(earR, Color.White)
        drawCircle(Color(0xFF18181B), radius = w * 0.12f, center = Offset(w * 0.50f, h * 0.86f))
    }
}

@Composable
private fun DrawLinearGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val s = w * 0.09f
        drawCircle(Color.White, radius = w * 0.40f, style = Stroke(width = s))
        drawLine(Color.White, Offset(w * 0.18f, h * 0.60f), Offset(w * 0.42f, h * 0.84f), strokeWidth = s * 0.9f, cap = StrokeCap.Round)
        drawLine(Color.White, Offset(w * 0.14f, h * 0.42f), Offset(w * 0.60f, h * 0.86f), strokeWidth = s * 0.9f, cap = StrokeCap.Round)
        drawLine(Color.White, Offset(w * 0.24f, h * 0.26f), Offset(w * 0.76f, h * 0.78f), strokeWidth = s * 0.9f, cap = StrokeCap.Round)
    }
}

@Composable
private fun DrawFigmaGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val r = w * 0.16f
        val leftX = w * 0.34f
        val rightX = w * 0.66f
        drawCircle(Color(0xFFF24E1E), radius = r, center = Offset(leftX, w * 0.22f))
        drawCircle(Color(0xFFFF7262), radius = r, center = Offset(rightX, w * 0.22f))
        drawCircle(Color(0xFFA259FF), radius = r, center = Offset(leftX, w * 0.50f))
        drawCircle(Color(0xFF1ABCFE), radius = r, center = Offset(rightX, w * 0.50f))
        drawCircle(Color(0xFF0ACF83), radius = r, center = Offset(leftX, w * 0.78f))
    }
}

@Composable
private fun DrawDiscordGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = Color.White,
            topLeft = Offset(w * 0.08f, h * 0.22f),
            size = Size(w * 0.84f, h * 0.56f),
            cornerRadius = CornerRadius(w * 0.24f)
        )
        drawCircle(Color(0xFF5865F2), radius = w * 0.09f, center = Offset(w * 0.36f, h * 0.50f))
        drawCircle(Color(0xFF5865F2), radius = w * 0.09f, center = Offset(w * 0.64f, h * 0.50f))
    }
}

@Composable
private fun DrawVercelGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val p = Path().apply {
            moveTo(w * 0.50f, h * 0.14f)
            lineTo(w * 0.90f, h * 0.84f)
            lineTo(w * 0.10f, h * 0.84f)
            close()
        }
        drawPath(p, Color.White)
    }
}

@Composable
private fun DrawSupabaseGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val bolt = Path().apply {
            moveTo(w * 0.54f, h * 0.08f)
            lineTo(w * 0.18f, h * 0.56f)
            lineTo(w * 0.50f, h * 0.56f)
            lineTo(w * 0.46f, h * 0.92f)
            lineTo(w * 0.82f, h * 0.44f)
            lineTo(w * 0.50f, h * 0.44f)
            close()
        }
        drawPath(bolt, Color(0xFF3ECF8E))
    }
}

@Composable
private fun DrawCloudflareGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawCircle(Color(0xFFF38020), radius = w * 0.24f, center = Offset(w * 0.46f, h * 0.50f))
        drawCircle(Color(0xFFF38020), radius = w * 0.18f, center = Offset(w * 0.24f, h * 0.58f))
        drawCircle(Color(0xFFFAAE40), radius = w * 0.18f, center = Offset(w * 0.72f, h * 0.58f))
        drawRect(Color(0xFFF38020), topLeft = Offset(w * 0.24f, h * 0.54f), size = Size(w * 0.52f, h * 0.22f))
    }
}

@Composable
private fun DrawGitGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val s = w * 0.10f
        drawLine(Color.White, Offset(w * 0.28f, h * 0.28f), Offset(w * 0.28f, h * 0.72f), s, StrokeCap.Round)
        drawLine(Color.White, Offset(w * 0.28f, h * 0.28f), Offset(w * 0.70f, h * 0.50f), s, StrokeCap.Round)
        drawCircle(Color.White, radius = w * 0.11f, center = Offset(w * 0.28f, h * 0.24f))
        drawCircle(Color.White, radius = w * 0.11f, center = Offset(w * 0.28f, h * 0.76f))
        drawCircle(Color.White, radius = w * 0.11f, center = Offset(w * 0.72f, h * 0.50f))
    }
}

@Composable
private fun DrawFolderGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val p = Path().apply {
            moveTo(w * 0.10f, h * 0.24f)
            lineTo(w * 0.40f, h * 0.24f)
            lineTo(w * 0.50f, h * 0.34f)
            lineTo(w * 0.90f, h * 0.34f)
            lineTo(w * 0.90f, h * 0.80f)
            lineTo(w * 0.10f, h * 0.80f)
            close()
        }
        drawPath(p, Color.White.copy(alpha = 0.94f))
    }
}

@Composable
private fun DrawTerminalGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val s = w * 0.11f
        val p = Path().apply {
            moveTo(w * 0.18f, h * 0.28f)
            lineTo(w * 0.44f, h * 0.50f)
            lineTo(w * 0.18f, h * 0.72f)
        }
        drawPath(p, Color.White, style = Stroke(width = s, cap = StrokeCap.Round, join = StrokeJoin.Round))
        drawLine(Color.White, Offset(w * 0.52f, h * 0.72f), Offset(w * 0.84f, h * 0.72f), s, StrokeCap.Round)
    }
}

@Composable
private fun DrawGlobeGlyph(modifier: Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val s = w * 0.09f
        drawCircle(Color.White, radius = w * 0.38f, style = Stroke(width = s))
        drawLine(Color.White, Offset(w * 0.12f, h * 0.50f), Offset(w * 0.88f, h * 0.50f), s * 0.85f)
        drawOval(Color.White, topLeft = Offset(w * 0.32f, h * 0.12f), size = Size(w * 0.36f, h * 0.76f), style = Stroke(width = s * 0.85f))
    }
}
