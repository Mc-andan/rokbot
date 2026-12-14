package dev.rokbot.app.ui.chat

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.OpenInFull
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.BotHues
import dev.rokbot.app.ui.components.RokBotHaptics
import dev.rokbot.app.ui.components.dampedSpring
import dev.rokbot.app.ui.components.holdBackSwipeWhileDragging
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotSandTokens
import dev.rokbot.app.ui.theme.SandChatType
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.delay
import kotlin.math.abs

enum class TableAlign {
    LEFT, CENTER, RIGHT
}

data class TaskItem(
    val checked: Boolean,
    val text: String
)

sealed interface MarkdownBlock {
    data class Prose(val markdown: String) : MarkdownBlock
    data class CodeBlock(val lang: String, val code: String, val isClosed: Boolean) : MarkdownBlock
    data class Table(
        val headers: List<String>,
        val alignments: List<TableAlign>,
        val rows: List<List<String>>
    ) : MarkdownBlock
    data class Blockquote(val lines: List<String>) : MarkdownBlock
    data class TaskList(val items: List<TaskItem>) : MarkdownBlock
    data class MathBlock(val expression: String) : MarkdownBlock
    data class ThinkingBlock(val content: String, val isClosed: Boolean) : MarkdownBlock
    data object ThematicBreak : MarkdownBlock
}

sealed interface ProseElement {
    data class Heading(val level: Int, val text: String) : ProseElement
    data class BulletItem(val indentLevel: Int, val text: String) : ProseElement
    data class OrderedItem(val indentLevel: Int, val marker: String, val text: String) : ProseElement
    data class Paragraph(val text: String) : ProseElement
}

sealed interface RichSegment {
    data class BubbleBlocks(val blocks: List<MarkdownBlock>) : RichSegment
    data class StandaloneTable(val table: MarkdownBlock.Table) : RichSegment
}

/** Shared lock toggled while user drags horizontally inside a TableCard so parent swipes yield. */
val LocalTableHorizontalDragLock = staticCompositionLocalOf<MutableState<Boolean>?> { null }

/** Optional in-app URL / deep-link router (`grokbot://`, `rokbot://`). Returns true if handled in-app. */
val LocalInAppLinkHandler = staticCompositionLocalOf<((String) -> Boolean)?> { null }

fun isInAppDeepLinkUrl(url: String): Boolean {
    val lower = url.trim().lowercase()
    return lower.startsWith("grokbot://") || lower.startsWith("rokbot://") || lower.startsWith("rokbot-local://")
}

private val TASK_LINE_REGEX = Regex("^\\s*[-*]\\s+\\[([ xX])]\\s+(.*)$")
private val THINK_OPEN_REGEX = Regex("^<(think|thinking)>\\s*(.*)$", RegexOption.IGNORE_CASE)
private val THINK_CLOSE_REGEX = Regex("</(think|thinking)>", RegexOption.IGNORE_CASE)
private val INLINE_MATH_REGEX = Regex("(?<!\\\\)\\$(?!\\s)([^\\n$]+?)(?<!\\s)\\$")
private val HEADING_LINE_REGEX = Regex("^\\s{0,3}(#{1,6})\\s+(.*?)(?:\\s+#+)?\\s*$")
private val BULLET_LINE_REGEX = Regex("^(\\s*)[-*+]\\s+(.*)$")
private val ORDERED_LINE_REGEX = Regex("^(\\s*)(\\d{1,3}[.)])\\s+(.*)$")
private val MD_LINK_REGEX = Regex("\\[([^\\]\\n]+)]\\(((?:https?://|grokbot://|rokbot://|rokbot-local://)[^)\\s]+)\\)")
private val BARE_URL_REGEX = Regex("(https?://|grokbot://|rokbot://|rokbot-local://)[^\\s<>\\[\\]\"']+")
private val MENTION_TOKEN_REGEX = Regex("@[A-Za-z0-9_\\u4E00-\\u9FFF-]+")

internal fun trimBareUrlPunctuation(rawUrl: String): String {
    var out = rawUrl
    while (out.isNotEmpty()) {
        val last = out.last()
        if (last in charArrayOf('.', ',', ';', ':', '!', '?')) {
            out = out.dropLast(1)
        } else if (last == ')' && out.count { it == '(' } < out.count { it == ')' }) {
            out = out.dropLast(1)
        } else {
            break
        }
    }
    return out
}

fun extractDeepAndWebUrls(raw: String): List<String> {
    if (raw.isBlank()) return emptyList()
    val results = LinkedHashSet<String>()
    var i = 0
    while (i < raw.length) {
        val md = MD_LINK_REGEX.matchAt(raw, i)
        if (md != null) {
            results.add(md.groupValues[2])
            i = md.range.last + 1
            continue
        }
        val bare = BARE_URL_REGEX.matchAt(raw, i)
        if (bare != null) {
            val cleaned = trimBareUrlPunctuation(bare.value)
            if (cleaned.isNotEmpty()) results.add(cleaned)
            i += cleaned.length.coerceAtLeast(1)
            continue
        }
        i++
    }
    return results.toList()
}

