package dev.rokbot.app.ui.chat

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.VoiceOption
import dev.rokbot.app.data.model.VoiceOptionsResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.LocalBackSwipeLock
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.dampedFloatSpring
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.DarkRokBotColors
import dev.rokbot.design.tokens.LocalRokBotColors
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.nativeapp.VoiceCallService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin

private enum class VoiceCallPhase {
    CONNECTING,
    LIVE,
    RECONNECTING,
    ENDING,
    FAILED
}

private enum class VoiceCallActivity {
    QUIET,
    CALLER_SPEAKING,
    AGENT_THINKING,
    AGENT_SPEAKING
}

private data class LiveVoiceTurn(
    val id: String,
    val role: String,
    val text: String,
    val timestampMs: Long
)

private data class VoiceLanguageItem(
    val code: String,
    val zhLabel: String,
    val enLabel: String
)

private val VOICE_LANGUAGES = listOf(
    VoiceLanguageItem("auto", "自动", "Auto"),
    VoiceLanguageItem("zh-CN", "中文", "Chinese"),
    VoiceLanguageItem("en-US", "English", "English"),
    VoiceLanguageItem("ja-JP", "日本語", "Japanese"),
    VoiceLanguageItem("ko-KR", "한국어", "Korean"),
    VoiceLanguageItem("es-ES", "Español", "Spanish"),
    VoiceLanguageItem("fr-FR", "Français", "French"),
    VoiceLanguageItem("de-DE", "Deutsch", "German")
)

private val VOICE_SPEED_PRESETS = listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 2.0f)

private val CURATED_TTS_VOICES = listOf(
    VoiceOption(id = "zh-CN-XiaoxiaoNeural", name = "晓晓 · 女声", language = "zh-CN"),
    VoiceOption(id = "zh-CN-YunxiNeural", name = "云希 · 男声", language = "zh-CN"),
    VoiceOption(id = "zh-CN-YunjianNeural", name = "云健 · 沉稳", language = "zh-CN"),
    VoiceOption(id = "zh-CN-XiaoyiNeural", name = "晓伊 · 清新", language = "zh-CN"),
    VoiceOption(id = "alloy", name = "Alloy", language = "en"),
    VoiceOption(id = "nova", name = "Nova", language = "en"),
    VoiceOption(id = "shimmer", name = "Shimmer", language = "en"),
    VoiceOption(id = "echo", name = "Echo", language = "en"),
    VoiceOption(id = "fable", name = "Fable", language = "en"),
    VoiceOption(id = "onyx", name = "Onyx", language = "en")
)

