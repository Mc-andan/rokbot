package dev.rokbot.app.ui.pairing

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.ui.components.CircleIconButton
import dev.rokbot.app.ui.components.RokBotMascotTile
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlin.math.roundToInt

private data class FloatingMascotSpec(
    val xFrac: Float,
    val yFrac: Float,
    val sizeDp: Dp,
    val baseRotateDeg: Float,
    val driftXDp: Float,
    val driftYDp: Float,
    val swayDeg: Float,
    val durationMs: Int,
    val alpha: Float = 1f
)

private val FLOATING_MASCOT_SPECS = listOf(
    FloatingMascotSpec(xFrac = 0.39f, yFrac = 0.135f, sizeDp = 104.dp, baseRotateDeg = -3f, driftXDp = 5f, driftYDp = 7f, swayDeg = 2.2f, durationMs = 5200),
    FloatingMascotSpec(xFrac = 0.74f, yFrac = 0.235f, sizeDp = 148.dp, baseRotateDeg = 3f, driftXDp = -6f, driftYDp = 8f, swayDeg = -2.0f, durationMs = 6100),
    FloatingMascotSpec(xFrac = 0.06f, yFrac = 0.275f, sizeDp = 156.dp, baseRotateDeg = -4f, driftXDp = 7f, driftYDp = -6f, swayDeg = 1.8f, durationMs = 6600),
    FloatingMascotSpec(xFrac = -0.02f, yFrac = 0.455f, sizeDp = 92.dp, baseRotateDeg = 5f, driftXDp = 5f, driftYDp = 6f, swayDeg = -2.4f, durationMs = 4900),
    FloatingMascotSpec(xFrac = 1.00f, yFrac = 0.405f, sizeDp = 100.dp, baseRotateDeg = -5f, driftXDp = -6f, driftYDp = 5f, swayDeg = 2.1f, durationMs = 5600),
    FloatingMascotSpec(xFrac = 0.03f, yFrac = 0.645f, sizeDp = 150.dp, baseRotateDeg = -3f, driftXDp = 6f, driftYDp = -6f, swayDeg = 1.9f, durationMs = 6400),
    FloatingMascotSpec(xFrac = 0.36f, yFrac = 0.755f, sizeDp = 102.dp, baseRotateDeg = 4f, driftXDp = -5f, driftYDp = 7f, swayDeg = -2.2f, durationMs = 5400),
    FloatingMascotSpec(xFrac = 0.76f, yFrac = 0.705f, sizeDp = 160.dp, baseRotateDeg = -2f, driftXDp = -7f, driftYDp = -5f, swayDeg = 1.7f, durationMs = 6900)
)

