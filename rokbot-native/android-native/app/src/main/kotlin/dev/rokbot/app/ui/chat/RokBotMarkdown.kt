package dev.rokbot.app.ui.chat

import android.widget.Toast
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mikepenz.markdown.m3.Markdown
import com.mikepenz.markdown.m3.markdownColor
import com.mikepenz.markdown.m3.markdownTypography
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.ui.components.BotHues
import dev.rokbot.app.ui.components.dampedSpring
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.delay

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

private val TASK_LINE_REGEX = Regex("^\\s*[-*]\\s+\\[([ xX])]\\s+(.*)$")
private val THINK_OPEN_REGEX = Regex("^<(think|thinking)>\\s*(.*)$", RegexOption.IGNORE_CASE)
private val THINK_CLOSE_REGEX = Regex("</(think|thinking)>", RegexOption.IGNORE_CASE)
private val INLINE_MATH_REGEX = Regex("(?<!\\\\)\\$(?!\\s)([^\\n$]+?)(?<!\\s)\\$")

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

private val ASSISTANT_MENTION_REGEX = Regex("@[A-Za-z0-9_\\u4E00-\\u9FFF-]+")

@Composable
fun RokBotMarkdown(
    content: String,
    textColor: Color,
    isStreaming: Boolean = false,
    entryId: String = "",
    allAgents: List<AgentSummary> = emptyList(),
    isGroupChat: Boolean = false,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val findHighlights = LocalChatFindHighlights.current
    val findQuery = findHighlights.query.trim()
    val isActiveFindEntry = entryId.isNotBlank() && findHighlights.activeEntryId == entryId

    val blocks = remember(content) { RokBotMarkdownParser.parseBlocks(content) }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        blocks.forEachIndexed { idx, block ->
            val isLast = idx == blocks.lastIndex
            when (block) {
                is MarkdownBlock.Prose -> {
                    val proseText = if (isStreaming && isLast) "${block.markdown} ▍" else block.markdown
                    val hasFindHit = findQuery.isNotEmpty() && proseText.contains(findQuery, ignoreCase = true)
                    val hasGroupMention = isGroupChat && ASSISTANT_MENTION_REGEX.containsMatchIn(proseText)
                    val hasInlineMath = INLINE_MATH_REGEX.containsMatchIn(proseText)

                    if (hasFindHit || hasGroupMention || hasInlineMath) {
                        val styledProse = remember(
                            proseText, textColor, colors.blueAccent, colors.bgSurface2, colors.isDark,
                            findQuery, isActiveFindEntry, findHighlights.activeOccurrenceIndex, allAgents, isGroupChat
                        ) {
                            val base = formatInlineText(
                                raw = proseText,
                                textColor = textColor,
                                accentColor = colors.blueAccent,
                                codeBg = colors.bgSurface2,
                                highlightMentions = isGroupChat,
                                allAgents = allAgents,
                                isDark = colors.isDark
                            )
                            if (hasFindHit) {
                                applyFindHighlights(
                                    base = base,
                                    query = findQuery,
                                    isActiveEntry = isActiveFindEntry,
                                    activeOccurrenceIndex = findHighlights.activeOccurrenceIndex
                                )
                            } else {
                                base
                            }
                        }
                        Text(
                            text = styledProse,
                            fontSize = 15.5.sp,
                            lineHeight = 23.sp,
                            modifier = Modifier.fillMaxWidth()
                        )
                    } else {
                        Markdown(
                            content = proseText,
                            colors = markdownColor(
                                text = textColor,
                                codeBackground = colors.bgCodeBlock,
                                inlineCodeBackground = colors.bgSurface2,
                                dividerColor = colors.border
                            ),
                            typography = markdownTypography(
                                paragraph = LocalTextStyle.current.copy(
                                    color = textColor,
                                    fontSize = 15.5.sp,
                                    lineHeight = 23.sp
                                ),
                                h1 = LocalTextStyle.current.copy(
                                    color = textColor,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.Bold,
                                    lineHeight = 27.sp
                                ),
                                h2 = LocalTextStyle.current.copy(
                                    color = textColor,
                                    fontSize = 18.sp,
                                    fontWeight = FontWeight.Bold,
                                    lineHeight = 25.sp
                                ),
                                h3 = LocalTextStyle.current.copy(
                                    color = textColor,
                                    fontSize = 16.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    lineHeight = 23.sp
                                )
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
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
                    GfmTableCard(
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
                        findQuery = findQuery,
                        isActiveFindEntry = isActiveFindEntry,
                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex
                    )
                }

                is MarkdownBlock.TaskList -> {
                    TaskListCard(
                        items = block.items,
                        textColor = textColor,
                        findQuery = findQuery,
                        isActiveFindEntry = isActiveFindEntry,
                        activeOccurrenceIndex = findHighlights.activeOccurrenceIndex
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
                        color = colors.border,
                        modifier = Modifier.padding(vertical = 2.dp)
                    )
                }
            }
        }
    }
}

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
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1800L)
            copied = false
        }
    }

    val displayCode = if (showStreamingCursor) "$code ▍" else code
    val highlighted = remember(displayCode, lang, colors.isDark, findQuery, isActiveFindEntry, activeOccurrenceIndex) {
        val base = CodeHighlighter.highlight(displayCode, lang, colors.isDark)
        if (findQuery.isNotEmpty()) {
            applyFindHighlights(base, findQuery, isActiveFindEntry, activeOccurrenceIndex)
        } else base
    }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.bgCodeBlock,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.bgCodeHeader)
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = colors.bgCard,
                    border = BorderStroke(0.8.dp, colors.border)
                ) {
                    Text(
                        text = lang.ifBlank { "text" },
                        color = colors.textSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                    )
                }
                Spacer(Modifier.weight(1f))
                Surface(
                    onClick = {
                        copyToClipboard(context, code)
                        copied = true
                        Toast.makeText(context, if (isZh) "已复制" else "Copied", Toast.LENGTH_SHORT).show()
                    },
                    shape = RoundedCornerShape(8.dp),
                    color = Color.Transparent
                ) {
                    AnimatedContent(targetState = copied, label = "copy_icon") { isCopied ->
                        Row(
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = if (isCopied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                                contentDescription = "Copy code",
                                tint = if (isCopied) colors.success else colors.textSecondary,
                                modifier = Modifier.size(14.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                text = if (isCopied) tr("已复制", "Copied") else tr("复制", "Copy"),
                                color = if (isCopied) colors.success else colors.textSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }
            }
            HorizontalDivider(thickness = RokBotSize.divider, color = colors.border)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(12.dp)
            ) {
                Text(
                    text = highlighted,
                    fontSize = 13.sp,
                    fontFamily = FontFamily.Monospace,
                    lineHeight = 19.sp
                )
            }
        }
    }
}

