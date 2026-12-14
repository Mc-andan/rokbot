package dev.rokbot.app.ui.chat

import android.net.Uri
import android.util.Base64
import android.widget.Toast
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.remote.HostHttpException
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.RokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

sealed interface VoiceMemoTranscriptState {
    data object Loading : VoiceMemoTranscriptState
    data class Ready(val text: String) : VoiceMemoTranscriptState
    data class Failed(val message: String) : VoiceMemoTranscriptState
    data object Gone : VoiceMemoTranscriptState
}

data class VoiceMemoTranscriptTarget(
    val ref: AttachmentRef,
    val initialTranscript: String? = null,
    val durationMs: Long? = null
)

object VoiceMemoTranscriptCache {
    private val lock = Any()
    private val map = object : LinkedHashMap<String, String>(32, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > 64
    }

    fun get(key: String): String? = synchronized(lock) { map[key] }
    fun put(key: String, text: String) {
        if (text.isNotBlank()) synchronized(lock) { map[key] = text }
    }
}

internal fun resolveInitialVoiceMemoTranscriptState(
    target: VoiceMemoTranscriptTarget,
    cachedText: String? = null
): VoiceMemoTranscriptState {
    val inline = target.initialTranscript?.trim()?.takeIf { it.isNotEmpty() }
        ?: target.ref.transcript?.trim()?.takeIf { it.isNotEmpty() }
        ?: cachedText?.trim()?.takeIf { it.isNotEmpty() }
    return if (inline != null) VoiceMemoTranscriptState.Ready(inline) else VoiceMemoTranscriptState.Loading
}

