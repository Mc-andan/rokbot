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
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.VoiceOptionsResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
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
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Floating compact Voice Call dock pinned below ChatTopBar over the live conversation.
 *
 * Round 7 enhancements:
 * - Persists per-Bot `{ id, speed }` locally via `ChatRepository` (0.5..2.0 step 0.1) and passes
 *   saved preference to `createVoiceSessionWithPreference`.
 * - Removes fake hardcoded fallback voices; shows accurate admin hint when `options.voices` is empty.
 * - Attaches native `AcousticEchoCanceler`, `AutomaticGainControl`, `NoiseSuppressor` to `AudioRecord`.
 * - Acquires `AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE` and manages `VoiceCallService` foreground mic notification.
 * - Flushes `AudioTrack` immediately and sends `response.cancel` + `conversation.item.truncate` on barge-in.
 */
@OptIn(ExperimentalLayoutApi::class)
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

    val savedPref = remember(agent.id) { repository.getBotVoicePreference(agent.id) }
    var callState by remember { mutableStateOf("connecting") }
    var transcriptLine by remember { mutableStateOf("") }
    var userSubtitleLine by remember { mutableStateOf("") }
    var errorLine by remember { mutableStateOf<String?>(null) }
    var isMuted by remember { mutableStateOf(false) }
    var isSpeaker by remember { mutableStateOf(true) }
    var elapsedSec by remember { mutableIntStateOf(0) }
    var audioLevel by remember { mutableFloatStateOf(0f) }
    var botSpeaking by remember { mutableStateOf(false) }
    var showVoiceGear by remember { mutableStateOf(false) }
    var showVoiceSubtitleDrawer by remember { mutableStateOf(false) }
    var voiceOptions by remember { mutableStateOf<VoiceOptionsResponse?>(null) }
    var loadingVoiceOptions by remember { mutableStateOf(false) }
    var selectedVoiceId by remember(agent.id) { mutableStateOf(savedPref?.resolvedId) }
    var selectedSpeed by remember(agent.id) {
        mutableFloatStateOf((savedPref?.speed ?: 1.0f).coerceIn(0.5f, 2.0f))
    }
    var preferenceFeedback by remember { mutableStateOf<String?>(null) }

    val wsRef = remember { mutableStateOf<WebSocket?>(null) }
    val audioTrackRef = remember { mutableStateOf<AudioTrack?>(null) }
    val currentResponseItemIdRef = remember { mutableStateOf<String?>(null) }
    val playedAudioBytesRef = remember { mutableLongStateOf(0L) }
    val latestOnDismiss by rememberUpdatedState(onDismiss)

    fun persistVoicePref(voiceId: String?, speed: Float) {
        val snappedSpeed = ((speed * 10f).roundToInt() / 10f).coerceIn(0.5f, 2.0f)
        repository.saveBotVoicePreference(agent.id, voiceId, snappedSpeed)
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
        if (callState != "connected") return false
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
            botSpeaking = true
        }
        return okCreate && okResp
    }

    // Expose live voice turn sender to ChatScreen so the Composer can send voice turns during a call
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
                scope.launch(Dispatchers.Main) { latestOnDismiss() }
            }
        })
        if (hasPermission) {
            VoiceCallService.start(context, agent.name.ifBlank { agent.id })
        }
        onDispose {
            VoiceCallService.stop(context)
        }
    }

    LaunchedEffect(isMuted, callState, hasPermission) {
        if (hasPermission && callState == "connected") {
            val status = if (isMuted) {
                if (isZh) "麦克风已静音" else "Microphone muted"
            } else {
                if (isZh) "实时语音通话中" else "Voice call active"
            }
            VoiceCallService.updateStatus(context, agent.name.ifBlank { agent.id }, status, isMuted)
        }
    }

    LaunchedEffect(callState) {
        if (callState == "connected") {
            while (isActive) {
                delay(1000L)
                elapsedSec++
            }
        }
    }

    // WebSocket + AudioFocus + playback session lifecycle
    DisposableEffect(agent.id) {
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
            audioMgr?.isSpeakerphoneOn = true
        }

        val wsJob = scope.launch(Dispatchers.IO) {
            try {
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
                        callState = "connected"
                        errorLine = null
                    }

                    override fun onMessage(webSocket: WebSocket, text: String) {
                        runCatching {
                            val obj = Json.parseToJsonElement(text).jsonObject
                            val type = obj["type"]?.jsonPrimitive?.contentOrNull.orEmpty()
                            when (type) {
                                "session.created", "session.updated" -> {
                                    callState = "connected"
                                    errorLine = null
                                }
                                "input_audio_buffer.speech_started" -> {
                                    // Barge-in: flush stale AudioTrack buffer immediately and truncate active assistant turn
                                    if (botSpeaking || playedAudioBytesRef.longValue > 0L) {
                                        runCatching {
                                            track?.pause()
                                            track?.flush()
                                            track?.play()
                                        }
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
                                        playedAudioBytesRef.longValue = 0L
                                        currentResponseItemIdRef.value = null
                                        botSpeaking = false
                                    }
                                }
                                "conversation.item.input_audio_transcription.completed" -> {
                                    val trText = obj["transcript"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                    if (trText.isNotBlank()) userSubtitleLine = trText
                                }
                                "response.output_item.added" -> {
                                    val itemObj = obj["item"] as? JsonObject
                                    val id = itemObj?.get("id")?.jsonPrimitive?.contentOrNull
                                    if (!id.isNullOrBlank()) {
                                        currentResponseItemIdRef.value = id
                                    }
                                }
                                "response.audio.delta" -> {
                                    botSpeaking = true
                                    val itemId = obj["item_id"]?.jsonPrimitive?.contentOrNull
                                    if (!itemId.isNullOrBlank()) currentResponseItemIdRef.value = itemId
                                    val b64 = obj["delta"]?.jsonPrimitive?.contentOrNull ?: return@runCatching
                                    val pcm = Base64.decode(b64, Base64.DEFAULT)
                                    val written = runCatching { track?.write(pcm, 0, pcm.size) ?: 0 }.getOrDefault(0)
                                    if (written > 0) playedAudioBytesRef.longValue += written.toLong()
                                }
                                "response.audio_transcript.delta", "response.text.delta" -> {
                                    botSpeaking = true
                                    val delta = obj["delta"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                    transcriptLine += delta
                                }
                                "response.created" -> {
                                    transcriptLine = ""
                                    playedAudioBytesRef.longValue = 0L
                                    currentResponseItemIdRef.value = null
                                    botSpeaking = true
                                }
                                "response.audio.done", "response.done" -> {
                                    botSpeaking = false
                                }
                                "error" -> {
                                    botSpeaking = false
                                    errorLine = obj["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull
                                        ?: if (isZh) "语音服务异常，请重试" else "Voice service error"
                                }
                            }
                        }
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        botSpeaking = false
                        errorLine = t.message?.takeIf { it.isNotBlank() }
                            ?: if (isZh) "语音连接失败，请检查网络或 Host 语音配置" else "Voice connection failed"
                        callState = "error"
                    }

                    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                        botSpeaking = false
                        callState = "closed"
                    }
                })
                wsRef.value = ws
            } catch (e: Throwable) {
                errorLine = e.message?.takeIf { it.isNotBlank() }
                    ?: if (isZh) "语音服务不可用" else "Voice service unavailable"
                callState = "error"
            }
        }

        onDispose {
            wsJob.cancel()
            runCatching {
                wsRef.value?.send(buildJsonObject { put("type", "session.close") }.toString())
                wsRef.value?.close(1000, "User ended call")
            }
            wsRef.value = null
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

    // Separate mic capture coroutine with native AEC + AGC + NS
    LaunchedEffect(hasPermission, callState) {
        if (!hasPermission || callState != "connected") return@LaunchedEffect
        val ws = wsRef.value ?: return@LaunchedEffect
        val sampleRate = 24_000
        runCatching {
            withContext(Dispatchers.IO) {
                streamMicPcmWithEffects(sampleRate, isMutedProvider = { isMuted }, onLevel = { audioLevel = it }) { chunk ->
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

    Surface(
        shape = RoundedCornerShape(22.dp),
        color = colors.bgCard.copy(alpha = 0.97f),
        border = BorderStroke(RokBotSize.border, if (botTint.enabled) accentColor.copy(alpha = 0.35f) else colors.border),
        shadowElevation = 6.dp,
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp)
        ) {
            // Row 1: [ Bot Living Avatar (40dp) | Waveform + Timer + Status | ⚙️ | 💬 | 🎤 | 🔊 | 📞 ]
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                val pulseScale by animateFloatAsState(
                    targetValue = 1f + (audioLevel * 0.08f) + (if (botSpeaking) 0.05f else 0f),
                    label = "dock_avatar_pulse"
                )
                Box(
                    modifier = Modifier.size((40f * pulseScale).dp),
                    contentAlignment = Alignment.Center
                ) {
                    AgentAvatar(
                        agent = agent,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        size = 40.dp,
                        showRunningDot = callState == "connected"
                    )
                }

                Spacer(Modifier.width(10.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        LiveVoiceWaveform(
                            level = audioLevel,
                            active = callState == "connected" && (!isMuted || botSpeaking),
                            speaking = botSpeaking,
                            accentColor = accentColor
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = when (callState) {
                                "connected" -> "%02d:%02d".format(elapsedSec / 60, elapsedSec % 60)
                                "error" -> tr("失败", "Error")
                                "closed" -> tr("已结束", "Ended")
                                else -> tr("连接中…", "Connecting…")
                            },
                            color = if (callState == "error") colors.danger else colors.textPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1
                        )
                    }
                    Text(
                        text = when {
                            errorLine != null -> errorLine.orEmpty()
                            botSpeaking -> tr("正在回复…", "Speaking…")
                            callState == "connected" && isMuted -> tr("已静音 · 聊天可见", "Muted · chat live")
                            callState == "connected" && micUnavailable -> tr("文本语音模式", "Text voice mode")
                            callState == "connected" -> tr("实时语音通话中", "Voice call active")
                            else -> agent.name.ifBlank { agent.id }
                        },
                        color = if (errorLine != null) colors.danger else colors.textSecondary,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Spacer(Modifier.width(6.dp))

                Row(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // ⚙️ Call settings
                    DockActionCircle(
                        icon = Icons.Rounded.Settings,
                        contentDescription = tr("通话设置", "Call settings"),
                        active = showVoiceGear,
                        activeBg = if (botTint.enabled) accentColor else colors.accent,
                        activeTint = if (botTint.enabled) onAccentColor else colors.accentText,
                        onClick = {
                            haptics.tick()
                            val next = !showVoiceGear
                            showVoiceGear = next
                            if (next) showVoiceSubtitleDrawer = false
                            if (next && voiceOptions == null && !loadingVoiceOptions) {
                                loadingVoiceOptions = true
                                scope.launch {
                                    voiceOptions = runCatching { repository.api.getVoiceOptions() }.getOrNull()
                                    loadingVoiceOptions = false
                                }
                            }
                        }
                    )
                    // 💬 Voice test / subtitles drawer
                    DockActionCircle(
                        icon = Icons.Rounded.Subtitles,
                        contentDescription = tr("语音测试与字幕", "Voice turn & subtitles"),
                        active = showVoiceSubtitleDrawer,
                        activeBg = if (botTint.enabled) accentColor else colors.accent,
                        activeTint = if (botTint.enabled) onAccentColor else colors.accentText,
                        onClick = {
                            haptics.tick()
                            showVoiceSubtitleDrawer = !showVoiceSubtitleDrawer
                            if (showVoiceSubtitleDrawer) showVoiceGear = false
                        }
                    )
                    // 🎤 Mute
                    DockActionCircle(
                        icon = if (isMuted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                        contentDescription = if (isMuted) tr("取消静音", "Unmute") else tr("静音", "Mute"),
                        active = isMuted,
                        activeBg = if (botTint.enabled) accentColor else colors.accent,
                        activeTint = if (botTint.enabled) onAccentColor else colors.accentText,
                        onClick = {
                            haptics.tick()
                            isMuted = !isMuted
                        }
                    )
                    // 🔊 Speaker
                    DockActionCircle(
                        icon = if (isSpeaker) Icons.Rounded.VolumeUp else Icons.Rounded.Hearing,
                        contentDescription = if (isSpeaker) tr("扬声器", "Speaker") else tr("听筒", "Earpiece"),
                        active = isSpeaker,
                        activeBg = if (botTint.enabled) accentColor else colors.accent,
                        activeTint = if (botTint.enabled) onAccentColor else colors.accentText,
                        onClick = {
                            haptics.tick()
                            isSpeaker = !isSpeaker
                            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                            @Suppress("DEPRECATION")
                            runCatching { am?.isSpeakerphoneOn = isSpeaker }
                        }
                    )
                    // 📞 Hangup
                    Surface(
                        onClick = {
                            haptics.tick()
                            onDismiss()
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
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }

            // Structured mic permission denied notice with Settings CTA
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
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.MicOff,
                            contentDescription = null,
                            tint = colors.danger,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = tr("未授予麦克风权限，无法采集人声", "Microphone permission denied"),
                            color = colors.danger,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(
                            onClick = {
                                runCatching {
                                    val i = Intent(
                                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                        Uri.fromParts("package", context.packageName, null)
                                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    context.startActivity(i)
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                            modifier = Modifier.height(28.dp)
                        ) {
                            Text(tr("去设置", "Settings"), color = colors.danger, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            // Optional live streaming subtitle strip when Bot or User speaks
            AnimatedVisibility(visible = transcriptLine.isNotBlank() || (userSubtitleLine.isNotBlank() && botSpeaking)) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        if (userSubtitleLine.isNotBlank()) {
                            Text(
                                text = tr("你：$userSubtitleLine", "You: $userSubtitleLine"),
                                color = colors.textMuted,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        if (transcriptLine.isNotBlank()) {
                            Text(
                                text = transcriptLine,
                                color = colors.textPrimary,
                                fontSize = 13.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            // Expandable quick Voice Turn / Subtitle test strip
            AnimatedVisibility(visible = showVoiceSubtitleDrawer) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = tr("通话中可在底部输入框直接发消息，或点按右侧模拟语音轮次", "Type below during call or send a simulated voice turn"),
                            color = colors.textSecondary,
                            fontSize = 11.sp,
                            modifier = Modifier.weight(1f)
                        )
                        Surface(
                            onClick = {
                                haptics.tick()
                                val sample = if (isZh) "你好，请简要汇报当前状态" else "Hello, give me a quick status update"
                                val sent = sendVoiceTextTurn(sample)
                                Toast.makeText(
                                    context,
                                    if (sent) {
                                        if (isZh) "已发送模拟语音轮次" else "Voice turn sent"
                                    } else {
                                        if (isZh) "语音连接尚未就绪" else "Voice connection not ready"
                                    },
                                    Toast.LENGTH_SHORT
                                ).show()
                            },
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = if (botTint.enabled) accentColor else colors.accent
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.RecordVoiceOver,
                                    contentDescription = null,
                                    tint = if (botTint.enabled) onAccentColor else colors.accentText,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = tr("模拟说话", "Voice Turn"),
                                    color = if (botTint.enabled) onAccentColor else colors.accentText,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }
                    }
                }
            }

            // Expandable inline 通话设置 card (real Host options, 0.5x..2.0x step 0.1x, no fake fallback voices)
            AnimatedVisibility(visible = showVoiceGear) {
                val speedMin = (voiceOptions?.speed?.min ?: 0.5f).coerceIn(0.5f, 1.0f)
                val speedMax = (voiceOptions?.speed?.max ?: 2.0f).coerceIn(1.0f, 2.5f)
                val speedDefault = (voiceOptions?.speed?.default ?: 1.0f).coerceIn(speedMin, speedMax)
                val speedSteps = (((speedMax - speedMin) / 0.1f).roundToInt() - 1).coerceAtLeast(1)

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 270.dp)
                        .verticalScroll(rememberScrollState())
                        .padding(top = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    HorizontalDivider(thickness = RokBotSize.divider, color = colors.border)
                    Text(
                        text = tr("通话设置", "Call settings"),
                        color = colors.textPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = tr("音色", "Voice"),
                        color = colors.textSecondary,
                        fontSize = 12.sp
                    )
                    if (loadingVoiceOptions && voiceOptions == null) {
                        LinearProgressIndicator(
                            color = accentColor,
                            trackColor = colors.bgSurface2,
                            modifier = Modifier.fillMaxWidth().height(2.dp)
                        )
                    }

                    val serverVoices = voiceOptions?.voices.orEmpty()
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        VoicePillChip(
                            label = tr("自动（按 Bot 匹配）", "Auto (match Bot)"),
                            selected = selectedVoiceId == null,
                            accentColor = accentColor,
                            onClick = {
                                haptics.tick()
                                selectedVoiceId = null
                                persistVoicePref(null, selectedSpeed)
                            }
                        )
                        serverVoices.forEach { v ->
                            VoicePillChip(
                                label = v.name.ifBlank { v.id },
                                selected = selectedVoiceId == v.id,
                                accentColor = accentColor,
                                onClick = {
                                    haptics.tick()
                                    selectedVoiceId = v.id
                                    persistVoicePref(v.id, selectedSpeed)
                                }
                            )
                        }
                    }

                    if (!loadingVoiceOptions && serverVoices.isEmpty()) {
                        Text(
                            text = tr(
                                "管理员尚未在管理页「语音」中添加可选音色，通话使用默认音色。",
                                "Admin has not added custom voices in Voice settings yet; using default voice."
                            ),
                            color = colors.textMuted,
                            fontSize = 11.5.sp
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = tr("语速", "Speed"),
                            color = colors.textSecondary,
                            fontSize = 12.sp
                        )
                        Spacer(Modifier.width(8.dp))
                        Slider(
                            value = selectedSpeed.coerceIn(speedMin, speedMax),
                            onValueChange = { raw ->
                                val snapped = (raw * 10f).roundToInt() / 10f
                                selectedSpeed = snapped.coerceIn(speedMin, speedMax)
                            },
                            onValueChangeFinished = {
                                haptics.tick()
                                persistVoicePref(selectedVoiceId, selectedSpeed)
                            },
                            valueRange = speedMin..speedMax,
                            steps = speedSteps,
                            colors = SliderDefaults.colors(
                                thumbColor = if (botTint.enabled) accentColor else colors.textPrimary,
                                activeTrackColor = if (botTint.enabled) accentColor else colors.textPrimary,
                                inactiveTrackColor = colors.bgSurface2
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = formatSpeedLabel(selectedSpeed),
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium
                        )
                        Spacer(Modifier.width(6.dp))
                        Surface(
                            onClick = {
                                haptics.tick()
                                selectedSpeed = speedDefault
                                persistVoicePref(selectedVoiceId, speedDefault)
                            },
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = colors.bgSurface2,
                            border = BorderStroke(RokBotSize.border, colors.border)
                        ) {
                            Text(
                                text = tr("重置", "Reset"),
                                color = colors.textSecondary,
                                fontSize = 11.sp,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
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
        }
    }
}

@Composable
private fun LiveVoiceWaveform(
    level: Float,
    active: Boolean,
    speaking: Boolean,
    accentColor: Color
) {
    val colors = RokBotPalette
    val transition = rememberInfiniteTransition(label = "voice_wave")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = (2f * Math.PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (speaking) 650 else 1200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "wave_phase"
    )
    Row(
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.height(16.dp)
    ) {
        for (i in 0 until 5) {
            val baseHeight = if (!active) {
                4f
            } else {
                val wave = (sin(phase + i * 1.15f) + 1f) * 0.5f
                val energy = maxOf(level, if (speaking) 0.72f else 0.28f)
                4f + (11f * energy * (0.35f + 0.65f * wave))
            }
            Box(
                modifier = Modifier
                    .width(2.5.dp)
                    .height(baseHeight.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(if (speaking) accentColor else if (active) colors.success else colors.textMuted)
            )
        }
    }
}

@Composable
private fun DockActionCircle(
    icon: ImageVector,
    contentDescription: String,
    active: Boolean,
    activeBg: Color,
    activeTint: Color,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (active) activeBg else colors.bgSurface2,
        border = BorderStroke(RokBotSize.border, if (active) activeBg else colors.border),
        modifier = Modifier.size(34.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDescription,
                tint = if (active) activeTint else colors.textPrimary,
                modifier = Modifier.size(17.dp)
            )
        }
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
    return if (rounded % 10 == 0) "%.1f×".format(speed) else "%.2f×".format(speed)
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
