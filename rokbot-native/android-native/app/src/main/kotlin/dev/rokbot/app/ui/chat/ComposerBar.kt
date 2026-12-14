package dev.rokbot.app.ui.chat

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.net.Uri
import android.provider.MediaStore
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import coil3.compose.AsyncImage
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.SuggestionSettings
import dev.rokbot.app.data.model.SuggestionsResponse
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.InsetDivider
import dev.rokbot.app.ui.components.InsetGroup
import dev.rokbot.app.ui.components.InsetNavRow
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.ShimmerBox
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.components.rokBotPressScale
import dev.rokbot.app.ui.components.rokBotSoftShadow
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import dev.rokbot.design.tokens.RokBotType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.UUID
import kotlin.math.abs

/** 25 MB minus 44-byte WAV header (~13 minutes at 16 kHz mono PCM16). */
private const val MAX_DICTATION_PCM_BYTES = 25 * 1024 * 1024 - 44

data class ComposerAttachmentItem(
    val id: String = UUID.randomUUID().toString(),
    val localUri: String,
    val name: String,
    val size: Long = 0L,
    val mimeType: String? = null,
    val progress: Float = 0f,
    val committedPath: String? = null,
    val error: String? = null
) {
    val isVideo: Boolean
        get() {
            val mime = mimeType?.lowercase(Locale.US).orEmpty()
            if (mime.startsWith("video/")) return true
            val lower = name.lowercase(Locale.US)
            return lower.endsWith(".mp4") || lower.endsWith(".mov") || lower.endsWith(".webm") ||
                lower.endsWith(".mkv") || lower.endsWith(".avi") || lower.endsWith(".m4v")
        }

    val isImageOrVideo: Boolean
        get() {
            if (isVideo) return true
            val mime = mimeType?.lowercase(Locale.US).orEmpty()
            if (mime.startsWith("image/")) return true
            val lower = name.lowercase(Locale.US)
            return lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") ||
                lower.endsWith(".webp") || lower.endsWith(".gif") || lower.endsWith(".heic")
        }
}

data class QuoteState(
    val entryId: String,
    val excerpt: String,
    val authorName: String? = null
)

data class EditingMessageState(
    val entryId: String,
    val originalText: String
)

data class FailedSendsSummary(
    val count: Int,
    val firstEntryId: String,
    val firstError: String?
)

private enum class ComposerRightAction {
    EDIT,
    SEND,
    STOP,
    DICTATE
}

enum class SuggestionChipKind {
    PHRASE,
    AI,
    FREQUENT,
    LOCAL_MATCH
}

data class SuggestionChipItem(
    val text: String,
    val kind: SuggestionChipKind
)

/**
 * Pixel-perfect `VisualTransformation` for inline gray ghost completion inside `BasicTextField`.
 * Clamps cursor mappings strictly to `0..original.length` so wrapping and scrolling never drift.
 */
private class GhostCompletionVisualTransformation(
    private val ghost: String,
    private val ghostColor: Color
) : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        if (ghost.isEmpty()) return TransformedText(text, OffsetMapping.Identity)
        val origLen = text.length
        val transformed = buildAnnotatedString {
            append(text)
            withStyle(SpanStyle(color = ghostColor)) {
                append(ghost)
            }
        }
        val mapping = object : OffsetMapping {
            override fun originalToTransformed(offset: Int): Int = offset.coerceIn(0, origLen)
            override fun transformedToOriginal(offset: Int): Int = offset.coerceIn(0, origLen)
        }
        return TransformedText(transformed, mapping)
    }
}

/**
 * Guards inline completion eligibility (composer-assist.cjs parity):
 *  - Enabled & chat has history
 *  - >= 2 Unicode code points (trimmed)
 *  - Single-line draft, caret collapsed at end, NOT inside IME composition (`composition == null`)
 *  - Not a `/command`, not inside unclosed code fence or inline code span
 */
fun isInlineCompletionAllowed(
    value: TextFieldValue,
    completionEnabled: Boolean,
    hasHistory: Boolean,
    recentSentTexts: Set<String> = emptySet()
): Boolean {
    if (!completionEnabled || !hasHistory) return false
    if (value.composition != null) return false
    if (!value.selection.collapsed || value.selection.end != value.text.length) return false
    val raw = value.text
    if (raw.trimEnd('\n').contains('\n')) return false
    val trimmed = raw.trim()
    if (trimmed.codePointCount(0, trimmed.length) < 2) return false
    if (trimmed.startsWith("/")) return false
    // Unclosed fenced code block or inline backtick
    if (raw.contains("```") || raw.count { it == '`' } % 2 == 1) return false
    if (trimmed in recentSentTexts) return false
    return true
}

private val ASSISTANT_OFFER_PATTERNS = listOf(
    "要不要我", "需要我帮", "我可以帮你", "我来帮你", "是否需要我", "要我帮你", "请问需要",
    "would you like me", "shall i ", "do you want me to", "can i help", "let me know if you"
)

fun isAssistantOfferPhrase(text: String): Boolean {
    val lower = text.trim().lowercase(Locale.US)
    if (lower.isEmpty()) return false
    return ASSISTANT_OFFER_PATTERNS.any { lower.startsWith(it) || lower.contains(it) }
}

/**
 * Cleans and validates an inline ghost completion string (`voiceSafeCompletion` & `completionFitsDraft`).
 */
fun sanitizeGhostCompletion(draft: String, rawCompletion: String): String {
    val clean = rawCompletion.replace(Regex("[\\r\\n]+"), " ").trimEnd()
    if (clean.isBlank()) return ""
    // Reject mid-word English uppercase continuation (e.g. "hel" + "World")
    if (draft.isNotEmpty() && draft.last().isLetter() && draft.last().code < 128 &&
        clean.first().isUpperCase() && clean.first().code < 128
    ) {
        return ""
    }
    // Reject assistant-offer voice leakage unless draft itself started with it
    if (!isAssistantOfferPhrase(draft) && isAssistantOfferPhrase(draft + clean)) {
        return ""
    }
    // Reject completion that restates the draft opening (>= 75% overlap)
    val normDraft = draft.trim().lowercase(Locale.US)
    val normComp = clean.trim().lowercase(Locale.US)
    if (normDraft.length >= 4 && normComp.startsWith(normDraft.take((normDraft.length * 3) / 4))) {
        return ""
    }
    return clean
}

/**
 * Pure local matcher for typing-mode suggestions (`Local-Match mode`, max 3 chips):
 * prefix matches -> substring matches -> ordered-character fuzzy matches.
 */
fun buildLocalMatchCandidates(
    draft: String,
    quickPhrases: List<String>,
    completionCandidates: List<String>,
    maxCount: Int = 3
): List<String> {
    val q = draft.trim()
    if (q.isEmpty()) return emptyList()
    val pool = LinkedHashSet<String>()
    quickPhrases.forEach { if (it.isNotBlank()) pool.add(it.trim()) }
    completionCandidates.forEach { if (it.isNotBlank()) pool.add(it.trim()) }

    val lowerQ = q.lowercase(Locale.US)
    val prefix = mutableListOf<String>()
    val substr = mutableListOf<String>()
    val fuzzy = mutableListOf<String>()

    for (cand in pool) {
        val lowerC = cand.lowercase(Locale.US)
        if (lowerC == lowerQ) continue
        when {
            lowerC.startsWith(lowerQ) -> prefix.add(cand)
            lowerC.contains(lowerQ) -> substr.add(cand)
            isOrderedFuzzyMatch(lowerQ, lowerC) -> fuzzy.add(cand)
        }
    }
    return (prefix + substr + fuzzy).take(maxCount)
}

private fun isOrderedFuzzyMatch(query: String, target: String): Boolean {
    if (query.length < 2 || query.length >= target.length) return false
    var qi = 0
    for (ch in target) {
        if (ch == query[qi]) {
            qi++
            if (qi == query.length) return true
        }
    }
    return false
}

