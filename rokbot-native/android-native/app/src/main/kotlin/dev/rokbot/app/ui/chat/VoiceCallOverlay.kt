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
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.VoiceOptionsResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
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

@Composable
fun VoiceCallOverlay(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    repository: ChatRepository,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val scope = rememberCoroutineScope()

    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        )
    }
    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasPermission = granted
        if (!granted) onDismiss()
    }
    LaunchedEffect(Unit) {
        if (!hasPermission) permLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }

    var callState by remember { mutableStateOf("connecting") }
    var transcriptLine by remember { mutableStateOf("") }
    var errorLine by remember { mutableStateOf<String?>(null) }
    var isMuted by remember { mutableStateOf(false) }
    var isSpeaker by remember { mutableStateOf(true) }
    var elapsedSec by remember { mutableIntStateOf(0) }
    var audioLevel by remember { mutableFloatStateOf(0f) }
    var showVoiceGear by remember { mutableStateOf(false) }
    var voiceOptions by remember { mutableStateOf<VoiceOptionsResponse?>(null) }
    var selectedVoiceId by remember { mutableStateOf<String?>(null) }
    var selectedSpeed by remember { mutableStateOf(1.0f) }

    val wsRef = remember { mutableStateOf<WebSocket?>(null) }
    val audioTrackRef = remember { mutableStateOf<AudioTrack?>(null) }

    LaunchedEffect(callState) {
        if (callState == "connected") {
            while (isActive) {
                delay(1000L)
                elapsedSec++
            }
        }
    }

    // Audio playback & WebSocket session lifecycle
    DisposableEffect(hasPermission, agent.id) {
        if (!hasPermission) {
            onDispose { }
        } else {
            val sampleRate = 24_000
            val minPlayBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val track = AudioTrack.Builder()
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
            track.play()
            audioTrackRef.value = track

            val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            audioMgr?.mode = AudioManager.MODE_IN_COMMUNICATION
            audioMgr?.isSpeakerphoneOn = true

            val job = scope.launch(Dispatchers.IO) {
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
                        }

                        override fun onMessage(webSocket: WebSocket, text: String) {
                            runCatching {
                                val obj = Json.parseToJsonElement(text).jsonObject
                                val type = obj["type"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                when (type) {
                                    "session.created", "session.updated" -> callState = "connected"
                                    "response.audio.delta" -> {
                                        val b64 = obj["delta"]?.jsonPrimitive?.contentOrNull ?: return@runCatching
                                        val pcm = Base64.decode(b64, Base64.DEFAULT)
                                        track.write(pcm, 0, pcm.size)
                                    }
                                    "response.audio_transcript.delta" -> {
                                        val delta = obj["delta"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                        transcriptLine += delta
                                    }
                                    "response.created" -> transcriptLine = ""
                                    "error" -> {
                                        errorLine = obj["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull
                                            ?: "Voice error"
                                    }
                                }
                            }
                        }

                        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                            errorLine = t.message ?: "Connection failed"
                            callState = "error"
                        }

                        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                            callState = "closed"
                        }
                    })
                    wsRef.value = ws

                    // Capture PCM16 24kHz mic audio
                    streamMicPcm(sampleRate, isMutedProvider = { isMuted }, onLevel = { audioLevel = it }) { chunk ->
                        val b64 = Base64.encodeToString(chunk, Base64.NO_WRAP)
                        val frame = buildJsonObject {
                            put("type", "input_audio_buffer.append")
                            put("audio", b64)
                        }.toString()
                        ws.send(frame)
                    }
                } catch (e: Throwable) {
                    errorLine = e.message ?: "Voice unavailable"
                    callState = "error"
                }
            }

            onDispose {
                job.cancel()
                runCatching {
                    wsRef.value?.send(buildJsonObject { put("type", "session.close") }.toString())
                    wsRef.value?.close(1000, "User ended call")
                }
                runCatching {
                    track.stop()
                    track.release()
                }
                audioMgr?.mode = AudioManager.MODE_NORMAL
            }
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = colors.bgPaper
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = when (callState) {
                            "connected" -> "%02d:%02d".format(elapsedSec / 60, elapsedSec % 60)
                            "error" -> tr("连接失败", "Failed")
                            else -> tr("连接中…", "Connecting…")
                        },
                        color = colors.textSecondary,
                        fontSize = 15.sp
                    )
                    IconButton(onClick = {
                        showVoiceGear = true
                        scope.launch {
                            voiceOptions = runCatching { repository.api.getVoiceOptions() }.getOrNull()
                        }
                    }) {
                        Icon(Icons.Rounded.Tune, contentDescription = tr("音色与语速", "Voice & Speed"), tint = colors.textPrimary)
                    }
                }

                Spacer(Modifier.weight(1f))

                val pulseScale by animateFloatAsState(
                    targetValue = 1f + (audioLevel * 0.18f),
                    label = "voice_pulse"
                )
                Box(
                    modifier = Modifier.size((128 * pulseScale).dp),
                    contentAlignment = Alignment.Center
                ) {
                    AgentAvatar(
                        agent = agent,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        size = 104.dp,
                        showRunningDot = callState == "connected"
                    )
                }
                Spacer(Modifier.height(18.dp))
                Text(agent.name, color = colors.textPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(10.dp))
                Text(
                    text = errorLine ?: transcriptLine.ifBlank { tr("实时语音通话中", "Realtime voice active") },
                    color = if (errorLine != null) colors.danger else colors.textSecondary,
                    fontSize = 15.sp,
                    modifier = Modifier.padding(horizontal = 16.dp)
                )

                Spacer(Modifier.weight(1f))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    VoiceControlButton(
                        icon = if (isMuted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                        label = if (isMuted) tr("已静音", "Muted") else tr("麦克风", "Mic"),
                        active = isMuted,
                        onClick = { isMuted = !isMuted }
                    )
                    Surface(
                        onClick = onDismiss,
                        shape = CircleShape,
                        color = colors.danger,
                        modifier = Modifier.size(68.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.CallEnd, contentDescription = tr("挂断", "End call"), tint = Color.White, modifier = Modifier.size(30.dp))
                        }
                    }
                    VoiceControlButton(
                        icon = if (isSpeaker) Icons.Rounded.VolumeUp else Icons.Rounded.Hearing,
                        label = if (isSpeaker) tr("扬声器", "Speaker") else tr("听筒", "Earpiece"),
                        active = isSpeaker,
                        onClick = {
                            isSpeaker = !isSpeaker
                            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                            am?.isSpeakerphoneOn = isSpeaker
                        }
                    )
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }

    if (showVoiceGear) {
        ModalBottomSheet(
            onDismissRequest = { showVoiceGear = false },
            containerColor = colors.bgHeader,
            shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(tr("语音设置", "Voice settings"), color = colors.textPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                val opts = voiceOptions
                if (opts == null) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                } else {
                    opts.voices.forEach { v ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    selectedVoiceId = v.id
                                    scope.launch {
                                        runCatching { repository.api.setVoicePreference(agent.id, v.id, selectedSpeed) }
                                    }
                                }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(v.name, color = colors.textPrimary, modifier = Modifier.weight(1f))
                            if (selectedVoiceId == v.id) {
                                Icon(Icons.Rounded.Check, contentDescription = null, tint = colors.blueAccent)
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        opts.speeds.forEach { spd ->
                            FilterChip(
                                selected = selectedSpeed == spd,
                                onClick = {
                                    selectedSpeed = spd
                                    scope.launch {
                                        runCatching { repository.api.setVoicePreference(agent.id, selectedVoiceId, spd) }
                                    }
                                },
                                label = { Text("${spd}x") }
                            )
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

@Composable
private fun VoiceControlButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Surface(
            onClick = onClick,
            shape = CircleShape,
            color = if (active) colors.accent else colors.bgCard,
            border = BorderStroke(RokBotSize.border, colors.border),
            modifier = Modifier.size(56.dp)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(icon, contentDescription = label, tint = if (active) colors.accentText else colors.textPrimary)
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(label, color = colors.textSecondary, fontSize = 12.sp)
    }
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
    val recorder = AudioRecord(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION,
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(minBuf, sampleRate / 2)
    )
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