object RokBotMarkdownParser {
    fun parseBlocks(raw: String): List<MarkdownBlock> {
        if (raw.isBlank()) return emptyList()
        val lines = raw.replace("\r\n", "\n").split('\n')
        val out = mutableListOf<MarkdownBlock>()
        val proseBuf = mutableListOf<String>()

        fun flushProse() {
            val text = proseBuf.joinToString("\n").trim('\n')
            if (text.isNotBlank()) {
                out.add(MarkdownBlock.Prose(text))
            }
            proseBuf.clear()
        }

        var i = 0
        while (i < lines.size) {
            val line = lines[i]
            val trimmed = line.trimStart()

            // 1. Fenced code block (``` or ~~~) — handles unclosed streaming fences!
            if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
                flushProse()
                val fenceChar = trimmed.first()
                val fenceLen = trimmed.takeWhile { it == fenceChar }.length.coerceAtLeast(3)
                val fencePrefix = fenceChar.toString().repeat(fenceLen)
                val lang = trimmed.drop(fenceLen).trim()
                val codeLines = mutableListOf<String>()
                var closed = false
                i++
                while (i < lines.size) {
                    val cur = lines[i]
                    if (cur.trimStart().startsWith(fencePrefix) && cur.trim().all { it == fenceChar }) {
                        closed = true
                        i++
                        break
                    }
                    codeLines.add(cur)
                    i++
                }
                out.add(MarkdownBlock.CodeBlock(lang = lang, code = codeLines.joinToString("\n"), isClosed = closed))
                continue
            }

            // 2. Collapsible <think> / <thinking> accordion (including streaming unclosed blocks)
            val thinkMatch = THINK_OPEN_REGEX.matchEntire(trimmed)
            if (thinkMatch != null) {
                flushProse()
                val tag = thinkMatch.groupValues[1].lowercase()
                val closeTag = "</$tag>"
                val afterOpen = thinkMatch.groupValues[2]
                val closeIdxSameLine = afterOpen.indexOf(closeTag, ignoreCase = true)
                if (closeIdxSameLine >= 0) {
                    val inside = afterOpen.substring(0, closeIdxSameLine).trim()
                    if (inside.isNotEmpty()) {
                        out.add(MarkdownBlock.ThinkingBlock(content = inside, isClosed = true))
                    }
                    i++
                    continue
                }
                val thinkLines = mutableListOf<String>()
                if (afterOpen.isNotBlank()) thinkLines.add(afterOpen)
                var closed = false
                i++
                while (i < lines.size) {
                    val cur = lines[i]
                    val closeMatch = THINK_CLOSE_REGEX.find(cur)
                    if (closeMatch != null) {
                        val beforeClose = cur.substring(0, closeMatch.range.first).trimEnd()
                        if (beforeClose.isNotBlank()) thinkLines.add(beforeClose)
                        closed = true
                        i++
                        break
                    }
                    thinkLines.add(cur)
                    i++
                }
                out.add(MarkdownBlock.ThinkingBlock(content = thinkLines.joinToString("\n").trim(), isClosed = closed))
                continue
            }

            // 3. Display Math block ($$ ... $$)
            if (trimmed.startsWith("$$")) {
                flushProse()
                val rest = trimmed.drop(2)
                val closeSameLine = rest.indexOf("$$")
                if (closeSameLine >= 0 && rest.isNotBlank()) {
                    out.add(MarkdownBlock.MathBlock(rest.substring(0, closeSameLine).trim()))
                    i++
                    continue
                }
                val mathLines = mutableListOf<String>()
                if (rest.isNotBlank()) mathLines.add(rest)
                i++
                while (i < lines.size) {
                    val cur = lines[i]
                    val curTrim = cur.trim()
                    if (curTrim.endsWith("$$")) {
                        val before = curTrim.dropLast(2).trim()
                        if (before.isNotBlank()) mathLines.add(before)
                        i++
                        break
                    }
                    mathLines.add(cur)
                    i++
                }
                val expr = mathLines.joinToString("\n").trim()
                if (expr.isNotEmpty()) {
                    out.add(MarkdownBlock.MathBlock(expr))
                }
                continue
            }

            // 4. Standalone Thematic Break (--- / *** / ___)
            if (isThematicBreak(trimmed)) {
                flushProse()
                out.add(MarkdownBlock.ThematicBreak)
                i++
                continue
            }

            // 5. GFM Table (header line with | followed by separator line |---|)
            if (i + 1 < lines.size && looksLikeTableRow(line) && isTableSeparator(lines[i + 1])) {
                flushProse()
                val headers = splitTableCells(line)
                val alignments = parseAlignments(lines[i + 1], headers.size)
                val rows = mutableListOf<List<String>>()
                i += 2
                while (i < lines.size && looksLikeTableRow(lines[i])) {
                    val rowCells = splitTableCells(lines[i])
                    if (rowCells.isNotEmpty()) {
                        rows.add(rowCells)
                    }
                    i++
                }
                out.add(MarkdownBlock.Table(headers = headers, alignments = alignments, rows = rows))
                continue
            }

            // 6. Task checkbox list (- [ ] / - [x])
            if (TASK_LINE_REGEX.matches(line)) {
                flushProse()
                val tasks = mutableListOf<TaskItem>()
                while (i < lines.size) {
                    val m = TASK_LINE_REGEX.matchEntire(lines[i]) ?: break
                    val checked = m.groupValues[1].equals("x", ignoreCase = true)
                    tasks.add(TaskItem(checked = checked, text = m.groupValues[2].trim()))
                    i++
                }
                out.add(MarkdownBlock.TaskList(tasks))
                continue
            }

            // 7. Blockquote (> ...)
            if (trimmed.startsWith(">")) {
                flushProse()
                val quoteLines = mutableListOf<String>()
                while (i < lines.size) {
                    val qTrim = lines[i].trimStart()
                    if (!qTrim.startsWith(">")) break
                    quoteLines.add(qTrim.drop(1).removePrefix(" "))
                    i++
                }
                out.add(MarkdownBlock.Blockquote(quoteLines))
                continue
            }

            proseBuf.add(line)
            i++
        }
        flushProse()
        return out
    }

    /** Segments blocks so GFM tables render as standalone TableCards outside the text bubble. */
    fun segmentForBubbleAndTables(blocks: List<MarkdownBlock>): List<RichSegment> {
        if (blocks.isEmpty()) return emptyList()
        val out = mutableListOf<RichSegment>()
        val buf = mutableListOf<MarkdownBlock>()
        for (b in blocks) {
            if (b is MarkdownBlock.Table) {
                if (buf.isNotEmpty()) {
                    out.add(RichSegment.BubbleBlocks(buf.toList()))
                    buf.clear()
                }
                out.add(RichSegment.StandaloneTable(b))
            } else {
                buf.add(b)
            }
        }
        if (buf.isNotEmpty()) {
            out.add(RichSegment.BubbleBlocks(buf.toList()))
        }
        return out
    }

    /** Splits prose markdown into headings, bullet/ordered lists, and paragraphs so rich inline overlays never collapse structure. */
    fun parseProseElements(markdown: String): List<ProseElement> {
        if (markdown.isBlank()) return emptyList()
        val lines = markdown.replace("\r\n", "\n").split('\n')
        val out = mutableListOf<ProseElement>()
        val paraBuf = mutableListOf<String>()

        fun flushPara() {
            val text = paraBuf.joinToString("\n").trim('\n')
            if (text.isNotBlank()) {
                out.add(ProseElement.Paragraph(text))
            }
            paraBuf.clear()
        }

        for (line in lines) {
            if (line.isBlank()) {
                flushPara()
                continue
            }
            val hMatch = HEADING_LINE_REGEX.matchEntire(line)
            if (hMatch != null) {
                flushPara()
                val level = hMatch.groupValues[1].length.coerceIn(1, 6)
                out.add(ProseElement.Heading(level = level, text = hMatch.groupValues[2].trim()))
                continue
            }
            val bMatch = BULLET_LINE_REGEX.matchEntire(line)
            if (bMatch != null) {
                flushPara()
                val indent = (bMatch.groupValues[1].length / 2).coerceIn(0, 4)
                out.add(ProseElement.BulletItem(indentLevel = indent, text = bMatch.groupValues[2].trim()))
                continue
            }
            val oMatch = ORDERED_LINE_REGEX.matchEntire(line)
            if (oMatch != null) {
                flushPara()
                val indent = (oMatch.groupValues[1].length / 2).coerceIn(0, 4)
                out.add(ProseElement.OrderedItem(indentLevel = indent, marker = oMatch.groupValues[2], text = oMatch.groupValues[3].trim()))
                continue
            }
            paraBuf.add(line)
        }
        flushPara()
        return out
    }

    private fun isThematicBreak(trimmed: String): Boolean {
        if (trimmed.length < 3) return false
        val ch = trimmed.first()
        if (ch != '-' && ch != '*' && ch != '_') return false
        return trimmed.all { it == ch || it == ' ' } && trimmed.count { it == ch } >= 3
    }

    private fun looksLikeTableRow(line: String): Boolean {
        val t = line.trim()
        return t.contains('|') && t.count { it == '|' } >= 1 && !t.startsWith(">")
    }

    private fun isTableSeparator(line: String): Boolean {
        val t = line.trim()
        if (!t.contains('|') || !t.contains('-')) return false
        val cells = splitTableCells(t)
        if (cells.isEmpty()) return false
        return cells.all { cell ->
            val c = cell.trim()
            c.isNotEmpty() && c.matches(Regex("^:?-{2,}:?$"))
        }
    }

    private fun splitTableCells(line: String): List<String> {
        var t = line.trim()
        if (t.startsWith("|")) t = t.drop(1)
        if (t.endsWith("|")) t = t.dropLast(1)
        return t.split('|').map { it.trim() }
    }

    private fun parseAlignments(sepLine: String, cols: Int): List<TableAlign> {
        val cells = splitTableCells(sepLine)
        return List(cols) { idx ->
            val raw = cells.getOrNull(idx)?.trim().orEmpty()
            val left = raw.startsWith(":")
            val right = raw.endsWith(":")
            when {
                left && right -> TableAlign.CENTER
                right -> TableAlign.RIGHT
                else -> TableAlign.LEFT
            }
        }
    }
}

