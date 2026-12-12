package dev.rokbot.app.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.rokbot.app.ui.theme.AvatarHelpers
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotSize
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Pure Compose Canvas renderer for RokBot's 5 animated living Bot avatar styles,
 * with Fluid Orb (`orb`) as #1 official default.
 */
@Composable
fun RokBotLivingAvatar(
    id: String,
    style: BotAvatarStyle = BotAvatarStyle.defaultStyle,
    shapeKey: String = "blob",
    baseColor: Color = AvatarHelpers.colorFor(id),
    size: Dp = RokBotSize.listAvatar,
    isActive: Boolean = false,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val reducedMotion = LocalReducedMotion.current
    val isDark = colors.isDark

    val phase = if (reducedMotion) {
        0.4f
    } else {
        val transition = rememberInfiniteTransition(label = "living_avatar_$id")
        val p by transition.animateFloat(
            initialValue = 0f,
            targetValue = (2f * PI).toFloat(),
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = if (isActive) 1800 else 3600, easing = LinearEasing),
                repeatMode = RepeatMode.Restart
            ),
            label = "t"
        )
        p
    }

    // Periodic blink near the end of each cycle
    val blink = if (reducedMotion || isActive) {
        0f
    } else {
        val norm = (phase / (2f * PI.toFloat())) % 1f
        if (norm > 0.90f && norm < 0.96f) {
            sin(((norm - 0.90f) / 0.06f) * PI.toFloat()).coerceIn(0f, 1f)
        } else 0f
    }

    val palette = remember(baseColor, isDark) { buildAvatarPalette(baseColor, isDark) }
    val normalizedShape = remember(shapeKey) { normalizeShapeKey(shapeKey) }

    Canvas(modifier = modifier.size(size)) {
        val s = this.size.minDimension
        if (s <= 0f) return@Canvas
        val t = phase.toDouble()
        when (style) {
            BotAvatarStyle.orb -> drawOrbStyle(s, normalizedShape, t, blink, isActive, palette, isDark)
            BotAvatarStyle.chassis -> drawChassisStyle(s, normalizedShape, t, blink, isActive, palette, isDark)
            BotAvatarStyle.antenna -> drawAntennaStyle(s, normalizedShape, t, blink, isActive, palette, isDark)
            BotAvatarStyle.visor -> drawVisorStyle(s, normalizedShape, t, blink, isActive, palette, isDark)
            BotAvatarStyle.pixel -> drawPixelStyle(s, normalizedShape, t, blink, isActive, palette, isDark)
        }
    }
}

@Composable
fun RokBotGroupLivingMosaic(
    memberAvatars: List<Triple<String, BotAvatarStyle, String>>,
    memberColors: List<Color>,
    size: Dp = RokBotSize.listAvatar,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val shown = memberAvatars.take(4)
    Column(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(colors.bgSurface2),
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        if (shown.size <= 2) {
            val cellSize = size * 0.43f
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically
            ) {
                shown.forEachIndexed { idx, (id, style, shape) ->
                    Box(modifier = Modifier.size(cellSize), contentAlignment = Alignment.Center) {
                        RokBotLivingAvatar(
                            id = id,
                            style = style,
                            shapeKey = shape,
                            baseColor = memberColors.getOrElse(idx) { AvatarHelpers.colorFor(id) },
                            size = cellSize
                        )
                    }
                }
            }
        } else {
            val cellSize = size * 0.40f
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically
            ) {
                shown.take(2).forEachIndexed { idx, (id, style, shape) ->
                    Box(modifier = Modifier.size(cellSize), contentAlignment = Alignment.Center) {
                        RokBotLivingAvatar(
                            id = id,
                            style = style,
                            shapeKey = shape,
                            baseColor = memberColors.getOrElse(idx) { AvatarHelpers.colorFor(id) },
                            size = cellSize
                        )
                    }
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically
            ) {
                shown.drop(2).forEachIndexed { idx, (id, style, shape) ->
                    Box(modifier = Modifier.size(cellSize), contentAlignment = Alignment.Center) {
                        RokBotLivingAvatar(
                            id = id,
                            style = style,
                            shapeKey = shape,
                            baseColor = memberColors.getOrElse(idx + 2) { AvatarHelpers.colorFor(id) },
                            size = cellSize
                        )
                    }
                }
            }
        }
    }
}

