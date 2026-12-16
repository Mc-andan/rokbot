package dev.rokbot.app.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.design.tokens.RokBotLogoAnimation
import kotlin.math.PI
import kotlin.math.sin

enum class RokBotLogoState {
    IDLE,
    CONNECTING,
    THINKING,
    SUCCESS,
    ERROR
}

private fun buildRokBotChassisPath(scale: Float, offsetX: Float, offsetY: Float): Path {
    fun x(v: Float) = offsetX + v * scale
    fun y(v: Float) = offsetY + v * scale
    return Path().apply {
        moveTo(x(512f), y(172f))
        cubicTo(x(740f), y(172f), x(862f), y(294f), x(862f), y(522f))
        cubicTo(x(862f), y(750f), x(740f), y(872f), x(512f), y(872f))
        cubicTo(x(284f), y(872f), x(162f), y(750f), x(162f), y(522f))
        cubicTo(x(162f), y(294f), x(284f), y(172f), x(512f), y(172f))
        close()
    }
}

@Composable
fun RokBotLivingLogo(
    state: RokBotLogoState = RokBotLogoState.IDLE,
    size: Dp = 56.dp,
    accentColor: Color? = null,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val reducedMotion = LocalReducedMotion.current
    val cycleMs = when (state) {
        RokBotLogoState.IDLE -> RokBotLogoAnimation.idle.cycleMs
        RokBotLogoState.CONNECTING -> RokBotLogoAnimation.connecting.cycleMs
        RokBotLogoState.THINKING -> RokBotLogoAnimation.thinking.cycleMs
        RokBotLogoState.SUCCESS -> RokBotLogoAnimation.success.cycleMs
        RokBotLogoState.ERROR -> RokBotLogoAnimation.error.cycleMs
    }

    val phase = if (reducedMotion) {
        0f
    } else {
        val transition = rememberInfiniteTransition(label = "rokbot_logo_phase")
        val p by transition.animateFloat(
            initialValue = 0f,
            targetValue = (2f * PI).toFloat(),
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = cycleMs.coerceAtLeast(350), easing = LinearEasing),
                repeatMode = RepeatMode.Restart
            ),
            label = "phase"
        )
        p
    }

    val impulse = remember { Animatable(0f) }
    LaunchedEffect(state, reducedMotion) {
        if (reducedMotion) {
            impulse.snapTo(1f)
            return@LaunchedEffect
        }
        impulse.snapTo(0f)
        if (state == RokBotLogoState.SUCCESS || state == RokBotLogoState.ERROR) {
            impulse.animateTo(
                targetValue = 1f,
                animationSpec = tween(durationMillis = cycleMs, easing = FastOutSlowInEasing)
            )
        }
    }

    val beaconAccent = accentColor ?: when (state) {
        RokBotLogoState.ERROR -> colors.danger
        RokBotLogoState.SUCCESS -> colors.success
        RokBotLogoState.THINKING -> Color(0xFF22D3EE)
        RokBotLogoState.CONNECTING, RokBotLogoState.IDLE -> Color(0xFF0A84FF)
    }

    val haloAccent = accentColor ?: when (state) {
        RokBotLogoState.ERROR -> colors.danger
        RokBotLogoState.SUCCESS -> colors.success
        RokBotLogoState.THINKING -> Color(0xFF06B6D4)
        RokBotLogoState.CONNECTING -> Color(0xFF2563EB)
        RokBotLogoState.IDLE -> Color(0xFF0A84FF)
    }

    Canvas(modifier = modifier.size(size)) {
        val s = this.size.minDimension
        val cx = this.size.width / 2f
        val cy = this.size.height / 2f

        val shakeX = if (state == RokBotLogoState.ERROR && !reducedMotion) {
            val env = (1f - impulse.value).coerceIn(0f, 1f)
            sin(impulse.value * PI.toFloat() * 6f) * s * 0.055f * env
        } else 0f

        val breath = when (state) {
            RokBotLogoState.IDLE -> 1f + sin(phase) * 0.022f
            RokBotLogoState.CONNECTING -> 1f + sin(phase) * 0.036f
            RokBotLogoState.THINKING -> 1f + sin(phase) * 0.045f
            RokBotLogoState.SUCCESS -> 1f + sin(impulse.value * PI.toFloat()) * 0.08f
            RokBotLogoState.ERROR -> 1f
        }

        // Soft breathing aurora glow behind badge
        val auraRadius = s * 0.50f * breath
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(
                    haloAccent.copy(alpha = if (colors.isDark) 0.34f else 0.24f),
                    haloAccent.copy(alpha = 0f)
                ),
                center = Offset(cx + shakeX, cy),
                radius = auraRadius
            ),
            radius = auraRadius,
            center = Offset(cx + shakeX, cy)
        )

        // Orbital progress ring for CONNECTING / THINKING / SUCCESS
        if (state == RokBotLogoState.CONNECTING || state == RokBotLogoState.THINKING) {
            val ringRadius = s * 0.465f
            drawCircle(
                color = haloAccent.copy(alpha = 0.20f),
                radius = ringRadius,
                center = Offset(cx, cy),
                style = Stroke(width = s * 0.032f)
            )
            val sweepStart = (phase * 180f / PI.toFloat())
            drawArc(
                color = beaconAccent,
                startAngle = sweepStart,
                sweepAngle = 105f,
                useCenter = false,
                topLeft = Offset(cx - ringRadius, cy - ringRadius),
                size = Size(ringRadius * 2f, ringRadius * 2f),
                style = Stroke(width = s * 0.042f, cap = StrokeCap.Round)
            )
        } else if (state == RokBotLogoState.SUCCESS) {
            val ringR = s * (0.41f + impulse.value * 0.08f)
            drawCircle(
                color = beaconAccent.copy(alpha = (1f - impulse.value * 0.72f).coerceIn(0.12f, 0.72f)),
                radius = ringR,
                center = Offset(cx, cy),
                style = Stroke(width = s * 0.034f)
            )
        }

        withTransform({
            translate(left = shakeX, top = 0f)
            scale(scaleX = breath, scaleY = breath, pivot = Offset(cx, cy))
        }) {
            val tileSize = s * 0.80f
            val tileLeft = cx - tileSize / 2f
            val tileTop = cy - tileSize / 2f
            val tileRadius = tileSize * 0.29f

            // Warm-porcelain ceramic squircle badge (Option C "Pebble Spark")
            val tileBrush = Brush.linearGradient(
                colors = if (colors.isDark) {
                    listOf(Color(0xFFF6F2E8), Color(0xFFE6DFD0))
                } else {
                    listOf(Color(0xFFFDFBF6), Color(0xFFF1ECE1))
                },
                start = Offset(tileLeft + tileSize * 0.28f, tileTop - tileSize * 0.10f),
                end = Offset(tileLeft + tileSize * 0.72f, tileTop + tileSize * 1.10f)
            )
            drawRoundRect(
                brush = tileBrush,
                topLeft = Offset(tileLeft, tileTop),
                size = Size(tileSize, tileSize),
                cornerRadius = CornerRadius(tileRadius, tileRadius)
            )
            drawRoundRect(
                color = if (colors.isDark) {
                    Color(0xFF0A84FF).copy(alpha = 0.22f)
                } else {
                    Color(0xFF1F1E1B).copy(alpha = 0.10f)
                },
                topLeft = Offset(tileLeft, tileTop),
                size = Size(tileSize, tileSize),
                cornerRadius = CornerRadius(tileRadius, tileRadius),
                style = Stroke(width = (tileSize * 0.010f).coerceAtLeast(1f))
            )

            // Smooth tactile obsidian pebble chassis + right-leaning eyes + cobalt shoulder spark
            val chassisScale = (tileSize / 1024f) * 0.80f
            val chassisOffX = cx - 512f * chassisScale
            val chassisOffY = cy - 512f * chassisScale
            val chassisPath = buildRokBotChassisPath(chassisScale, chassisOffX, chassisOffY)

            val chassisBrush = Brush.verticalGradient(
                colors = listOf(Color(0xFF34363C), Color(0xFF151619)),
                startY = chassisOffY + 172f * chassisScale,
                endY = chassisOffY + 872f * chassisScale
            )
            drawPath(path = chassisPath, brush = chassisBrush)
            drawPath(
                path = chassisPath,
                color = Color(0xFF3D4047),
                style = Stroke(
                    width = (18f * chassisScale).coerceAtLeast(1.2f),
                    join = StrokeJoin.Round
                )
            )

            // Natural blink & gaze animation
            val blinkScaleY = if (!reducedMotion && state == RokBotLogoState.IDLE) {
                val norm = (phase / (2f * PI.toFloat())) % 1f
                if (norm > 0.90f && norm < 0.96f) {
                    (1f - sin(((norm - 0.90f) / 0.06f) * PI.toFloat())).coerceIn(0.14f, 1f)
                } else 1f
            } else if (state == RokBotLogoState.ERROR) {
                0.54f
            } else {
                1f
            }

            val gazeX = if (!reducedMotion && (state == RokBotLogoState.CONNECTING || state == RokBotLogoState.THINKING)) {
                sin(phase) * 24f * chassisScale
            } else 0f
            val gazeY = if (!reducedMotion && state == RokBotLogoState.THINKING) {
                -18f * chassisScale
            } else 0f

            val eyeColor = if (state == RokBotLogoState.ERROR) Color(0xFFFEE2E2) else Color(0xFFFFFAF0)
            val eyeW = 120f * chassisScale
            val eyeH = 264f * chassisScale * blinkScaleY

            val leftPivot = Offset(chassisOffX + 392f * chassisScale + gazeX, chassisOffY + 522f * chassisScale + gazeY)
            rotate(degrees = 18f, pivot = leftPivot) {
                drawRoundRect(
                    color = eyeColor,
                    topLeft = Offset(leftPivot.x - eyeW / 2f, leftPivot.y - eyeH / 2f),
                    size = Size(eyeW, eyeH),
                    cornerRadius = CornerRadius(eyeW / 2f, eyeW / 2f)
                )
            }

            val rightPivot = Offset(chassisOffX + 632f * chassisScale + gazeX, chassisOffY + 522f * chassisScale + gazeY)
            rotate(degrees = 18f, pivot = rightPivot) {
                drawRoundRect(
                    color = eyeColor,
                    topLeft = Offset(rightPivot.x - eyeW / 2f, rightPivot.y - eyeH / 2f),
                    size = Size(eyeW, eyeH),
                    cornerRadius = CornerRadius(eyeW / 2f, eyeW / 2f)
                )
            }

            // Cobalt-blue status spark at upper-right shoulder (852, 182) with subtle pulse
            val beaconCenter = Offset(chassisOffX + 852f * chassisScale, chassisOffY + 182f * chassisScale)
            val beaconPulse = if (reducedMotion) 1f else 1f + sin(phase * 1.5f) * 0.14f
            val beaconRadius = 46f * chassisScale * beaconPulse
            drawCircle(
                color = beaconAccent.copy(alpha = 0.28f),
                radius = beaconRadius * 1.50f,
                center = beaconCenter
            )
            drawCircle(
                color = beaconAccent,
                radius = beaconRadius,
                center = beaconCenter
            )
        }
    }
}