/**
 * 1:1 Floating Voice Call Pill + Expandable Full-Screen `VoiceCallPage` + `VoiceCallFeedbackSheet`.
 *
 * - Keeps the underlying chat `LazyColumn` 100% scrollable while docked under the header.
 * - Frosted translucent pill with Bot avatar, reactive dotted waveform, and 4 circular actions
 *   (`⚙️` Settings, `💬` Transcript drawer, `🎤` Mute, red `📞` Hangup) + bottom drag grabber.
 * - Real `rokbot-tts` MP3 synthesis playback via `MediaPlayer` (`response.audio.mp3` WS event +
 *   `/local/audio/speech` fallback) with barge-in flush and `AudioTrack` fallback for raw PCM.
 */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun VoiceCallOverlay(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    repository: ChatRepository,
    onDismiss: () -> Unit,
    onRegisterVoiceTurnSender: (((String) -> Boolean)?) -> Unit = {},
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val botTint = LocalBotTint.current
    val isZh = LocalIsChinese.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val backSwipeLock = LocalBackSwipeLock.current
    DisposableEffect(backSwipeLock) {
        if (backSwipeLock != null) backSwipeLock.overlayLockCount += 1
        onDispose {
            if (backSwipeLock != null) backSwipeLock.overlayLockCount = (backSwipeLock.overlayLockCount - 1).coerceAtLeast(0)
        }
    }
    val accentColor = if (botTint.enabled) botTint.strong else colors.blueAccent
    val onAccentColor = if (botTint.enabled) botTint.onSolid else colors.accentText

    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        )
    }
    var micUnavailable by remember { mutableStateOf(false) }
    var micPermissionDenied by remember { mutableStateOf(false) }
    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasPermission = granted
        if (!granted) {
            micUnavailable = true
            micPermissionDenied = true
        } else {
            micPermissionDenied = false
        }
    }
    LaunchedEffect(Unit) {
        if (!hasPermission) permLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }

    val langPrefs = remember { context.getSharedPreferences("rokbot_voice_lang", Context.MODE_PRIVATE) }
    val savedPref = remember(agent.id) { repository.getBotVoicePreference(agent.id) }
    var selectedLanguage by remember(agent.id) {
        mutableStateOf(langPrefs.getString("lang_${agent.id}", "auto") ?: "auto")
    }
    var selectedVoiceId by remember(agent.id) { mutableStateOf(savedPref?.resolvedId) }
    var selectedSpeed by remember(agent.id) {
        mutableFloatStateOf((savedPref?.speed ?: 1.0f).coerceIn(0.5f, 2.0f))
    }

    var phase by remember { mutableStateOf(VoiceCallPhase.CONNECTING) }
    var activity by remember { mutableStateOf(VoiceCallActivity.QUIET) }
    var reconnectAttempt by remember { mutableIntStateOf(0) }
    var userEndedCall by remember { mutableStateOf(false) }

    var transcriptLine by remember { mutableStateOf("") }
    var userSubtitleLine by remember { mutableStateOf("") }
    val liveTurns = remember { mutableStateListOf<LiveVoiceTurn>() }
    var liveInputText by remember { mutableStateOf("") }
    var errorLine by remember { mutableStateOf<String?>(null) }

    var isMuted by remember { mutableStateOf(false) }
    var isSpeaker by remember { mutableStateOf(true) }
    var elapsedSec by remember { mutableIntStateOf(0) }
    var audioLevel by remember { mutableFloatStateOf(0f) }

    var showVoiceGear by remember { mutableStateOf(false) }
    var showTranscriptDrawer by remember { mutableStateOf(false) }
    var isExpandedPage by remember { mutableStateOf(true) }
    var pullDragDp by remember { mutableFloatStateOf(0f) }
    var showFeedbackSheet by remember { mutableStateOf(false) }
    var feedbackSubmitted by remember { mutableStateOf(false) }

    var voiceOptions by remember { mutableStateOf<VoiceOptionsResponse?>(null) }
    var loadingVoiceOptions by remember { mutableStateOf(false) }
    var preferenceFeedback by remember { mutableStateOf<String?>(null) }

    val wsRef = remember { mutableStateOf<WebSocket?>(null) }
    val audioTrackRef = remember { mutableStateOf<AudioTrack?>(null) }
    val mediaPlayerRef = remember { mutableStateOf<MediaPlayer?>(null) }
    val currentResponseIdRef = remember { mutableStateOf<String?>(null) }
    val currentResponseItemIdRef = remember { mutableStateOf<String?>(null) }
    val receivedMp3RespIdRef = remember { mutableStateOf<String?>(null) }
    val playedAudioBytesRef = remember { mutableLongStateOf(0L) }
    val latestOnDismiss by rememberUpdatedState(onDismiss)

    val mergedVoices = remember(voiceOptions, selectedLanguage) {
        val byId = LinkedHashMap<String, VoiceOption>()
        voiceOptions?.voices.orEmpty().forEach { v ->
            if (v.id.isNotBlank()) byId[v.id] = v
        }
        CURATED_TTS_VOICES.forEach { v ->
            byId.putIfAbsent(v.id, v)
        }
        val all = byId.values.toList()
        when {
            selectedLanguage.startsWith("zh") -> all.sortedByDescending { it.language?.startsWith("zh") == true }
            selectedLanguage.startsWith("en") -> all.sortedByDescending { it.language?.startsWith("en") == true }
            else -> all
        }
    }

    fun stopActivePlayback() {
        runCatching { mediaPlayerRef.value?.stop() }
        runCatching { mediaPlayerRef.value?.release() }
        mediaPlayerRef.value = null
        runCatching {
            audioTrackRef.value?.pause()
            audioTrackRef.value?.flush()
            audioTrackRef.value?.play()
        }
        playedAudioBytesRef.longValue = 0L
        currentResponseItemIdRef.value = null
        if (activity == VoiceCallActivity.AGENT_SPEAKING) {
            activity = VoiceCallActivity.QUIET
        }
    }

    fun playSynthesizedAudio(bytes: ByteArray, ext: String) {
        if (bytes.isEmpty() || phase == VoiceCallPhase.ENDING || userEndedCall) return
        scope.launch {
            runCatching {
                val file = withContext(Dispatchers.IO) {
                    File(context.cacheDir, "voice_live_${System.currentTimeMillis()}.$ext").also { f ->
                        FileOutputStream(f).use { it.write(bytes) }
                    }
                }
                if (phase == VoiceCallPhase.ENDING || userEndedCall) {
                    runCatching { file.delete() }
                    return@launch
                }
                runCatching { mediaPlayerRef.value?.stop() }
                runCatching { mediaPlayerRef.value?.release() }
                mediaPlayerRef.value = null

                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
                val mp = withContext(Dispatchers.IO) {
                    MediaPlayer().apply {
                        setAudioAttributes(attrs)
                        setDataSource(file.absolutePath)
                        prepare()
                    }
                }
                mp.setOnCompletionListener { finished ->
                    runCatching { finished.release() }
                    runCatching { file.delete() }
                    if (mediaPlayerRef.value === finished) {
                        mediaPlayerRef.value = null
                    }
                    if (activity == VoiceCallActivity.AGENT_SPEAKING) {
                        activity = VoiceCallActivity.QUIET
                    }
                }
                mp.setOnErrorListener { failed, _, _ ->
                    runCatching { failed.release() }
                    runCatching { file.delete() }
                    if (mediaPlayerRef.value === failed) {
                        mediaPlayerRef.value = null
                    }
                    if (activity == VoiceCallActivity.AGENT_SPEAKING) {
                        activity = VoiceCallActivity.QUIET
                    }
                    true
                }
                mediaPlayerRef.value = mp
                activity = VoiceCallActivity.AGENT_SPEAKING
                mp.start()
            }.onFailure {
                if (activity == VoiceCallActivity.AGENT_SPEAKING) {
                    activity = VoiceCallActivity.QUIET
                }
            }
        }
    }

    fun persistVoicePref(voiceId: String?, speed: Float, language: String = selectedLanguage) {
        val snappedSpeed = ((speed * 100f).roundToInt() / 100f).coerceIn(0.5f, 2.0f)
        repository.saveBotVoicePreference(agent.id, voiceId, snappedSpeed)
        langPrefs.edit().putString("lang_${agent.id}", language).apply()
        scope.launch {
            runCatching { repository.api.setVoicePreference(agent.id, voiceId, snappedSpeed) }
                .onSuccess { res ->
                    preferenceFeedback = if (res.applied) {
                        if (isZh) "已应用，将从下一句回复开始生效。" else "Applied. Takes effect on the next reply."
                    } else {
                        if (isZh) "已保存，下次通话生效。" else "Saved. Takes effect on the next call."
                    }
                }
            runCatching {
                wsRef.value?.send(
                    buildJsonObject {
                        put("type", "session.update")
                        putJsonObject("session") {
                            if (!voiceId.isNullOrBlank()) put("voice", voiceId)
                            put("speed", snappedSpeed)
                            if (language != "auto") put("language", language)
                        }
                    }.toString()
                )
            }
        }
    }

    fun sendVoiceTextTurn(rawText: String): Boolean {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) return false
        val ws = wsRef.value ?: return false
        if (phase != VoiceCallPhase.LIVE) return false
        val createFrame = buildJsonObject {
            put("type", "conversation.item.create")
            putJsonObject("item") {
                put("type", "message")
                put("role", "user")
                putJsonArray("content") {
                    addJsonObject {
                        put("type", "input_text")
                        put("text", trimmed)
                    }
                }
            }
        }.toString()
        val respFrame = buildJsonObject {
            put("type", "response.create")
        }.toString()
        val okCreate = runCatching { ws.send(createFrame) }.getOrDefault(false)
        val okResp = if (okCreate) runCatching { ws.send(respFrame) }.getOrDefault(false) else false
        if (okCreate) {
            userSubtitleLine = trimmed
            transcriptLine = ""
            liveTurns.add(
                LiveVoiceTurn(
                    id = "u-${System.currentTimeMillis()}-${liveTurns.size}",
                    role = "user",
                    text = trimmed,
                    timestampMs = System.currentTimeMillis()
                )
            )
            activity = VoiceCallActivity.AGENT_THINKING
        }
        return okCreate && okResp
    }

    fun triggerHangup() {
        if (userEndedCall) return
        userEndedCall = true
        phase = VoiceCallPhase.ENDING
        activity = VoiceCallActivity.QUIET
        isExpandedPage = false
        stopActivePlayback()
        runCatching {
            wsRef.value?.send(buildJsonObject { put("type", "session.close") }.toString())
            wsRef.value?.close(1000, "User ended call")
        }
        wsRef.value = null
        VoiceCallService.stop(context)
        if (liveTurns.isNotEmpty() && !feedbackSubmitted) {
            showFeedbackSheet = true
        } else {
            latestOnDismiss()
        }
    }

    // Load real voice options upfront
    LaunchedEffect(agent.id) {
        if (voiceOptions == null && !loadingVoiceOptions) {
            loadingVoiceOptions = true
            voiceOptions = runCatching { repository.api.getVoiceOptions() }.getOrNull()
            loadingVoiceOptions = false
        }
    }

    // Expose live voice turn sender to ChatScreen
    DisposableEffect(agent.id) {
        onRegisterVoiceTurnSender { text -> sendVoiceTextTurn(text) }
        onDispose { onRegisterVoiceTurnSender(null) }
    }

    // Foreground microphone service & notification actions
    DisposableEffect(agent.id, hasPermission) {
        VoiceCallService.setActionListener(object : VoiceCallService.ActionListener {
            override fun onToggleMute() {
                scope.launch(Dispatchers.Main) { isMuted = !isMuted }
            }

            override fun onEndCall() {
                scope.launch(Dispatchers.Main) { triggerHangup() }
            }
        })
        if (hasPermission) {
            VoiceCallService.start(context, agent.name.ifBlank { agent.id })
        }
        onDispose {
            VoiceCallService.stop(context)
        }
    }

    LaunchedEffect(isMuted, phase, hasPermission) {
        if (hasPermission && (phase == VoiceCallPhase.LIVE || phase == VoiceCallPhase.RECONNECTING)) {
            val status = when {
                phase == VoiceCallPhase.RECONNECTING -> if (isZh) "语音重连中…" else "Reconnecting…"
                isMuted -> if (isZh) "麦克风已静音" else "Microphone muted"
                else -> if (isZh) "实时语音通话中" else "Voice call active"
            }
            VoiceCallService.updateStatus(context, agent.name.ifBlank { agent.id }, status, isMuted)
        }
    }

    LaunchedEffect(phase) {
        if (phase == VoiceCallPhase.LIVE || phase == VoiceCallPhase.RECONNECTING) {
            while (isActive) {
                delay(1000L)
                if (phase == VoiceCallPhase.LIVE) {
                    elapsedSec++
                }
            }
        }
    }

    // WebSocket + AudioFocus + playback session lifecycle
    DisposableEffect(agent.id, reconnectAttempt) {
        val sampleRate = 24_000
        val audioAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        val track = runCatching {
            val minPlayBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            AudioTrack.Builder()
                .setAudioAttributes(audioAttrs)
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(maxOf(minPlayBuf, sampleRate))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
                .also { it.play() }
        }.getOrNull()
        audioTrackRef.value = track

        val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        var focusRequest: AudioFocusRequest? = null
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                    .setAudioAttributes(audioAttrs)
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener { /* managed by voice call lifecycle */ }
                    .build()
                focusRequest?.let { audioMgr?.requestAudioFocus(it) }
            }
            audioMgr?.mode = AudioManager.MODE_IN_COMMUNICATION
            @Suppress("DEPRECATION")
            audioMgr?.isSpeakerphoneOn = isSpeaker
        }

        val wsJob = scope.launch(Dispatchers.IO) {
            try {
                if (reconnectAttempt > 0) {
                    delay(1000L * reconnectAttempt)
                }
                if (userEndedCall) return@launch
                val session = repository.createVoiceSessionWithPreference(agent.id)
                val baseGateway = repository.api.resolveGatewayUrl()?.trimEnd('/').orEmpty()
                val wsUrl = when {
                    session.websocketUrl.startsWith("ws://") || session.websocketUrl.startsWith("wss://") -> session.websocketUrl
                    session.websocketUrl.startsWith("http://") -> "ws://" + session.websocketUrl.removePrefix("http://")
                    session.websocketUrl.startsWith("https://") -> "wss://" + session.websocketUrl.removePrefix("https://")
                    else -> {
                        val wsBase = baseGateway.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://")
                        val rel = if (session.websocketUrl.startsWith("/")) session.websocketUrl else "/${session.websocketUrl}"
                        "$wsBase$rel"
                    }
                }

                val req = Request.Builder()
                    .url(wsUrl)
                    .header("Sec-WebSocket-Protocol", "xai-client-secret.${session.clientSecret}")
                    .build()

                val ws = repository.api.okHttpClient.newWebSocket(req, object : WebSocketListener() {
                    override fun onOpen(webSocket: WebSocket, response: Response) {
                        scope.launch(Dispatchers.Main) {
                            if (userEndedCall) return@launch
                            phase = VoiceCallPhase.LIVE
                            activity = VoiceCallActivity.QUIET
                            errorLine = null
                        }
                    }

                    override fun onMessage(webSocket: WebSocket, text: String) {
                        runCatching {
                            val obj = Json.parseToJsonElement(text).jsonObject
                            val type = obj["type"]?.jsonPrimitive?.contentOrNull.orEmpty()
                            scope.launch(Dispatchers.Main) {
                                if (userEndedCall) return@launch
                                when (type) {
                                    "session.created", "session.updated" -> {
                                        phase = VoiceCallPhase.LIVE
                                        errorLine = null
                                    }
                                    "input_audio_buffer.speech_started" -> {
                                        if (activity == VoiceCallActivity.AGENT_SPEAKING || playedAudioBytesRef.longValue > 0L) {
                                            stopActivePlayback()
                                            val itemId = currentResponseItemIdRef.value
                                            val playedMs = ((playedAudioBytesRef.longValue / 2L) * 1000L / sampleRate.toLong()).coerceAtLeast(0L)
                                            runCatching {
                                                webSocket.send(buildJsonObject { put("type", "response.cancel") }.toString())
                                                if (!itemId.isNullOrBlank()) {
                                                    webSocket.send(
                                                        buildJsonObject {
                                                            put("type", "conversation.item.truncate")
                                                            put("item_id", itemId)
                                                            put("content_index", 0)
                                                            put("audio_end_ms", playedMs)
                                                        }.toString()
                                                    )
                                                }
                                            }
                                        }
                                        activity = VoiceCallActivity.CALLER_SPEAKING
                                    }
                                    "input_audio_buffer.speech_stopped" -> {
                                        activity = VoiceCallActivity.AGENT_THINKING
                                    }
                                    "conversation.item.input_audio_transcription.completed" -> {
                                        val trText = obj["transcript"]?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                                        if (trText.isNotBlank()) {
                                            userSubtitleLine = trText
                                            val lastUser = liveTurns.lastOrNull { it.role == "user" }
                                            if (lastUser == null || lastUser.text != trText) {
                                                liveTurns.add(
                                                    LiveVoiceTurn(
                                                        id = "u-${System.currentTimeMillis()}-${liveTurns.size}",
                                                        role = "user",
                                                        text = trText,
                                                        timestampMs = System.currentTimeMillis()
                                                    )
                                                )
                                            }
                                            activity = VoiceCallActivity.AGENT_THINKING
                                        }
                                    }
                                    "response.created" -> {
                                        val respId = obj["response"]?.jsonObject?.get("id")?.jsonPrimitive?.contentOrNull
                                        currentResponseIdRef.value = respId
                                        receivedMp3RespIdRef.value = null
                                        transcriptLine = ""
                                        playedAudioBytesRef.longValue = 0L
                                        currentResponseItemIdRef.value = null
                                        activity = VoiceCallActivity.AGENT_THINKING
                                    }
                                    "response.output_item.added" -> {
                                        val itemObj = obj["item"] as? JsonObject
                                        val id = itemObj?.get("id")?.jsonPrimitive?.contentOrNull
                                        if (!id.isNullOrBlank()) {
                                            currentResponseItemIdRef.value = id
                                        }
                                    }
                                    "response.audio_transcript.delta", "response.text.delta", "response.output_text.delta" -> {
                                        activity = VoiceCallActivity.AGENT_SPEAKING
                                        val delta = obj["delta"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                        transcriptLine += delta
                                    }
                                    "response.audio_transcript.done", "response.text.done", "response.output_text.done" -> {
                                        if (transcriptLine.isBlank()) {
                                            val finalChunk = (
                                                obj["transcript"]?.jsonPrimitive?.contentOrNull
                                                    ?: obj["text"]?.jsonPrimitive?.contentOrNull
                                                ).orEmpty()
                                            if (finalChunk.isNotBlank()) {
                                                transcriptLine = finalChunk
                                            }
                                        }
                                    }
                                    "response.audio.mp3" -> {
                                        val respId = obj["response_id"]?.jsonPrimitive?.contentOrNull
                                        val b64 = obj["audio"]?.jsonPrimitive?.contentOrNull
                                        val mime = obj["mimeType"]?.jsonPrimitive?.contentOrNull ?: "audio/mpeg"
                                        if (!b64.isNullOrBlank()) {
                                            receivedMp3RespIdRef.value = respId ?: currentResponseIdRef.value ?: "mp3"
                                            val bytes = Base64.decode(b64, Base64.DEFAULT)
                                            val ext = if (mime.contains("wav", ignoreCase = true)) "wav" else "mp3"
                                            playSynthesizedAudio(bytes, ext)
                                        }
                                    }
                                    "response.audio.delta" -> {
                                        val respId = obj["response_id"]?.jsonPrimitive?.contentOrNull
                                        if (respId != null && respId == receivedMp3RespIdRef.value) {
                                            return@launch
                                        }
                                        val itemId = obj["item_id"]?.jsonPrimitive?.contentOrNull
                                        if (!itemId.isNullOrBlank()) currentResponseItemIdRef.value = itemId
                                        val b64 = obj["delta"]?.jsonPrimitive?.contentOrNull ?: return@launch
                                        val pcm = Base64.decode(b64, Base64.DEFAULT)
                                        if (pcm.any { it.toInt() != 0 }) {
                                            activity = VoiceCallActivity.AGENT_SPEAKING
                                            val written = runCatching { track?.write(pcm, 0, pcm.size) ?: 0 }.getOrDefault(0)
                                            if (written > 0) playedAudioBytesRef.longValue += written.toLong()
                                        }
                                    }
                                    "response.done" -> {
                                        val respId = obj["response"]?.jsonObject?.get("id")?.jsonPrimitive?.contentOrNull
                                            ?: currentResponseIdRef.value
                                        val replyText = transcriptLine.trim()
                                        // Clear immediately so streamingBotLine doesn't duplicate liveTurns while TTS finishes
                                        transcriptLine = ""
                                        if (replyText.isNotBlank()) {
                                            liveTurns.add(
                                                LiveVoiceTurn(
                                                    id = "a-${System.currentTimeMillis()}-${liveTurns.size}",
                                                    role = "assistant",
                                                    text = replyText,
                                                    timestampMs = System.currentTimeMillis()
                                                )
                                            )
                                        }
                                        if (replyText.isNotBlank() && receivedMp3RespIdRef.value != respId && mediaPlayerRef.value == null) {
                                            // Fallback to /local/audio/speech MP3 synthesis when WS didn't inline MP3
                                            scope.launch {
                                                runCatching {
                                                    val (bytes, ct) = repository.api.synthesizeSpeech(
                                                        text = replyText,
                                                        voiceId = selectedVoiceId,
                                                        agentId = agent.id
                                                    )
                                                    val ext = if (ct.contains("wav", ignoreCase = true)) "wav" else "mp3"
                                                    playSynthesizedAudio(bytes, ext)
                                                }
                                            }
                                        } else if (mediaPlayerRef.value == null) {
                                            activity = VoiceCallActivity.QUIET
                                        }
                                    }
                                    "response.cancelled" -> {
                                        transcriptLine = ""
                                        if (mediaPlayerRef.value == null) {
                                            activity = VoiceCallActivity.QUIET
                                        }
                                    }
                                    "error" -> {
                                        activity = VoiceCallActivity.QUIET
                                        errorLine = obj["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull
                                            ?: if (isZh) "语音服务异常，请重试" else "Voice service error"
                                    }
                                }
                            }
                        }
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        scope.launch(Dispatchers.Main) {
                            if (userEndedCall) return@launch
                            activity = VoiceCallActivity.QUIET
                            if (reconnectAttempt < 2) {
                                phase = VoiceCallPhase.RECONNECTING
                                errorLine = null
                                reconnectAttempt += 1
                            } else {
                                errorLine = t.message?.takeIf { it.isNotBlank() }
                                    ?: if (isZh) "语音连接失败，请检查网络或 Host 语音配置" else "Voice connection failed"
                                phase = VoiceCallPhase.FAILED
                            }
                        }
                    }

                    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                        scope.launch(Dispatchers.Main) {
                            if (userEndedCall) return@launch
                            activity = VoiceCallActivity.QUIET
                            if (code != 1000 && reconnectAttempt < 2) {
                                phase = VoiceCallPhase.RECONNECTING
                                reconnectAttempt += 1
                            } else if (phase != VoiceCallPhase.FAILED) {
                                phase = VoiceCallPhase.ENDING
                            }
                        }
                    }
                })
                wsRef.value = ws
            } catch (e: Throwable) {
                withContext(Dispatchers.Main) {
                    if (userEndedCall) return@withContext
                    if (reconnectAttempt < 2) {
                        phase = VoiceCallPhase.RECONNECTING
                        reconnectAttempt += 1
                    } else {
                        errorLine = e.message?.takeIf { it.isNotBlank() }
                            ?: if (isZh) "语音服务不可用" else "Voice service unavailable"
                        phase = VoiceCallPhase.FAILED
                    }
                }
            }
        }

        onDispose {
            wsJob.cancel()
            runCatching {
                wsRef.value?.send(buildJsonObject { put("type", "session.close") }.toString())
                wsRef.value?.close(1000, "Call disposed")
            }
            wsRef.value = null
            runCatching { mediaPlayerRef.value?.stop() }
            runCatching { mediaPlayerRef.value?.release() }
            mediaPlayerRef.value = null
            runCatching {
                track?.stop()
                track?.release()
            }
            audioTrackRef.value = null
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    focusRequest?.let { audioMgr?.abandonAudioFocusRequest(it) }
                }
                audioMgr?.mode = AudioManager.MODE_NORMAL
            }
        }
    }

    // Mic capture coroutine with native AEC + AGC + NS + caller-speaking activity detection
    LaunchedEffect(hasPermission, phase) {
        if (!hasPermission || phase != VoiceCallPhase.LIVE) return@LaunchedEffect
        val ws = wsRef.value ?: return@LaunchedEffect
        val sampleRate = 24_000
        runCatching {
            withContext(Dispatchers.IO) {
                streamMicPcmWithEffects(
                    sampleRate = sampleRate,
                    isMutedProvider = { isMuted },
                    onLevel = { lvl ->
                        audioLevel = lvl
                        if (!isMuted && lvl > 0.14f && activity == VoiceCallActivity.QUIET) {
                            activity = VoiceCallActivity.CALLER_SPEAKING
                        } else if ((isMuted || lvl <= 0.05f) && activity == VoiceCallActivity.CALLER_SPEAKING) {
                            activity = VoiceCallActivity.QUIET
                        }
                    }
                ) { chunk ->
                    val b64 = Base64.encodeToString(chunk, Base64.NO_WRAP)
                    val frame = buildJsonObject {
                        put("type", "input_audio_buffer.append")
                        put("audio", b64)
                    }.toString()
                    ws.send(frame)
                }
            }
        }.onFailure {
            micUnavailable = true
            audioLevel = 0f
        }
    }

    val statusSubtitleText = when {
        errorLine != null -> errorLine.orEmpty()
        phase == VoiceCallPhase.CONNECTING -> tr("正在接通…", "Connecting…")
        phase == VoiceCallPhase.RECONNECTING -> tr("网络重连中…", "Reconnecting…")
        phase == VoiceCallPhase.FAILED -> tr("连接异常", "Call failed")
        phase == VoiceCallPhase.ENDING -> tr("正在挂断…", "Ending call…")
        activity == VoiceCallActivity.AGENT_THINKING -> tr("正在思考…", "Thinking…")
        activity == VoiceCallActivity.AGENT_SPEAKING -> tr("正在回复…", "Speaking…")
        activity == VoiceCallActivity.CALLER_SPEAKING -> tr("正在倾听…", "Listening…")
        isMuted -> tr("已静音 · 聊天可滚动", "Muted · chat live")
        micUnavailable -> tr("文本语音模式", "Text voice mode")
        else -> "%02d:%02d · %s".format(elapsedSec / 60, elapsedSec % 60, tr("通话中", "Live"))
    }

    val pillBg = if (colors.isDark) Color(0xEC1B202C) else Color(0xF5FFFFFF)
    val circleBtnBg = if (colors.isDark) Color(0xFF282F3F) else Color(0xFFF3F4F6)
    val pillExpanded = showVoiceGear || showTranscriptDrawer

    // Floating Frosted Pill Dock (keeps underlying chat LazyColumn completely scrollable!)
    Surface(
        shape = RoundedCornerShape(if (pillExpanded) 26.dp else 30.dp),
        color = pillBg,
        border = BorderStroke(RokBotSize.border, if (botTint.enabled) accentColor.copy(alpha = 0.28f) else colors.border.copy(alpha = 0.85f)),
        shadowElevation = 12.dp,
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = if (pillExpanded) 6.dp else 8.dp)
        ) {
            // Row 1: [ Avatar | Dotted Waveform + Status | ⚙️ | 💬 | 🎤 | 📞 ]
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clickable {
                            haptics.tick()
                            isExpandedPage = true
                        },
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val pulseScale by animateFloatAsState(
                        targetValue = 1f + (audioLevel * 0.08f) + (if (activity == VoiceCallActivity.AGENT_SPEAKING) 0.06f else 0f),
                        label = "pill_avatar_pulse"
                    )
                    Box(
                        modifier = Modifier.size((38f * pulseScale).dp),
                        contentAlignment = Alignment.Center
                    ) {
                        AgentAvatar(
                            agent = agent,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            size = 38.dp,
                            showRunningDot = phase == VoiceCallPhase.LIVE
                        )
                    }

                    Spacer(Modifier.width(10.dp))

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        DottedVoiceWaveform(
                            phase = phase,
                            activity = activity,
                            level = audioLevel,
                            isMuted = isMuted,
                            accentColor = accentColor,
                            dotCount = 14
                        )
                        Text(
                            text = statusSubtitleText,
                            color = if (phase == VoiceCallPhase.FAILED || errorLine != null) colors.danger else colors.textSecondary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Spacer(Modifier.width(8.dp))

                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // ⚙️ Settings
                    PillCircleButton(
                        icon = Icons.Rounded.Settings,
                        contentDescription = tr("通话设置", "Call settings"),
                        active = showVoiceGear,
                        idleBg = circleBtnBg,
                        activeBg = if (botTint.enabled) accentColor else colors.textPrimary,
                        activeTint = if (botTint.enabled) onAccentColor else colors.bgCard,
                        onClick = {
                            haptics.tick()
                            val next = !showVoiceGear
                            showVoiceGear = next
                            if (next) showTranscriptDrawer = false
                        }
                    )

                    // 💬 Transcript Drawer
                    PillCircleButton(
                        icon = Icons.Rounded.ChatBubbleOutline,
                        contentDescription = tr("实时转录与对话", "Call transcript"),
                        active = showTranscriptDrawer,
                        idleBg = circleBtnBg,
                        activeBg = if (botTint.enabled) accentColor else colors.textPrimary,
                        activeTint = if (botTint.enabled) onAccentColor else colors.bgCard,
                        onClick = {
                            haptics.tick()
                            val next = !showTranscriptDrawer
                            showTranscriptDrawer = next
                            if (next) showVoiceGear = false
                        }
                    )

                    // 🎤 Mute Toggle
                    PillCircleButton(
                        icon = if (isMuted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                        contentDescription = if (isMuted) tr("取消静音", "Unmute") else tr("静音", "Mute"),
                        active = isMuted,
                        idleBg = circleBtnBg,
                        activeBg = colors.danger.copy(alpha = 0.16f),
                        activeTint = colors.danger,
                        onClick = {
                            haptics.tick()
                            isMuted = !isMuted
                        }
                    )

                    // 📞 Red Hangup
                    Surface(
                        onClick = {
                            haptics.heavyClick()
                            triggerHangup()
                        },
                        shape = CircleShape,
                        color = colors.danger,
                        modifier = Modifier.size(34.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.CallEnd,
                                contentDescription = tr("挂断", "End call"),
                                tint = Color.White,
                                modifier = Modifier.size(17.dp)
                            )
                        }
                    }
                }
            }

            // Failed call inline retry bar
            AnimatedVisibility(visible = phase == VoiceCallPhase.FAILED) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = tr("语音通话已断开", "Voice call disconnected"),
                        color = colors.danger,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Surface(
                        onClick = {
                            haptics.tick()
                            errorLine = null
                            phase = VoiceCallPhase.CONNECTING
                            reconnectAttempt += 1
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = accentColor
                    ) {
                        Text(
                            text = tr("重新连接", "Reconnect"),
                            color = onAccentColor,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
                        )
                    }
                }
            }

            // Mic permission denied banner
            AnimatedVisibility(visible = micPermissionDenied) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.danger.copy(alpha = 0.1f),
                    border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.35f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.MicOff,
                            contentDescription = null,
                            tint = colors.danger,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = tr("未授予麦克风权限，可点击设置授权", "Mic permission denied"),
                            color = colors.danger,
                            fontSize = 11.5.sp,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(
                            onClick = {
                                runCatching {
                                    context.startActivity(
                                        Intent(
                                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                            Uri.fromParts("package", context.packageName, null)
                                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    )
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                            modifier = Modifier.height(26.dp)
                        ) {
                            Text(tr("去设置", "Settings"), color = colors.danger, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            // 06c Live Transcript Drawer (clean scrollable turn log + real Voice Turn trigger)
            AnimatedVisibility(visible = showTranscriptDrawer) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    HorizontalDivider(thickness = RokBotSize.divider, color = colors.border.copy(alpha = 0.7f))
                    VoiceTranscriptListBox(
                        turns = liveTurns,
                        streamingBotLine = if (activity == VoiceCallActivity.AGENT_SPEAKING) transcriptLine else "",
                        agentName = agent.name.ifBlank { "Bot" },
                        maxHeightDp = 156,
                        isZh = isZh
                    )
                    VoiceTurnInputBar(
                        value = liveInputText,
                        onValueChange = { liveInputText = it },
                        enabled = phase == VoiceCallPhase.LIVE,
                        accentColor = accentColor,
                        onAccentColor = onAccentColor,
                        onSend = {
                            val txt = liveInputText.trim()
                            if (txt.isNotEmpty()) {
                                if (sendVoiceTextTurn(txt)) {
                                    liveInputText = ""
                                } else {
                                    Toast.makeText(context, if (isZh) "语音连接尚未就绪" else "Voice connection not ready", Toast.LENGTH_SHORT).show()
                                }
                            }
                        },
                        onPushPrompt = {
                            haptics.tick()
                            val sample = if (isZh) "你好，请简要汇报当前工作进度" else "Hi, give me a brief status update"
                            if (!sendVoiceTextTurn(sample)) {
                                Toast.makeText(context, if (isZh) "语音连接尚未就绪" else "Voice connection not ready", Toast.LENGTH_SHORT).show()
                            }
                        }
                    )
                }
            }

            // 06b Settings Drawer (Voices + Speed Preset Chips + Language + Speaker)
            AnimatedVisibility(visible = showVoiceGear) {
                VoiceSettingsPanel(
                    voices = mergedVoices,
                    loadingVoices = loadingVoiceOptions,
                    selectedVoiceId = selectedVoiceId,
                    selectedSpeed = selectedSpeed,
                    selectedLanguage = selectedLanguage,
                    isSpeaker = isSpeaker,
                    preferenceFeedback = preferenceFeedback,
                    accentColor = accentColor,
                    onSelectVoice = { vid ->
                        haptics.tick()
                        selectedVoiceId = vid
                        persistVoicePref(vid, selectedSpeed, selectedLanguage)
                    },
                    onSelectSpeed = { spd ->
                        haptics.tick()
                        selectedSpeed = spd
                        persistVoicePref(selectedVoiceId, spd, selectedLanguage)
                    },
                    onSelectLanguage = { langCode ->
                        haptics.tick()
                        selectedLanguage = langCode
                        persistVoicePref(selectedVoiceId, selectedSpeed, langCode)
                    },
                    onToggleSpeaker = {
                        haptics.tick()
                        isSpeaker = !isSpeaker
                        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                        @Suppress("DEPRECATION")
                        runCatching { am?.isSpeakerphoneOn = isSpeaker }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 290.dp)
                        .verticalScroll(rememberScrollState())
                        .padding(top = 8.dp)
                )
            }

            // Bottom drag grabber handle -> unfolds smoothly into full-screen VoiceCallPage
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        haptics.tick()
                        isExpandedPage = true
                    }
                    .pointerInput(Unit) {
                        detectVerticalDragGestures(
                            onDragEnd = {
                                if (pullDragDp > 36f) {
                                    haptics.tick()
                                    isExpandedPage = true
                                }
                                pullDragDp = 0f
                            },
                            onDragCancel = { pullDragDp = 0f },
                            onVerticalDrag = { _, dragAmount ->
                                if (dragAmount > 0) {
                                    pullDragDp += dragAmount / density
                                }
                            }
                        )
                    }
                    .padding(top = 6.dp, bottom = 2.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .width(34.dp)
                        .height(4.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(colors.textMuted.copy(alpha = 0.35f))
                )
            }
        }
    }

    // Official Phone-Call Modal Sheet (opens by default from top-right [📞], collapses cleanly to Call Pill)
    if (isExpandedPage) {
        VoiceCallExpandedPage(
            agent = agent,
            allAgents = allAgents,
            gatewayUrl = gatewayUrl,
            phase = phase,
            activity = activity,
            elapsedSec = elapsedSec,
            audioLevel = audioLevel,
            isMuted = isMuted,
            isSpeaker = isSpeaker,
            statusSubtitle = statusSubtitleText,
            liveTurns = liveTurns,
            streamingBotLine = if (activity == VoiceCallActivity.AGENT_SPEAKING) transcriptLine else "",
            liveInputText = liveInputText,
            onLiveInputChange = { liveInputText = it },
            onSendTextTurn = {
                val txt = liveInputText.trim()
                if (txt.isNotEmpty() && sendVoiceTextTurn(txt)) {
                    liveInputText = ""
                }
            },
            onPushPrompt = {
                haptics.tick()
                val sample = if (isZh) "你好，请简要汇报当前工作进度" else "Hi, give me a brief status update"
                sendVoiceTextTurn(sample)
            },
            onReconnect = {
                haptics.tick()
                errorLine = null
                phase = VoiceCallPhase.CONNECTING
                reconnectAttempt += 1
            },
            voices = mergedVoices,
            loadingVoices = loadingVoiceOptions,
            selectedVoiceId = selectedVoiceId,
            selectedSpeed = selectedSpeed,
            selectedLanguage = selectedLanguage,
            preferenceFeedback = preferenceFeedback,
            onSelectVoice = { vid ->
                haptics.tick()
                selectedVoiceId = vid
                persistVoicePref(vid, selectedSpeed, selectedLanguage)
            },
            onSelectSpeed = { spd ->
                haptics.tick()
                selectedSpeed = spd
                persistVoicePref(selectedVoiceId, spd, selectedLanguage)
            },
            onSelectLanguage = { langCode ->
                haptics.tick()
                selectedLanguage = langCode
                persistVoicePref(selectedVoiceId, selectedSpeed, langCode)
            },
            onToggleMute = {
                haptics.tick()
                isMuted = !isMuted
            },
            onToggleSpeaker = {
                haptics.tick()
                isSpeaker = !isSpeaker
                val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                @Suppress("DEPRECATION")
                runCatching { am?.isSpeakerphoneOn = isSpeaker }
            },
            onCollapse = {
                haptics.tick()
                isExpandedPage = false
            },
            onHangup = {
                haptics.heavyClick()
                triggerHangup()
            },
            accentColor = accentColor,
            onAccentColor = onAccentColor
        )
    }

    // Optional Post-Call Feedback Sheet (`VoiceCallFeedbackSheet`)
    if (showFeedbackSheet) {
        ModalBottomSheet(
            onDismissRequest = {
                showFeedbackSheet = false
                latestOnDismiss()
            },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text(
                    text = tr("通话已结束 · 音质如何？", "Call ended · How was the audio?"),
                    color = colors.textPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = tr("通话时长 %02d:%02d · %d 条对话", "Duration %02d:%02d · %d turns")
                        .format(elapsedSec / 60, elapsedSec % 60, liveTurns.size),
                    color = colors.textSecondary,
                    fontSize = 12.5.sp
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.padding(vertical = 4.dp)
                ) {
                    Surface(
                        onClick = {
                            haptics.tick()
                            feedbackSubmitted = true
                            showFeedbackSheet = false
                            Toast.makeText(context, if (isZh) "感谢反馈" else "Thanks for your feedback", Toast.LENGTH_SHORT).show()
                            latestOnDismiss()
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Rounded.ThumbUp, contentDescription = null, tint = colors.success, modifier = Modifier.size(18.dp))
                            Text(tr("清晰流畅", "Great"), color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                    Surface(
                        onClick = {
                            haptics.tick()
                            feedbackSubmitted = true
                            showFeedbackSheet = false
                            Toast.makeText(context, if (isZh) "已记录问题反馈" else "Feedback noted", Toast.LENGTH_SHORT).show()
                            latestOnDismiss()
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Rounded.ThumbDown, contentDescription = null, tint = colors.danger, modifier = Modifier.size(18.dp))
                            Text(tr("有待改进", "Issues"), color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                }
                TextButton(
                    onClick = {
                        showFeedbackSheet = false
                        latestOnDismiss()
                    }
                ) {
                    Text(tr("跳过", "Skip"), color = colors.textMuted, fontSize = 13.sp)
                }
            }
        }
    }
}

@Composable
private fun DottedVoiceWaveform(
    phase: VoiceCallPhase,
    activity: VoiceCallActivity,
    level: Float,
    isMuted: Boolean,
    accentColor: Color,
    dotCount: Int = 14
) {
    val colors = RokBotPalette
    val transition = rememberInfiniteTransition(label = "dotted_wave")
    val animPhase by transition.animateFloat(
        initialValue = 0f,
        targetValue = (2f * Math.PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(
                durationMillis = when (activity) {
                    VoiceCallActivity.AGENT_SPEAKING -> 700
                    VoiceCallActivity.AGENT_THINKING -> 950
                    VoiceCallActivity.CALLER_SPEAKING -> 800
                    VoiceCallActivity.QUIET -> 1600
                },
                easing = LinearEasing
            ),
            repeatMode = RepeatMode.Restart
        ),
        label = "dotted_wave_phase"
    )

    val dotColor = when {
        phase == VoiceCallPhase.FAILED -> colors.danger
        phase == VoiceCallPhase.RECONNECTING -> Color(0xFFF59E0B)
        isMuted && activity != VoiceCallActivity.AGENT_SPEAKING -> colors.textMuted.copy(alpha = 0.45f)
        activity == VoiceCallActivity.AGENT_SPEAKING -> accentColor
        activity == VoiceCallActivity.CALLER_SPEAKING -> colors.success
        activity == VoiceCallActivity.AGENT_THINKING -> accentColor.copy(alpha = 0.78f)
        phase == VoiceCallPhase.LIVE -> accentColor.copy(alpha = 0.55f)
        else -> colors.textMuted.copy(alpha = 0.5f)
    }

    Row(
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.height(28.dp)
    ) {
        for (i in 0 until dotCount) {
            val wave = (sin(animPhase + i * 0.65f) + 1f) * 0.5f
            val targetSize = when {
                phase == VoiceCallPhase.FAILED || (isMuted && activity != VoiceCallActivity.AGENT_SPEAKING) -> 3.0f
                activity == VoiceCallActivity.AGENT_SPEAKING -> 3.0f + 25.0f * wave
                activity == VoiceCallActivity.CALLER_SPEAKING -> 3.0f + 24.0f * maxOf(level, 0.35f) * (0.35f + 0.65f * wave)
                activity == VoiceCallActivity.AGENT_THINKING -> 3.0f + 10.0f * wave
                phase == VoiceCallPhase.CONNECTING || phase == VoiceCallPhase.RECONNECTING -> 3.0f + 7.0f * wave
                else -> 3.0f + 3.0f * wave
            }.coerceIn(3.0f, 28.0f)
            val dotDp by animateDpAsState(targetValue = targetSize.dp, label = "dot_$i")
            Box(
                modifier = Modifier
                    .size(width = 3.dp, height = dotDp)
                    .clip(CircleShape)
                    .background(dotColor)
            )
        }
    }
}

@Composable
private fun PillCircleButton(
    icon: ImageVector,
    contentDescription: String,
    active: Boolean,
    idleBg: Color,
    activeBg: Color,
    activeTint: Color,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (active) activeBg else idleBg,
        modifier = Modifier.size(34.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDescription,
                tint = if (active) activeTint else colors.textPrimary,
                modifier = Modifier.size(16.dp)
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VoiceSettingsPanel(
    voices: List<VoiceOption>,
    loadingVoices: Boolean,
    selectedVoiceId: String?,
    selectedSpeed: Float,
    selectedLanguage: String,
    isSpeaker: Boolean,
    preferenceFeedback: String?,
    accentColor: Color,
    onSelectVoice: (String?) -> Unit,
    onSelectSpeed: (Float) -> Unit,
    onSelectLanguage: (String) -> Unit,
    onToggleSpeaker: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
        HorizontalDivider(thickness = RokBotSize.divider, color = colors.border.copy(alpha = 0.7f))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = tr("通话设置", "Call settings"),
                color = colors.textPrimary,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.SemiBold
            )
            Surface(
                onClick = onToggleSpeaker,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgSurface2,
                border = BorderStroke(RokBotSize.border, colors.border)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(
                        imageVector = if (isSpeaker) Icons.Rounded.VolumeUp else Icons.Rounded.Hearing,
                        contentDescription = null,
                        tint = colors.textPrimary,
                        modifier = Modifier.size(13.dp)
                    )
                    Text(
                        text = if (isSpeaker) tr("扬声器", "Speaker") else tr("听筒", "Earpiece"),
                        color = colors.textPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
        }

        // Language selector (wrapping FlowRow so all 8 presets stay visible without clipping)
        Text(
            text = tr("语言", "Language"),
            color = colors.textSecondary,
            fontSize = 11.5.sp
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            VOICE_LANGUAGES.forEach { lang ->
                VoicePillChip(
                    label = if (isZh) lang.zhLabel else lang.enLabel,
                    selected = selectedLanguage == lang.code,
                    accentColor = accentColor,
                    onClick = { onSelectLanguage(lang.code) }
                )
            }
        }

        // Voice selector
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = tr("音色", "Voice"),
                color = colors.textSecondary,
                fontSize = 11.5.sp
            )
            if (loadingVoices) {
                CircularProgressIndicator(modifier = Modifier.size(11.dp), strokeWidth = 1.5.dp, color = accentColor)
            }
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            VoicePillChip(
                label = tr("自动（按 Bot 匹配）", "Auto (match Bot)"),
                selected = selectedVoiceId == null,
                accentColor = accentColor,
                onClick = { onSelectVoice(null) }
            )
            voices.forEach { v ->
                VoicePillChip(
                    label = v.name.ifBlank { v.id },
                    selected = selectedVoiceId == v.id,
                    accentColor = accentColor,
                    onClick = { onSelectVoice(v.id) }
                )
            }
        }

        // Speed preset chips (0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x)
        Text(
            text = tr("语速", "Speed"),
            color = colors.textSecondary,
            fontSize = 11.5.sp
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            VOICE_SPEED_PRESETS.forEach { preset ->
                val isSelected = abs(selectedSpeed - preset) < 0.04f
                VoicePillChip(
                    label = formatSpeedLabel(preset),
                    selected = isSelected,
                    accentColor = accentColor,
                    onClick = { onSelectSpeed(preset) }
                )
            }
        }

        Text(
            text = preferenceFeedback ?: tr(
                "设置按 Bot 保存，通话中更改从下一句回复开始生效。",
                "Saved per Bot. Changes apply starting from the next reply."
            ),
            color = if (preferenceFeedback != null) accentColor else colors.textMuted,
            fontSize = 11.sp
        )
    }
}

@Composable
private fun VoiceTranscriptListBox(
    turns: List<LiveVoiceTurn>,
    streamingBotLine: String,
    agentName: String,
    maxHeightDp: Int,
    isZh: Boolean
) {
    val colors = RokBotPalette
    val listState = rememberLazyListState()
    LaunchedEffect(turns.size, streamingBotLine) {
        if (turns.isNotEmpty()) {
            runCatching { listState.animateScrollToItem(turns.size - 1) }
        }
    }

    if (turns.isEmpty() && streamingBotLine.isBlank()) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 14.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = if (isZh) "尚未转录到任何语音" else "No speech transcribed yet",
                color = colors.textMuted,
                fontSize = 12.5.sp
            )
        }
    } else {
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = maxHeightDp.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            items(turns, key = { it.id }) { t ->
                val isUser = t.role == "user"
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start
                ) {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = if (isUser) colors.userBubble else colors.bgSurface2,
                        modifier = Modifier.widthIn(max = 260.dp)
                    ) {
                        Text(
                            text = (if (isUser) (if (isZh) "你：" else "You: ") else "$agentName: ") + t.text,
                            color = if (isUser) colors.userBubbleText else colors.textPrimary,
                            fontSize = 12.5.sp,
                            lineHeight = 17.sp,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }
            if (streamingBotLine.isNotBlank()) {
                item(key = "streaming_bot") {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Start) {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.bgSurface2,
                            modifier = Modifier.widthIn(max = 260.dp)
                        ) {
                            Text(
                                text = "$agentName: $streamingBotLine",
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                lineHeight = 17.sp,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun VoiceTurnInputBar(
    value: String,
    onValueChange: (String) -> Unit,
    enabled: Boolean,
    accentColor: Color,
    onAccentColor: Color,
    onSend: () -> Unit,
    onPushPrompt: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Surface(
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = colors.bgSurface2,
            border = BorderStroke(RokBotSize.border, colors.border),
            modifier = Modifier
                .weight(1f)
                .height(34.dp)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.CenterStart
            ) {
                if (value.isEmpty()) {
                    Text(
                        text = tr("输入语音内容并发送…", "Type to speak in call…"),
                        color = colors.textMuted,
                        fontSize = 12.sp,
                        maxLines = 1
                    )
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    singleLine = true,
                    textStyle = TextStyle(color = colors.textPrimary, fontSize = 12.5.sp),
                    cursorBrush = SolidColor(accentColor),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        Surface(
            onClick = if (value.isNotBlank()) onSend else onPushPrompt,
            enabled = enabled,
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = if (enabled) accentColor else colors.bgSurface2
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Icon(
                    imageVector = if (value.isNotBlank()) Icons.AutoMirrored.Rounded.Send else Icons.Rounded.RecordVoiceOver,
                    contentDescription = null,
                    tint = if (enabled) onAccentColor else colors.textMuted,
                    modifier = Modifier.size(14.dp)
                )
                Text(
                    text = if (value.isNotBlank()) tr("发送", "Send") else tr("发言", "Speak"),
                    color = if (enabled) onAccentColor else colors.textMuted,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}

@Composable
private fun VoiceCallExpandedPage(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    phase: VoiceCallPhase,
    activity: VoiceCallActivity,
    elapsedSec: Int,
    audioLevel: Float,
    isMuted: Boolean,
    isSpeaker: Boolean,
    statusSubtitle: String,
    liveTurns: List<LiveVoiceTurn>,
    streamingBotLine: String,
    liveInputText: String,
    onLiveInputChange: (String) -> Unit,
    onSendTextTurn: () -> Unit,
    onPushPrompt: () -> Unit,
    onReconnect: () -> Unit,
    voices: List<VoiceOption>,
    loadingVoices: Boolean,
    selectedVoiceId: String?,
    selectedSpeed: Float,
    selectedLanguage: String,
    preferenceFeedback: String?,
    onSelectVoice: (String?) -> Unit,
    onSelectSpeed: (Float) -> Unit,
    onSelectLanguage: (String) -> Unit,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit,
    onCollapse: () -> Unit,
    onHangup: () -> Unit,
    accentColor: Color,
    onAccentColor: Color
) {
    val isZh = LocalIsChinese.current
    var showInlineSettings by remember { mutableStateOf(false) }
    var showCaptions by remember { mutableStateOf(true) }

    val stateChipColor = when {
        phase == VoiceCallPhase.FAILED -> Color(0xFFEF4444)
        phase == VoiceCallPhase.RECONNECTING -> Color(0xFFF59E0B)
        phase == VoiceCallPhase.CONNECTING -> Color(0xFF60A5FA)
        activity == VoiceCallActivity.AGENT_SPEAKING -> accentColor
        activity == VoiceCallActivity.CALLER_SPEAKING -> Color(0xFF34D399)
        else -> Color(0xFF22C55E)
    }
    val stateChipLabel = when {
        phase == VoiceCallPhase.CONNECTING -> tr("连接中", "Connecting")
        phase == VoiceCallPhase.RECONNECTING -> tr("重连中", "Reconnecting")
        phase == VoiceCallPhase.FAILED -> tr("已断开", "Disconnected")
        phase == VoiceCallPhase.ENDING -> tr("结束中", "Ending")
        activity == VoiceCallActivity.AGENT_SPEAKING -> tr("回复中", "Speaking")
        activity == VoiceCallActivity.AGENT_THINKING -> tr("思考中", "Thinking")
        activity == VoiceCallActivity.CALLER_SPEAKING -> tr("聆听中", "Listening")
        isMuted -> tr("已静音", "Muted")
        else -> tr("通话中", "On Call")
    }

    val acousticTransition = rememberInfiniteTransition(label = "phone_call_rings")
    val ringPulse by acousticTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(
                durationMillis = when (activity) {
                    VoiceCallActivity.AGENT_SPEAKING -> 1400
                    VoiceCallActivity.CALLER_SPEAKING -> 1200
                    VoiceCallActivity.AGENT_THINKING -> 1800
                    VoiceCallActivity.QUIET -> 2800
                },
                easing = LinearEasing
            ),
            repeatMode = RepeatMode.Restart
        ),
        label = "ring_pulse"
    )
    val orbBreath by acousticTransition.animateFloat(
        initialValue = 0.985f,
        targetValue = 1.035f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "orb_breath"
    )
    val reactiveScale by animateFloatAsState(
        targetValue = orbBreath + (audioLevel * 0.10f) + (if (activity == VoiceCallActivity.AGENT_SPEAKING) 0.05f else 0f),
        animationSpec = RokBotMotion.dampedFloatSpring,
        label = "orb_reactive_scale"
    )

    Dialog(
        onDismissRequest = onCollapse,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        CompositionLocalProvider(LocalRokBotColors provides DarkRokBotColors) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                Color(0xF5111623),
                                Color(0xF70B0E16),
                                Color(0xFA080A10)
                            )
                        )
                    )
            ) {
                // Subtle ambient glow behind the centered 116.dp Bot Orb
                Canvas(modifier = Modifier.fillMaxSize()) {
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(
                                accentColor.copy(alpha = if (activity == VoiceCallActivity.AGENT_SPEAKING) 0.24f else 0.14f),
                                Color.Transparent
                            ),
                            center = Offset(size.width * 0.5f, size.height * 0.30f),
                            radius = size.minDimension * 0.55f
                        ),
                        center = Offset(size.width * 0.5f, size.height * 0.30f),
                        radius = size.minDimension * 0.55f
                    )
                }

                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .statusBarsPadding()
                        .navigationBarsPadding()
                        .imePadding()
                ) {
                    // Top Bar: [⌄] collapse-to-pill | live call timer + state chip | [⚙️] voice/speed selector
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            onClick = onCollapse,
                            shape = CircleShape,
                            color = Color(0x1FFFFFFF),
                            border = BorderStroke(RokBotSize.border, Color(0x2EFFFFFF)),
                            modifier = Modifier.size(42.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Rounded.KeyboardArrowDown,
                                    contentDescription = tr("收起为悬浮条", "Collapse to pill"),
                                    tint = Color.White,
                                    modifier = Modifier.size(24.dp)
                                )
                            }
                        }

                        Spacer(Modifier.weight(1f))

                        Surface(
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = Color(0x1EFFFFFF),
                            border = BorderStroke(RokBotSize.border, Color(0x2BFFFFFF))
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(stateChipColor)
                                )
                                Text(
                                    text = "%02d:%02d".format(elapsedSec / 60, elapsedSec % 60),
                                    color = Color.White,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = "· $stateChipLabel",
                                    color = Color(0xFFD1D5DB),
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                        }

                        Spacer(Modifier.weight(1f))

                        Surface(
                            onClick = { showInlineSettings = !showInlineSettings },
                            shape = CircleShape,
                            color = if (showInlineSettings) accentColor else Color(0x1FFFFFFF),
                            border = BorderStroke(
                                RokBotSize.border,
                                if (showInlineSettings) accentColor else Color(0x2EFFFFFF)
                            ),
                            modifier = Modifier.size(42.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Rounded.Settings,
                                    contentDescription = tr("音色与语速设置", "Voice and speed settings"),
                                    tint = if (showInlineSettings) onAccentColor else Color.White,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                    }

                    // Voice & Speed selector drawer
                    AnimatedVisibility(visible = showInlineSettings) {
                        Surface(
                            shape = RoundedCornerShape(20.dp),
                            color = Color(0xFF171C28),
                            border = BorderStroke(RokBotSize.border, Color(0x33FFFFFF)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 4.dp)
                        ) {
                            VoiceSettingsPanel(
                                voices = voices,
                                loadingVoices = loadingVoices,
                                selectedVoiceId = selectedVoiceId,
                                selectedSpeed = selectedSpeed,
                                selectedLanguage = selectedLanguage,
                                isSpeaker = isSpeaker,
                                preferenceFeedback = preferenceFeedback,
                                accentColor = accentColor,
                                onSelectVoice = onSelectVoice,
                                onSelectSpeed = onSelectSpeed,
                                onSelectLanguage = onSelectLanguage,
                                onToggleSpeaker = onToggleSpeaker,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 260.dp)
                                    .verticalScroll(rememberScrollState())
                                    .padding(14.dp)
                            )
                        }
                    }

                    // Centered 116.dp breathing Bot Orb with reactive concentric acoustic rings + Bot name
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 8.dp, bottom = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier.size(196.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            val ringColor = when {
                                phase == VoiceCallPhase.FAILED -> Color(0xFFEF4444)
                                activity == VoiceCallActivity.CALLER_SPEAKING -> Color(0xFF34D399)
                                else -> accentColor
                            }
                            val energyBoost = when {
                                phase == VoiceCallPhase.FAILED -> 0.0f
                                activity == VoiceCallActivity.AGENT_SPEAKING -> 0.85f
                                activity == VoiceCallActivity.CALLER_SPEAKING -> maxOf(audioLevel, 0.45f)
                                activity == VoiceCallActivity.AGENT_THINKING -> 0.45f
                                else -> 0.20f
                            }
                            Canvas(modifier = Modifier.fillMaxSize()) {
                                val baseRadius = 58.dp.toPx()
                                val maxRadius = size.minDimension * 0.48f
                                for (ringIdx in 0 until 3) {
                                    val t = (ringPulse + ringIdx / 3f) % 1f
                                    val radius = baseRadius + (maxRadius - baseRadius) * t * (0.55f + 0.45f * energyBoost)
                                    val alpha = (1f - t) * (0.45f * energyBoost + 0.08f)
                                    drawCircle(
                                        color = ringColor.copy(alpha = alpha.coerceIn(0.02f, 0.55f)),
                                        radius = radius,
                                        style = Stroke(width = (2.2f - ringIdx * 0.35f).dp.toPx())
                                    )
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .size(116.dp)
                                    .scale(reactiveScale),
                                contentAlignment = Alignment.Center
                            ) {
                                AgentAvatar(
                                    agent = agent,
                                    allAgents = allAgents,
                                    gatewayUrl = gatewayUrl,
                                    size = 116.dp,
                                    showRunningDot = phase == VoiceCallPhase.LIVE
                                )
                            }
                        }

                        Text(
                            text = agent.name.ifBlank { agent.id },
                            color = Color.White,
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )

                        DottedVoiceWaveform(
                            phase = phase,
                            activity = activity,
                            level = audioLevel,
                            isMuted = isMuted,
                            accentColor = accentColor,
                            dotCount = 16
                        )

                        Text(
                            text = statusSubtitle,
                            color = if (phase == VoiceCallPhase.FAILED) Color(0xFFF87171) else Color(0xFFB4BAC6),
                            fontSize = 12.5.sp
                        )

                        if (phase == VoiceCallPhase.FAILED) {
                            Surface(
                                onClick = onReconnect,
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                color = accentColor
                            ) {
                                Text(
                                    text = tr("重新连接", "Reconnect"),
                                    color = onAccentColor,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }

                    // Rolling Captions + In-Call Text Input
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp),
                        contentAlignment = Alignment.BottomCenter
                    ) {
                        androidx.compose.animation.AnimatedVisibility(
                            visible = showCaptions,
                            modifier = Modifier.fillMaxSize()
                        ) {
                            Surface(
                                shape = RoundedCornerShape(20.dp),
                                color = Color(0x14FFFFFF),
                                border = BorderStroke(RokBotSize.border, Color(0x22FFFFFF)),
                                modifier = Modifier.fillMaxSize()
                            ) {
                                Box(modifier = Modifier.padding(10.dp)) {
                                    VoiceTranscriptListBox(
                                        turns = liveTurns,
                                        streamingBotLine = streamingBotLine,
                                        agentName = agent.name.ifBlank { "Bot" },
                                        maxHeightDp = 600,
                                        isZh = isZh
                                    )
                                }
                            }
                        }
                    }

                    Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                        VoiceTurnInputBar(
                            value = liveInputText,
                            onValueChange = onLiveInputChange,
                            enabled = phase == VoiceCallPhase.LIVE,
                            accentColor = accentColor,
                            onAccentColor = onAccentColor,
                            onSend = onSendTextTurn,
                            onPushPrompt = onPushPrompt
                        )
                    }

                    // Bottom 4-Button Phone Call Dock: [🎤 静音] [🔊 扬声器] [💬 字幕] [🔴 📞 挂断]
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 24.dp, vertical = 14.dp),
                        horizontalArrangement = Arrangement.SpaceEvenly,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        ToolbarCircleAction(
                            icon = if (isMuted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                            label = if (isMuted) tr("取消静音", "Unmute") else tr("静音", "Mute"),
                            active = isMuted,
                            activeBg = Color(0x33EF4444),
                            activeTint = Color(0xFFF87171),
                            onClick = onToggleMute
                        )
                        ToolbarCircleAction(
                            icon = if (isSpeaker) Icons.Rounded.VolumeUp else Icons.Rounded.Hearing,
                            label = if (isSpeaker) tr("扬声器", "Speaker") else tr("听筒", "Earpiece"),
                            active = isSpeaker,
                            activeBg = accentColor,
                            activeTint = onAccentColor,
                            onClick = onToggleSpeaker
                        )
                        ToolbarCircleAction(
                            icon = Icons.Rounded.ChatBubbleOutline,
                            label = tr("字幕", "Captions"),
                            active = showCaptions,
                            activeBg = accentColor,
                            activeTint = onAccentColor,
                            onClick = { showCaptions = !showCaptions }
                        )
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Surface(
                                onClick = onHangup,
                                shape = CircleShape,
                                color = Color(0xFFEF4444),
                                modifier = Modifier.size(54.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.CallEnd,
                                        contentDescription = tr("挂断", "Hang up"),
                                        tint = Color.White,
                                        modifier = Modifier.size(25.dp)
                                    )
                                }
                            }
                            Text(tr("挂断", "End"), color = Color(0xFFD1D5DB), fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ToolbarCircleAction(
    icon: ImageVector,
    label: String,
    active: Boolean,
    activeBg: Color,
    activeTint: Color,
    onClick: () -> Unit
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Surface(
            onClick = onClick,
            shape = CircleShape,
            color = if (active) activeBg else Color(0x1FFFFFFF),
            border = BorderStroke(RokBotSize.border, if (active) activeBg else Color(0x2EFFFFFF)),
            modifier = Modifier.size(54.dp)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = icon,
                    contentDescription = label,
                    tint = if (active) activeTint else Color.White,
                    modifier = Modifier.size(23.dp)
                )
            }
        }
        Text(label, color = Color(0xFFD1D5DB), fontSize = 11.sp)
    }
}