private data class AvatarShaderPalette(
    val top: Color,
    val mid: Color,
    val bot: Color,
    val accent: Color
)

private fun buildAvatarPalette(base: Color, isDark: Boolean): AvatarShaderPalette {
    val top = lerp(base, Color.White, if (isDark) 0.28f else 0.24f)
    val bot = lerp(base, Color(0xFF0A0F1C), 0.34f)
    val accent = lerp(base, Color.White, 0.56f)
    return AvatarShaderPalette(top = top, mid = base, bot = bot, accent = accent)
}

private fun normalizeShapeKey(raw: String?): String = when (raw?.trim()?.lowercase()) {
    "cloud" -> "cloud"
    "hex", "hexagon", "octagon" -> "hex"
    "heart" -> "heart"
    "star" -> "star"
    "square", "rounded" -> "square"
    else -> "blob"
}

private fun buildShapePath(shapeKey: String, sizePx: Float): Path {
    val u = sizePx / 100f
    return Path().apply {
        when (shapeKey) {
            "cloud" -> {
                // Organic multi-lobe cloud silhouette
                addOval(androidx.compose.ui.geometry.Rect(16f * u, 28f * u, 54f * u, 68f * u))
                addOval(androidx.compose.ui.geometry.Rect(30f * u, 14f * u, 70f * u, 56f * u))
                addOval(androidx.compose.ui.geometry.Rect(46f * u, 28f * u, 86f * u, 70f * u))
                addOval(androidx.compose.ui.geometry.Rect(24f * u, 44f * u, 76f * u, 86f * u))
            }
            "hex" -> {
                val cx = 50f * u
                val cy = 50f * u
                val r = 42f * u
                for (i in 0 until 6) {
                    val a = Math.toRadians((i * 60 - 90).toDouble())
                    val px = cx + (cos(a) * r).toFloat()
                    val py = cy + (sin(a) * r).toFloat()
                    if (i == 0) moveTo(px, py) else lineTo(px, py)
                }
                close()
            }
            "heart" -> {
                moveTo(50f * u, 85f * u)
                cubicTo(18f * u, 66f * u, 8f * u, 42f * u, 16f * u, 25f * u)
                cubicTo(24f * u, 12f * u, 42f * u, 14f * u, 50f * u, 28f * u)
                cubicTo(58f * u, 14f * u, 76f * u, 12f * u, 84f * u, 25f * u)
                cubicTo(92f * u, 42f * u, 82f * u, 66f * u, 50f * u, 85f * u)
                close()
            }
            "star" -> {
                val cx = 50f * u
                val cy = 50f * u
                val outer = 43f * u
                val inner = 26f * u
                for (i in 0 until 10) {
                    val a = Math.toRadians((i * 36 - 90).toDouble())
                    val r = if (i % 2 == 0) outer else inner
                    val px = cx + (cos(a) * r).toFloat()
                    val py = cy + (sin(a) * r).toFloat()
                    if (i == 0) moveTo(px, py) else lineTo(px, py)
                }
                close()
            }
            "square" -> {
                addRoundRect(
                    androidx.compose.ui.geometry.RoundRect(
                        12f * u, 12f * u, 88f * u, 88f * u,
                        24f * u, 24f * u
                    )
                )
            }
            else -> {
                // Fluid blob silhouette (drop-like organic orb)
                moveTo(52f * u, 10f * u)
                cubicTo(78f * u, 12f * u, 90f * u, 34f * u, 88f * u, 56f * u)
                cubicTo(86f * u, 79f * u, 68f * u, 90f * u, 48f * u, 89f * u)
                cubicTo(24f * u, 88f * u, 11f * u, 70f * u, 12f * u, 48f * u)
                cubicTo(13f * u, 26f * u, 28f * u, 8f * u, 52f * u, 10f * u)
                close()
            }
        }
    }
}

private fun DrawScope.drawShapeBody(path: Path, s: Float, pal: AvatarShaderPalette, isDark: Boolean) {
    val brush = Brush.verticalGradient(
        colors = listOf(pal.top, pal.mid, pal.bot),
        startY = s * 0.08f,
        endY = s * 0.92f
    )
    drawPath(path = path, brush = brush)
    clipPath(path) {
        drawPath(
            path = path,
            color = if (isDark) Color(0x38FFFFFF) else Color(0x2E0F172A),
            style = Stroke(width = s * 0.024f)
        )
    }
}

