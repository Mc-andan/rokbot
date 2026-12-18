package dev.rokbot.app.ui.chat

import android.net.Uri
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotSandTokens
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.LinkedHashMap
import kotlin.math.abs

internal fun buildVoiceMemoKey(
    agentId: String,
    ref: AttachmentRef,
    transcript: String?,
    estimatedFallbackMs: Long
): String {
    val disambiguator = ref.resolvedPath?.takeIf { it.isNotBlank() }
        ?: "${ref.resolvedName}:${transcript?.hashCode() ?: 0}:$estimatedFallbackMs"
    return "$agentId:$disambiguator"
}

internal object AudioBubbleCoordinator {
    private data class Entry(
        val onStart: () -> Unit,
        val onPause: () -> Unit
    )

    private val lock = Any()
    private val entries = LinkedHashMap<String, Entry>()
    private var activeKey: String? = null
    private val _autoAdvanceEnabled = MutableStateFlow(false)
    val autoAdvanceEnabled: StateFlow<Boolean> = _autoAdvanceEnabled.asStateFlow()
    private val _activeMemoKey = MutableStateFlow<String?>(null)
    val activeMemoKey: StateFlow<String?> = _activeMemoKey.asStateFlow()

    fun register(memoKey: String, onStart: () -> Unit, onPause: () -> Unit) {
        synchronized(lock) {
            entries[memoKey] = Entry(onStart = onStart, onPause = onPause)
        }
    }

    fun unregister(memoKey: String) {
        synchronized(lock) {
            entries.remove(memoKey)
            if (activeKey == memoKey) {
                activeKey = null
                _activeMemoKey.value = null
            }
        }
    }

    fun activate(memoKey: String) {
        val previousPause: (() -> Unit)? = synchronized(lock) {
            val prevKey = activeKey
            val pause = if (prevKey != null && prevKey != memoKey) entries[prevKey]?.onPause else null
            activeKey = memoKey
            _activeMemoKey.value = memoKey
            pause
        }
        previousPause?.invoke()
    }

    fun pauseActive(memoKey: String? = null) {
        val pause: (() -> Unit)? = synchronized(lock) {
            val key = activeKey ?: return@synchronized null
            if (memoKey != null && key != memoKey) return@synchronized null
            activeKey = null
            _activeMemoKey.value = null
            entries[key]?.onPause
        }
        pause?.invoke()
    }

    fun onPlaybackEnded(memoKey: String): Boolean {
        val nextAction: (() -> Unit)? = synchronized(lock) {
            if (activeKey == memoKey) {
                activeKey = null
                _activeMemoKey.value = null
            }
            if (!_autoAdvanceEnabled.value) return@synchronized null
            val keys = entries.keys.toList()
            val idx = keys.indexOf(memoKey)
            val nextKey = if (idx >= 0 && idx + 1 < keys.size) keys[idx + 1] else null
            if (nextKey != null) {
                activeKey = nextKey
                _activeMemoKey.value = nextKey
                entries[nextKey]?.onStart
            } else {
                null
            }
        }
        if (nextAction != null) {
            nextAction.invoke()
            return true
        }
        return false
    }

    fun setAutoAdvanceEnabled(enabled: Boolean) {
        _autoAdvanceEnabled.value = enabled
    }

    fun toggleAutoAdvance(): Boolean {
        val next = !_autoAdvanceEnabled.value
        _autoAdvanceEnabled.value = next
        return next
    }

    internal fun resetForTest() {
        synchronized(lock) {
            entries.clear()
            activeKey = null
            _activeMemoKey.value = null
            _autoAdvanceEnabled.value = false
        }
    }
}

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
 * Estimates spoken duration immediately from transcript text so voice memos never display `0:00`
 * before audio finishes loading or for text-only voice memos.
 */
data class VoiceMemoPlaybackSnapshot(
    val activeKey: String? = null,
    val isPlaying: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L
)

object VoiceMemoPlaybackRegistry {
    private val lock = Any()
    private val seekHandlers = mutableMapOf<String, (Long) -> Unit>()
    private val _snapshot = MutableStateFlow(VoiceMemoPlaybackSnapshot())
    val snapshot: StateFlow<VoiceMemoPlaybackSnapshot> = _snapshot.asStateFlow()