@Composable
fun RokBotMarkdown(
    content: String,
    textColor: Color,
    isStreaming: Boolean = false,
    entryId: String = "",
    allAgents: List<AgentSummary> = emptyList(),
    gatewayUrl: String? = null,
    isGroupChat: Boolean = false,
    onClickBotChip: ((AgentSummary) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val blocks = remember(content) { RokBotMarkdownParser.parseBlocks(content) }
    RokBotMarkdownBlocks(
        blocks = blocks,
        textColor = textColor,
        isStreaming = isStreaming,
        entryId = entryId,
        allAgents = allAgents,
        gatewayUrl = gatewayUrl,
        isGroupChat = isGroupChat,
        onClickBotChip = onClickBotChip,
        modifier = modifier
    )
}

@Composable
fun RokBotMarkdownBlocks(
    blocks: List<MarkdownBlock>,
    textColor: Color,
    isStreaming: Boolean = false,
    entryId: String = "",
    allAgents: List<AgentSummary> = emptyList(),
    gatewayUrl: String? = null,
    isGroupChat: Boolean = false,
    onClickBotChip: ((AgentSummary) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val findHighlights = LocalChatFindHighlights.current
    val findQuery = findHighlights.query.trim()
    val isActiveFindEntry = entryId.isNotBlank() && findHighlights.activeEntryId == entryId

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        blocks.forEachIndexed { idx, block ->
            val isLast = idx == blocks.lastIndex
            when (block) {
                is MarkdownBlock.Prose -> {
                    val proseText = block.markdown
                    val elements = remember(proseText) { RokBotMarkdownParser.parseProseElements(proseText) }
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        elements.forEach { el ->
                            when (el) {
                                is ProseElement.Heading -> {
                                    val hStyle = when {
                                        el.level <= 3 -> SandChatType.h1ToH3(textColor)
                                        el.level == 4 -> SandChatType.h4(textColor)
                                        else -> SandChatType.h5ToH6(textColor)
                                    }
                                    SandRichInlineText(
                                        raw = el.text,
                                        style = hStyle,
                                        textColor = textColor,
                                        allAgents = allAgents,
                                        gatewayUrl = gatewayUrl,
                                        findQuery = findQuery,
                                        isActiveFindEntry = isActiveFindEntry,
                                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                                        onClickBotChip = onClickBotChip,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(top = if (el.level <= 3) 2.dp else 0.dp)
                                    )
                                }
                                is ProseElement.BulletItem -> {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(start = (el.indentLevel * 14).dp),
                                        verticalAlignment = Alignment.Top
                                    ) {
                                        Text(
                                            text = if (el.indentLevel > 0) "◦" else "•",
                                            style = SandChatType.body(textColor.copy(alpha = 0.72f)),
                                            modifier = Modifier.padding(end = 8.dp)
                                        )
                                        SandRichInlineText(
                                            raw = el.text,
                                            style = SandChatType.body(textColor),
                                            textColor = textColor,
                                            allAgents = allAgents,
                                            gatewayUrl = gatewayUrl,
                                            findQuery = findQuery,
                                            isActiveFindEntry = isActiveFindEntry,
                                            activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                                            onClickBotChip = onClickBotChip,
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                }
                                is ProseElement.OrderedItem -> {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(start = (el.indentLevel * 14).dp),
                                        verticalAlignment = Alignment.Top
                                    ) {
                                        Text(
                                            text = el.marker,
                                            style = SandChatType.body(textColor.copy(alpha = 0.78f)).copy(
                                                fontFeatureSettings = "tnum"
                                            ),
                                            modifier = Modifier.padding(end = 8.dp)
                                        )
                                        SandRichInlineText(
                                            raw = el.text,
                                            style = SandChatType.body(textColor),
                                            textColor = textColor,
                                            allAgents = allAgents,
                                            gatewayUrl = gatewayUrl,
                                            findQuery = findQuery,
                                            isActiveFindEntry = isActiveFindEntry,
                                            activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                                            onClickBotChip = onClickBotChip,
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                }
                                is ProseElement.Paragraph -> {
                                    SandRichInlineText(
                                        raw = el.text,
                                        style = SandChatType.body(textColor),
                                        textColor = textColor,
                                        allAgents = allAgents,
                                        gatewayUrl = gatewayUrl,
                                        findQuery = findQuery,
                                        isActiveFindEntry = isActiveFindEntry,
                                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                                        onClickBotChip = onClickBotChip,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            }
                        }
                    }
                }

                is MarkdownBlock.CodeBlock -> {
                    CodeBlockCard(
                        lang = block.lang,
                        code = block.code,
                        showStreamingCursor = isStreaming && isLast && !block.isClosed,
                        findQuery = findQuery,
                        isActiveFindEntry = isActiveFindEntry,
                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex
                    )
                }

                is MarkdownBlock.Table -> {
                    StandaloneTableCard(
                        table = block,
                        textColor = textColor,
                        findQuery = findQuery,
                        isActiveFindEntry = isActiveFindEntry,
                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex
                    )
                }

                is MarkdownBlock.Blockquote -> {
                    BlockquoteCard(
                        lines = block.lines,
                        textColor = textColor,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        findQuery = findQuery,
                        isActiveFindEntry = isActiveFindEntry,
                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                        onClickBotChip = onClickBotChip
                    )
                }

                is MarkdownBlock.TaskList -> {
                    TaskListCard(
                        items = block.items,
                        textColor = textColor,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        findQuery = findQuery,
                        isActiveFindEntry = isActiveFindEntry,
                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex,
                        onClickBotChip = onClickBotChip
                    )
                }

                is MarkdownBlock.MathBlock -> {
                    DisplayMathCard(expression = block.expression, textColor = textColor)
                }

                is MarkdownBlock.ThinkingBlock -> {
                    ThinkingAccordionCard(
                        content = block.content,
                        isStreaming = isStreaming && isLast && !block.isClosed
                    )
                }

                is MarkdownBlock.ThematicBreak -> {
                    HorizontalDivider(
                        thickness = RokBotSize.divider,
                        color = sand.strokeSoft,
                        modifier = Modifier.padding(vertical = 2.dp)
                    )
                }
            }
        }
    }
}

internal data class MentionTarget(
    val id: String,
    val display: String,
    val agent: AgentSummary?,
    val isEveryone: Boolean
)

/**
 * Renders inline Markdown + clickable 12dp avatar-tinted Bot chips (including `@everyone` & 1:1 chats)
 * + clickable Markdown links + plain 0.93x inline code + inline math + find-in-chat highlights.
 */
@Composable
fun SandRichInlineText(
    raw: String,
    style: TextStyle,
    textColor: Color,
    allAgents: List<AgentSummary> = emptyList(),
    gatewayUrl: String? = null,
    findQuery: String = "",
    isActiveFindEntry: Boolean = false,
    activeOccurrenceIndex: Int = 0,
    onClickBotChip: ((AgentSummary) -> Unit)? = null,
    isUserBubble: Boolean = false,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val context = LocalContext.current
    val inAppLinkHandler = LocalInAppLinkHandler.current
    val density = LocalDensity.current
    val textMeasurer = rememberTextMeasurer()
    val mentionTargets = remember { mutableStateMapOf<String, MentionTarget>() }

    val chipTextSize = (style.fontSize.value * 0.84f).coerceIn(12f, 15f).sp
    val chipTextStyle = remember(chipTextSize) {
        TextStyle(fontSize = chipTextSize, fontWeight = FontWeight.SemiBold)
    }

    val linkColor = if (isUserBubble) Color(0xFF93C5FD) else sand.blueAccent
    val inlineCodeSize = (style.fontSize.value * 0.93f).sp

    val built = remember(
        raw, textColor, linkColor, inlineCodeSize, allAgents, colors.isDark,
        findQuery, isActiveFindEntry, activeOccurrenceIndex, isUserBubble
    ) {
        val localTargets = LinkedHashMap<String, MentionTarget>()
        val base = buildInlineAnnotatedString(
            raw = raw,
            textColor = textColor,
            linkColor = linkColor,
            inlineCodeSize = inlineCodeSize,
            allAgents = allAgents,
            outTargets = localTargets,
            onOpenUrl = { url ->
                val handledInApp = inAppLinkHandler?.invoke(url) == true
                if (!handledInApp) {
                    runCatching {
                        context.startActivity(
                            Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    }
                }
            }
        )
        val highlighted = if (findQuery.isNotEmpty()) {
            applyFindHighlights(base, findQuery, isActiveFindEntry, activeOccurrenceIndex)
        } else base
        highlighted to localTargets
    }

    val annotated = built.first
    val targets = built.second

    val inlineContent = remember(targets, allAgents, gatewayUrl, colors.isDark, isUserBubble, textColor) {
        targets.mapValues { (_, target) ->
            val measuredW = textMeasurer.measure(
                text = AnnotatedString(target.display),
                style = chipTextStyle
            ).size.width
            val extraPx = with(density) { (12.dp + 4.dp + 12.dp).toPx() }
            val totalW = with(density) { (measuredW + extraPx).toSp() }
            val totalH = with(density) { 22.dp.toSp() }

            InlineTextContent(
                Placeholder(
                    width = totalW,
                    height = totalH,
                    placeholderVerticalAlign = PlaceholderVerticalAlign.Center
                )
            ) {
                InlineBotChipView(
                    target = target,
                    allAgents = allAgents,
                    gatewayUrl = gatewayUrl,
                    isUserBubble = isUserBubble,
                    bubbleTextColor = textColor,
                    fontSize = chipTextSize,
                    onClick = {
                        target.agent?.let { bot -> onClickBotChip?.invoke(bot) }
                    }
                )
            }
        }
    }

    Text(
        text = annotated,
        style = style,
        inlineContent = inlineContent,
        modifier = modifier
    )
}

@Composable
private fun InlineBotChipView(
    target: MentionTarget,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    isUserBubble: Boolean,
    bubbleTextColor: Color,
    fontSize: androidx.compose.ui.unit.TextUnit,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val hue = target.agent?.let { BotHues.forAgent(it, colors.isDark) }

    val chipBg = when {
        isUserBubble -> bubbleTextColor.copy(alpha = 0.16f)
        hue != null -> hue.pale
        else -> sand.blueAccent.copy(alpha = if (colors.isDark) 0.22f else 0.12f)
    }
    val chipInk = when {
        isUserBubble -> bubbleTextColor
        hue != null -> hue.strong
        else -> sand.blueAccent
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 1.dp),
        contentAlignment = Alignment.Center
    ) {
        Surface(
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = chipBg,
            modifier = Modifier
                .clip(RoundedCornerShape(RokBotRadius.pill))
                .then(
                    if (target.agent != null) Modifier.clickable(onClick = onClick) else Modifier
                )
        ) {
            Row(
                modifier = Modifier.padding(start = 4.dp, end = 6.dp, top = 1.5.dp, bottom = 1.5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                if (target.agent != null) {
                    AgentAvatar(
                        agent = target.agent,
                        allAgents = allAgents,
                        gatewayUrl = gatewayUrl,
                        size = 12.dp,
                        showRunningDot = false
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .size(12.dp)
                            .clip(CircleShape)
                            .background(chipInk.copy(alpha = 0.18f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Groups,
                            contentDescription = null,
                            tint = chipInk,
                            modifier = Modifier.size(9.dp)
                        )
                    }
                }
                Text(
                    text = target.display,
                    color = chipInk,
                    fontSize = fontSize,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    softWrap = false,
                    lineHeight = fontSize
                )
            }
        }
    }
}

private fun buildInlineAnnotatedString(
    raw: String,
    textColor: Color,
    linkColor: Color,
    inlineCodeSize: androidx.compose.ui.unit.TextUnit,
    allAgents: List<AgentSummary>,
    outTargets: MutableMap<String, MentionTarget>,
    onOpenUrl: (String) -> Unit
): AnnotatedString = buildAnnotatedString {
    val sortedAgentsByNameLen = allAgents
        .filter { it.name.isNotBlank() }
        .sortedByDescending { it.name.length }

    var i = 0
    val n = raw.length
    var mentionCounter = 0

    while (i < n) {
        // 1. Markdown Link [label](url)
        if (raw[i] == '[') {
            val lm = MD_LINK_REGEX.matchAt(raw, i)
            if (lm != null) {
                val label = lm.groupValues[1]
                val url = lm.groupValues[2]
                withLink(
                    LinkAnnotation.Url(
                        url = url,
                        styles = TextLinkStyles(
                            style = SpanStyle(
                                color = linkColor,
                                textDecoration = TextDecoration.Underline
                            )
                        ),
                        linkInteractionListener = { onOpenUrl(url) }
                    )
                ) {
                    append(label)
                }
                i = lm.range.last + 1
                continue
            }
        }

        // 1.5 Bare URL (https://, http://, grokbot://, rokbot://, rokbot-local://)
        if ((raw[i] == 'h' || raw[i] == 'g' || raw[i] == 'r' || raw[i] == 'H' || raw[i] == 'G' || raw[i] == 'R') &&
            (i == 0 || !raw[i - 1].isLetterOrDigit())
        ) {
            val bare = BARE_URL_REGEX.matchAt(raw, i)
            if (bare != null) {
                val url = trimBareUrlPunctuation(bare.value)
                if (url.isNotEmpty()) {
                    withLink(
                        LinkAnnotation.Url(
                            url = url,
                            styles = TextLinkStyles(
                                style = SpanStyle(
                                    color = linkColor,
                                    textDecoration = TextDecoration.Underline
                                )
                            ),
                            linkInteractionListener = { onOpenUrl(url) }
                        )
                    ) {
                        append(url)
                    }
                    i += url.length
                    continue
                }
            }
        }

        // 2. Bold **...**
        if (raw.startsWith("**", i)) {
            val end = raw.indexOf("**", i + 2)
            if (end > i + 2) {
                withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = textColor)) {
                    append(raw.substring(i + 2, end))
                }
                i = end + 2
                continue
            }
        }

        // 3. Strikethrough ~~...~~
        if (raw.startsWith("~~", i)) {
            val end = raw.indexOf("~~", i + 2)
            if (end > i + 2) {
                withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough, color = textColor.copy(alpha = 0.7f))) {
                    append(raw.substring(i + 2, end))
                }
                i = end + 2
                continue
            }
        }

        // 4. Plain 0.93x inline code (NO blue pill!)
        if (raw[i] == '`') {
            val end = raw.indexOf('`', i + 1)
            if (end > i + 1) {
                withStyle(
                    SpanStyle(
                        fontFamily = FontFamily.Monospace,
                        fontSize = inlineCodeSize,
                        color = textColor
                    )
                ) {
                    append(raw.substring(i + 1, end))
                }
                i = end + 1
                continue
            }
        }

        // 5. Inline Math $...$
        if (raw[i] == '$' && i + 1 < n && !raw[i + 1].isWhitespace()) {
            val match = INLINE_MATH_REGEX.matchAt(raw, i)
            if (match != null) {
                val expr = prettifyMathExpression(match.groupValues[1])
                withStyle(
                    SpanStyle(
                        fontFamily = FontFamily.Serif,
                        fontStyle = FontStyle.Italic,
                        color = textColor
                    )
                ) {
                    append(expr)
                }
                i = match.range.last + 1
                continue
            }
        }

        // 6. Italic *...*
        if (raw[i] == '*' && (i + 1 < n && raw[i + 1] != ' ')) {
            val end = raw.indexOf('*', i + 1)
            if (end > i + 1) {
                withStyle(SpanStyle(fontStyle = FontStyle.Italic, color = textColor)) {
                    append(raw.substring(i + 1, end))
                }
                i = end + 1
                continue
            }
        }

        // 7. Clickable 12dp avatar-tinted inline Bot chips (including @everyone & 1:1 chats)
        if (raw[i] == '@' && (i == 0 || !raw[i - 1].isLetterOrDigit())) {
            val afterAt = raw.substring(i + 1)
            // First try exact agent name prefix (handles multi-word names cleanly)
            val nameMatch = sortedAgentsByNameLen.firstOrNull { ag ->
                afterAt.startsWith(ag.name, ignoreCase = true) &&
                    (afterAt.length == ag.name.length || !afterAt[ag.name.length].isLetterOrDigit())
            }
            if (nameMatch != null) {
                val display = "@${nameMatch.name}"
                val key = "bot_chip_${mentionCounter++}"
                outTargets[key] = MentionTarget(key, display, nameMatch, isEveryone = false)
                appendInlineContent(id = key, alternateText = display)
                i += 1 + nameMatch.name.length
                continue
            }
            val tokenMatch = MENTION_TOKEN_REGEX.matchAt(raw, i)
            if (tokenMatch != null) {
                val token = tokenMatch.value
                val handle = token.drop(1)
                val isEveryone = handle.equals("everyone", ignoreCase = true) ||
                    handle.equals("all", ignoreCase = true) ||
                    handle == "所有人"
                val matchedBot = if (!isEveryone) {
                    allAgents.find {
                        it.id.equals(handle, ignoreCase = true) || it.name.equals(handle, ignoreCase = true)
                    }
                } else null
                if (isEveryone || matchedBot != null) {
                    val display = matchedBot?.name?.takeIf { it.isNotBlank() }?.let { "@$it" } ?: token
                    val key = "bot_chip_${mentionCounter++}"
                    outTargets[key] = MentionTarget(key, display, matchedBot, isEveryone = isEveryone)
                    appendInlineContent(id = key, alternateText = display)
                    i = tokenMatch.range.last + 1
                    continue
                }
            }
        }

        withStyle(SpanStyle(color = textColor)) {
            append(raw[i])
        }
        i++
    }
}

/**
 * Minimal CodeBlock: quaternaryFill, r = 8.dp, NO header bar, NO border, 8v/12h pad,
 * 14/20 textSecondary soft-wrapping + top-right 34x34.dp icon copy.
 */
@Composable
private fun CodeBlockCard(
    lang: String,
    code: String,
    showStreamingCursor: Boolean,
    findQuery: String = "",
    isActiveFindEntry: Boolean = false,
    activeOccurrenceIndex: Int = 0
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val haptics = rememberRokBotHaptics()
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1800L)
            copied = false
        }
    }

    val displayCode = if (showStreamingCursor) "$code ▍" else code
    val baseStyle = SandChatType.codeBlock(colors.textSecondary)
    val highlighted = remember(displayCode, lang, findQuery, isActiveFindEntry, activeOccurrenceIndex, colors.isDark, colors.textSecondary) {
        val syntaxHighlighted = CodeHighlighter.highlight(displayCode, lang, isDark = colors.isDark)
        if (findQuery.isNotEmpty()) {
            applyFindHighlights(syntaxHighlighted, findQuery, isActiveFindEntry, activeOccurrenceIndex)
        } else syntaxHighlighted
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(sand.quaternaryFill)
    ) {
        Text(
            text = highlighted,
            style = baseStyle,
            softWrap = true,
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 42.dp, top = 8.dp, bottom = 8.dp)
        )
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 2.dp, end = 2.dp)
                .size(34.dp)
                .clip(RoundedCornerShape(8.dp))
                .clickable {
                    haptics.tick()
                    copyToClipboard(context, code)
                    copied = true
                    Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
                },
            contentAlignment = Alignment.Center
        ) {
            AnimatedContent(targetState = copied, label = "code_copy_icon") { isCopied ->
                Icon(
                    imageVector = if (isCopied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                    contentDescription = "Copy code",
                    tint = if (isCopied) colors.success else colors.textSecondary,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
    }
}

fun formatTableAsCsv(table: MarkdownBlock.Table): String {
    fun escapeCsv(cell: String): String {
        val clean = cell.replace("\r\n", " ").replace("\n", " ")
        return if (clean.contains(',') || clean.contains('"')) {
            "\"${clean.replace("\"", "\"\"")}\""
        } else {
            clean
        }
    }
    return buildString {
        if (table.headers.isNotEmpty()) {
            appendLine(table.headers.joinToString(",") { escapeCsv(it) })
        }
        table.rows.forEach { row ->
            appendLine(row.joinToString(",") { escapeCsv(it) })
        }
    }.trimEnd()
}