internal fun mapTranscriptionFailure(err: Throwable, isZh: Boolean): VoiceMemoTranscriptState {
    if (err is HostHttpException && (err.statusCode == 404 || err.statusCode == 410)) {
        return VoiceMemoTranscriptState.Gone
    }
    if (err is java.io.FileNotFoundException) {
        return VoiceMemoTranscriptState.Gone
    }
    val msg = err.message?.takeIf { it.isNotBlank() }
        ?: if (isZh) "语音转写失败，请重试" else "Transcription failed, please try again"
    return VoiceMemoTranscriptState.Failed(msg)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VoiceMemoTranscriptSheet(
    target: VoiceMemoTranscriptTarget,
    agentId: String,
    repository: ChatRepository,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val context = LocalContext.current
    val view = LocalView.current
    val isZh = LocalIsChinese.current
    val cacheKey = remember(agentId, target.ref) {
        "$agentId:${target.ref.resolvedPath ?: target.ref.resolvedName}"
    }
    var reloadNonce by remember { mutableIntStateOf(0) }
    var state by remember(target, reloadNonce) {
        mutableStateOf(
            resolveInitialVoiceMemoTranscriptState(
                target = target,
                cachedText = VoiceMemoTranscriptCache.get(cacheKey)
            )
        )
    }

    LaunchedEffect(target, reloadNonce) {
        if (state !is VoiceMemoTranscriptState.Loading) return@LaunchedEffect
        val nextState = withContext(Dispatchers.IO) {
            runCatching {
                val ref = target.ref
                val (bytes, mime) = resolveAudioBytesForTranscription(context, ref, agentId, repository)
                    ?: throw java.io.FileNotFoundException("Audio missing")
                val res = repository.api.transcribeAudio(bytes, mime)
                val text = res.text.trim()
                if (text.isEmpty()) {
                    VoiceMemoTranscriptState.Failed(
                        if (isZh) "未能识别出语音内容" else "No speech detected in audio"
                    )
                } else {
                    VoiceMemoTranscriptCache.put(cacheKey, text)
                    VoiceMemoTranscriptState.Ready(text)
                }
            }.getOrElse { err ->
                mapTranscriptionFailure(err, isZh)
            }
        }
        state = nextState
    }

    val durationMs = target.durationMs ?: target.ref.resolvedDurationMs ?: 0L
    val titleText = if (durationMs > 0L) {
        tr("语音转文字 · ${formatDurationSeconds(durationMs)}", "Transcript · ${formatDurationSeconds(durationMs)}")
    } else {
        tr("语音转文字", "Voice Transcript")
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.bgPaper,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 240.dp, max = 560.dp)
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 20.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.GraphicEq,
                    contentDescription = null,
                    tint = colors.blueAccent,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = titleText,
                    color = colors.textPrimary,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                if (state is VoiceMemoTranscriptState.Ready) {
                    val readyText = (state as VoiceMemoTranscriptState.Ready).text
                    IconButton(
                        onClick = {
                            RokBotHaptics.confirm(view)
                            copyToClipboard(context, readyText)
                            Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
                        }
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ContentCopy,
                            contentDescription = tr("复制", "Copy"),
                            tint = colors.textSecondary,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
                IconButton(onClick = onDismiss) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = tr("关闭", "Close"),
                        tint = colors.textSecondary
                    )
                }
            }

            HorizontalDivider(
                modifier = Modifier.padding(vertical = 8.dp),
                color = colors.borderSubtle
            )

            when (val st = state) {
                is VoiceMemoTranscriptState.Loading -> {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(180.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CircularProgressIndicator(
                                strokeWidth = 2.4.dp,
                                color = colors.blueAccent,
                                modifier = Modifier.size(28.dp)
                            )
                            Text(
                                text = tr("正在转写语音…", "Transcribing voice memo…"),
                                color = colors.textSecondary,
                                fontSize = 14.sp
                            )
                        }
                    }
                }
                is VoiceMemoTranscriptState.Ready -> {
                    val blocks = remember(st.text) { RokBotMarkdownParser.parseBlocks(st.text) }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f, fill = false)
                            .verticalScroll(rememberScrollState())
                            .padding(top = 4.dp, bottom = 12.dp)
                    ) {
                        SelectionContainer {
                            RokBotMarkdownBlocks(
                                blocks = blocks,
                                textColor = colors.textPrimary,
                                isStreaming = false
                            )
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Button(
                        onClick = {
                            RokBotHaptics.confirm(view)
                            copyToClipboard(context, st.text)
                            Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.accent,
                            contentColor = colors.accentText
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(tr("复制转写文本", "Copy transcript"), fontWeight = FontWeight.SemiBold)
                    }
                }
                is VoiceMemoTranscriptState.Failed -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 160.dp)
                            .padding(vertical = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Text(
                            text = st.message,
                            color = colors.danger,
                            fontSize = 14.sp
                        )
                        Spacer(Modifier.height(14.dp))
                        OutlinedButton(
                            onClick = {
                                RokBotHaptics.tick(view)
                                reloadNonce++
                            },
                            shape = RoundedCornerShape(RokBotRadius.pill)
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(tr("重试", "Retry"), color = colors.textPrimary)
                        }
                    }
                }
                is VoiceMemoTranscriptState.Gone -> {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(160.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = tr("语音文件已不存在或已过期", "Audio file is no longer available"),
                            color = colors.textMuted,
                            fontSize = 14.sp
                        )
                    }
                }
            }
        }
    }
}

private suspend fun resolveAudioBytesForTranscription(
    context: android.content.Context,
    ref: AttachmentRef,
    agentId: String,
    repository: ChatRepository
): Pair<ByteArray, String>? {
    val dUrl = ref.dataUrl
    if (!dUrl.isNullOrBlank() && dUrl.contains("base64,")) {
        val mime = dUrl.substringAfter("data:").substringBefore(";").ifBlank { ref.resolvedMime ?: "audio/wav" }
        return Base64.decode(dUrl.substringAfter("base64,"), Base64.DEFAULT) to mime
    }
    val p = ref.resolvedPath?.takeIf { it.isNotBlank() } ?: return null
    if (p.startsWith("content://", ignoreCase = true) || p.startsWith("file://", ignoreCase = true)) {
        val uri = Uri.parse(p)
        val mime = context.contentResolver.getType(uri) ?: ref.resolvedMime ?: "audio/wav"
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
        return bytes to mime
    }
    val localFile = File(p)
    if (localFile.exists() && localFile.canRead()) {
        return localFile.readBytes() to (ref.resolvedMime ?: "audio/wav")
    }
    return repository.api.readAttachmentBytes(agentId, p)
}