@Composable
private fun GfmTableCard(
    table: MarkdownBlock.Table,
    textColor: Color,
    findQuery: String = "",
    isActiveFindEntry: Boolean = false,
    activeOccurrenceIndex: Int = 0
) {
    val colors = RokBotPalette
    val colCount = maxOf(table.headers.size, table.rows.maxOfOrNull { it.size } ?: 0).coerceAtLeast(1)

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        modifier = Modifier.fillMaxWidth()
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
        ) {
            Column(modifier = Modifier.width(IntrinsicSize.Max)) {
                // Header Row
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(IntrinsicSize.Min)
                        .background(colors.tableHeaderBg)
                ) {
                    for (c in 0 until colCount) {
                        if (c > 0) {
                            VerticalDivider(thickness = RokBotSize.divider, color = colors.borderSubtle)
                        }
                        val align = table.alignments.getOrElse(c) { TableAlign.LEFT }
                        val cellText = table.headers.getOrElse(c) { "" }
                        val styled = formatInlineText(cellText, textColor, colors.blueAccent, colors.bgSurface2).let {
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
                HorizontalDivider(thickness = RokBotSize.divider, color = colors.border)

                // Body Rows
                table.rows.forEachIndexed { rIdx, row ->
                    if (rIdx > 0) {
                        HorizontalDivider(thickness = RokBotSize.divider, color = colors.borderSubtle)
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min)
                            .background(if (rIdx % 2 == 1) colors.bgSurface2.copy(alpha = 0.35f) else Color.Transparent)
                    ) {
                        for (c in 0 until colCount) {
                            if (c > 0) {
                                VerticalDivider(thickness = RokBotSize.divider, color = colors.borderSubtle)
                            }
                            val align = table.alignments.getOrElse(c) { TableAlign.LEFT }
                            val cellText = row.getOrElse(c) { "" }
                            val styled = formatInlineText(cellText, textColor, colors.blueAccent, colors.bgSurface2).let {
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
            .widthIn(min = 96.dp, max = 260.dp)
            .padding(horizontal = 12.dp, vertical = 9.dp)
    ) {
        Text(
            text = text,
            color = textColor,
            fontSize = 13.5.sp,
            fontWeight = if (isHeader) FontWeight.SemiBold else FontWeight.Normal,
            textAlign = textAlign,
            lineHeight = 19.sp
        )
    }
}

private fun formatInlineText(
    raw: String,
    textColor: Color,
    accentColor: Color,
    codeBg: Color,
    highlightMentions: Boolean = false,
    allAgents: List<AgentSummary> = emptyList(),
    isDark: Boolean = false
): AnnotatedString {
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
            if (raw[i] == '`') {
                val end = raw.indexOf('`', i + 1)
                if (end > i + 1) {
                    withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBg, color = accentColor)) {
                        append(" ${raw.substring(i + 1, end)} ")
                    }
                    i = end + 1
                    continue
                }
            }
            if (raw[i] == '$' && i + 1 < n && !raw[i + 1].isWhitespace()) {
                val match = INLINE_MATH_REGEX.matchAt(raw, i)
                if (match != null) {
                    val expr = prettifyMathExpression(match.groupValues[1])
                    withStyle(
                        SpanStyle(
                            fontFamily = FontFamily.Serif,
                            fontStyle = FontStyle.Italic,
                            background = codeBg.copy(alpha = 0.72f),
                            color = accentColor
                        )
                    ) {
                        append(" $expr ")
                    }
                    i = match.range.last + 1
                    continue
                }
            }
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
            if (highlightMentions && raw[i] == '@' && (i == 0 || !raw[i - 1].isLetterOrDigit())) {
                val match = ASSISTANT_MENTION_REGEX.matchAt(raw, i)
                if (match != null) {
                    val token = match.value
                    val handle = token.drop(1)
                    val matchedBot = allAgents.find {
                        it.id.equals(handle, ignoreCase = true) || it.name.equals(handle, ignoreCase = true)
                    }
                    val display = matchedBot?.name?.takeIf { it.isNotBlank() }?.let { "@$it" } ?: token
                    val hue = matchedBot?.let { BotHues.forAgent(it, isDark) }
                    withStyle(
                        SpanStyle(
                            color = hue?.strong ?: accentColor,
                            fontWeight = FontWeight.SemiBold,
                            background = hue?.pale ?: accentColor.copy(alpha = 0.12f)
                        )
                    ) {
                        append(" $display ")
                    }
                    i = match.range.last + 1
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

@Composable
private fun BlockquoteCard(
    lines: List<String>,
    textColor: Color,
    findQuery: String,
    isActiveFindEntry: Boolean,
    activeOccurrenceIndex: Int
) {
    val colors = RokBotPalette
    val joined = lines.joinToString("\n")
    val styled = remember(joined, textColor, colors.blueAccent, colors.bgSurface2, findQuery, isActiveFindEntry, activeOccurrenceIndex) {
        val base = formatInlineText(joined, textColor.copy(alpha = 0.88f), colors.blueAccent, colors.bgSurface2)
        if (findQuery.isNotEmpty()) applyFindHighlights(base, findQuery, isActiveFindEntry, activeOccurrenceIndex) else base
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .clip(RoundedCornerShape(topEnd = 10.dp, bottomEnd = 10.dp, topStart = 4.dp, bottomStart = 4.dp))
            .background(colors.bgSurface2.copy(alpha = 0.55f))
    ) {
        Box(
            modifier = Modifier
                .width(3.5.dp)
                .fillMaxHeight()
                .background(colors.blueAccent.copy(alpha = 0.78f))
        )
        Text(
            text = styled,
            fontSize = 14.5.sp,
            lineHeight = 21.sp,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
        )
    }
}

@Composable
private fun TaskListCard(
    items: List<TaskItem>,
    textColor: Color,
    findQuery: String,
    isActiveFindEntry: Boolean,
    activeOccurrenceIndex: Int
) {
    val colors = RokBotPalette
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        items.forEach { task ->
            val styled = remember(task.text, task.checked, textColor, colors.blueAccent, colors.bgSurface2, findQuery, isActiveFindEntry, activeOccurrenceIndex) {
                val base = formatInlineText(
                    raw = task.text,
                    textColor = if (task.checked) textColor.copy(alpha = 0.65f) else textColor,
                    accentColor = colors.blueAccent,
                    codeBg = colors.bgSurface2
                )
                if (findQuery.isNotEmpty()) applyFindHighlights(base, findQuery, isActiveFindEntry, activeOccurrenceIndex) else base
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(5.dp),
                    color = if (task.checked) colors.blueAccent else Color.Transparent,
                    border = BorderStroke(1.2.dp, if (task.checked) colors.blueAccent else colors.textMuted.copy(alpha = 0.6f)),
                    modifier = Modifier
                        .padding(top = 3.dp)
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
                Text(
                    text = styled,
                    fontSize = 15.sp,
                    lineHeight = 22.sp,
                    textDecoration = if (task.checked) TextDecoration.LineThrough else TextDecoration.None,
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
    val colors = RokBotPalette
    val formatted = remember(expression) { prettifyMathExpression(expression) }
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = colors.bgSurface2.copy(alpha = 0.62f),
        border = BorderStroke(RokBotSize.divider, colors.borderSubtle),
        modifier = Modifier.fillMaxWidth()
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 14.dp, vertical = 10.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = formatted,
                color = textColor,
                fontSize = 15.5.sp,
                fontFamily = FontFamily.Serif,
                fontStyle = FontStyle.Italic,
                lineHeight = 22.sp
            )
        }
    }
}

@Composable
private fun ThinkingAccordionCard(
    content: String,
    isStreaming: Boolean
) {
    val colors = RokBotPalette
    var expanded by remember { mutableStateOf(false) }
    val springSpec = remember { RokBotMotion.dampedSpring<androidx.compose.ui.unit.IntSize>() }
    val fadeSpec = remember { RokBotMotion.dampedSpring<Float>() }

    Column(modifier = Modifier.fillMaxWidth()) {
        Surface(
            onClick = { expanded = !expanded },
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = colors.toolBubble,
            border = BorderStroke(RokBotSize.divider, colors.borderSubtle)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Psychology,
                    contentDescription = null,
                    tint = colors.blueAccent,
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
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.toolBubble.copy(alpha = 0.78f),
                border = BorderStroke(RokBotSize.divider, colors.borderSubtle),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp)
            ) {
                Text(
                    text = content,
                    color = colors.textSecondary,
                    fontSize = 13.sp,
                    lineHeight = 19.sp,
                    modifier = Modifier.padding(12.dp)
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
