package dev.rokbot.app.ui.chat

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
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
import dev.rokbot.app.data.model.VoiceOption
import dev.rokbot.app.data.model.VoiceOptionsResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.*
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Floating compact Voice Call dock pinned below ChatTopBar over the live conversation,
 * matching web-voice-call-settings.webp 1:1.
 *
 * The live chat LazyColumn and Composer remain 100% visible, scrollable, and interactive underneath
 * so users can read prior messages and watch live voice-transcribed turns stream into chat.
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
    val isZh = LocalIsChinese.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()

    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        )
    }
    var micUnavailable by remember { mutableStateOf(false) }
    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasPermission = granted
        if (!granted) micUnavailable = true
    }
    LaunchedEffect(Unit) {
        if (!hasPermission) permLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }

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
    var selectedVoiceId by remember { mutableStateOf<String?>(null) } // null = Auto (match Bot)
    var selectedSpeed by remember { mutableFloatStateOf(1.0f) }

    val wsRef = remember { mutableStateOf<WebSocket?>(null) }
    val audioTrackRef = remember { mutableStateOf<AudioTrack?>(null) }

    fun persistVoicePref(voiceId: String?, speed: Float) {
        scope.launch {
            runCatching { repository.api.setVoicePreference(agent.id, voiceId, speed) }
            runCatching {
                wsRef.value?.send(
                    buildJsonObject {
                        put("type", "session.update")
                        putJsonObject("session") {
                            if (!voiceId.isNullOrBlank()) put("voice", voiceId)
                            put("speed", speed)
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

    LaunchedEffect(callState) {
        if (callState == "connected") {
            while (isActive) {
                delay(1000L)
                elapsedSec++
            }
        }
    }

    // WebSocket + playback session lifecycle (connects even if emulator has no mic permission)
    DisposableEffect(agent.id) {
        val sampleRate = 24_000
        val track = runCatching {
            val minPlayBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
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
        runCatching {
            audioMgr?.mode = AudioManager.MODE_IN_COMMUNICATION
            audioMgr?.isSpeakerphoneOn = true
        }

        val wsJob = scope.launch(Dispatchers.IO) {
            try {
                val session = repository.api.createVoiceSession(agent.id)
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
                                "conversation.item.input_audio_transcription.completed" -> {
                                    val trText = obj["transcript"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                    if (trText.isNotBlank()) userSubtitleLine = trText
                                }
                                "response.audio.delta" -> {
                                    botSpeaking = true
                                    val b64 = obj["delta"]?.jsonPrimitive?.contentOrNull ?: return@runCatching
                                    val pcm = Base64.decode(b64, Base64.DEFAULT)
                                    runCatching { track?.write(pcm, 0, pcm.size) }
                                }
                                "response.audio_transcript.delta", "response.text.delta" -> {
                                    botSpeaking = true
                                    val delta = obj["delta"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                    transcriptLine += delta
                                }
                                "response.created" -> {
                                    transcriptLine = ""
                                    botSpeaking = true
                                }
                                "response.audio.done", "response.done" -> {
                                    botSpeaking = false
                                }
                                "error" -> {
                                    botSpeaking = false
                                    errorLine = obj["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull
                                        ?: "Voice error"
                                }
                            }
                        }
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        botSpeaking = false
                        errorLine = t.message ?: "Connection failed"
                        callState = "error"
                    }

                    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                        botSpeaking = false
                        callState = "closed"
                    }
                })
                wsRef.value = ws
            } catch (e: Throwable) {
                errorLine = e.message ?: "Voice unavailable"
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
            runCatching { audioMgr?.mode = AudioManager.MODE_NORMAL }
        }
    }

    // Separate mic capture coroutine: fails gracefully on emulators without tearing down WS
    LaunchedEffect(hasPermission, callState) {
        if (!hasPermission || callState != "connected") return@LaunchedEffect
        val ws = wsRef.value ?: return@LaunchedEffect
        val sampleRate = 24_000
        runCatching {
            kotlinx.coroutines.withContext(Dispatchers.IO) {
                streamMicPcm(sampleRate, isMutedProvider = { isMuted }, onLevel = { audioLevel = it }) { chunk ->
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
        border = BorderStroke(RokBotSize.border, colors.border),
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
                            speaking = botSpeaking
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
                        onClick = {
                            haptics.tick()
                            isSpeaker = !isSpeaker
                            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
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

            // Expandable quick Voice Turn / Subtitle test strip (works on emulators without mic too!)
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
                            color = colors.accent
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.RecordVoiceOver,
                                    contentDescription = null,
                                    tint = colors.accentText,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = tr("模拟说话", "Voice Turn"),
                                    color = colors.accentText,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }
                    }
                }
            }

            // Expandable inline 通话设置 card (matching web-voice-call-settings.webp 1:1)
            AnimatedVisibility(visible = showVoiceGear) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 260.dp)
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
                            color = colors.accent,
                            trackColor = colors.bgSurface2,
                            modifier = Modifier.fillMaxWidth().height(2.dp)
                        )
                    }
                    val fallbackVoices = remember {
                        listOf(
                            VoiceOption(id = "warm_female", name = "温柔女声"),
                            VoiceOption(id = "calm_narrator", name = "沉稳解说"),
                            VoiceOption(id = "crisp_studio", name = "Crisp Studio")
                        )
                    }
                    val displayVoices = voiceOptions?.voices?.takeIf { it.isNotEmpty() } ?: fallbackVoices
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        VoicePillChip(
                            label = tr("自动（按 Bot 匹配）", "Auto (match Bot)"),
                            selected = selectedVoiceId == null,
                            onClick = {
                                haptics.tick()
                                selectedVoiceId = null
                                persistVoicePref(null, selectedSpeed)
                            }
                        )
                        displayVoices.forEach { v ->
                            VoicePillChip(
                                label = v.name.ifBlank { v.id },
                                selected = selectedVoiceId == v.id,
                                onClick = {
                                    haptics.tick()
                                    selectedVoiceId = v.id
                                    persistVoicePref(v.id, selectedSpeed)
                                }
                            )
                        }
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
                            value = selectedSpeed,
                            onValueChange = { raw ->
                                val snapped = (raw * 20f).roundToInt() / 20f
                                selectedSpeed = snapped.coerceIn(0.75f, 1.5f)
                            },
                            onValueChangeFinished = {
                                haptics.tick()
                                persistVoicePref(selectedVoiceId, selectedSpeed)
                            },
                            valueRange = 0.75f..1.5f,
                            steps = 14,
                            colors = SliderDefaults.colors(
                                thumbColor = colors.textPrimary,
                                activeTrackColor = colors.textPrimary,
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
                                selectedSpeed = 1.0f
                                persistVoicePref(selectedVoiceId, 1.0f)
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
                        text = tr(
                            "设置按 Bot 保存，通话中更改从下一句回复开始生效。",
                            "Saved per Bot. Changes apply starting from the next reply."
                        ),
                        color = colors.textMuted,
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
    speaking: Boolean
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
                    .background(if (speaking) colors.blueAccent else if (active) colors.success else colors.textMuted)
            )
        }
    }
}

@Composable
private fun DockActionCircle(
    icon: ImageVector,
    contentDescription: String,
    active: Boolean,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (active) colors.accent else colors.bgSurface2,
        border = BorderStroke(RokBotSize.border, if (active) colors.accent else colors.border),
        modifier = Modifier.size(34.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDescription,
                tint = if (active) colors.accentText else colors.textPrimary,
                modifier = Modifier.size(17.dp)
            )
        }
    }
}

@Composable
private fun VoicePillChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(RokBotRadius.pill),
        color = if (selected) colors.bgSurface2 else colors.bgCard,
        border = BorderStroke(
            width = if (selected) 1.5.dp else RokBotSize.border,
            color = if (selected) colors.textPrimary else colors.border
        )
    ) {
        Text(
            text = label,
            color = colors.textPrimary,
            fontSize = 12.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 5.dp)
        )
    }
}

private fun formatSpeedLabel(speed: Float): String {
    val rounded = (speed * 100f).roundToInt()
    return if (rounded % 10 == 0) "%.1fx".format(speed) else "%.2fx".format(speed)
}

@SuppressLint("MissingPermission")
private suspend fun streamMicPcm(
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
        runCatching {
            recorder.stop()
            recorder.release()
        }
    }
}
