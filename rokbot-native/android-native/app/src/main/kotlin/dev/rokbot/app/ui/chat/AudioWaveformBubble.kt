package dev.rokbot.app.ui.chat

import android.net.Uri
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.dampedColorSpring
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs

private val BASE_WAVEFORM_PATTERN = floatArrayOf(
    0.32f, 0.56f, 0.44f, 0.85f, 0.62f, 0.48f, 0.94f, 0.72f, 0.51f, 0.36f, 0.78f, 0.92f,
    0.64f, 0.42f, 0.86f, 0.68f, 0.52f, 0.88f, 0.70f, 0.45f, 0.61f, 0.47f, 0.74f, 0.38f,
    0.58f, 0.82f, 0.49f, 0.67f, 0.90f, 0.54f, 0.41f, 0.76f, 0.63f, 0.46f, 0.71f, 0.35f
)

private fun buildWaveformBars(seedSource: String, count: Int = 36): List<Float> {
    val seed = seedSource.hashCode()
    return List(count) { idx ->
        val base = BASE_WAVEFORM_PATTERN[idx % BASE_WAVEFORM_PATTERN.size]
        val jitter = ((abs(seed xor (idx * 2654435761L.toInt())) % 25) - 12) / 100f
        (base + jitter).coerceIn(0.18f, 1.0f)
    }
}

/**
 * Scrubbable multi-bar Canvas audio waveform bubble with played fill, `1×/1.5×/2×` speed pill,
 * duration readout, and Media3 ExoPlayer playback.
 */