fun formatFirstMarkdownTable(raw: String): String? {
    val firstTable = RokBotMarkdownParser.parseBlocks(raw).filterIsInstance<MarkdownBlock.Table>().firstOrNull()
        ?: return null
    return formatTableAsCsv(firstTable)
}

/**
 * Standalone TableCard rendered outside the assistant text bubble:
 * - Hairline strokeSoft rules, NO zebra striping
 * - 248/240.dp column cap
 * - tabular-nums
 * - 26x4.dp bottom scroll track
 * - Horizontal nested-scroll lock preventing chat/back swipe interception
 */
@Composable
fun StandaloneTableCard(
    table: MarkdownBlock.Table,
    textColor: Color,
    findQuery: String = "",
    isActiveFindEntry: Boolean = false,
    activeOccurrenceIndex: Int = 0,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val context = LocalContext.current
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val scrollState = rememberScrollState()
    var showFullscreenReader by remember { mutableStateOf(false) }
    val horizontalLock = LocalTableHorizontalDragLock.current
    val colCount = maxOf(table.headers.size, table.rows.maxOfOrNull { it.size } ?: 0).coerceAtLeast(1)

    val horizontalScrollSink = remember {
        object : NestedScrollConnection {
            override fun onPostScroll(
                consumed: Offset,
                available: Offset,
                source: NestedScrollSource
            ): Offset = Offset(x = available.x, y = 0f)

            override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity {
                return Velocity(x = available.x, y = 0f)
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose { horizontalLock?.value = false }
    }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.bgPaper,
        border = BorderStroke(0.6.dp, sand.strokeSoft),
        modifier = modifier
            .fillMaxWidth()
            .pointerInput(Unit) {
                val slop = viewConfiguration.touchSlop
                awaitPointerEventScope {
                    while (true) {
                        val down = awaitPointerEvent(PointerEventPass.Initial)
                        val primary = down.changes.firstOrNull { it.pressed } ?: continue
                        val start = primary.position
                        var lockedHere = false
                        try {
                            while (true) {
                                val ev = awaitPointerEvent(PointerEventPass.Initial)
                                val ch = ev.changes.firstOrNull { it.id == primary.id }
                                if (ch == null || !ch.pressed) {
                                    break
                                }
                                val dx = abs(ch.position.x - start.x)
                                val dy = abs(ch.position.y - start.y)
                                if (!lockedHere && dx > slop * 0.5f && dx >= dy) {
                                    lockedHere = true
                                    horizontalLock?.value = true
                                }
                            }
                        } finally {
                            if (lockedHere) horizontalLock?.value = false
                        }
                    }
                }
            }
            .nestedScroll(horizontalScrollSink)
    ) {
        Column(modifier = Modifier.background(sand.bgCard)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(scrollState)
            ) {
                Column(modifier = Modifier.width(IntrinsicSize.Max)) {
                    // Header Row
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min)
                    ) {
                        for (c in 0 until colCount) {
                            if (c > 0) {
                                VerticalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                            }
                            val align = table.alignments.getOrElse(c) { TableAlign.LEFT }
                            val cellText = table.headers.getOrElse(c) { "" }
                            val styled = formatTableCellText(cellText, textColor).let {
                                if (findQuery.isNotEmpty()) applyFindHighlights(it, findQuery, isActiveFindEntry, activeOccurrenceIndex) else it
                            }
                            TableCellBox(
                                text = styled,
                                textColor = textColor,
                                isHeader = true,
                                align = align
                            )
                        }
                    }
                    HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)

                    // Body Rows (NO zebra striping!)
                    table.rows.forEachIndexed { rIdx, row ->
                        if (rIdx > 0) {
                            HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(IntrinsicSize.Min)
                        ) {
                            for (c in 0 until colCount) {
                                if (c > 0) {
                                    VerticalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                                }
                                val align = table.alignments.getOrElse(c) { TableAlign.LEFT }
                                val cellText = row.getOrElse(c) { "" }
                                val styled = formatTableCellText(cellText, textColor).let {
                                    if (findQuery.isNotEmpty()) applyFindHighlights(it, findQuery, isActiveFindEntry, activeOccurrenceIndex) else it
                                }
                                TableCellBox(
                                    text = styled,
                                    textColor = textColor,
                                    isHeader = false,
                                    align = align
                                )
                            }
                        }
                    }
                }
            }

            if (scrollState.maxValue > 0) {
                val fraction = (scrollState.value.toFloat() / scrollState.maxValue.toFloat()).coerceIn(0f, 1f)
                BoxWithConstraints(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 6.dp)
                        .height(4.dp)
                ) {
                    val trackW = maxWidth
                    val thumbW = 26.dp
                    val travel = (trackW - thumbW).coerceAtLeast(0.dp)
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .clip(RoundedCornerShape(2.dp))
                            .background(sand.strokeSoft.copy(alpha = 0.5f))
                    )
                    Box(
                        modifier = Modifier
                            .offset(x = travel * fraction)
                            .width(thumbW)
                            .height(4.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(sand.textTertiary)
                    )
                }
            }
            HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(RokBotRadius.pill))
                        .clickable {
                            haptics.tick()
                            copyToClipboard(context, formatTableAsCsv(table))
                            Toast.makeText(context, if (isZh) "已复制表格" else "Table copied", Toast.LENGTH_SHORT).show()
                        }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = tr("复制表格", "Copy table"), tint = sand.textTertiary, modifier = Modifier.size(13.dp))
                    Text(tr("复制", "Copy"), color = sand.textTertiary, fontSize = 11.5.sp)
                }
                Spacer(Modifier.width(4.dp))
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(RokBotRadius.pill))
                        .clickable {
                            haptics.tick()
                            showFullscreenReader = true
                        }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(Icons.Rounded.OpenInFull, contentDescription = tr("全屏表格", "Fullscreen table"), tint = sand.textTertiary, modifier = Modifier.size(13.dp))
                    Text(tr("全屏", "Expand"), color = sand.textTertiary, fontSize = 11.5.sp)
                }
            }
        }
    }

    if (showFullscreenReader) {
        FullscreenTableReaderDialog(
            table = table,
            textColor = textColor,
            onDismiss = { showFullscreenReader = false }
        )
    }
}