    fun register(key: String, seekHandler: (Long) -> Unit) {
        synchronized(lock) { seekHandlers[key] = seekHandler }
    }

    fun unregister(key: String, seekHandler: (Long) -> Unit) {
        synchronized(lock) {
            if (seekHandlers[key] === seekHandler) {
                seekHandlers.remove(key)
                if (_snapshot.value.activeKey == key) {
                    _snapshot.value = VoiceMemoPlaybackSnapshot()
                }
            }
        }
    }

    fun updateState(key: String, isPlaying: Boolean, positionMs: Long, durationMs: Long) {
        synchronized(lock) {
            val cur = _snapshot.value
            if (!isPlaying && cur.activeKey != null && cur.activeKey != key && cur.isPlaying) {
                return
            }
            _snapshot.value = VoiceMemoPlaybackSnapshot(
                activeKey = key,
                isPlaying = isPlaying,
                positionMs = positionMs.coerceAtLeast(0L),
                durationMs = durationMs.coerceAtLeast(0L)
            )
        }
    }

    fun seekTo(key: String, positionMs: Long): Boolean {
        val handler = synchronized(lock) { seekHandlers[key] } ?: return false
        val safePos = positionMs.coerceAtLeast(0L)
        handler(safePos)
        synchronized(lock) {
            val cur = _snapshot.value
            if (cur.activeKey == key) {
                _snapshot.value = cur.copy(positionMs = safePos)
            }
        }
        return true
    }
}

fun estimateSpokenDurationMs(text: String?): Long {
    val clean = text?.trim().orEmpty()
    if (clean.isEmpty()) return 0L
    var cjkCount = 0
    var nonCjkChars = 0
    for (ch in clean) {
        if (ch.isWhitespace()) continue
        val block = Character.UnicodeBlock.of(ch)
        if (block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS ||
            block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS_EXTENSION_A ||
            block == Character.UnicodeBlock.HIRAGANA ||
            block == Character.UnicodeBlock.KATAKANA ||
            block == Character.UnicodeBlock.HANGUL_SYLLABLES
        ) {
            cjkCount++
        } else {
            nonCjkChars++
        }
    }
    val wordCount = if (nonCjkChars > 0) clean.split(Regex("\\s+")).count { it.any { c -> c.code < 0x2E80 && c.isLetterOrDigit() } } else 0
    val cjkMs = cjkCount * 240L
    val wordMs = maxOf(wordCount * 380L, (nonCjkChars * 75L))
    return (cjkMs + wordMs).coerceIn(1000L, 600_000L)
}

