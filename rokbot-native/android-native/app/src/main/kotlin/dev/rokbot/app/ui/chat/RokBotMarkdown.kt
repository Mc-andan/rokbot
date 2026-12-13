package dev.rokbot.app.ui.chat

import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.delay

enum class TableAlign {
    LEFT, CENTER, RIGHT
}

sealed interface MarkdownBlock {
    data class Prose(val markdown: String) : MarkdownBlock
    data class CodeBlock(val lang: String, val code: String, val isClosed: Boolean) : MarkdownBlock
    data class Table(
        val headers: List<String>,
        val alignments: List<TableAlign>,
        val rows: List<List<String>>
    ) : MarkdownBlock
    data object ThematicBreak : MarkdownBlock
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

            // 2. Standalone Thematic Break (--- / *** / ___)
            if (isThematicBreak(trimmed)) {
                flushProse()
                out.add(MarkdownBlock.ThematicBreak)
                i++
                continue
            }

            // 3. GFM Table (header line with | followed by separator line |---|)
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

                    if (hasFindHit || hasGroupMention) {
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
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = lang.ifBlank { "code" },
                    color = colors.textSecondary,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.weight(1f)
                )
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
                        .background(colors.tableHeaderBg)
                ) {
                    for (c in 0 until colCount) {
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
                    Row(modifier = Modifier.fillMaxWidth()) {
                        for (c in 0 until colCount) {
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
