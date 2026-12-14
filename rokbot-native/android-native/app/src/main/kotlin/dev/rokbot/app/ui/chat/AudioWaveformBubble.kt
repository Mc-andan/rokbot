package dev.rokbot.app.ui.chat

import android.net.Uri
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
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
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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

private fun resamplePeaks(source: List<Float>, targetCount: Int): List<Float> {
    if (source.isEmpty() || targetCount <= 0) return emptyList()
    if (source.size == targetCount) return source.map { it.coerceIn(0.18f, 1.0f) }
    return List(targetCount) { idx ->
        val srcIdx = ((idx.toFloat() / targetCount.toFloat()) * source.size).toInt().coerceIn(0, source.lastIndex)
        source[srcIdx].coerceIn(0.18f, 1.0f)
    }
}

/**
 * VoiceMemoPellet / scrubbable multi-bar Canvas audio waveform bubble (`26.dp` capsule radius,
 * `9.dp` padding, `8.dp` gap, `2.dp` bars / `2.dp` gaps / `20.dp` visual / `44.dp` touch height,
 * `1×/1.5×/2×` fixed-width speed chip + `tabular-nums` remaining duration, and tap-to-transcript).
 */
@Composable
fun VoiceMemoPellet(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    modifier: Modifier = Modifier,
    transcript: String? = ref.transcript,
    initialDurationMs: Long? = ref.resolvedDurationMs,
    peaks: List<Float>? = ref.peaks,
    onOpenTranscript: (() -> Unit)? = null
) {
    AudioWaveformBubble(
        ref = ref,
        agentId = agentId,
        repository = repository,
        modifier = modifier,
        transcript = transcript,
        initialDurationMs = initialDurationMs,
        peaks = peaks,
        onOpenTranscript = onOpenTranscript
    )
}