@Composable
fun WelcomeScreen(
    isDark: Boolean,
    isChinese: Boolean,
    onGetStarted: () -> Unit,
    onToggleAppearance: () -> Unit,
    onToggleLanguage: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val reducedMotion = LocalReducedMotion.current
    val density = LocalDensity.current

    val canvasBg = if (isDark) Color(0xFF070709) else Color(0xFFFCFCFC)
    val titleColor = if (isDark) Color(0xFFF8FAFC) else Color(0xFF0F172A)
    val subtitleColor = if (isDark) Color(0xFF94A3B8) else Color(0xFF64748B)
    val footerColor = if (isDark) Color(0xFF64748B) else Color(0xFF94A3B8)
    val ctaBg = if (isDark) Color(0xFFF5F5F5) else Color(0xFF0A0A0A)
    val ctaText = if (isDark) Color(0xFF0A0A0A) else Color(0xFFFFFFFF)

    val introProgress = remember { Animatable(if (reducedMotion) 1f else 0f) }
    LaunchedEffect(reducedMotion) {
        if (reducedMotion) {
            introProgress.snapTo(1f)
        } else {
            introProgress.animateTo(
                targetValue = 1f,
                animationSpec = tween(
                    durationMillis = 460,
                    easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
                )
            )
        }
    }

    val driftTransition = rememberInfiniteTransition(label = "welcome_floating_mascots")
    val driftValues = FLOATING_MASCOT_SPECS.mapIndexed { idx, spec ->
        if (reducedMotion) {
            remember { androidx.compose.runtime.mutableFloatStateOf(0f) }
        } else {
            driftTransition.animateFloat(
                initialValue = -1f,
                targetValue = 1f,
                animationSpec = infiniteRepeatable(
                    animation = tween(
                        durationMillis = spec.durationMs,
                        easing = CubicBezierEasing(0.45f, 0.05f, 0.55f, 0.95f)
                    ),
                    repeatMode = RepeatMode.Reverse
                ),
                label = "mascot_drift_$idx"
            )
        }
    }

    val haloPulse = if (reducedMotion) {
        remember { androidx.compose.runtime.mutableFloatStateOf(1f) }
    } else {
        driftTransition.animateFloat(
            initialValue = 0.94f,
            targetValue = 1.06f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 4200, easing = CubicBezierEasing(0.45f, 0.05f, 0.55f, 0.95f)),
                repeatMode = RepeatMode.Reverse
            ),
            label = "center_halo_pulse"
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(canvasBg)
            .clipToBounds()
    ) {
        // Layer 1 (behind tiles): Subtle center breathing ambient halo without opaque dark stops so tile corners never clip
        Box(
            modifier = Modifier
                .align(Alignment.Center)
                .size(320.dp)
                .graphicsLayer {
                    scaleX = haloPulse.value
                    scaleY = haloPulse.value
                }
                .background(
                    Brush.radialGradient(
                        colors = listOf(
                            Color(0xFF38BDF8).copy(alpha = if (isDark) 0.14f else 0.10f),
                            Color(0xFF38BDF8).copy(alpha = if (isDark) 0.04f else 0.03f),
                            Color.Transparent
                        )
                    ),
                    CircleShape
                )
        )

        // Layer 2: Multi-scale drifting RokBot mascot tiles framing outer perimeter
        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
            val widthPx = with(density) { maxWidth.toPx() }
            val heightPx = with(density) { maxHeight.toPx() }

            FLOATING_MASCOT_SPECS.forEachIndexed { idx, spec ->
                val wave = driftValues[idx].value
                val tilePx = with(density) { spec.sizeDp.toPx() }
                val dxPx = with(density) { (spec.driftXDp * wave).dp.toPx() }
                val dyPx = with(density) { (spec.driftYDp * (if (idx % 2 == 0) wave else -wave)).dp.toPx() }
                val centerX = widthPx * spec.xFrac
                val centerY = heightPx * spec.yFrac

                RokBotMascotTile(
                    isDark = isDark,
                    size = spec.sizeDp,
                    modifier = Modifier
                        .offset {
                            IntOffset(
                                x = (centerX - tilePx / 2f + dxPx).roundToInt(),
                                y = (centerY - tilePx / 2f + dyPx).roundToInt()
                            )
                        }
                        .alpha(spec.alpha * (0.35f + 0.65f * introProgress.value))
                        .graphicsLayer {
                            rotationZ = spec.baseRotateDeg + spec.swayDeg * wave
                        }
                )
            }
        }

        // Layer 3: Foreground UI (top-right utility pills, dead-center editorial brand, bottom CTA + footer)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    onClick = {
                        haptics.tick()
                        onToggleLanguage()
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard.copy(alpha = 0.92f),
                    border = BorderStroke(RokBotSize.border, colors.border)
                ) {
                    Text(
                        text = if (isChinese) "中 / EN" else "EN / 中",
                        color = colors.textPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 13.dp, vertical = 8.dp)
                    )
                }
                Spacer(Modifier.width(8.dp))
                CircleIconButton(
                    icon = if (isDark) Icons.Rounded.DarkMode else Icons.Rounded.LightMode,
                    contentDescription = if (isChinese) "切换外观" else "Toggle theme",
                    onClick = {
                        haptics.tick()
                        onToggleAppearance()
                    }
                )
            }

            Spacer(Modifier.weight(1f))

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .alpha(introProgress.value)
                    .graphicsLayer {
                        translationY = (1f - introProgress.value) * 18f
                    }
                    .padding(horizontal = 12.dp)
            ) {
                Text(
                    text = "RokBot",
                    color = titleColor,
                    fontSize = 36.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-0.8).sp,
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    text = if (isChinese) {
                        "你的全天候私有 AI 团队\n真正替你把事情做完"
                    } else {
                        "Your team of always-on Bots\nthat finish the work"
                    },
                    color = subtitleColor,
                    fontSize = 16.sp,
                    lineHeight = 23.sp,
                    textAlign = TextAlign.Center
                )
            }

            Spacer(Modifier.weight(1.08f))

            Button(
                onClick = {
                    haptics.confirm()
                    onGetStarted()
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(
                    containerColor = ctaBg,
                    contentColor = ctaText
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
            ) {
                Text(
                    text = if (isChinese) "开始使用" else "Connect to Host",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(Modifier.width(8.dp))
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.ArrowForward,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
            }

            Spacer(Modifier.height(12.dp))

            Text(
                text = if (isChinese) {
                    "私有部署 · 数据与记忆完全掌握在自己手中"
                } else {
                    "Self-hosted · Your data & memory stay in your control"
                },
                color = footerColor,
                fontSize = 12.sp,
                lineHeight = 16.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(bottom = 6.dp)
            )
        }
    }
}