private fun DrawScope.drawTiltedEye(
    cx: Float,
    cy: Float,
    w: Float,
    h: Float,
    deg: Float,
    scaleY: Float,
    color: Color = Color.White
) {
    withTransform({
        translate(left = cx, top = cy)
        rotate(degrees = deg, pivot = Offset.Zero)
        scale(scaleX = 1f, scaleY = scaleY.coerceAtLeast(0.08f), pivot = Offset.Zero)
    }) {
        drawRoundRect(
            color = color,
            topLeft = Offset(-w / 2f, -h / 2f),
            size = Size(w, h),
            cornerRadius = CornerRadius(w / 2f, w / 2f)
        )
    }
}

private fun DrawScope.drawOrbStyle(
    s: Float,
    shapeKey: String,
    t: Double,
    blink: Float,
    isActive: Boolean,
    pal: AvatarShaderPalette,
    isDark: Boolean
) {
    val u = s / 100f
    val path = buildShapePath(shapeKey, s)
    val speed = if (isActive) 3.2 else 1.8
    val wave = if (isActive) 0.05 else 0.032
    val sx = (1.0 + wave * sin(t * speed)).toFloat()
    val sy = (1.0 + wave * cos(t * speed * 1.15)).toFloat()
    val tilt = (sin(t * speed * 0.7) * 2.0).toFloat()

    withTransform({
        rotate(degrees = tilt, pivot = Offset(s / 2f, s / 2f))
        scale(scaleX = sx, scaleY = sy, pivot = Offset(s / 2f, s / 2f))
    }) {
        // Multi-layered 3D fluid glass sphere depth (dark outer rim + luminous fluid core + specular sheen)
        val deepShell = lerp(pal.bot, Color(0xFF060B1A), 0.78f)
        val midShell = lerp(pal.mid, Color(0xFF0E234E), 0.45f)
        val fluidCore = lerp(pal.mid, Color(0xFF22D3EE), 0.58f)
        val fluidHalo = lerp(pal.top, Color(0xFF38BDF8), 0.52f)
        val driftX = (cos(t * 1.1) * 4.5f * u).toFloat()
        val driftY = (sin(t * 0.9) * 4.5f * u).toFloat()

        clipPath(path) {
            drawRect(
                brush = Brush.radialGradient(
                    0.0f to midShell,
                    0.68f to deepShell,
                    1.0f to Color(0xFF040814),
                    center = Offset(48f * u, 46f * u),
                    radius = 58f * u
                )
            )
            // Primary luminous cyan-tinted fluid core
            drawCircle(
                brush = Brush.radialGradient(
                    0.0f to fluidCore.copy(alpha = 0.92f),
                    0.46f to pal.mid.copy(alpha = 0.68f),
                    0.85f to Color.Transparent,
                    center = Offset(46f * u + driftX, 53f * u + driftY),
                    radius = 39f * u
                ),
                radius = 42f * u,
                center = Offset(46f * u + driftX, 53f * u + driftY)
            )
            // Secondary counter-drifting aurora lobe
            drawCircle(
                brush = Brush.radialGradient(
                    0.0f to fluidHalo.copy(alpha = 0.48f),
                    0.7f to Color.Transparent,
                    center = Offset(58f * u - driftX, 40f * u - driftY),
                    radius = 28f * u
                ),
                radius = 30f * u,
                center = Offset(58f * u - driftX, 40f * u - driftY)
            )
            // Top-left glass specular highlight
            drawCircle(
                brush = Brush.radialGradient(
                    0.0f to Color(0x58FFFFFF),
                    0.65f to Color.Transparent,
                    center = Offset(34f * u, 28f * u),
                    radius = 22f * u
                ),
                radius = 22f * u,
                center = Offset(34f * u, 28f * u)
            )
            // Inner orbital ring
            drawCircle(
                color = Color(0x52E0F2FE),
                radius = 32f * u,
                center = Offset(50f * u, 50f * u),
                style = Stroke(width = (1.8f * u).coerceAtLeast(1f))
            )
            // Inner glowing meniscus rim
            drawPath(
                path = path,
                brush = Brush.linearGradient(
                    colors = listOf(
                        lerp(pal.accent, Color(0xFF60A5FA), 0.5f).copy(alpha = 0.85f),
                        lerp(pal.mid, Color(0xFF1D4ED8), 0.4f).copy(alpha = 0.9f)
                    ),
                    start = Offset(10f * u, 10f * u),
                    end = Offset(90f * u, 90f * u)
                ),
                style = Stroke(width = 4.2f * u)
            )
        }

        // Crisp outer atmospheric rim highlight
        drawPath(
            path = path,
            color = lerp(pal.mid, Color(0xFF38BDF8), 0.5f).copy(alpha = if (isDark) 0.55f else 0.72f),
            style = Stroke(width = (1.6f * u).coerceAtLeast(1f))
        )

        // Subtle luminous eyes inside the fluid core
        val eyeSy = (1f - blink).coerceAtLeast(0.1f)
        val gx = if (isActive) (sin(t * 4.0) * 2.8 * u).toFloat() else 0f
        val gy = if (isActive) -2.0f * u else 0f
        drawTiltedEye(41f * u + gx, 53f * u + gy, 7.6f * u, 17.5f * u, -24f, eyeSy, Color(0xDDF0F9FF))
        drawTiltedEye(58.5f * u + gx, 49.5f * u + gy, 7.6f * u, 14.5f * u, -24f, eyeSy, Color(0xDDF0F9FF))

        // Inner glass glint dot
        drawCircle(
            color = Color(0xCCE0F2FE),
            radius = 2.8f * u,
            center = Offset(33f * u, 36.5f * u)
        )

        // Orbiting satellite sphere riding the orbital ring
        val satA = t * (if (isActive) 2.6 else 1.1) - 1.75
        val satDist = 32f * u
        val sxPos = 50f * u + (cos(satA) * satDist).toFloat()
        val syPos = 50f * u + (sin(satA) * satDist).toFloat()
        drawCircle(
            color = pal.accent.copy(alpha = 0.36f),
            radius = 7.4f * u,
            center = Offset(sxPos, syPos)
        )
        drawCircle(
            color = Color(0xFFF0F9FF),
            radius = 4.0f * u,
            center = Offset(sxPos, syPos)
        )
    }
}