@Composable
fun AudioWaveformBubble(
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository,
    modifier: Modifier = Modifier,
    transcript: String? = ref.transcript,
    initialDurationMs: Long? = ref.resolvedDurationMs,
    peaks: List<Float>? = ref.peaks,
    onOpenTranscript: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val colors = RokBotPalette
    val botTint = LocalBotTint.current
    val haptics = rememberRokBotHaptics()
    val scope = rememberCoroutineScope()

    val accentColor = if (botTint.enabled) botTint.strong else colors.blueAccent
    val onAccentColor = if (botTint.enabled) botTint.onSolid else Color.White
    val waveformBars = remember(ref.resolvedPath, ref.resolvedName, peaks) {
        val provided = peaks?.takeIf { it.isNotEmpty() }?.map { it.coerceIn(0.18f, 1.0f) }
        provided ?: buildWaveformBars(ref.resolvedPath ?: ref.resolvedName)
    }

    var streamSpec by remember(ref.resolvedPath) { mutableStateOf<Pair<Uri, Map<String, String>>?>(null) }
    var loading by remember(ref.resolvedPath) { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(false) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember(ref.resolvedPath, initialDurationMs) {
        mutableLongStateOf((initialDurationMs ?: ref.resolvedDurationMs ?: 0L).coerceAtLeast(0L))
    }
    var speed by remember { mutableFloatStateOf(1f) }
    var playerInstance by remember { mutableStateOf<ExoPlayer?>(null) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubFraction by remember { mutableFloatStateOf(0f) }
    val latestOnOpenTranscript by rememberUpdatedState(onOpenTranscript)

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
    val isPaused = playerInstance != null && !isPlaying
    val isActivePlayback = isPlaying || isPaused

    Surface(
        shape = RoundedCornerShape(26.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = 0.dp,
        tonalElevation = 0.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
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
                modifier = Modifier.size(36.dp)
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
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }

            // Center waveform (`2.dp` bar / `2.dp` gap / `20.dp` visual / `44.dp` touch height)
            // Arbitration Race(scrubPan, tap): never consumes DOWN so parent 320ms long-press works.
            val scrubActivatePx = with(density) { 6.dp.toPx() }
            val verticalFailPx = with(density) { 10.dp.toPx() }
            val tapTravelPx = with(density) { 10.dp.toPx() }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(44.dp)
                    .pointerInput(playerInstance, durationMs, isActivePlayback) {
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Main)
                            val downPos = down.position
                            val downTime = down.uptimeMillis
                            var scrubbingHere = false
                            var failedVertical = false
                            var exceededTap = false

                            while (true) {
                                val event = awaitPointerEvent(PointerEventPass.Main)
                                val ch = event.changes.firstOrNull { it.id == down.id }
                                if (ch == null || !ch.pressed) {
                                    if (scrubbingHere) {
                                        val player = playerInstance
                                        if (player != null && durationMs > 0L) {
                                            val target = (scrubFraction * durationMs).toLong()
                                            player.seekTo(target)
                                            positionMs = target
                                        }
                                        isScrubbing = false
                                    } else if (ch != null && !failedVertical && !exceededTap) {
                                        val elapsed = ch.uptimeMillis - downTime
                                        val dist = (ch.position - downPos).getDistance()
                                        if (elapsed < 320L && dist <= tapTravelPx) {
                                            latestOnOpenTranscript?.invoke()
                                        }
                                    }
                                    break
                                }

                                val dx = ch.position.x - downPos.x
                                val dy = ch.position.y - downPos.y
                                val dist = (ch.position - downPos).getDistance()
                                if (dist > tapTravelPx) exceededTap = true

                                if (!scrubbingHere) {
                                    if (abs(dy) >= verticalFailPx && abs(dy) > abs(dx)) {
                                        failedVertical = true
                                    } else if (!failedVertical && isActivePlayback && durationMs > 0L && abs(dx) >= scrubActivatePx) {
                                        scrubbingHere = true
                                        isScrubbing = true
                                        ch.consume()
                                        scrubFraction = (ch.position.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    }
                                } else {
                                    ch.consume()
                                    scrubFraction = (ch.position.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                }
                            }
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                val activeBarColor = accentColor
                val inactiveBarColor = colors.textMuted.copy(alpha = 0.30f)
                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(20.dp)
                ) {
                    val totalW = size.width
                    val totalH = size.height
                    val barW = 2.dp.toPx()
                    val gap = 2.dp.toPx()
                    val step = barW + gap
                    val count = ((totalW + gap) / step).toInt().coerceIn(12, 72)
                    val bars = resamplePeaks(waveformBars, count)
                    val corner = CornerRadius(barW / 2f, barW / 2f)

                    for (i in 0 until bars.size) {
                        val amp = bars[i]
                        val barH = (totalH * amp).coerceAtLeast(3.dp.toPx())
                        val x = i * step
                        val y = (totalH - barH) * 0.5f
                        val barFrac = (i + 0.5f) / bars.size.toFloat()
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
                            radius = if (isScrubbing) 4.dp.toPx() else 2.5.dp.toPx(),
                            center = Offset(headX, totalH * 0.5f)
                        )
                    }
                }
            }

            // Right side: tabular-nums remaining duration + fixed-width speed chip (`1×/1.5×/2×`)
            val remainingMs = if (durationMs > 0L) (durationMs - displayPosMs).coerceAtLeast(0L) else 0L
            val timeLabel = if (durationMs > 0L) formatDurationSeconds(remainingMs) else "0:00"
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = timeLabel,
                    color = colors.textMuted,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                    maxLines = 1,
                    overflow = TextOverflow.Clip
                )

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
                    ),
                    modifier = Modifier.width(42.dp)
                ) {
                    Text(
                        text = if (speed == 1.5f) "1.5×" else "${speed.toInt()}×",
                        color = if (speedHighlighted) accentColor else colors.textPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                    )
                }
            }
        }
    }
}