/**
 * Lightweight static RokBot app-icon tile used by the floating-mascots Welcome backdrop.
 */
@Composable
fun RokBotMascotTile(
    isDark: Boolean,
    size: Dp,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier.size(size)) {
        val tileSize = this.size.minDimension
        val cx = this.size.width / 2f
        val cy = this.size.height / 2f
        val tileLeft = cx - tileSize / 2f
        val tileTop = cy - tileSize / 2f
        val tileRadius = tileSize * 0.29f

        val tileBrush = Brush.linearGradient(
            colors = if (isDark) {
                listOf(Color(0xFFF6F2E8), Color(0xFFE6DFD0))
            } else {
                listOf(Color(0xFFFDFBF6), Color(0xFFF1ECE1))
            },
            start = Offset(tileLeft + tileSize * 0.28f, tileTop - tileSize * 0.10f),
            end = Offset(tileLeft + tileSize * 0.72f, tileTop + tileSize * 1.10f)
        )
        drawRoundRect(
            brush = tileBrush,
            topLeft = Offset(tileLeft, tileTop),
            size = Size(tileSize, tileSize),
            cornerRadius = CornerRadius(tileRadius, tileRadius)
        )
        drawRoundRect(
            color = if (isDark) Color(0xFF0A84FF).copy(alpha = 0.22f) else Color(0xFF1F1E1B).copy(alpha = 0.10f),
            topLeft = Offset(tileLeft, tileTop),
            size = Size(tileSize, tileSize),
            cornerRadius = CornerRadius(tileRadius, tileRadius),
            style = Stroke(width = (tileSize * 0.012f).coerceAtLeast(1f))
        )

        val chassisScale = (tileSize / 1024f) * 0.78f
        val chassisOffX = cx - 512f * chassisScale
        val chassisOffY = cy - 512f * chassisScale
        val chassisPath = buildRokBotChassisPath(chassisScale, chassisOffX, chassisOffY)
        val chassisBrush = Brush.verticalGradient(
            colors = listOf(Color(0xFF34363C), Color(0xFF151619)),
            startY = chassisOffY + 172f * chassisScale,
            endY = chassisOffY + 872f * chassisScale
        )
        drawPath(path = chassisPath, brush = chassisBrush)
        drawPath(
            path = chassisPath,
            color = Color(0xFF3D4047),
            style = Stroke(width = (18f * chassisScale).coerceAtLeast(1f), join = StrokeJoin.Round)
        )

        val eyeW = 120f * chassisScale
        val eyeH = 264f * chassisScale
        val eyeColor = Color(0xFFFFFAF0)

        val leftPivot = Offset(chassisOffX + 392f * chassisScale, chassisOffY + 522f * chassisScale)
        rotate(degrees = 18f, pivot = leftPivot) {
            drawRoundRect(
                color = eyeColor,
                topLeft = Offset(leftPivot.x - eyeW / 2f, leftPivot.y - eyeH / 2f),
                size = Size(eyeW, eyeH),
                cornerRadius = CornerRadius(eyeW / 2f, eyeW / 2f)
            )
        }

        val rightPivot = Offset(chassisOffX + 632f * chassisScale, chassisOffY + 522f * chassisScale)
        rotate(degrees = 18f, pivot = rightPivot) {
            drawRoundRect(
                color = eyeColor,
                topLeft = Offset(rightPivot.x - eyeW / 2f, rightPivot.y - eyeH / 2f),
                size = Size(eyeW, eyeH),
                cornerRadius = CornerRadius(eyeW / 2f, eyeW / 2f)
            )
        }

        val beaconCenter = Offset(chassisOffX + 852f * chassisScale, chassisOffY + 182f * chassisScale)
        drawCircle(
            color = Color(0xFF0A84FF),
            radius = 46f * chassisScale,
            center = beaconCenter
        )
    }
}