private fun DrawScope.drawChassisStyle(
    s: Float,
    shapeKey: String,
    t: Double,
    blink: Float,
    isActive: Boolean,
    pal: AvatarShaderPalette,
    isDark: Boolean
) {
    val u = s / 100f
    val path = buildShapePath(shapeKey, s)
    val breath = (1.0 + sin(t * 2.6) * 0.024).toFloat()
    val bob = (if (isActive) sin(t * 3.4) * s * 0.016 else sin(t * 2.0) * s * 0.01).toFloat()
    val tilt = if (isActive) (sin(t * 2.4) * 3.2).toFloat() else 0f

    withTransform({
        translate(left = 0f, top = bob)
        rotate(degrees = tilt, pivot = Offset(s / 2f, s / 2f))
        scale(scaleX = breath, scaleY = breath, pivot = Offset(s / 2f, s / 2f))
    }) {
        drawShapeBody(path, s, pal, isDark)
        val bx = 74f * u
        val by = 22f * u
        val beaconScale = if (isActive) (0.85 + abs(sin(t * 7.0)) * 0.45).toFloat()
        else (1.0 + sin(t * 3.0) * 0.12).toFloat()
        if (isActive) {
            val halo = ((t * 1.4) % 1.0).toFloat()
            drawCircle(
                color = pal.accent.copy(alpha = ((1f - halo) * 0.65f).coerceIn(0f, 1f)),
                radius = (4.2f + halo * 7.2f) * u,
                center = Offset(bx, by),
                style = Stroke(width = 1.8f * u)
            )
        }
        drawCircle(color = pal.accent, radius = 4.2f * u * beaconScale, center = Offset(bx, by))

        val gx = if (isActive) (sin(t * 4.0) * 2.8 * u).toFloat() else 0f
        val gy = if (isActive) -2.0f * u else 0f
        val sy = (1f - blink).coerceAtLeast(0.08f)
        drawTiltedEye(40f * u + gx, 54f * u + gy, 10.2f * u, 23.5f * u, -26f, sy)
        drawTiltedEye(60f * u + gx, 49f * u + gy, 10.2f * u, 19.0f * u, -26f, sy)
    }
}