@Composable
private fun FullscreenTableReaderDialog(
    table: MarkdownBlock.Table,
    textColor: Color,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val context = LocalContext.current
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val hScroll = rememberScrollState()
    val vScroll = rememberScrollState()
    val colCount = maxOf(table.headers.size, table.rows.maxOfOrNull { it.size } ?: 0).coerceAtLeast(1)

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        BackHandler { onDismiss() }
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = colors.bgPaper
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Rounded.Close, contentDescription = tr("关闭", "Close"), tint = colors.textPrimary)
                    }
                    Text(
                        text = tr("表格视图", "Table Reader"),
                        color = colors.textPrimary,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f)
                    )
                    TextButton(onClick = {
                        haptics.tick()
                        copyToClipboard(context, formatTableAsCsv(table))
                        Toast.makeText(context, if (isZh) "已复制 CSV" else "Copied CSV", Toast.LENGTH_SHORT).show()
                    }) {
                        Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp), tint = colors.blueAccent)
                        Spacer(Modifier.width(4.dp))
                        Text(tr("复制 CSV", "Copy CSV"), color = colors.blueAccent)
                    }
                }
                HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .verticalScroll(vScroll)
                        .horizontalScroll(hScroll)
                        .padding(14.dp)
                ) {
                    SelectionContainer {
                        Column(
                            modifier = Modifier
                                .width(IntrinsicSize.Max)
                                .clip(RoundedCornerShape(12.dp))
                                .background(sand.bgCard)
                        ) {
                            Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                                for (c in 0 until colCount) {
                                    if (c > 0) VerticalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                                    TableCellBox(
                                        text = formatTableCellText(table.headers.getOrElse(c) { "" }, textColor),
                                        textColor = textColor,
                                        isHeader = true,
                                        align = table.alignments.getOrElse(c) { TableAlign.LEFT }
                                    )
                                }
                            }
                            HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                            table.rows.forEachIndexed { rIdx, row ->
                                if (rIdx > 0) HorizontalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                                Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                                    for (c in 0 until colCount) {
                                        if (c > 0) VerticalDivider(thickness = 0.6.dp, color = sand.strokeSoft)
                                        TableCellBox(
                                            text = formatTableCellText(row.getOrElse(c) { "" }, textColor),
                                            textColor = textColor,
                                            isHeader = false,
                                            align = table.alignments.getOrElse(c) { TableAlign.LEFT }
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
private fun TableCellBox(
    text: AnnotatedString,
    textColor: Color,
    isHeader: Boolean,
    align: TableAlign
) {
    val textAlign = when (align) {
        TableAlign.CENTER -> TextAlign.Center
        TableAlign.RIGHT -> TextAlign.End
        TableAlign.LEFT -> TextAlign.Start
    }
    Box(
        modifier = Modifier
            .widthIn(min = 72.dp, max = if (isHeader) 248.dp else 240.dp)
            .padding(horizontal = 12.dp, vertical = 9.dp)
    ) {
        Text(
            text = text,
            color = textColor,
            fontSize = 14.sp,
            fontWeight = if (isHeader) FontWeight.SemiBold else FontWeight.Normal,
            textAlign = textAlign,
            lineHeight = 20.sp,
            style = TextStyle(fontFeatureSettings = "tnum")
        )
    }
}

private fun formatTableCellText(raw: String, textColor: Color): AnnotatedString {
    return buildAnnotatedString {
        var i = 0
        val n = raw.length
        while (i < n) {
            if (raw.startsWith("**", i)) {
                val end = raw.indexOf("**", i + 2)
                if (end > i + 2) {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = textColor)) {
                        append(raw.substring(i + 2, end))
                    }
                    i = end + 2
                    continue
                }
            }
            if (raw[i] == '`') {
                val end = raw.indexOf('`', i + 1)
                if (end > i + 1) {
                    withStyle(SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 13.sp, color = textColor)) {
                        append(raw.substring(i + 1, end))
                    }
                    i = end + 1
                    continue
                }
            }
            withStyle(SpanStyle(color = textColor)) {
                append(raw[i])
            }
            i++
        }
    }
}

/** Clean Blockquote: 3.dp textTertiary vertical bar, no box. */
@Composable
private fun BlockquoteCard(
    lines: List<String>,
    textColor: Color,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    findQuery: String,
    isActiveFindEntry: Boolean,
    activeOccurrenceIndex: Int,
    onClickBotChip: ((AgentSummary) -> Unit)?
) {
    val sand = RokBotSandTokens
    val joined = lines.joinToString("\n")
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .padding(vertical = 2.dp)
    ) {
        Box(
            modifier = Modifier
                .width(3.dp)
                .fillMaxHeight()
                .clip(RoundedCornerShape(2.dp))
                .background(sand.textTertiary)
        )
        Spacer(Modifier.width(10.dp))
        SandRichInlineText(
            raw = joined,
            style = SandChatType.body(textColor.copy(alpha = 0.86f)),
            textColor = textColor.copy(alpha = 0.86f),
            allAgents = allAgents,
            gatewayUrl = gatewayUrl,
            findQuery = findQuery,
            isActiveFindEntry = isActiveFindEntry,
            activeOccurrenceIndex = activeOccurrenceIndex,
            onClickBotChip = onClickBotChip,
            modifier = Modifier.weight(1f)
        )
    }
}

@Composable
private fun TaskListCard(
    items: List<TaskItem>,
    textColor: Color,
    allAgents: List<AgentSummary>,
    gatewayUrl: String?,
    findQuery: String,
    isActiveFindEntry: Boolean,
    activeOccurrenceIndex: Int,
    onClickBotChip: ((AgentSummary) -> Unit)?
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        items.forEach { task ->
            val ink = if (task.checked) textColor.copy(alpha = 0.65f) else textColor
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(5.dp),
                    color = if (task.checked) sand.blueAccent else Color.Transparent,
                    border = BorderStroke(1.2.dp, if (task.checked) sand.blueAccent else colors.textMuted.copy(alpha = 0.6f)),
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .size(17.dp)
                ) {
                    if (task.checked) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(12.dp)
                            )
                        }
                    }
                }
                SandRichInlineText(
                    raw = task.text,
                    style = SandChatType.body(ink).copy(
                        textDecoration = if (task.checked) TextDecoration.LineThrough else TextDecoration.None
                    ),
                    textColor = ink,
                    allAgents = allAgents,
                    gatewayUrl = gatewayUrl,
                    findQuery = findQuery,
                    isActiveFindEntry = isActiveFindEntry,
                    activeOccurrenceIndex = activeOccurrenceIndex,
                    onClickBotChip = onClickBotChip,
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}

