package dev.rokbot.app.ui.pairing

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.ui.components.CircleIconButton
import dev.rokbot.app.ui.components.RokBotLivingLogo
import dev.rokbot.app.ui.components.RokBotLogoState
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize

private data class WelcomeHighlight(
    val icon: ImageVector,
    val titleZh: String,
    val titleEn: String,
    val descZh: String,
    val descEn: String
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

    val introProgress = remember { Animatable(if (reducedMotion) 1f else 0f) }
    LaunchedEffect(reducedMotion) {
        if (reducedMotion) {
            introProgress.snapTo(1f)
        } else {
            introProgress.animateTo(
                targetValue = 1f,
                animationSpec = tween(
                    durationMillis = 480,
                    easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
                )
            )
        }
    }

    val backdropBrush = Brush.radialGradient(
        colors = listOf(
            Color(0xFF38BDF8).copy(alpha = if (isDark) 0.16f else 0.14f),
            colors.blueAccent.copy(alpha = if (isDark) 0.08f else 0.05f),
            colors.bgPaper
        ),
        center = Offset(540f, 440f),
        radius = 960f
    )

    val highlights = remember {
        listOf(
            WelcomeHighlight(
                icon = Icons.Rounded.Shield,
                titleZh = "私有 Host 掌控",
                titleEn = "Private Host Control",
                descZh = "数据本地留存，支持 Tailcat 安全直连",
                descEn = "Self-hosted data with encrypted Tailcat direct link"
            ),
            WelcomeHighlight(
                icon = Icons.Rounded.Forum,
                titleZh = "多 Bot 实时协同",
                titleEn = "Multi-Bot Collaboration",
                descZh = "群组协作与全端会话毫秒级同步",
                descEn = "Group workflows synced seamlessly across devices"
            ),
            WelcomeHighlight(
                icon = Icons.Rounded.LaptopMac,
                titleZh = "云电脑与实时语音",
                titleEn = "Cloud Computer & Voice",
                descZh = "远程桌面接管与自然低延迟语音通话",
                descEn = "Remote desktop control and live voice calls"
            )
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.bgPaper)
            .background(backdropBrush)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Top bar: minimal brand label + Language pill + Theme toggle
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard.copy(alpha = 0.78f),
                    border = BorderStroke(RokBotSize.border, colors.borderSubtle)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(7.dp)
                                .background(Color(0xFF38BDF8), CircleShape)
                        )
                        Spacer(Modifier.width(7.dp))
                        Text(
                            text = "RokBot",
                            color = colors.textPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            letterSpacing = (-0.2).sp
                        )
                    }
                }
                Spacer(Modifier.weight(1f))
                Surface(
                    onClick = {
                        haptics.tick()
                        onToggleLanguage()
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard,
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

            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                Spacer(Modifier.height(16.dp))

                // Centerpiece Living Logo with radial ambient glow
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .alpha(introProgress.value)
                        .graphicsLayer {
                            val s = 0.92f + 0.08f * introProgress.value
                            scaleX = s
                            scaleY = s
                        }
                ) {
                    Box(
                        modifier = Modifier
                            .size(196.dp)
                            .background(
                                Brush.radialGradient(
                                    colors = listOf(
                                        Color(0xFF38BDF8).copy(alpha = if (isDark) 0.22f else 0.20f),
                                        Color.Transparent
                                    )
                                ),
                                CircleShape
                            )
                    )
                    RokBotLivingLogo(
                        state = RokBotLogoState.IDLE,
                        size = 128.dp
                    )
                }

                Spacer(Modifier.height(22.dp))

                // Editorial Headline & Subtitle
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .alpha(introProgress.value)
                        .graphicsLayer {
                            translationY = (1f - introProgress.value) * 20f
                        }
                ) {
                    Text(
                        text = if (isChinese) "欢迎使用 RokBot" else "Welcome to RokBot",
                        color = colors.textPrimary,
                        fontSize = 30.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-0.6).sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = if (isChinese) {
                            "你的私有 AI 助手团队 · 全端实时协同，数据尽在掌握"
                        } else {
                            "Your private AI team — synced across every device."
                        },
                        color = colors.textSecondary,
                        fontSize = 15.sp,
                        lineHeight = 22.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 12.dp)
                    )
                }

                Spacer(Modifier.height(28.dp))

                // 3 Minimal Architectural Feature Pills/Rows
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .alpha(introProgress.value)
                        .graphicsLayer {
                            translationY = (1f - introProgress.value) * 28f
                        },
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    highlights.forEach { item ->
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = colors.bgCard.copy(alpha = if (isDark) 0.85f else 0.92f),
                            border = BorderStroke(RokBotSize.border, colors.borderSubtle),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 15.dp, vertical = 13.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Surface(
                                    shape = CircleShape,
                                    color = Color(0xFF38BDF8).copy(alpha = if (isDark) 0.16f else 0.14f),
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = item.icon,
                                            contentDescription = null,
                                            tint = if (isDark) Color(0xFF38BDF8) else Color(0xFF0284C7),
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                                Spacer(Modifier.width(13.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = if (isChinese) item.titleZh else item.titleEn,
                                        color = colors.textPrimary,
                                        fontSize = 14.5.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        text = if (isChinese) item.descZh else item.descEn,
                                        color = colors.textSecondary,
                                        fontSize = 12.5.sp,
                                        lineHeight = 17.sp
                                    )
                                }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(20.dp))
            }

            // Bottom Full-Width Editorial Pill CTA
            Button(
                onClick = {
                    haptics.confirm()
                    onGetStarted()
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(
                    containerColor = colors.accent,
                    contentColor = colors.accentText
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
                    .padding(bottom = 2.dp)
            ) {
                Text(
                    text = if (isChinese) "开始使用" else "Get Started",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(Modifier.width(8.dp))
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.ArrowForward,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
