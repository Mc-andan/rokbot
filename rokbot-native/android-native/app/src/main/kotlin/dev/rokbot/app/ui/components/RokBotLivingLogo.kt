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
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.design.tokens.RokBotLogoAnimation
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

enum class RokBotLogoState {
    IDLE,
    CONNECTING,
    THINKING,
    SUCCESS,
    ERROR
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

    val coreAccent = accentColor ?: when (state) {
        RokBotLogoState.ERROR -> colors.danger
        RokBotLogoState.SUCCESS -> colors.success
        RokBotLogoState.CONNECTING, RokBotLogoState.THINKING -> colors.blueAccent
        RokBotLogoState.IDLE -> Color(0xFF06B6D4)
    }

    Canvas(modifier = modifier.size(size)) {
        val s = this.size.minDimension
        val cx = this.size.width / 2f
        val cy = this.size.height / 2f

        val shakeX = if (state == RokBotLogoState.ERROR && !reducedMotion) {
            val env = (1f - impulse.value).coerceIn(0f, 1f)
            sin(impulse.value * PI.toFloat() * 6f) * s * 0.06f * env
        } else 0f

        val breath = when (state) {
            RokBotLogoState.IDLE -> 1f + sin(phase) * 0.025f
            RokBotLogoState.CONNECTING -> 1f + sin(phase) * 0.04f
            RokBotLogoState.THINKING -> 1f + sin(phase) * 0.055f
            RokBotLogoState.SUCCESS -> 1f + sin(impulse.value * PI.toFloat()) * 0.09f
            RokBotLogoState.ERROR -> 1f
        }

        // Outer halo / progress ring
        if (state == RokBotLogoState.CONNECTING || state == RokBotLogoState.THINKING) {
            val ringRadius = s * 0.46f
            drawCircle(
                color = coreAccent.copy(alpha = 0.22f),
                radius = ringRadius,
                center = Offset(cx, cy),
                style = Stroke(width = s * 0.045f)
            )
            val sweepStart = (phase * 180f / PI.toFloat())
            drawArc(
                color = coreAccent,
                startAngle = sweepStart,
                sweepAngle = 110f,
                useCenter = false,
                topLeft = Offset(cx - ringRadius, cy - ringRadius),
                size = Size(ringRadius * 2f, ringRadius * 2f),
                style = Stroke(width = s * 0.055f, cap = StrokeCap.Round)
            )
        } else if (state == RokBotLogoState.SUCCESS) {
            val ringR = s * (0.38f + impulse.value * 0.10f)
            drawCircle(
                color = coreAccent.copy(alpha = (1f - impulse.value * 0.65f).coerceIn(0.15f, 0.7f)),
                radius = ringR,
                center = Offset(cx, cy),
                style = Stroke(width = s * 0.04f)
            )
        }

        withTransform({
            translate(left = shakeX, top = 0f)
            scale(scaleX = breath, scaleY = breath, pivot = Offset(cx, cy))
        }) {
            val tileSize = s * 0.72f
            val left = cx - tileSize / 2f
            val top = cy - tileSize / 2f
            val corner = tileSize * 0.30f

            // Ambient gradient body
            val bodyBrush = Brush.linearGradient(
                colors = listOf(
                    coreAccent.copy(alpha = 0.95f),
                    if (colors.isDark) Color(0xFF1D4ED8) else Color(0xFF0284C7),
                    Color(0xFF0F172A)
                ),
                start = Offset(left, top),
                end = Offset(left + tileSize, top + tileSize)
            )

            drawRoundRect(
                brush = bodyBrush,
                topLeft = Offset(left, top),
                size = Size(tileSize, tileSize),
                cornerRadius = CornerRadius(corner, corner)
            )

            // Crisp specular rim
            drawRoundRect(
                color = Color.White.copy(alpha = if (colors.isDark) 0.24f else 0.35f),
                topLeft = Offset(left + s * 0.015f, top + s * 0.015f),
                size = Size(tileSize - s * 0.03f, tileSize - s * 0.03f),
                cornerRadius = CornerRadius(corner * 0.94f, corner * 0.94f),
                style = Stroke(width = s * 0.02f)
            )

            // Twin tilted capsule eyes
            val gazeX = if (state == RokBotLogoState.CONNECTING || state == RokBotLogoState.THINKING) {
                sin(phase) * s * 0.028f
            } else 0f
            val gazeY = if (state == RokBotLogoState.THINKING) -s * 0.015f else 0f
            val eyeW = tileSize * 0.13f
            val leftEyeH = if (state == RokBotLogoState.ERROR) tileSize * 0.14f else tileSize * 0.31f
            val rightEyeH = if (state == RokBotLogoState.ERROR) tileSize * 0.14f else tileSize * 0.25f

            rotate(degrees = -22f, pivot = Offset(cx - tileSize * 0.12f + gazeX, cy + gazeY)) {
                drawRoundRect(
                    color = Color.White,
                    topLeft = Offset(cx - tileSize * 0.12f + gazeX - eyeW / 2f, cy + gazeY - leftEyeH / 2f),
                    size = Size(eyeW, leftEyeH),
                    cornerRadius = CornerRadius(eyeW / 2f, eyeW / 2f)
                )
            }
            rotate(degrees = -22f, pivot = Offset(cx + tileSize * 0.13f + gazeX, cy - tileSize * 0.03f + gazeY)) {
                drawRoundRect(
                    color = Color.White,
                    topLeft = Offset(cx + tileSize * 0.13f + gazeX - eyeW / 2f, cy - tileSize * 0.03f + gazeY - rightEyeH / 2f),
                    size = Size(eyeW, rightEyeH),
                    cornerRadius = CornerRadius(eyeW / 2f, eyeW / 2f)
                )
            }

            // Orbiting satellite particle for Fluid Orb signature
            val orbitA = phase - 0.8f
            val orbitR = s * 0.41f
            val satX = cx + cos(orbitA) * orbitR
            val satY = cy + sin(orbitA) * orbitR * 0.86f
            drawCircle(
                color = Color.White.copy(alpha = 0.88f),
                radius = s * 0.048f,
                center = Offset(satX, satY)
            )
            drawCircle(
                color = coreAccent,
                radius = s * 0.032f,
                center = Offset(satX, satY)
            )
        }
    }
}