@Composable
private fun DisplayMathCard(
    expression: String,
    textColor: Color
) {
    val sand = RokBotSandTokens
    val formatted = remember(expression) { prettifyMathExpression(expression) }
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(sand.quaternaryFill)
            .holdBackSwipeWhileDragging()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = formatted,
            color = textColor,
            fontSize = 16.sp,
            fontFamily = FontFamily.Serif,
            fontStyle = FontStyle.Italic,
            lineHeight = 22.sp
        )
    }
}

@Composable
private fun ThinkingAccordionCard(
    content: String,
    isStreaming: Boolean
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    var expanded by remember { mutableStateOf(false) }
    val springSpec = remember { RokBotMotion.dampedSpring<androidx.compose.ui.unit.IntSize>() }
    val fadeSpec = remember { RokBotMotion.dampedSpring<Float>() }

    Column(modifier = Modifier.fillMaxWidth()) {
        Surface(
            onClick = { expanded = !expanded },
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = sand.quaternaryFill
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Psychology,
                    contentDescription = null,
                    tint = sand.blueAccent,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = if (isStreaming) tr("正在思考…", "Thinking…") else tr("思考过程", "Thought process"),
                    color = colors.textSecondary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Medium
                )
                Icon(
                    imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = null,
                    tint = colors.textMuted,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
        AnimatedVisibility(
            visible = expanded && content.isNotBlank(),
            enter = expandVertically(animationSpec = springSpec) + fadeIn(animationSpec = fadeSpec),
            exit = shrinkVertically(animationSpec = springSpec) + fadeOut(animationSpec = fadeSpec)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(sand.quaternaryFill)
            ) {
                Text(
                    text = content,
                    style = SandChatType.codeBlock(colors.textSecondary),
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                )
            }
        }
    }
}