@Composable
fun ComposerBar(
    agent: AgentSummary,
    allAgents: List<AgentSummary>,
    gatewayUrl: String? = null,
    isRunning: Boolean,
    textValue: TextFieldValue,
    onTextChange: (TextFieldValue) -> Unit,
    quote: QuoteState?,
    onClearQuote: () -> Unit,
    editingState: EditingMessageState? = null,
    onCancelEdit: () -> Unit = {},
    onConfirmEdit: () -> Unit = {},
    failedSends: FailedSendsSummary? = null,
    onRetryAllFailed: () -> Unit = {},
    onDiscardAllFailed: () -> Unit = {},
    onJumpToFailed: (String) -> Unit = {},
    attachments: List<ComposerAttachmentItem>,
    onAddAttachment: (Uri) -> Unit,
    onRemoveAttachment: (String) -> Unit,
    onRetryAttachment: (String) -> Unit = {},
    onPreviewImage: (String) -> Unit = {},
    suggestions: SuggestionsResponse?,
    suggestionSettings: SuggestionSettings = SuggestionSettings(),
    recentSentTexts: Set<String> = emptySet(),
    isSuggestionsLoading: Boolean,
    suggestionsDismissed: Boolean,
    onDismissSuggestions: () -> Unit,
    onTapSuggestionSend: (String, Boolean, List<String>) -> Unit,
    onLongPressSuggestionInsert: (String) -> Unit = {},
    onTapLocalMatchFill: (String) -> Unit = {},
    inlineCompletion: String,
    onAcceptInlineCompletion: () -> Unit,
    onDismissInlineCompletion: () -> Unit = {},
    onSend: () -> Unit,
    onDirectSendText: (String) -> Unit = {},
    onStopRun: () -> Unit,
    onOpenVoiceCall: () -> Unit,
    focusRequester: FocusRequester,
    repository: ChatRepository,
    imePaddingEnabled: Boolean = true
) {
    val colors = RokBotPalette
    val botTint = LocalBotTint.current
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val density = LocalDensity.current
    val keyboardController = LocalSoftwareKeyboardController.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val primaryAccent = if (botTint.enabled) botTint.strong else colors.accent
    val primaryAccentInk = if (botTint.enabled) botTint.onSolid else colors.accentText
    val cursorColor = if (botTint.enabled) botTint.strong else colors.blueAccent

    var showAttachSheet by remember { mutableStateOf(false) }
    var isComposerFocused by remember { mutableStateOf(false) }
    var suppressSuggestionsUntilRefocus by remember(agent.id) { mutableStateOf(false) }
    var dismissedTriggerToken by remember(agent.id) { mutableStateOf<String?>(null) }
    var focusImeNonce by remember { mutableIntStateOf(0) }

    LaunchedEffect(focusImeNonce) {
        if (focusImeNonce > 0) {
            delay(56L)
            runCatching { focusRequester.requestFocus() }
            keyboardController?.show()
        }
    }

    // Dictation state (supports both Tap-to-Dictate and Hold-to-Dictate + Slide-left-to-cancel)
    var isDictating by remember { mutableStateOf(false) }
    var isHoldDictating by remember { mutableStateOf(false) }
    var isTranscribing by remember { mutableStateOf(false) }
    var dictationElapsedSec by remember { mutableIntStateOf(0) }
    var dictationRmsLevel by remember { mutableFloatStateOf(0f) }
    var dictationCancelMix by remember { mutableFloatStateOf(0f) }
    var dictationSendImmediately by remember { mutableStateOf(false) }
    var dictationCancelled by remember { mutableStateOf(false) }
    var dictationJob by remember { mutableStateOf<Job?>(null) }
    var pendingStartDictationAfterPerm by remember { mutableStateOf(false) }

    val latestTextValue by rememberUpdatedState(textValue)
    val latestOnTextChange by rememberUpdatedState(onTextChange)
    val latestOnDirectSend by rememberUpdatedState(onDirectSendText)

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
        uris.forEach(onAddAttachment)
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        uris.forEach(onAddAttachment)
    }
    var cameraUri by remember { mutableStateOf<Uri?>(null) }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) {
            cameraUri?.let(onAddAttachment)
        }
    }

    val micPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted && pendingStartDictationAfterPerm) {
            pendingStartDictationAfterPerm = false
            dictationCancelled = false
            dictationSendImmediately = false
            isDictating = true
        } else {
            pendingStartDictationAfterPerm = false
            if (!granted) {
                haptics.reject()
                Toast.makeText(
                    context,
                    if (isZh) "需要麦克风权限才能语音输入" else "Microphone permission required for dictation",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    fun startDictation(holdMode: Boolean) {
        val ok = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (!ok) {
            pendingStartDictationAfterPerm = true
            micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
            return
        }
        dictationCancelled = false
        dictationSendImmediately = false
        dictationCancelMix = 0f
        dictationElapsedSec = 0
        dictationRmsLevel = 0f
        isHoldDictating = holdMode
        isDictating = true
    }

    fun cancelDictation() {
        dictationCancelled = true
        dictationSendImmediately = false
        isDictating = false
        isHoldDictating = false
        dictationJob?.cancel()
        dictationJob = null
        isTranscribing = false
        dictationCancelMix = 0f
        dictationRmsLevel = 0f
    }

    fun stopDictation(sendDirect: Boolean) {
        dictationCancelled = false
        dictationSendImmediately = sendDirect
        isHoldDictating = false
        isDictating = false
    }

    DisposableEffect(agent.id) {
        onDispose {
            dictationJob?.cancel()
            dictationJob = null
        }
    }

    LaunchedEffect(isDictating) {
        if (isDictating) {
            while (isActive && isDictating) {
                delay(1000L)
                dictationElapsedSec++
            }
        }
    }

    LaunchedEffect(isDictating) {
        if (isDictating) {
            dictationJob?.cancel()
            dictationJob = scope.launch(Dispatchers.IO) {
                var hitSizeCap = false
                val pcmBytes = try {
                    recordDictationPcm16(
                        sampleRate = 16_000,
                        keepRecording = { isDictating && !dictationCancelled },
                        onLevel = { lvl -> dictationRmsLevel = lvl },
                        onSizeLimitReached = {
                            hitSizeCap = true
                            scope.launch(Dispatchers.Main) {
                                isDictating = false
                                isHoldDictating = false
                                Toast.makeText(
                                    context,
                                    if (isZh) "录音太长，请分段输入。" else "Recording too long. Dictate in shorter parts.",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        }
                    )
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    withContext(Dispatchers.Main) {
                        isDictating = false
                        isHoldDictating = false
                        haptics.reject()
                        Toast.makeText(
                            context,
                            e.message ?: if (isZh) "麦克风录音失败" else "Microphone recording failed",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                    return@launch
                }

                if (dictationCancelled) return@launch
                if (pcmBytes.size < 1600) {
                    withContext(Dispatchers.Main) {
                        haptics.reject()
                        Toast.makeText(
                            context,
                            if (isZh) "未检测到语音输入" else "No speech captured",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                    return@launch
                }

                withContext(Dispatchers.Main) { isTranscribing = true }
                val wav = wrapWavHeader(pcmBytes, 16_000)
                val sendNow = dictationSendImmediately && !hitSizeCap
                val lang = if (isZh) "zh" else null
                runCatching { repository.api.transcribeAudio(wav, "audio/wav", lang) }
                    .onSuccess { res ->
                        withContext(Dispatchers.Main) {
                            isTranscribing = false
                            val transcribed = res.text.trim()
                            if (transcribed.isBlank()) {
                                haptics.reject()
                                Toast.makeText(
                                    context,
                                    if (isZh) "未能识别语音内容" else "Could not transcribe audio",
                                    Toast.LENGTH_SHORT
                                ).show()
                            } else if (sendNow) {
                                haptics.confirm()
                                val combined = if (latestTextValue.text.isBlank()) {
                                    transcribed
                                } else {
                                    "${latestTextValue.text.trimEnd()} $transcribed"
                                }
                                latestOnDirectSend(combined)
                            } else {
                                haptics.confirm()
                                val combined = if (latestTextValue.text.isBlank()) {
                                    transcribed
                                } else {
                                    "${latestTextValue.text.trimEnd()} $transcribed"
                                }
                                latestOnTextChange(TextFieldValue(combined, TextRange(combined.length)))
                            }
                        }
                    }
                    .onFailure { err ->
                        if (err is CancellationException) return@onFailure
                        withContext(Dispatchers.Main) {
                            isTranscribing = false
                            haptics.reject()
                            Toast.makeText(
                                context,
                                err.message ?: if (isZh) "语音转写失败" else "Transcription failed",
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                    }
            }
        }
    }

    // Detect @ or / mention triggers
    val rawTriggerToken = remember(textValue.text) {
        textValue.text.substringAfterLast(' ').substringAfterLast('\n')
    }
    LaunchedEffect(rawTriggerToken) {
        if (dismissedTriggerToken != null && rawTriggerToken != dismissedTriggerToken) {
            dismissedTriggerToken = null
        }
    }
    val activeTrigger = remember(rawTriggerToken, dismissedTriggerToken) {
        if (rawTriggerToken == dismissedTriggerToken) {
            null
        } else {
            when {
                rawTriggerToken.startsWith("@") -> "@" to rawTriggerToken.drop(1)
                rawTriggerToken.startsWith("/") -> "/" to rawTriggerToken.drop(1)
                else -> null
            }
        }
    }

    BackHandler(enabled = showAttachSheet) {
        showAttachSheet = false
    }
    BackHandler(enabled = !showAttachSheet && activeTrigger != null) {
        dismissedTriggerToken = rawTriggerToken
    }

    val groupMemberIds = remember(agent.isGroup, agent.memberIds) {
        if (agent.isGroup) agent.memberIds.toSet() else emptySet()
    }
    val groupMembers = remember(agent.isGroup, agent.memberIds, allAgents) {
        if (!agent.isGroup) emptyList()
        else agent.memberIds.mapNotNull { id -> allAgents.find { it.id == id } }
    }
    val orderedMentionAgents = remember(agent.isGroup, agent.memberIds, allAgents) {
        val nonGroup = allAgents.filter { !it.isGroup }
        if (!agent.isGroup || agent.memberIds.isEmpty()) nonGroup
        else {
            val memberSet = agent.memberIds.toSet()
            val membersFirst = agent.memberIds.mapNotNull { id -> nonGroup.find { it.id == id } }
            val others = nonGroup.filterNot { it.id in memberSet }
            membersFirst + others
        }
    }

    // Build focus-gated suggestions (empty-draft Quick Phrases + AI/Frequent OR typing Local-Match chips)
    val effectiveQuickPhrases = remember(suggestions, suggestionSettings) {
        val fromResp = suggestions?.quickPhrases?.mapNotNull { it.text.trim().takeIf { t -> t.isNotEmpty() } }.orEmpty()
        val fromSettings = suggestionSettings.quickPhrases.mapNotNull { it.text.trim().takeIf { t -> t.isNotEmpty() } }
        (fromResp.ifEmpty { fromSettings }).distinct()
    }

    val emptyModeChips = remember(suggestions, suggestionSettings, effectiveQuickPhrases, isRunning, recentSentTexts) {
        if (!suggestionSettings.enabled || suggestions?.enabled == false) return@remember emptyList()
        val out = mutableListOf<SuggestionChipItem>()
        val seen = LinkedHashSet<String>()
        // 1. Quick phrases always shown first (even while Bot is busy!)
        effectiveQuickPhrases.forEach { p ->
            if (seen.add(p)) out.add(SuggestionChipItem(p, SuggestionChipKind.PHRASE))
        }
        // 2. AI smart replies (hidden while busy, filtered for assistant-offer voice & recentSent)
        if (!isRunning && suggestionSettings.aiEnabled && suggestions != null) {
            val aiRaw = buildList {
                addAll(suggestions.aiSuggestions)
                if (isEmpty()) {
                    suggestions.items.filter { it.type != "phrase" && it.type != "quick_phrase" }.forEach { add(it.text) }
                    addAll(suggestions.suggestions)
                }
            }
            var aiAdded = 0
            for (raw in aiRaw) {
                val clean = raw.trim()
                if (clean.isEmpty() || clean in recentSentTexts || isAssistantOfferPhrase(clean)) continue
                if (seen.add(clean)) {
                    out.add(SuggestionChipItem(clean, SuggestionChipKind.AI))
                    aiAdded++
                    if (aiAdded >= 3) break
                }
            }
            // 3. Frequent user habits filling up to 3 non-phrase slots
            if (aiAdded < 3) {
                for (raw in suggestions.frequentSuggestions) {
                    val clean = raw.trim()
                    if (clean.isEmpty() || clean in recentSentTexts) continue
                    if (seen.add(clean)) {
                        out.add(SuggestionChipItem(clean, SuggestionChipKind.FREQUENT))
                        aiAdded++
                        if (aiAdded >= 3) break
                    }
                }
            }
        }
        out
    }

    val localMatchChips = remember(textValue.text, suggestionSettings, effectiveQuickPhrases, suggestions, inlineCompletion) {
        if (!suggestionSettings.enabled || !suggestionSettings.localCompletionEnabled) return@remember emptyList()
        if (textValue.text.isBlank() || inlineCompletion.isNotBlank()) return@remember emptyList()
        buildLocalMatchCandidates(
            draft = textValue.text,
            quickPhrases = effectiveQuickPhrases,
            completionCandidates = suggestions?.completionCandidates.orEmpty(),
            maxCount = 3
        ).map { SuggestionChipItem(it, SuggestionChipKind.LOCAL_MATCH) }
    }

    val showEmptySuggestionsStrip = isComposerFocused &&
        !suppressSuggestionsUntilRefocus &&
        editingState == null &&
        textValue.text.isEmpty() &&
        !suggestionsDismissed &&
        suggestionSettings.enabled &&
        suggestions?.enabled != false &&
        ((isSuggestionsLoading && !isRunning && suggestionSettings.aiEnabled) || emptyModeChips.isNotEmpty())

    val showLocalMatchStrip = isComposerFocused &&
        editingState == null &&
        activeTrigger == null &&
        localMatchChips.isNotEmpty()

    val bottomInsets = if (imePaddingEnabled) {
        WindowInsets.navigationBars.union(WindowInsets.ime)
    } else {
        WindowInsets.navigationBars
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.bgPaper)
            .windowInsetsPadding(bottomInsets)
            .animateContentSize(animationSpec = spring(dampingRatio = 0.86f, stiffness = 420f))
            .padding(horizontal = 12.dp, vertical = 8.dp)
    ) {
        // Sticky Failed-Sends Banner above composer
        AnimatedVisibility(visible = failedSends != null && failedSends.count > 0) {
            failedSends?.let { fs ->
                FailedSendsBanner(
                    summary = fs,
                    onJump = { onJumpToFailed(fs.firstEntryId) },
                    onRetryAll = {
                        haptics.tick()
                        onRetryAllFailed()
                    },
                    onDiscardAll = {
                        haptics.tick()
                        onDiscardAllFailed()
                    }
                )
            }
        }

        // @ or / mention popup (with @everyone Row 1 in Group chats matching ref-07!)
        if (activeTrigger != null) {
            MentionSuggestionMenu(
                prefix = activeTrigger.first,
                query = activeTrigger.second,
                isGroupChat = agent.isGroup,
                agents = orderedMentionAgents,
                allAgents = allAgents,
                gatewayUrl = gatewayUrl,
                groupMemberIds = groupMemberIds,
                onPick = { replacement ->
                    val idx = maxOf(textValue.text.lastIndexOf(' '), textValue.text.lastIndexOf('\n'))
                    val head = if (idx >= 0) textValue.text.substring(0, idx + 1) else ""
                    val updated = "$head$replacement "
                    onTextChange(TextFieldValue(updated, TextRange(updated.length)))
                }
            )
        }

        // Inline Tap-to-Accept Ghost Completion chip
        AnimatedVisibility(visible = inlineCompletion.isNotBlank() && editingState == null && !isDictating) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Surface(
                    onClick = {
                        haptics.tick()
                        onAcceptInlineCompletion()
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier.weight(1f, fill = false)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = tr("⇥ 补全", "⇥ Accept"),
                            color = colors.textSecondary,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = inlineCompletion.trim(),
                            color = colors.textMuted,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                IconButton(
                    onClick = onDismissInlineCompletion,
                    modifier = Modifier.size(24.dp)
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = tr("忽略补全", "Dismiss completion"), tint = colors.textMuted, modifier = Modifier.size(14.dp))
                }
            }
        }

        // Sleek horizontal @Member quick-mention chip strip for Group chats
        if (agent.isGroup && groupMembers.isNotEmpty() && activeTrigger == null && !showEmptySuggestionsStrip && !showLocalMatchStrip) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                groupMembers.forEach { member ->
                    val name = member.name.ifBlank { member.id }
                    Surface(
                        onClick = {
                            haptics.tick()
                            val current = textValue.text
                            val prefix = if (current.isEmpty() || current.endsWith(" ") || current.endsWith("\n")) current else "$current "
                            val updated = "$prefix@$name "
                            onTextChange(TextFieldValue(updated, TextRange(updated.length)))
                            runCatching { focusRequester.requestFocus() }
                            keyboardController?.show()
                            focusImeNonce += 1
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgCard,
                        border = BorderStroke(RokBotSize.border, colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(start = 4.dp, end = 9.dp, top = 4.dp, bottom = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AgentAvatar(
                                agent = member,
                                allAgents = allAgents,
                                gatewayUrl = gatewayUrl,
                                size = 18.dp
                            )
                            Spacer(Modifier.width(5.dp))
                            Text(
                                text = "@$name",
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }

        // Focus-gated Suggestions Strip (Empty-draft Quick Phrases + AI Replies OR Local-Match chips)
        AnimatedVisibility(visible = showEmptySuggestionsStrip || showLocalMatchStrip) {
            val activeChips = if (showLocalMatchStrip) localMatchChips else emptyModeChips
            val allShownTexts = remember(activeChips) { activeChips.map { it.text } }
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .animateContentSize(animationSpec = spring(dampingRatio = 0.86f, stiffness = 420f))
            ) {
                SuggestionsBarRow(
                    chips = activeChips,
                    isLoading = showEmptySuggestionsStrip && isSuggestionsLoading && !isRunning && suggestionSettings.aiEnabled,
                    onTap = { chip ->
                        haptics.tick()
                        if (chip.kind == SuggestionChipKind.LOCAL_MATCH) {
                            onTapLocalMatchFill(chip.text)
                        } else {
                            suppressSuggestionsUntilRefocus = true
                            onTapSuggestionSend(chip.text, chip.kind == SuggestionChipKind.PHRASE, allShownTexts)
                        }
                    },
                    onLongPress = { chip ->
                        haptics.lightClick()
                        suppressSuggestionsUntilRefocus = true
                        onLongPressSuggestionInsert(chip.text)
                    },
                    onDismiss = {
                        suppressSuggestionsUntilRefocus = true
                        if (!showLocalMatchStrip) onDismissSuggestions()
                    }
                )
            }
        }

        // Edit Mode banner
        AnimatedVisibility(visible = editingState != null) {
            editingState?.let { ed ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 6.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .width(3.dp)
                                .height(26.dp)
                                .background(cursorColor, RoundedCornerShape(2.dp))
                        )
                        Spacer(Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = tr("正在编辑消息", "Editing message"),
                                color = cursorColor,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = ed.originalText.lineSequence().firstOrNull().orEmpty(),
                                color = colors.textSecondary,
                                fontSize = 12.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        IconButton(onClick = onCancelEdit, modifier = Modifier.size(24.dp)) {
                            Icon(Icons.Rounded.Close, contentDescription = tr("取消编辑", "Cancel edit"), tint = colors.textMuted, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        }

        // Quote preview strip
        AnimatedVisibility(visible = quote != null && editingState == null) {
            quote?.let { q ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = colors.bgSurface2,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 6.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .width(3.dp)
                                .height(if (!q.authorName.isNullOrBlank()) 28.dp else 22.dp)
                                .background(cursorColor, RoundedCornerShape(2.dp))
                        )
                        Spacer(Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            if (!q.authorName.isNullOrBlank()) {
                                Text(
                                    text = tr("回复 ${q.authorName}", "Replying to ${q.authorName}"),
                                    color = cursorColor,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1
                                )
                            }
                            Text(
                                text = q.excerpt,
                                color = colors.textSecondary,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        IconButton(onClick = onClearQuote, modifier = Modifier.size(24.dp)) {
                            Icon(Icons.Rounded.Close, contentDescription = tr("取消引用", "Clear quote"), tint = colors.textMuted, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        }

        // Staged attachment tray (images -> thumbnail, non-images -> file chip, upload error -> red retry overlay!)
        if (attachments.isNotEmpty() && editingState == null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                attachments.forEach { att ->
                    StagedAttachmentCard(
                        att = att,
                        onRemove = { onRemoveAttachment(att.id) },
                        onRetry = { onRetryAttachment(att.id) },
                        onPreview = {
                            val isImage = att.mimeType?.startsWith("image/", ignoreCase = true) == true ||
                                Regex("\\.(png|jpe?g|webp|gif|heic|bmp)$", RegexOption.IGNORE_CASE).containsMatchIn(att.name)
                            if (isImage && att.localUri.isNotBlank()) {
                                onPreviewImage(att.localUri)
                            }
                        }
                    )
                }
            }
        }

        // Main pill composer OR live DictationPill
        if (isDictating || isTranscribing) {
            DictationPillBar(
                isRecording = isDictating,
                isTranscribing = isTranscribing,
                elapsedSec = dictationElapsedSec,
                rmsLevel = dictationRmsLevel,
                cancelMix = dictationCancelMix,
                isHoldMode = isHoldDictating,
                primaryAccent = primaryAccent,
                primaryAccentInk = primaryAccentInk,
                onCancel = {
                    haptics.tick()
                    cancelDictation()
                },
                onStopInsert = {
                    haptics.tick()
                    stopDictation(sendDirect = false)
                },
                onStopSend = {
                    haptics.tick()
                    stopDictation(sendDirect = true)
                }
            )
        } else {
            val canSend = if (editingState != null) {
                textValue.text.isNotBlank()
            } else {
                (textValue.text.isNotBlank() || attachments.isNotEmpty()) &&
                    attachments.all { it.error == null }
            }
            val showSendButton = editingState != null || textValue.text.isNotBlank() || attachments.isNotEmpty()
            val ghostTransformation = remember(inlineCompletion, colors.textMuted) {
                if (inlineCompletion.isNotBlank() &&
                    textValue.selection.collapsed &&
                    textValue.selection.end == textValue.text.length &&
                    textValue.composition == null
                ) {
                    GhostCompletionVisualTransformation(
                        ghost = inlineCompletion,
                        ghostColor = colors.textMuted.copy(alpha = 0.65f)
                    )
                } else {
                    VisualTransformation.None
                }
            }

            Surface(
                shape = RoundedCornerShape(23.dp),
                color = colors.glassSurface,
                border = BorderStroke(1.dp, colors.glassStroke),
                shadowElevation = 0.dp,
                tonalElevation = 0.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .rokBotSoftShadow(shapeRadiusDp = 23.dp)
                    .animateContentSize(animationSpec = spring(dampingRatio = 0.86f, stiffness = 420f))
            ) {
                Row(
                    modifier = Modifier
                        .defaultMinSize(minHeight = 46.dp)
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.Bottom
                ) {
                    // Leading + attach button (hidden in Edit Mode) with anchored floating popover
                    if (editingState == null) {
                        Box {
                            val attachInteraction = remember { MutableInteractionSource() }
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    showAttachSheet = !showAttachSheet
                                },
                                interactionSource = attachInteraction,
                                shape = CircleShape,
                                color = colors.bgSurface2,
                                modifier = Modifier
                                    .size(36.dp)
                                    .rokBotPressScale(pressedScale = 0.92f, interactionSource = attachInteraction)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Rounded.Add,
                                        contentDescription = tr("添加附件", "Attach"),
                                        tint = colors.textPrimary,
                                        modifier = Modifier.size(20.dp)
                                    )
                                }
                            }

                            if (showAttachSheet) {
                                val attachPopTransition = remember {
                                    MutableTransitionState(false).apply { targetState = true }
                                }
                                val popupOffsetY = -with(density) { 54.dp.roundToPx() }
                                Popup(
                                    alignment = Alignment.BottomStart,
                                    offset = IntOffset(0, popupOffsetY),
                                    onDismissRequest = { showAttachSheet = false },
                                    properties = PopupProperties(focusable = true)
                                ) {
                                    androidx.compose.animation.AnimatedVisibility(
                                        visibleState = attachPopTransition,
                                        enter = fadeIn(tween(150)) + scaleIn(
                                            initialScale = 0.88f,
                                            transformOrigin = TransformOrigin(0.14f, 1f),
                                            animationSpec = tween(170, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f))
                                        ),
                                        exit = fadeOut(tween(110)) + scaleOut(
                                            targetScale = 0.90f,
                                            transformOrigin = TransformOrigin(0.14f, 1f),
                                            animationSpec = tween(110)
                                        )
                                    ) {
                                        AttachPopoverCard(
                                            onPickPhotos = {
                                                showAttachSheet = false
                                                photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                                            },
                                            onTakePhoto = {
                                                showAttachSheet = false
                                                val values = ContentValues().apply {
                                                    put(MediaStore.Images.Media.DISPLAY_NAME, "rokbot_${System.currentTimeMillis()}.jpg")
                                                    put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                                                }
                                                val photoUri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                                                if (photoUri != null) {
                                                    cameraUri = photoUri
                                                    runCatching { cameraLauncher.launch(photoUri) }
                                                }
                                            },
                                            onChooseFile = {
                                                showAttachSheet = false
                                                filePicker.launch(arrayOf("*/*"))
                                            }
                                        )
                                    }
                                }
                            }
                        }
                        Spacer(Modifier.width(10.dp))
                    } else {
                        Spacer(Modifier.width(6.dp))
                    }

                    // Text field with true VisualTransformation inline ghost completion + swipe-right/Tab/ArrowRight accept
                    val textBoxInteraction = remember { MutableInteractionSource() }
                    @Suppress("DEPRECATION")
                    val inputTextStyle = remember(colors.textPrimary) {
                        TextStyle(
                            color = colors.textPrimary,
                            fontSize = RokBotType.inputSize,
                            lineHeight = 22.sp,
                            platformStyle = PlatformTextStyle(includeFontPadding = false)
                        )
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .pointerInput(Unit) {
                                awaitEachGesture {
                                    awaitFirstDown(pass = PointerEventPass.Initial)
                                    if (showAttachSheet) showAttachSheet = false
                                }
                            }
                            .clickable(
                                interactionSource = textBoxInteraction,
                                indication = null
                            ) {
                                if (showAttachSheet) showAttachSheet = false
                                runCatching { focusRequester.requestFocus() }
                                keyboardController?.show()
                                focusImeNonce += 1
                            }
                            .pointerInput(inlineCompletion) {
                                if (inlineCompletion.isNotBlank()) {
                                    detectHorizontalDragGestures { _, dragAmount ->
                                        if (dragAmount > 24f) {
                                            haptics.tick()
                                            onAcceptInlineCompletion()
                                        }
                                    }
                                }
                            },
                        contentAlignment = Alignment.CenterStart
                    ) {
                        BasicTextField(
                            value = textValue,
                            onValueChange = onTextChange,
                            textStyle = inputTextStyle,
                            visualTransformation = ghostTransformation,
                            cursorBrush = SolidColor(cursorColor),
                            maxLines = 6,
                            decorationBox = { innerTextField ->
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .defaultMinSize(minHeight = 36.dp)
                                        .padding(vertical = 4.dp),
                                    contentAlignment = Alignment.CenterStart
                                ) {
                                    if (textValue.text.isEmpty()) {
                                        Text(
                                            text = tr("向 ${agent.name} 提问", "Ask ${agent.name}"),
                                            style = inputTextStyle.copy(color = colors.textMuted),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    innerTextField()
                                }
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .focusRequester(focusRequester)
                                .onFocusChanged { fs ->
                                    isComposerFocused = fs.isFocused
                                    if (!fs.isFocused) {
                                        suppressSuggestionsUntilRefocus = false
                                    }
                                }
                                .onPreviewKeyEvent { ev ->
                                    if (ev.type == KeyEventType.KeyDown && inlineCompletion.isNotBlank() && activeTrigger == null) {
                                        when (ev.key) {
                                            Key.Tab, Key.DirectionRight -> {
                                                if (textValue.selection.collapsed && textValue.selection.end == textValue.text.length) {
                                                    onAcceptInlineCompletion()
                                                    true
                                                } else false
                                            }
                                            Key.Escape -> {
                                                onDismissInlineCompletion()
                                                true
                                            }
                                            else -> false
                                        }
                                    } else false
                                }
                        )
                    }

                    Spacer(Modifier.width(8.dp))

                    // Single morphing trailing control:
                    // [🎤] dictation when empty & idle -> [↑] Send when non-empty -> [■] Stop when streaming -> [✓] in Edit mode
                    val rightAction = when {
                        editingState != null -> ComposerRightAction.EDIT
                        showSendButton -> ComposerRightAction.SEND
                        isRunning -> ComposerRightAction.STOP
                        else -> ComposerRightAction.DICTATE
                    }
                    val actionMorphSpring = remember { spring<Float>(dampingRatio = 0.80f, stiffness = 500f) }
                    AnimatedContent(
                        targetState = rightAction,
                        transitionSpec = {
                            (scaleIn(initialScale = 0.80f, animationSpec = actionMorphSpring) + fadeIn(actionMorphSpring))
                                .togetherWith(scaleOut(targetScale = 0.80f, animationSpec = actionMorphSpring) + fadeOut(actionMorphSpring))
                                .using(SizeTransform(clip = false))
                        },
                        label = "composer_right_action"
                    ) { action ->
                        when (action) {
                            ComposerRightAction.EDIT -> {
                                val editInteraction = remember { MutableInteractionSource() }
                                Surface(
                                    onClick = {
                                        if (canSend) {
                                            haptics.confirm()
                                            onConfirmEdit()
                                        }
                                    },
                                    interactionSource = editInteraction,
                                    shape = CircleShape,
                                    color = if (canSend) primaryAccent else colors.bgSurface2,
                                    modifier = Modifier
                                        .size(36.dp)
                                        .rokBotPressScale(enabled = canSend, pressedScale = 0.92f, interactionSource = editInteraction)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.Check,
                                            contentDescription = tr("保存编辑", "Save edit"),
                                            tint = if (canSend) primaryAccentInk else colors.textMuted,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                            }
                            ComposerRightAction.SEND -> {
                                val sendInteraction = remember { MutableInteractionSource() }
                                Surface(
                                    onClick = {
                                        if (canSend) {
                                            haptics.tick()
                                            onSend()
                                        }
                                    },
                                    interactionSource = sendInteraction,
                                    shape = CircleShape,
                                    color = if (canSend) primaryAccent else colors.bgSurface2,
                                    modifier = Modifier
                                        .size(36.dp)
                                        .rokBotPressScale(enabled = canSend, pressedScale = 0.92f, interactionSource = sendInteraction)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.ArrowUpward,
                                            contentDescription = tr("发送", "Send"),
                                            tint = if (canSend) primaryAccentInk else colors.textMuted,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                            }
                            ComposerRightAction.STOP -> {
                                val stopInteraction = remember { MutableInteractionSource() }
                                Surface(
                                    onClick = {
                                        haptics.tick()
                                        onStopRun()
                                    },
                                    interactionSource = stopInteraction,
                                    shape = CircleShape,
                                    color = primaryAccent,
                                    modifier = Modifier
                                        .size(36.dp)
                                        .rokBotPressScale(pressedScale = 0.92f, interactionSource = stopInteraction)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.Stop,
                                            contentDescription = tr("停止", "Stop"),
                                            tint = primaryAccentInk,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                            }
                            ComposerRightAction.DICTATE -> {
                                val cancelThresholdPx = with(density) { 88.dp.toPx() }
                                Surface(
                                    shape = CircleShape,
                                    color = colors.bgSurface2,
                                    modifier = Modifier
                                        .size(36.dp)
                                        .rokBotPressScale(pressedScale = 0.92f)
                                        .clip(CircleShape)
                                        .pointerInput(Unit) {
                                            awaitEachGesture {
                                                val down = awaitFirstDown(requireUnconsumed = false)
                                                var holdStarted = false
                                                var cancelled = false
                                                var tickedCancel = false
                                                var totalDragX = 0f

                                                val holdTimer = scope.launch {
                                                    delay(220L)
                                                    holdStarted = true
                                                    haptics.heavyClick()
                                                    startDictation(holdMode = true)
                                                }

                                                try {
                                                    while (true) {
                                                        val event = awaitPointerEvent()
                                                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                                                        if (!change.pressed) {
                                                            break
                                                        }
                                                        if (holdStarted) {
                                                            val dx = change.position.x - change.previousPosition.x
                                                            totalDragX += dx
                                                            val mix = ((-totalDragX) / cancelThresholdPx).coerceIn(0f, 1f)
                                                            dictationCancelMix = mix
                                                            if (mix >= 1f && !tickedCancel) {
                                                                tickedCancel = true
                                                                cancelled = true
                                                                haptics.tick()
                                                            } else if (mix < 0.75f) {
                                                                tickedCancel = false
                                                                cancelled = false
                                                            }
                                                        }
                                                    }
                                                } finally {
                                                    holdTimer.cancel()
                                                }

                                                if (holdStarted) {
                                                    if (cancelled || dictationCancelMix >= 0.9f) {
                                                        cancelDictation()
                                                    } else {
                                                        stopDictation(sendDirect = false)
                                                    }
                                                } else {
                                                    haptics.tick()
                                                    startDictation(holdMode = false)
                                                }
                                            }
                                        }
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.Mic,
                                            contentDescription = tr("语音输入", "Dictate"),
                                            tint = colors.textPrimary,
                                            modifier = Modifier.size(19.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AttachPopoverCard(
    onPickPhotos: () -> Unit,
    onTakePhoto: () -> Unit,
    onChooseFile: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = colors.glassSurface,
        border = BorderStroke(1.dp, colors.glassStroke),
        shadowElevation = 0.dp,
        tonalElevation = 0.dp,
        modifier = Modifier
            .widthIn(min = 204.dp, max = 236.dp)
            .rokBotSoftShadow(shapeRadiusDp = 22.dp)
    ) {
        Column(modifier = Modifier.padding(vertical = 5.dp)) {
            AttachPopoverRow(
                icon = Icons.Outlined.PhotoLibrary,
                label = tr("照片或视频", "Photo or video"),
                onClick = onPickPhotos
            )
            AttachPopoverRow(
                icon = Icons.Outlined.PhotoCamera,
                label = tr("拍照", "Take photo"),
                onClick = onTakePhoto
            )
            AttachPopoverRow(
                icon = Icons.Outlined.Folder,
                label = tr("选择文件", "Choose file"),
                onClick = onChooseFile
            )
        }
    }
}

@Composable
private fun AttachPopoverRow(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(46.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = colors.textSecondary,
            modifier = Modifier.size(20.dp)
        )
        Spacer(Modifier.width(13.dp))
        Text(
            text = label,
            color = colors.textPrimary,
            fontSize = 15.5.sp,
            fontWeight = FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun FailedSendsBanner(
    summary: FailedSendsSummary,
    onJump: () -> Unit,
    onRetryAll: () -> Unit,
    onDiscardAll: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.danger.copy(alpha = if (colors.isDark) 0.2f else 0.1f),
        border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.42f)),
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 6.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onJump)
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Rounded.ErrorOutline,
                contentDescription = null,
                tint = colors.danger,
                modifier = Modifier.size(18.dp)
            )
            Spacer(Modifier.width(8.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = if (summary.count == 1) {
                        tr("1 条消息发送失败", "1 message failed to send")
                    } else {
                        tr("${summary.count} 条消息发送失败", "${summary.count} messages failed to send")
                    },
                    color = colors.danger,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1
                )
                if (!summary.firstError.isNullOrBlank()) {
                    Text(
                        text = summary.firstError,
                        color = colors.textSecondary,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Spacer(Modifier.width(6.dp))
            Surface(
                onClick = onRetryAll,
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.danger
            ) {
                Text(
                    text = tr("全部重试", "Retry All"),
                    color = Color.White,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                )
            }
            Spacer(Modifier.width(4.dp))
            IconButton(
                onClick = onDiscardAll,
                modifier = Modifier.size(26.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = tr("放弃", "Discard"),
                    tint = colors.danger,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
    }
}

@Composable
private fun StagedAttachmentCard(
    att: ComposerAttachmentItem,
    onRemove: () -> Unit,
    onRetry: () -> Unit,
    onPreview: () -> Unit
) {
    val colors = RokBotPalette
    val context = LocalContext.current
    val hasError = !att.error.isNullOrBlank()

    if (att.isImageOrVideo) {
        val videoThumb by produceState<ImageBitmap?>(initialValue = null, key1 = att.localUri, key2 = att.isVideo) {
            value = if (att.isVideo && att.localUri.isNotBlank()) {
                extractLocalVideoThumbnail(context, att.localUri)
            } else {
                null
            }
        }
        Box(
            modifier = Modifier
                .size(64.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(colors.bgSurface2)
                .clickable { if (hasError) onRetry() else onPreview() }
        ) {
            if (att.isVideo) {
                val thumb = videoThumb
                if (thumb != null) {
                    Image(
                        bitmap = thumb,
                        contentDescription = att.name,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.Videocam,
                            contentDescription = att.name,
                            tint = colors.textMuted,
                            modifier = Modifier.size(22.dp)
                        )
                    }
                }
                if (!hasError && att.committedPath != null) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.Center)
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.56f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(14.dp)
                        )
                    }
                }
            } else {
                AsyncImage(
                    model = att.localUri,
                    contentDescription = att.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
            if (hasError) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(colors.danger.copy(alpha = 0.72f)),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                        Text(tr("重试", "Retry"), color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            } else if (att.committedPath == null) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Color.Black.copy(alpha = 0.42f)),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(
                        progress = { att.progress.coerceIn(0.05f, 1f) },
                        modifier = Modifier.size(26.dp),
                        strokeWidth = 2.5.dp,
                        color = Color.White
                    )
                }
            }
            RemoveAttachmentBadge(onClick = onRemove, modifier = Modifier.align(Alignment.TopEnd))
        }
    } else {
        // Non-image file chip (never passes PDF/DOC/ZIP to AsyncImage!)
        Box(
            modifier = Modifier
                .widthIn(min = 136.dp, max = 186.dp)
                .height(64.dp)
        ) {
            Surface(
                onClick = { if (hasError) onRetry() },
                shape = RoundedCornerShape(12.dp),
                color = if (hasError) colors.danger.copy(alpha = 0.12f) else colors.bgCard,
                border = BorderStroke(RokBotSize.border, if (hasError) colors.danger else colors.border),
                modifier = Modifier.fillMaxSize()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(start = 10.dp, end = 24.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (hasError) colors.danger.copy(alpha = 0.16f) else colors.bgSurface2),
                        contentAlignment = Alignment.Center
                    ) {
                        when {
                            hasError -> Icon(Icons.Rounded.Refresh, contentDescription = null, tint = colors.danger, modifier = Modifier.size(18.dp))
                            att.committedPath == null -> CircularProgressIndicator(
                                progress = { att.progress.coerceIn(0.05f, 1f) },
                                modifier = Modifier.size(20.dp),
                                strokeWidth = 2.2.dp,
                                color = colors.blueAccent
                            )
                            else -> Icon(
                                imageVector = iconForFileMime(att.mimeType, att.name),
                                contentDescription = null,
                                tint = colors.blueAccent,
                                modifier = Modifier.size(19.dp)
                            )
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = att.name,
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = when {
                                hasError -> tr("上传失败 · 点按重试", "Failed · Tap retry")
                                att.size > 0L -> formatFileSizeShort(att.size)
                                att.committedPath == null -> tr("上传中…", "Uploading…")
                                else -> tr("已就绪", "Ready")
                            },
                            color = if (hasError) colors.danger else colors.textMuted,
                            fontSize = 10.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
            RemoveAttachmentBadge(onClick = onRemove, modifier = Modifier.align(Alignment.TopEnd))
        }
    }
}

@Composable
private fun RemoveAttachmentBadge(onClick: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = Color.Black.copy(alpha = 0.65f),
        modifier = modifier
            .padding(3.dp)
            .size(20.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(Icons.Rounded.Close, contentDescription = "Remove", tint = Color.White, modifier = Modifier.size(13.dp))
        }
    }
}

@Composable
private fun DictationPillBar(
    isRecording: Boolean,
    isTranscribing: Boolean,
    elapsedSec: Int,
    rmsLevel: Float,
    cancelMix: Float,
    isHoldMode: Boolean,
    primaryAccent: Color,
    primaryAccentInk: Color,
    onCancel: () -> Unit,
    onStopInsert: () -> Unit,
    onStopSend: () -> Unit
) {
    val colors = RokBotPalette
    val cancelTint by animateColorAsState(
        targetValue = if (cancelMix > 0.35f) colors.danger else colors.bgSurface2,
        label = "dictation_cancel_bg"
    )
    val pillBorderColor by animateColorAsState(
        targetValue = if (cancelMix > 0.6f) colors.danger else colors.glassStroke,
        label = "dictation_border"
    )

    Surface(
        shape = RoundedCornerShape(23.dp),
        color = colors.glassSurface,
        border = BorderStroke(1.dp, pillBorderColor),
        shadowElevation = 0.dp,
        tonalElevation = 0.dp,
        modifier = Modifier
            .fillMaxWidth()
            .rokBotSoftShadow(shapeRadiusDp = 23.dp)
    ) {
        Row(
            modifier = Modifier
                .defaultMinSize(minHeight = 46.dp)
                .padding(horizontal = 8.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // Left Cancel (×) button
            Surface(
                onClick = onCancel,
                shape = CircleShape,
                color = cancelTint,
                modifier = Modifier.size(36.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = tr("取消录音", "Cancel dictation"),
                        tint = if (cancelMix > 0.35f) Color.White else colors.textPrimary,
                        modifier = Modifier.size(19.dp)
                    )
                }
            }

            Spacer(Modifier.width(10.dp))

            // Center live waveform + timer / status
            Row(
                modifier = Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (isTranscribing) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = primaryAccent
                    )
                    Text(
                        text = tr("正在识别语音…", "Transcribing…"),
                        color = colors.textSecondary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium
                    )
                } else {
                    DictationWaveformBars(level = rmsLevel, accent = if (cancelMix > 0.6f) colors.danger else colors.danger)
                    Text(
                        text = "%02d:%02d".format(elapsedSec / 60, elapsedSec % 60),
                        color = colors.textPrimary,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (isHoldMode) {
                        Text(
                            text = if (cancelMix > 0.7f) tr("松开取消", "Release to cancel") else tr("← 左滑取消", "← Slide to cancel"),
                            color = if (cancelMix > 0.7f) colors.danger else colors.textMuted,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            if (isRecording && !isTranscribing) {
                Spacer(Modifier.width(6.dp))
                // Stop & Insert into input
                Surface(
                    onClick = onStopInsert,
                    shape = CircleShape,
                    color = colors.bgSurface2,
                    modifier = Modifier.size(36.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.Check,
                            contentDescription = tr("转为文字", "Insert text"),
                            tint = colors.textPrimary,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
                Spacer(Modifier.width(6.dp))
                // Stop & Send immediately
                Surface(
                    onClick = onStopSend,
                    shape = CircleShape,
                    color = primaryAccent,
                    modifier = Modifier.size(36.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.ArrowUpward,
                            contentDescription = tr("转写并发送", "Transcribe and send"),
                            tint = primaryAccentInk,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DictationWaveformBars(level: Float, accent: Color) {
    val barFactors = remember { floatArrayOf(0.45f, 0.75f, 1.0f, 0.8f, 0.55f, 0.9f, 0.5f) }
    Row(
        horizontalArrangement = Arrangement.spacedBy(2.5.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.height(20.dp)
    ) {
        barFactors.forEachIndexed { idx, factor ->
            val targetH = (4f + 15f * (0.18f + level * 0.82f) * factor).coerceIn(4f, 19f)
            val animH by animateFloatAsState(targetValue = targetH, animationSpec = tween(90), label = "dict_bar_$idx")
            Box(
                modifier = Modifier
                    .width(2.5.dp)
                    .height(animH.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(accent)
            )
        }
    }
}

/**
 * Focus-gated Suggestions Strip with subtle monochrome pills (`colors.bgCard` + `colors.border` hairline + muted icon/text):
 *  - Staggered `[86.dp, 118.dp, 72.dp]` shimmer skeleton pills while loading
 *  - Fixed trailing `×` dismiss button
 */
@Composable
private fun SuggestionsBarRow(
    chips: List<SuggestionChipItem>,
    isLoading: Boolean,
    onTap: (SuggestionChipItem) -> Unit,
    onLongPress: (SuggestionChipItem) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(38.dp)
            .padding(bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            modifier = Modifier
                .weight(1f)
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            chips.forEachIndexed { idx, chip ->
                var visible by remember(chip.text) { mutableStateOf(false) }
                LaunchedEffect(chip.text) {
                    delay(idx * RokBotMotion.chipStaggerMs.toLong())
                    visible = true
                }
                val alpha by animateFloatAsState(
                    targetValue = if (visible) 1f else 0f,
                    animationSpec = tween(RokBotMotion.chipFadeInMs),
                    label = "chip_fade"
                )
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier
                        .alpha(alpha)
                        .height(31.dp)
                        .widthIn(max = 220.dp)
                        .clip(RoundedCornerShape(RokBotRadius.pill))
                        .combinedClickable(
                            onClick = { onTap(chip) },
                            onLongClick = { onLongPress(chip) }
                        )
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 11.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        val leadingIcon = when (chip.kind) {
                            SuggestionChipKind.PHRASE -> Icons.Rounded.Bolt
                            SuggestionChipKind.AI -> Icons.Rounded.AutoAwesome
                            SuggestionChipKind.FREQUENT -> Icons.Rounded.History
                            SuggestionChipKind.LOCAL_MATCH -> Icons.Rounded.SubdirectoryArrowRight
                        }
                        Icon(
                            imageVector = leadingIcon,
                            contentDescription = null,
                            tint = colors.textMuted,
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(Modifier.width(5.dp))
                        Text(
                            text = chip.text,
                            color = colors.textSecondary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            if (isLoading) {
                val shimmerWidths = remember { listOf(86.dp, 118.dp, 72.dp) }
                shimmerWidths.forEachIndexed { idx, w ->
                    var showShimmer by remember { mutableStateOf(false) }
                    LaunchedEffect(idx) {
                        delay(idx * 120L)
                        showShimmer = true
                    }
                    if (showShimmer) {
                        ShimmerBox(modifier = Modifier.width(w).height(29.dp))
                    }
                }
            }
        }

        Spacer(Modifier.width(4.dp))
        IconButton(onClick = onDismiss, modifier = Modifier.size(28.dp)) {
            Icon(
                Icons.Rounded.Close,
                contentDescription = tr("关闭建议", "Dismiss suggestions"),
                tint = colors.textSecondary,
                modifier = Modifier.size(17.dp)
            )
        }
    }
}

@Composable
private fun MentionSuggestionMenu(
    prefix: String,
    query: String,
    isGroupChat: Boolean,
    agents: List<AgentSummary>,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    groupMemberIds: Set<String>,
    onPick: (String) -> Unit
) {
    val colors = RokBotPalette
    val showEveryone = prefix == "@" && isGroupChat &&
        (query.isEmpty() || "everyone".contains(query, ignoreCase = true) || "所有人".contains(query))
    val agentCandidates = remember(prefix, query, agents) {
        if (prefix == "@") {
            agents.filter { it.name.contains(query, ignoreCase = true) || it.id.contains(query, ignoreCase = true) }
                .take(6)
        } else emptyList()
    }
    val commandCandidates = remember(prefix, query) {
        if (prefix != "@") {
            listOf(
                "/compact" to "Compact context",
                "/fresh" to "Start fresh conversation",
                "/computer" to "Open computer viewer",
                "/search" to "Search conversation"
            ).filter { it.first.contains(query, ignoreCase = true) }
        } else emptyList()
    }
    if (prefix == "@" && !showEveryone && agentCandidates.isEmpty()) return
    if (prefix != "@" && commandCandidates.isEmpty()) return

    Surface(
        shape = RoundedCornerShape(22.dp),
        color = colors.glassSurface,
        border = BorderStroke(1.dp, colors.glassStroke),
        shadowElevation = 0.dp,
        tonalElevation = 0.dp,
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 6.dp)
            .rokBotSoftShadow(shapeRadiusDp = 22.dp)
    ) {
        Column {
            if (prefix == "@") {
                if (showEveryone) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPick("@everyone") }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(24.dp)
                                .clip(CircleShape)
                                .background(colors.bgSurface2),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Groups,
                                contentDescription = null,
                                tint = colors.textSecondary,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Text("everyone", color = colors.textPrimary, fontWeight = FontWeight.Medium, fontSize = 15.sp)
                    }
                    if (agentCandidates.isNotEmpty()) {
                        HorizontalDivider(
                            modifier = Modifier.padding(start = 48.dp),
                            thickness = RokBotSize.divider,
                            color = colors.borderSubtle
                        )
                    }
                }
                agentCandidates.forEachIndexed { idx, bot ->
                    val token = "@${bot.name.ifBlank { bot.id }}"
                    val isMember = bot.id in groupMemberIds
                    if (idx > 0) {
                        HorizontalDivider(
                            modifier = Modifier.padding(start = 48.dp),
                            thickness = RokBotSize.divider,
                            color = colors.borderSubtle
                        )
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPick(token) }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        AgentAvatar(
                            agent = bot,
                            allAgents = allAgents,
                            gatewayUrl = gatewayUrl,
                            size = 24.dp
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(bot.name.ifBlank { bot.id }, color = colors.textPrimary, fontWeight = FontWeight.Medium, fontSize = 15.sp)
                        if (isMember) {
                            Spacer(Modifier.width(6.dp))
                            Surface(
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                color = colors.blueAccent.copy(alpha = 0.14f)
                            ) {
                                Text(
                                    text = tr("群成员", "Member"),
                                    color = colors.blueAccent,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp)
                                )
                            }
                        }
                        if (bot.title.isNotBlank()) {
                            Spacer(Modifier.width(8.dp))
                            Text(bot.title, color = colors.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            } else {
                commandCandidates.forEach { (token, desc) ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPick(token) }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(token, color = colors.textPrimary, fontWeight = FontWeight.Medium, fontSize = 14.sp)
                        if (desc.isNotBlank()) {
                            Spacer(Modifier.width(10.dp))
                            Text(desc, color = colors.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

private fun iconForFileMime(mimeType: String?, name: String) = when {
    mimeType?.contains("pdf", ignoreCase = true) == true || name.endsWith(".pdf", true) -> Icons.Rounded.PictureAsPdf
    mimeType?.startsWith("audio/", ignoreCase = true) == true || name.endsWith(".mp3", true) || name.endsWith(".wav", true) -> Icons.Rounded.AudioFile
    mimeType?.contains("zip", ignoreCase = true) == true || name.endsWith(".zip", true) || name.endsWith(".tar", true) -> Icons.Rounded.FolderZip
    else -> Icons.Rounded.Description
}

private fun formatFileSizeShort(bytes: Long): String {
    if (bytes <= 0L) return ""
    val kb = bytes / 1024.0
    if (kb < 1024.0) return "%.0f KB".format(kb.coerceAtLeast(1.0))
    val mb = kb / 1024.0
    return "%.1f MB".format(mb)
}

@SuppressLint("MissingPermission")
private suspend fun recordDictationPcm16(
    sampleRate: Int,
    keepRecording: () -> Boolean,
    onLevel: (Float) -> Unit,
    onSizeLimitReached: () -> Unit
): ByteArray {
    val minBuf = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (minBuf <= 0) error("AudioRecord unsupported")
    val recorder = AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(minBuf, sampleRate)
    )
    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
        recorder.release()
        error("AudioRecord failed to initialize")
    }
    val out = ByteArrayOutputStream()
    val buf = ByteArray(2048)
    try {
        recorder.startRecording()
        while (currentCoroutineContext().isActive && keepRecording()) {
            val read = recorder.read(buf, 0, buf.size)
            if (read > 0) {
                if (out.size() + read > MAX_DICTATION_PCM_BYTES) {
                    val remaining = (MAX_DICTATION_PCM_BYTES - out.size()).coerceAtLeast(0)
                    if (remaining > 0) out.write(buf, 0, remaining)
                    onSizeLimitReached()
                    break
                }
                out.write(buf, 0, read)
                var peak = 0
                var i = 0
                while (i + 1 < read) {
                    val sample = ((buf[i + 1].toInt() shl 8) or (buf[i].toInt() and 0xFF)).toShort().toInt()
                    peak = maxOf(peak, abs(sample))
                    i += 2
                }
                onLevel((peak / 32768f).coerceIn(0f, 1f))
            }
        }
    } finally {
        onLevel(0f)
        runCatching {
            recorder.stop()
            recorder.release()
        }
    }
    return out.toByteArray()
}

private fun wrapWavHeader(pcmData: ByteArray, sampleRate: Int): ByteArray {
    val totalDataLen = pcmData.size + 36
    val byteRate = sampleRate * 2
    val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
        put("RIFF".toByteArray())
        putInt(totalDataLen)
        put("WAVE".toByteArray())
        put("fmt ".toByteArray())
        putInt(16)
        putShort(1.toShort())
        putShort(1.toShort())
        putInt(sampleRate)
        putInt(byteRate)
        putShort(2.toShort())
        putShort(16.toShort())
        put("data".toByteArray())
        putInt(pcmData.size)
    }.array()
    return header + pcmData
}

/**
 * Extracts a crisp first-frame thumbnail for a queued local video `content://` or file path
 * so pre-send composer attachments never render as blank gray tiles.
 */
private suspend fun extractLocalVideoThumbnail(
    context: Context,
    rawUri: String
): ImageBitmap? = withContext(Dispatchers.IO) {
    runCatching {
        val retriever = MediaMetadataRetriever()
        try {
            if (rawUri.startsWith("content://", ignoreCase = true) || rawUri.startsWith("file://", ignoreCase = true)) {
                retriever.setDataSource(context, Uri.parse(rawUri))
            } else {
                retriever.setDataSource(rawUri)
            }
            val raw = retriever.getFrameAtTime(100_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                ?: retriever.getFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                ?: retriever.frameAtTime
                ?: return@runCatching null
            val maxDim = maxOf(raw.width, raw.height)
            val scaled = if (maxDim > 256 && raw.width > 0 && raw.height > 0) {
                val ratio = 256f / maxDim.toFloat()
                val w = (raw.width * ratio).toInt().coerceAtLeast(1)
                val h = (raw.height * ratio).toInt().coerceAtLeast(1)
                Bitmap.createScaledBitmap(raw, w, h, true).also {
                    if (it !== raw) raw.recycle()
                }
            } else {
                raw
            }
            scaled.asImageBitmap()
        } finally {
            runCatching { retriever.release() }
        }
    }.getOrNull()
}