@Composable
fun AudioWaveformBubble(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val botTint = LocalBotTint.current
    val haptics = rememberRokBotHaptics()
    val scope = rememberCoroutineScope()

    val accentColor = if (botTint.enabled) botTint.strong else colors.blueAccent
    val onAccentColor = if (botTint.enabled) botTint.onSolid else Color.White
    val waveformBars = remember(ref.resolvedPath, ref.resolvedName) {
        buildWaveformBars(ref.resolvedPath ?: ref.resolvedName)
    }

    var streamSpec by remember(ref.resolvedPath) { mutableStateOf<Pair<Uri, Map<String, String>>?>(null) }
    var loading by remember(ref.resolvedPath) { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(false) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var speed by remember { mutableFloatStateOf(1f) }
    var playerInstance by remember { mutableStateOf<ExoPlayer?>(null) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubFraction by remember { mutableFloatStateOf(0f) }

    DisposableEffect(streamSpec) {
        val spec = streamSpec
        if (spec == null) {
            onDispose {}
        } else {
            val player = createStreamingExoPlayer(context, spec.first, spec.second).apply {
                setPlaybackSpeed(speed)
                playWhenReady = true
            }
            val listener = object : Player.Listener {
                override fun onIsPlayingChanged(playing: Boolean) {
                    isPlaying = playing
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (playbackState == Player.STATE_ENDED) {
                        isPlaying = false
                        player.seekTo(0)
                        player.pause()
                        positionMs = 0L
                    }
                    if (player.duration > 0) durationMs = player.duration
                }
            }
            player.addListener(listener)
            playerInstance = player
            onDispose {
                player.removeListener(listener)
                player.release()
                playerInstance = null
            }
        }
    }

    LaunchedEffect(playerInstance, isPlaying) {
        val player = playerInstance ?: return@LaunchedEffect
        while (true) {
            if (player.duration > 0) durationMs = player.duration
            if (!isScrubbing) {
                positionMs = player.currentPosition.coerceAtLeast(0L)
            }
            if (!isPlaying) break
            delay(80L)
        }
    }

    val playbackProgress = if (durationMs > 0L) {
        (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f)
    } else 0f
    val displayProgress = if (isScrubbing) scrubFraction else playbackProgress
    val displayPosMs = if (isScrubbing && durationMs > 0L) (scrubFraction * durationMs).toLong() else positionMs

    Surface(
        shape = RoundedCornerShape(24.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = if (colors.isDark) 0.dp else 1.5.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                onClick = {
                    haptics.tick()
                    val p = playerInstance
                    if (p != null) {
                        if (p.isPlaying) p.pause() else p.play()
                    } else if (!loading) {
                        loading = true
                        scope.launch {
                            streamSpec = resolvePlaybackSpec(context, ref, agentId, repository)
                            loading = false
                        }
                    }
                },
                shape = CircleShape,
                color = accentColor,
                modifier = Modifier.size(38.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    when {
                        loading -> CircularProgressIndicator(
                            color = onAccentColor,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(16.dp)
                        )
                        isPlaying -> Icon(
                            Icons.Rounded.Pause,
                            contentDescription = "Pause",
                            tint = onAccentColor,
                            modifier = Modifier.size(19.dp)
                        )
                        else -> Icon(
                            Icons.Rounded.PlayArrow,
                            contentDescription = "Play",
                            tint = onAccentColor,
                            modifier = Modifier.size(21.dp)
                        )
                    }
                }
            }

            Column(modifier = Modifier.weight(1f)) {
                val activeBarColor = accentColor
                val inactiveBarColor = colors.textMuted.copy(alpha = 0.30f)

                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(26.dp)
                        .pointerInput(playerInstance, durationMs) {
                            detectTapGestures { offset ->
                                val player = playerInstance
                                if (player != null && durationMs > 0L) {
                                    val frac = (offset.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    val target = (frac * durationMs).toLong()
                                    player.seekTo(target)
                                    positionMs = target
                                }
                            }
                        }
                        .pointerInput(playerInstance, durationMs) {
                            detectHorizontalDragGestures(
                                onDragStart = { offset ->
                                    if (playerInstance != null && durationMs > 0L) {
                                        isScrubbing = true
                                        scrubFraction = (offset.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    }
                                },
                                onDragEnd = {
                                    val player = playerInstance
                                    if (isScrubbing && player != null && durationMs > 0L) {
                                        val target = (scrubFraction * durationMs).toLong()
                                        player.seekTo(target)
                                        positionMs = target
                                    }
                                    isScrubbing = false
                                },
                                onDragCancel = {
                                    isScrubbing = false
                                },
                                onHorizontalDrag = { change, _ ->
                                    if (isScrubbing) {
                                        change.consume()
                                        scrubFraction = (change.position.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    }
                                }
                            )
                        }
                ) {
                    val count = waveformBars.size
                    val totalW = size.width
                    val totalH = size.height
                    val step = totalW / count.toFloat()
                    val barW = (step * 0.56f).coerceIn(2.dp.toPx(), 4.dp.toPx())
                    val corner = CornerRadius(barW / 2f, barW / 2f)

                    for (i in 0 until count) {
                        val amp = waveformBars[i]
                        val barH = (totalH * amp).coerceAtLeast(3.dp.toPx())
                        val x = i * step + (step - barW) * 0.5f
                        val y = (totalH - barH) * 0.5f
                        val barFrac = (i + 0.5f) / count.toFloat()
                        val color = if (barFrac <= displayProgress) activeBarColor else inactiveBarColor
                        drawRoundRect(
                            color = color,
                            topLeft = Offset(x, y),
                            size = Size(barW, barH),
                            cornerRadius = corner
                        )
                    }

                    if (isScrubbing || displayProgress > 0f) {
                        val headX = (displayProgress * totalW).coerceIn(2.dp.toPx(), totalW - 2.dp.toPx())
                        drawCircle(
                            color = activeBarColor,
                            radius = if (isScrubbing) 4.5.dp.toPx() else 3.dp.toPx(),
                            center = Offset(headX, totalH * 0.5f)
                        )
                    }
                }

                Spacer(Modifier.height(3.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val timeLabel = if (durationMs > 0L) {
                        "${formatDurationSeconds(displayPosMs)} / ${formatDurationSeconds(durationMs)}"
                    } else {
                        ref.resolvedName
                    }
                    Text(
                        text = timeLabel,
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            val speedHighlighted = speed > 1f
            val speedBg by animateColorAsState(
                targetValue = if (speedHighlighted) accentColor.copy(alpha = 0.14f) else colors.bgSurface2,
                animationSpec = RokBotMotion.dampedColorSpring,
                label = "speed_pill_bg"
            )
            Surface(
                onClick = {
                    haptics.tick()
                    val next = when (speed) {
                        1f -> 1.5f
                        1.5f -> 2f
                        else -> 1f
                    }
                    speed = next
                    playerInstance?.setPlaybackSpeed(next)
                },
                shape = CircleShape,
                color = speedBg,
                border = BorderStroke(
                    RokBotSize.border,
                    if (speedHighlighted) accentColor.copy(alpha = 0.45f) else colors.border
                )
            ) {
                Text(
                    text = if (speed == 1.5f) "1.5×" else "${speed.toInt()}×",
                    color = if (speedHighlighted) accentColor else colors.textPrimary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                )
            }
        }
    }
}