private val MATH_REPLACEMENTS = listOf(
    "\\alpha" to "α", "\\beta" to "β", "\\gamma" to "γ", "\\delta" to "δ",
    "\\epsilon" to "ε", "\\theta" to "θ", "\\lambda" to "λ", "\\mu" to "μ",
    "\\pi" to "π", "\\sigma" to "σ", "\\phi" to "φ", "\\omega" to "ω",
    "\\Sigma" to "Σ", "\\Delta" to "Δ", "\\Omega" to "Ω",
    "\\sum" to "∑", "\\prod" to "∏", "\\int" to "∫", "\\sqrt" to "√",
    "\\infty" to "∞", "\\partial" to "∂", "\\nabla" to "∇",
    "\\leq" to "≤", "\\geq" to "≥", "\\neq" to "≠", "\\approx" to "≈",
    "\\equiv" to "≡", "\\times" to "×", "\\cdot" to "·", "\\div" to "÷",
    "\\pm" to "±", "\\to" to "→", "\\rightarrow" to "→", "\\leftarrow" to "←",
    "\\Rightarrow" to "⇒", "\\Leftrightarrow" to "⇔", "\\in" to "∈", "\\notin" to "∉"
)

private fun prettifyMathExpression(raw: String): String {
    var out = raw.trim()
    for ((latex, unicode) in MATH_REPLACEMENTS) {
        out = out.replace(latex, unicode)
    }
    return out
}