@Composable
private fun VoicePillChip(
    label: String,
    selected: Boolean,
    accentColor: Color,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(RokBotRadius.pill),
        color = if (selected) accentColor.copy(alpha = 0.14f) else colors.bgCard,
        border = BorderStroke(
            width = if (selected) 1.5.dp else RokBotSize.border,
            color = if (selected) accentColor else colors.border
        )
    ) {
        Text(
            text = label,
            color = if (selected) accentColor else colors.textPrimary,
            fontSize = 12.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 5.dp)
        )
    }
}

private fun formatSpeedLabel(speed: Float): String {
    val rounded = (speed * 100f).roundToInt()
    return when {
        rounded == 100 -> "1×"
        rounded == 200 -> "2×"
        rounded % 10 == 0 -> "%.1f×".format(speed)
        else -> "%.2f×".format(speed)
    }
}

@SuppressLint("MissingPermission")
private suspend fun streamMicPcmWithEffects(
    sampleRate: Int,
    isMutedProvider: () -> Boolean,
    onLevel: (Float) -> Unit,
    onChunk: (ByteArray) -> Unit
) {
    val minBuf = AudioRecord.getMinBufferSize(
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT
    )
    if (minBuf <= 0) error("AudioRecord unsupported")
    val recorder = AudioRecord(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION,
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(minBuf, sampleRate / 2)
    )
    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
        recorder.release()
        error("AudioRecord failed to initialize")
    }

    val sessionId = recorder.audioSessionId
    val aec = runCatching {
        if (AcousticEchoCanceler.isAvailable()) {
            AcousticEchoCanceler.create(sessionId)?.apply { enabled = true }
        } else null
    }.getOrNull()
    val agc = runCatching {
        if (AutomaticGainControl.isAvailable()) {
            AutomaticGainControl.create(sessionId)?.apply { enabled = true }
        } else null
    }.getOrNull()
    val ns = runCatching {
        if (NoiseSuppressor.isAvailable()) {
            NoiseSuppressor.create(sessionId)?.apply { enabled = true }
        } else null
    }.getOrNull()

    val chunkBytes = ByteArray(sampleRate / 10 * 2) // 100ms PCM16
    try {
        recorder.startRecording()
        while (kotlinx.coroutines.currentCoroutineContext().isActive) {
            val read = recorder.read(chunkBytes, 0, chunkBytes.size)
            if (read > 0 && !isMutedProvider()) {
                var peak = 0
                var i = 0
                while (i + 1 < read) {
                    val sample = ((chunkBytes[i + 1].toInt() shl 8) or (chunkBytes[i].toInt() and 0xFF)).toShort().toInt()
                    peak = maxOf(peak, abs(sample))
                    i += 2
                }
                onLevel((peak / 32768f).coerceIn(0f, 1f))
                onChunk(if (read == chunkBytes.size) chunkBytes.copyOf() else chunkBytes.copyOf(read))
            } else {
                onLevel(0f)
                delay(40L)
            }
        }
    } finally {
        runCatching { aec?.release() }
        runCatching { agc?.release() }
        runCatching { ns?.release() }
        runCatching {
            recorder.stop()
            recorder.release()
        }
    }
}