/**
 * Option A borderless `26.dp` VoiceMemoPellet:
 * - `bgCard`, `padding = 9.dp`, `paddingEnd = 13.dp`, NO border
 * - `38.dp` transparent ghost Play button with `18.dp` `textPrimary` icon & `0.75f` press opacity
 * - `textPrimary` `1.0` / `0.35` bars with NO circular dot
 * - Vertical `VoiceMemoSpeedStack`: `38.dp` borderless `quaternaryFill` chip + `1.dp` gap + `12.sp` `textTertiary` `tnum` countdown
 * - Immediate `estimateSpokenDurationMs` fallback so never `0:00`
 * - `tapMaxMs = 400ms` -> opens `VoiceMemoTranscriptSheet`
 * - Inline `FailureNotice` + retry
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
    val sand = RokBotSandTokens
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val scope = rememberCoroutineScope()

    val seedSource = remember(ref.resolvedPath, ref.resolvedName, transcript) {
        ref.resolvedPath?.takeIf { it.isNotBlank() } ?: transcript?.take(64) ?: ref.resolvedName
    }
    val waveformBars = remember(seedSource, peaks) {
        val provided = peaks?.takeIf { it.isNotEmpty() }?.map { it.coerceIn(0.18f, 1.0f) }
        provided ?: buildWaveformBars(seedSource)
    }
    val estimatedFallbackMs = remember(initialDurationMs, ref.resolvedDurationMs, transcript) {
        val explicit = initialDurationMs ?: ref.resolvedDurationMs ?: 0L
        if (explicit > 0L) explicit else estimateSpokenDurationMs(transcript)
    }

    var streamSpec by remember(ref.resolvedPath, transcript) { mutableStateOf<Pair<Uri, Map<String, String>>?>(null) }
    var loading by remember(ref.resolvedPath, transcript) { mutableStateOf(false) }
    var loadError by remember(ref.resolvedPath, transcript) { mutableStateOf<String?>(null) }
    var isPlaying by remember { mutableStateOf(false) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember(ref.resolvedPath, estimatedFallbackMs) {
        mutableLongStateOf(estimatedFallbackMs.coerceAtLeast(0L))
    }
    var speed by remember { mutableFloatStateOf(1f) }
    var playerInstance by remember { mutableStateOf<ExoPlayer?>(null) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubFraction by remember { mutableFloatStateOf(0f) }
    var inlineKaraokeOpen by remember { mutableStateOf(false) }
    val karaokeSegments = remember(transcript) {
        val raw = transcript?.trim().orEmpty()
        if (raw.isEmpty()) emptyList() else segmentTranscriptForKaraoke(raw)
    }
    val memoKey = remember(agentId, ref, transcript, estimatedFallbackMs) {
        buildVoiceMemoKey(agentId, ref, transcript, estimatedFallbackMs)
    }
    val latestOnOpenTranscript by rememberUpdatedState(onOpenTranscript)
    val autoAdvanceEnabled by AudioBubbleCoordinator.autoAdvanceEnabled.collectAsState()
    val latestPlayerInstance by rememberUpdatedState(playerInstance)
    val latestLoading by rememberUpdatedState(loading)

    suspend fun loadOrSynthesizeAudio() {
        loading = true
        loadError = null
        try {
            val resolved = if (!ref.resolvedPath.isNullOrBlank()) {
                resolvePlaybackSpec(context, ref, agentId, repository)
            } else {
                val txt = transcript?.trim().orEmpty()
                if (txt.isEmpty()) null
                else {
                    val pref = repository.getBotVoicePreference(agentId)
                    val (bytes, mime) = repository.api.synthesizeSpeech(
                        text = txt,
                        voiceId = pref?.resolvedId,
                        agentId = agentId
                    )
                    if (bytes.isEmpty()) null
                    else {
                        val ext = if (mime.contains("mpeg", true) || mime.contains("mp3", true)) "mp3" else "wav"
                        val cachedFile = withContext(Dispatchers.IO) {
                            File(context.cacheDir, "voice_memo_${txt.hashCode()}.$ext").apply {
                                writeBytes(bytes)
                            }
                        }
                        Uri.fromFile(cachedFile) to emptyMap()
                    }
                }
            }
            if (resolved == null) {
                loadError = if (isZh) "无法加载语音" else "Unable to load audio"
            } else {
                streamSpec = resolved
            }
        } catch (e: Throwable) {
            loadError = e.message?.takeIf { it.isNotBlank() } ?: if (isZh) "语音播放失败" else "Playback failed"
        } finally {
            loading = false
        }
    }

    DisposableEffect(memoKey) {
        AudioBubbleCoordinator.register(
            memoKey = memoKey,
            onStart = {
                AudioBubbleCoordinator.activate(memoKey)
                val p = latestPlayerInstance
                if (p != null) {
                    p.play()
                } else if (!latestLoading) {
                    scope.launch { loadOrSynthesizeAudio() }
                }
            },
            onPause = {
                latestPlayerInstance?.let { p ->
                    if (p.isPlaying) p.pause()
                }
            }
        )
        onDispose {
            AudioBubbleCoordinator.unregister(memoKey)
        }
    }

    DisposableEffect(streamSpec) {
        val spec = streamSpec
        if (spec == null) {
            onDispose {}
        } else {
            AudioBubbleCoordinator.activate(memoKey)
            val player = createStreamingExoPlayer(context, spec.first, spec.second).apply {
                setPlaybackSpeed(speed)
                playWhenReady = true
            }
            val listener = object : Player.Listener {
                override fun onIsPlayingChanged(playing: Boolean) {
                    isPlaying = playing
                    if (playing) {
                        AudioBubbleCoordinator.activate(memoKey)
                    }
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (playbackState == Player.STATE_ENDED) {
                        isPlaying = false
                        player.seekTo(0)
                        player.pause()
                        positionMs = 0L
                        AudioBubbleCoordinator.onPlaybackEnded(memoKey)
                    }
                    if (player.duration > 0) durationMs = player.duration
                }

                override fun onPlayerError(error: PlaybackException) {
                    isPlaying = false
                    loadError = error.message ?: "Playback error"
                }
            }
            player.addListener(listener)
            playerInstance = player
            val seekHandler: (Long) -> Unit = { targetMs ->
                val dur = player.duration.takeIf { it > 0L } ?: durationMs
                val clamped = if (dur > 0L) targetMs.coerceIn(0L, dur) else targetMs.coerceAtLeast(0L)
                player.seekTo(clamped)
                positionMs = clamped
            }
            VoiceMemoPlaybackRegistry.register(memoKey, seekHandler)
            VoiceMemoPlaybackRegistry.updateState(
                memoKey,
                player.isPlaying,
                player.currentPosition,
                player.duration.takeIf { it > 0L } ?: durationMs
            )
            onDispose {
                VoiceMemoPlaybackRegistry.unregister(memoKey, seekHandler)
                player.removeListener(listener)
                player.release()
                playerInstance = null
            }
        }
    }

    LaunchedEffect(playerInstance, isPlaying, memoKey) {
        val player = playerInstance ?: return@LaunchedEffect
        while (true) {
            if (player.duration > 0) durationMs = player.duration
            if (!isScrubbing) {
                positionMs = player.currentPosition.coerceAtLeast(0L)
            }
            VoiceMemoPlaybackRegistry.updateState(memoKey, player.isPlaying, positionMs, durationMs)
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

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = colors.bgCard,
            border = null,
            shadowElevation = 0.dp,
            tonalElevation = 0.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(start = 9.dp, top = 9.dp, bottom = 9.dp, end = 13.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                // 38.dp transparent ghost Play button with 18.dp textPrimary icon & 0.75f press opacity
                val playInteraction = remember { MutableInteractionSource() }
                val playPressed by playInteraction.collectIsPressedAsState()
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .alpha(if (playPressed) 0.75f else 1f)
                        .clickable(
                            interactionSource = playInteraction,
                            indication = LocalIndication.current
                        ) {
                            haptics.tick()
                            val p = playerInstance
                            if (p != null) {
                                if (p.isPlaying) {
                                    p.pause()
                                    AudioBubbleCoordinator.pauseActive(memoKey)
                                } else {
                                    AudioBubbleCoordinator.activate(memoKey)
                                    p.play()
                                }
                            } else if (!loading) {
                                AudioBubbleCoordinator.activate(memoKey)
                                scope.launch { loadOrSynthesizeAudio() }
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    when {
                        loading -> CircularProgressIndicator(
                            color = colors.textPrimary,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(16.dp)
                        )
                        isPlaying -> Icon(
                            Icons.Rounded.Pause,
                            contentDescription = "Pause",
                            tint = colors.textPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                        else -> Icon(
                            Icons.Rounded.PlayArrow,
                            contentDescription = "Play",
                            tint = colors.textPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                // Center waveform (`2.dp` bar / `2.dp` gap / `20.dp` visual / `44.dp` touch height)
                // textPrimary 1.0 / 0.35 bars, NO circular dot, tapMaxMs = 400ms -> VoiceMemoTranscriptSheet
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
                                            if (elapsed <= 400L && dist <= tapTravelPx) {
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
                    val activeBarColor = colors.textPrimary
                    val inactiveBarColor = colors.textPrimary.copy(alpha = 0.35f)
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

                        for (i in bars.indices) {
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
                    }
                }

                // Vertical VoiceMemoSpeedStack: 38.dp borderless quaternaryFill chip + 1.dp gap + footnote-1sp tertiary countdown
                val remainingMs = if (durationMs > 0L) (durationMs - displayPosMs).coerceAtLeast(0L) else 0L
                val timeLabel = formatDurationSeconds(remainingMs)
                val speedHighlighted = speed > 1f
                val speedBg by animateColorAsState(
                    targetValue = if (speedHighlighted) colors.textPrimary.copy(alpha = 0.14f) else sand.quaternaryFill,
                    animationSpec = tween(durationMillis = 160),
                    label = "speed_pill_bg"
                )
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(1.dp)
                ) {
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
                        border = null,
                        modifier = Modifier.width(38.dp)
                    ) {
                        Text(
                            text = if (speed == 1.5f) "1.5×" else "${speed.toInt()}×",
                            color = colors.textPrimary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center,
                            maxLines = 1,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 3.dp)
                        )
                    }
                    Text(
                        text = timeLabel,
                        color = sand.textTertiary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Normal,
                        style = TextStyle(fontFeatureSettings = "tnum"),
                        maxLines = 1,
                        overflow = TextOverflow.Clip
                    )
                }

                if (karaokeSegments.isNotEmpty()) {
                    Surface(
                        onClick = {
                            haptics.tick()
                            inlineKaraokeOpen = !inlineKaraokeOpen
                        },
                        shape = CircleShape,
                        color = if (inlineKaraokeOpen) colors.blueAccent.copy(alpha = 0.14f) else sand.quaternaryFill
                    ) {
                        Text(
                            text = "CC",
                            color = if (inlineKaraokeOpen) colors.blueAccent else colors.textSecondary,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp)
                        )
                    }
                }
            }

            if (inlineKaraokeOpen && karaokeSegments.isNotEmpty()) {
                val activeKaraokeIdx = resolveActiveKaraokeIndex(karaokeSegments, displayProgress)
                androidx.compose.material3.HorizontalDivider(color = colors.borderSubtle)
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    karaokeSegments.forEachIndexed { idx, seg ->
                        val spoken = idx <= activeKaraokeIdx && (isActivePlayback || displayProgress > 0f)
                        val targetMs = if (durationMs > 0L) {
                            (seg.midpointFraction * durationMs).toLong()
                        } else 0L
                        Text(
                            text = seg.text,
                            color = if (spoken) colors.textPrimary else colors.textSecondary,
                            fontSize = 12.5.sp,
                            fontWeight = if (spoken) FontWeight.SemiBold else FontWeight.Normal,
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .clickable {
                                    haptics.tick()
                                    val p = playerInstance
                                    if (p != null) {
                                        p.seekTo(targetMs)
                                        positionMs = targetMs
                                    } else {
                                        scrubFraction = seg.midpointFraction
                                        VoiceMemoPlaybackRegistry.seekTo(memoKey, targetMs)
                                    }
                                }
                                .padding(horizontal = 2.dp, vertical = 1.dp)
                        )
                    }
                }
            }
        }

        // Auto-play next compact toggle while active
        if (isActivePlayback) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp),
                horizontalArrangement = Arrangement.End
            ) {
                Surface(
                    onClick = {
                        haptics.tick()
                        AudioBubbleCoordinator.toggleAutoAdvance()
                    },
                    shape = RoundedCornerShape(999.dp),
                    color = if (autoAdvanceEnabled) colors.blueAccent.copy(alpha = 0.14f) else colors.bgSurface2
                ) {
                    Text(
                        text = if (autoAdvanceEnabled) {
                            tr("自动连播：开", "Auto-play next: On")
                        } else {
                            tr("自动连播", "Auto-play next")
                        },
                        color = if (autoAdvanceEnabled) colors.blueAccent else colors.textSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }

        // Inline FailureNotice + Retry
        if (!loadError.isNullOrBlank()) {
            Row(
                modifier = Modifier
                    .padding(horizontal = 10.dp)
                    .clickable {
                        haptics.tick()
                        scope.launch { loadOrSynthesizeAudio() }
                    },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.ErrorOutline,
                    contentDescription = null,
                    tint = colors.danger,
                    modifier = Modifier.size(13.dp)
                )
                Text(
                    text = loadError.orEmpty(),
                    color = colors.danger,
                    fontSize = 11.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = tr("重试", "Retry"),
                    tint = colors.danger,
                    modifier = Modifier.size(13.dp)
                )
                Text(
                    text = tr("重试", "Retry"),
                    color = colors.danger,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}