private fun DrawScope.drawAntennaStyle(
    s: Float,
    shapeKey: String,
    t: Double,
    blink: Float,
    isActive: Boolean,
    pal: AvatarShaderPalette,
    isDark: Boolean
) {
    val u = s / 100f
    val path = buildShapePath(shapeKey, s)
    val bob = (if (isActive) sin(t * 6.5) * s * 0.022 else sin(t * 2.4) * s * 0.01).toFloat()
    val sway = (sin(t * (if (isActive) 7.0 else 2.6)) * 0.14).toFloat()

    withTransform({
        translate(left = 0f, top = bob)
    }) {
        val stemPath = Path()
        for (side in intArrayOf(-1, 1)) {
            val rootX = (50f + side * 14f) * u
            val rootY = 27f * u
            val tipX = rootX + (side * 6f + sin(t * 3.0 + side).toFloat() * 2.2f + sway * 7f) * u
            val tipY = (8f + abs(sway) * 2f) * u
            stemPath.reset()
            stemPath.moveTo(rootX, rootY)
            stemPath.quadraticTo(rootX + side * 2f * u, (rootY + tipY) / 2f, tipX, tipY)
            drawPath(
                path = stemPath,
                color = pal.mid,
                style = Stroke(width = 4.0f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
            )
            if (isActive) {
                val pulse = ((t * 1.8 + (if (side > 0) 0.5 else 0.0)) % 1.0).toFloat()
                drawCircle(
                    color = pal.accent.copy(alpha = ((1f - pulse) * 0.6f).coerceIn(0f, 1f)),
                    radius = (3.8f + pulse * 6.5f) * u,
                    center = Offset(tipX, tipY),
                    style = Stroke(width = 1.8f * u)
                )
            }
            drawCircle(color = pal.accent, radius = 4.4f * u, center = Offset(tipX, tipY))
        }

        withTransform({
            scale(scaleX = 0.84f, scaleY = 0.84f, pivot = Offset(50f * u, 57f * u))
            translate(left = 0f, top = 7f * u)
        }) {
            drawShapeBody(path, s, pal, isDark)
        }

        val vw = 44f * u
        val vh = 24f * u
        val vx = 50f * u - vw / 2f
        val vy = 56f * u - vh / 2f
        drawRoundRect(
            color = Color(0xFF0F172A),
            topLeft = Offset(vx, vy),
            size = Size(vw, vh),
            cornerRadius = CornerRadius(vh * 0.45f, vh * 0.45f)
        )

        val gx = if (isActive) (sin(t * 4.5) * vw * 0.07).toFloat() else 0f
        val gy = if (isActive) -vh * 0.06f else 0f
        val eh = vh * 0.48f * (1f - blink).coerceAtLeast(0.1f)
        val ew = vw * 0.18f
        for (side in intArrayOf(-1, 1)) {
            val ex = vx + vw / 2f + side * vw * 0.21f + gx
            val ey = vy + vh / 2f + gy
            drawOval(
                color = Color.White,
                topLeft = Offset(ex - ew / 2f, ey - eh / 2f),
                size = Size(ew, eh)
            )
            if (eh > 5f * u) {
                drawCircle(
                    color = pal.accent,
                    radius = ew * 0.16f,
                    center = Offset(ex - ew * 0.12f, ey - eh * 0.16f)
                )
            }
        }
    }
}

private fun DrawScope.drawVisorStyle(
    s: Float,
    shapeKey: String,
    t: Double,
    blink: Float,
    isActive: Boolean,
    pal: AvatarShaderPalette,
    isDark: Boolean
) {
    val u = s / 100f
    val path = buildShapePath(shapeKey, s)
    val bob = (if (isActive) sin(t * 6.8) * s * 0.02 else sin(t * 2.0) * s * 0.01).toFloat()

    withTransform({
        translate(left = 0f, top = bob)
    }) {
        drawShapeBody(path, s, pal, isDark)
        val vw = 50f * u
        val vh = 22f * u
        val vx = 50f * u - vw / 2f
        val vy = 52f * u - vh / 2f
        drawRoundRect(
            color = Color(0xFF090D16),
            topLeft = Offset(vx, vy),
            size = Size(vw, vh),
            cornerRadius = CornerRadius(6.5f * u, 6.5f * u)
        )
        drawRoundRect(
            color = Color(0x2EFFFFFF),
            topLeft = Offset(vx, vy),
            size = Size(vw, vh),
            cornerRadius = CornerRadius(6.5f * u, 6.5f * u),
            style = Stroke(width = 1.6f * u)
        )

        if (isActive) {
            val pos = ((sin(t * 2.4) + 1.0) / 2.0).toFloat()
            val beamX = vx + vw * 0.18f + pos * vw * 0.64f
            val beamW = vw * 0.24f
            drawRoundRect(
                brush = Brush.horizontalGradient(
                    colors = listOf(Color.Transparent, pal.accent, Color.Transparent),
                    startX = beamX - beamW,
                    endX = beamX + beamW
                ),
                topLeft = Offset(vx + vw * 0.08f, vy + vh * 0.32f),
                size = Size(vw * 0.84f, vh * 0.36f),
                cornerRadius = CornerRadius(vh * 0.18f, vh * 0.18f)
            )
        } else {
            val h = vh * 0.46f * (1f - blink).coerceAtLeast(0.12f)
            for (side in intArrayOf(-1, 1)) {
                val cx = vx + vw / 2f + side * vw * 0.21f
                val cy = vy + vh / 2f
                drawRoundRect(
                    color = pal.accent,
                    topLeft = Offset(cx - vw * 0.07f, cy - h / 2f),
                    size = Size(vw * 0.14f, h),
                    cornerRadius = CornerRadius(2.6f * u, 2.6f * u)
                )
            }
        }
    }
}

private fun DrawScope.drawPixelStyle(
    s: Float,
    shapeKey: String,
    t: Double,
    blink: Float,
    isActive: Boolean,
    pal: AvatarShaderPalette,
    isDark: Boolean
) {
    val u = s / 100f
    val path = buildShapePath(shapeKey, s)
    val bob = if (isActive) (sin(t * 7.0) * s * 0.018).roundToInt().toFloat() else 0f

    withTransform({
        translate(left = 0f, top = bob)
    }) {
        drawShapeBody(path, s, pal, isDark)
        val cell = maxOf(2, (4.55f * u).roundToInt())
        val dot = maxOf(1, (cell * 0.72f).roundToInt())
        val inset = (2 * cell - dot) / 2
        val gw = cell * 9
        val gh = cell * 7
        val gx = (50f * u - gw / 2f).roundToInt()
        val gy = (55f * u - gh / 2f).roundToInt()
        val radius = maxOf(1f, 6f * u)

        drawRoundRect(
            color = Color(0xFF0B101B),
            topLeft = Offset(gx.toFloat(), gy.toFloat()),
            size = Size(gw.toFloat(), gh.toFloat()),
            cornerRadius = CornerRadius(radius, radius)
        )

        if (isActive) {
            val active = (floor(t * 4.0).toInt()) % 3
            for (i in 0 until 3) {
                val col = 2 + i * 2
                drawRect(
                    color = if (i == active) pal.accent else Color(0x48FFFFFF),
                    topLeft = Offset((gx + col * cell + inset).toFloat(), (gy + 3 * cell + inset).toFloat()),
                    size = Size(dot.toFloat(), dot.toFloat())
                )
            }
        } else {
            val closed = blink > 0.55f
            for (baseC in intArrayOf(2, 5)) {
                drawRect(
                    color = Color(0xFFF8FAFC),
                    topLeft = Offset((gx + baseC * cell + inset).toFloat(), (gy + 3 * cell + inset).toFloat()),
                    size = Size(dot.toFloat(), dot.toFloat())
                )
                if (!closed) {
                    drawRect(
                        color = Color(0xFFF8FAFC),
                        topLeft = Offset((gx + baseC * cell + inset).toFloat(), (gy + 2 * cell + inset).toFloat()),
                        size = Size(dot.toFloat(), dot.toFloat())
                    )
                }
            }
        }

        val barPhase = (floor(t * 3.0).toInt()) % 3
        val barW = maxOf(2, (5.6f * u).roundToInt())
        val barH = maxOf(1, (2.8f * u).roundToInt())
        val barStep = maxOf(barW + 1, (8.2f * u).roundToInt())
        val barX = (50f * u).roundToInt() - (barStep * 2 + barW) / 2
        val barY = gy - maxOf(barH + 1, (6.2f * u).roundToInt())
        for (i in 0 until 3) {
            val x = barX + i * barStep
            drawRect(
                color = if (isActive && i == barPhase) Color.White else pal.accent,
                topLeft = Offset(x.toFloat(), barY.toFloat()),
                size = Size(barW.toFloat(), barH.toFloat())
            )
        }
    }
}
