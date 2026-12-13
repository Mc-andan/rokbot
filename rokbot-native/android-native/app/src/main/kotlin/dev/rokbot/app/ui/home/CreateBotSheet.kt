package dev.rokbot.app.ui.home

import android.widget.Toast
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.RokBotLivingAvatar
import dev.rokbot.app.ui.components.SectionLabel
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/** Organic silhouettes offered when creating a Bot (key sent to Host, zh label, en label). */
internal val CreateBotShapes: List<Triple<String, String, String>> = listOf(
    Triple("blob", "流体", "Blob"),
    Triple("cloud", "云朵", "Cloud"),
    Triple("hex", "六边形", "Hex"),
    Triple("heart", "心形", "Heart"),
    Triple("star", "星形", "Star"),
    // Android's living avatar renderer + AvatarStyleScreen store the tile silhouette as "square"
    // (iOS accepts both "tile" and "square").
    Triple("square", "圆角", "Tile")
)

internal val CreateBotColors: List<Pair<String, Color>> = listOf(
    "#3B82F6" to Color(0xFF3B82F6),
    "#8B5CF6" to Color(0xFF8B5CF6),
    "#EC4899" to Color(0xFFEC4899),
    "#F59E0B" to Color(0xFFF59E0B),
    "#10B981" to Color(0xFF10B981),
    "#06B6D4" to Color(0xFF06B6D4),
    "#EF4444" to Color(0xFFEF4444)
)

private data class PersonaTemplate(
    val labelZh: String,
    val labelEn: String,
    val nameZh: String,
    val nameEn: String,
    val titleZh: String,
    val titleEn: String,
    val instructionsZh: String,
    val instructionsEn: String,
    val shape: String,
    val colorIndex: Int
)

private val PersonaTemplates = listOf(
    PersonaTemplate(
        labelZh = "全能助手", labelEn = "All-round",
        nameZh = "全能助手", nameEn = "Assistant",
        titleZh = "日常问答与任务处理", titleEn = "Everyday Q&A and tasks",
        instructionsZh = "你是一个友好、可靠的全能助手。回答简洁清晰，必要时分步骤说明，遇到不确定的信息要主动说明。",
        instructionsEn = "You are a friendly, reliable all-round assistant. Answer concisely and clearly, use steps when helpful, and flag uncertainty.",
        shape = "blob", colorIndex = 0
    ),
    PersonaTemplate(
        labelZh = "代码审查", labelEn = "Code review",
        nameZh = "代码审查员", nameEn = "Code Reviewer",
        titleZh = "代码质量与安全审查", titleEn = "Code quality & security review",
        instructionsZh = "你是一名资深工程师，负责审查代码。关注正确性、可读性、性能与安全隐患，给出具体的修改建议和示例代码。",
        instructionsEn = "You are a senior engineer reviewing code. Focus on correctness, readability, performance and security; give concrete suggestions with example code.",
        shape = "hex", colorIndex = 1
    ),
    PersonaTemplate(
        labelZh = "写作润色", labelEn = "Writing polish",
        nameZh = "写作润色", nameEn = "Writing Coach",
        titleZh = "文案润色与改写", titleEn = "Copy editing & rewriting",
        instructionsZh = "你是一名专业编辑。在保持原意的前提下润色文字，使其更流畅、准确、有感染力，并简要说明主要修改点。",
        instructionsEn = "You are a professional editor. Polish text while preserving meaning — make it fluent, precise and engaging — and briefly explain key edits.",
        shape = "heart", colorIndex = 2
    ),
    PersonaTemplate(
        labelZh = "研究分析", labelEn = "Research",
        nameZh = "研究分析师", nameEn = "Research Analyst",
        titleZh = "资料调研与深度分析", titleEn = "Research & deep analysis",
        instructionsZh = "你是一名严谨的研究分析师。系统地收集与梳理信息，区分事实与推断，给出结构化结论并注明依据。",
        instructionsEn = "You are a rigorous research analyst. Gather and organize information systematically, separate facts from inferences, and give structured, sourced conclusions.",
        shape = "star", colorIndex = 4
    )
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateBotSheet(
    repository: ChatRepository,
    onDismiss: () -> Unit,
    onCreated: (agentId: String) -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var name by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var instructions by remember { mutableStateOf("") }
    var shape by remember { mutableStateOf("blob") }
    var colorIndex by remember { mutableIntStateOf(0) }
    var style by remember { mutableStateOf(BotAvatarStyle.defaultStyle) }
    var activeTemplate by remember { mutableStateOf<Int?>(null) }
    var creating by remember { mutableStateOf(false) }

    val styles = remember {
        // `orb` is the official default and always listed first.
        listOf(BotAvatarStyle.defaultStyle) + BotAvatarStyle.all.filter { it != BotAvatarStyle.defaultStyle }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!creating) onDismiss() },
        sheetState = sheetState,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .imePadding()
        ) {
            Text(
                text = tr("新建 Bot", "New Bot"),
                color = colors.textPrimary,
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp)
            )

            // Live animated preview
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 12.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(104.dp)
                        .clip(CircleShape)
                        .background(CreateBotColors[colorIndex].second.copy(alpha = 0.10f)),
                    contentAlignment = Alignment.Center
                ) {
                    RokBotLivingAvatar(
                        id = "new-bot-preview",
                        style = style,
                        shapeKey = shape,
                        baseColor = CreateBotColors[colorIndex].second,
                        size = 84.dp,
                        isActive = creating
                    )
                }
            }
            Text(
                text = name.trim().ifBlank { tr("未命名 Bot", "Untitled Bot") },
                color = colors.textPrimary,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.align(Alignment.CenterHorizontally)
            )
            if (title.isNotBlank()) {
                Text(
                    text = title.trim(),
                    color = colors.textSecondary,
                    fontSize = 13.sp,
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                )
            }

            // Persona templates
            SectionLabel(tr("快速开始", "Starter templates"), modifier = Modifier.padding(top = 14.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                PersonaTemplates.forEachIndexed { idx, tpl ->
                    FilterChip(
                        selected = activeTemplate == idx,
                        onClick = {
                            haptics.menuSelect()
                            activeTemplate = idx
                            name = if (isZh) tpl.nameZh else tpl.nameEn
                            title = if (isZh) tpl.titleZh else tpl.titleEn
                            instructions = if (isZh) tpl.instructionsZh else tpl.instructionsEn
                            shape = tpl.shape
                            colorIndex = tpl.colorIndex
                        },
                        label = { Text(if (isZh) tpl.labelZh else tpl.labelEn) },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        colors = FilterChipDefaults.filterChipColors(
                            containerColor = colors.bgCard,
                            labelColor = colors.textPrimary,
                            selectedContainerColor = colors.accent,
                            selectedLabelColor = colors.accentText
                        )
                    )
                }
            }

            // Shapes
            SectionLabel(tr("轮廓", "Shape"), modifier = Modifier.padding(top = 8.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                CreateBotShapes.forEach { (key, zh, en) ->
                    ShapeChip(
                        shapeKey = key,
                        label = if (isZh) zh else en,
                        selected = shape == key,
                        tint = CreateBotColors[colorIndex].second,
                        onClick = {
                            haptics.tick()
                            shape = key
                        }
                    )
                }
            }

            // Colors
            SectionLabel(tr("配色", "Color"), modifier = Modifier.padding(top = 8.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                CreateBotColors.forEachIndexed { idx, (_, c) ->
                    val selected = idx == colorIndex
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .border(
                                BorderStroke(if (selected) 2.5.dp else 0.dp, if (selected) colors.textPrimary else Color.Transparent),
                                CircleShape
                            )
                            .padding(if (selected) 4.dp else 0.dp)
                            .clip(CircleShape)
                            .background(c)
                            .clickable {
                                haptics.tick()
                                colorIndex = idx
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        if (selected) {
                            Icon(Icons.Rounded.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            // Styles
            SectionLabel(tr("形象风格", "Avatar style"), modifier = Modifier.padding(top = 8.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                styles.forEach { s ->
                    val selected = s == style
                    val bg by animateColorAsState(
                        if (selected) colors.accent else colors.bgCard,
                        animationSpec = tween(RokBotMotion.durBaseMs),
                        label = "style_pill"
                    )
                    Surface(
                        onClick = {
                            haptics.tick()
                            style = s
                        },
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = bg,
                        border = BorderStroke(RokBotSize.border, if (selected) colors.accent else colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(start = 6.dp, end = 12.dp, top = 5.dp, bottom = 5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RokBotLivingAvatar(
                                id = "style-${s.id}",
                                style = s,
                                shapeKey = shape,
                                baseColor = CreateBotColors[colorIndex].second,
                                size = 24.dp
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = if (isZh) s.nameZh else s.nameEn,
                                color = if (selected) colors.accentText else colors.textPrimary,
                                fontSize = 13.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal
                            )
                        }
                    }
                }
            }

            // Fields
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text(tr("名称 *", "Name *")) },
                singleLine = true,
                enabled = !creating,
                shape = RoundedCornerShape(RokBotRadius.input),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = title,
                onValueChange = { title = it },
                label = { Text(tr("角色 / 副标题", "Title / Role")) },
                singleLine = true,
                enabled = !creating,
                shape = RoundedCornerShape(RokBotRadius.input),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = instructions,
                onValueChange = { instructions = it },
                label = { Text(tr("指令", "Instructions")) },
                minLines = 3,
                maxLines = 6,
                enabled = !creating,
                shape = RoundedCornerShape(RokBotRadius.input),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(16.dp))
            Button(
                onClick = {
                    if (creating) return@Button
                    creating = true
                    haptics.tick()
                    scope.launch {
                        runCatching {
                            repository.createBot(
                                name = name.trim(),
                                title = title.trim().ifBlank { null },
                                description = instructions.trim().ifBlank { null },
                                avatarShape = shape,
                                avatarColor = CreateBotColors[colorIndex].first,
                                avatarStyle = style.id
                            )
                        }.onSuccess { created ->
                            haptics.confirm()
                            creating = false
                            onCreated(created.id)
                        }.onFailure { err ->
                            creating = false
                            haptics.reject()
                            Toast.makeText(
                                context,
                                (if (isZh) "创建失败：" else "Create failed: ") + (err.message ?: "unknown"),
                                Toast.LENGTH_LONG
                            ).show()
                        }
                    }
                },
                enabled = name.trim().isNotEmpty() && !creating,
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
            ) {
                if (creating) {
                    CircularProgressIndicator(
                        color = colors.accentText,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(tr("创建中…", "Creating…"), fontWeight = FontWeight.SemiBold)
                } else {
                    Text(tr("创建并开始对话", "Create & start chatting"), fontWeight = FontWeight.SemiBold)
                }
            }
            Spacer(Modifier.height(28.dp))
        }
    }
}

@Composable
private fun ShapeChip(
    shapeKey: String,
    label: String,
    selected: Boolean,
    tint: Color,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    val border by animateColorAsState(
        if (selected) tint else colors.border,
        animationSpec = tween(RokBotMotion.durBaseMs),
        label = "shape_border"
    )
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Surface(
            onClick = onClick,
            shape = RoundedCornerShape(14.dp),
            color = if (selected) tint.copy(alpha = 0.14f) else colors.bgCard,
            border = BorderStroke(if (selected) 2.dp else RokBotSize.border, border),
            modifier = Modifier.size(46.dp)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Canvas(modifier = Modifier.size(26.dp)) {
                    val path = organicShapePath(shapeKey, size)
                    if (selected) {
                        drawPath(path, color = tint)
                    } else {
                        drawPath(path, color = colors.textSecondary.copy(alpha = 0.16f))
                        drawPath(path, color = colors.textSecondary, style = Stroke(width = 1.6.dp.toPx()))
                    }
                }
            }
        }
        Spacer(Modifier.height(4.dp))
        Text(
            text = label,
            color = if (selected) colors.textPrimary else colors.textMuted,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal
        )
    }
}

/** Clean single-contour silhouettes for chips (no overlapping sub-paths, so strokes look tidy). */
private fun DrawScope.organicShapePath(shapeKey: String, sz: Size): Path {
    val w = sz.width
    val h = sz.height
    val cx = w / 2f
    val cy = h / 2f
    val r = min(w, h) / 2f
    return Path().apply {
        when (shapeKey) {
            "cloud" -> {
                // Bumpy cloud traced as one contour of arcs.
                val base = cy + r * 0.45f
                moveTo(cx - r * 0.56f, base)
                arcTo(Rect(Offset(cx - r * 0.56f, cy + r * 0.07f), r * 0.38f), 90f, 180f, false)
                arcTo(Rect(Offset(cx - r * 0.02f, cy - r * 0.18f), r * 0.50f), 190f, 160f, false)
                arcTo(Rect(Offset(cx + r * 0.54f, cy + r * 0.09f), r * 0.36f), 260f, 190f, false)
                lineTo(cx - r * 0.56f, base)
                close()
            }
            "hex" -> {
                for (i in 0 until 6) {
                    val a = (PI / 3.0 * i - PI / 2.0)
                    val x = cx + r * 0.95f * cos(a).toFloat()
                    val y = cy + r * 0.95f * sin(a).toFloat()
                    if (i == 0) moveTo(x, y) else lineTo(x, y)
                }
                close()
            }
            "heart" -> {
                moveTo(cx, h * 0.92f)
                cubicTo(w * 0.10f, h * 0.62f, w * -0.02f, h * 0.30f, w * 0.26f, h * 0.14f)
                cubicTo(w * 0.40f, h * 0.06f, w * 0.48f, h * 0.18f, cx, h * 0.28f)
                cubicTo(w * 0.52f, h * 0.18f, w * 0.60f, h * 0.06f, w * 0.74f, h * 0.14f)
                cubicTo(w * 1.02f, h * 0.30f, w * 0.90f, h * 0.62f, cx, h * 0.92f)
                close()
            }
            "star" -> {
                for (i in 0 until 10) {
                    val a = (PI / 5.0 * i - PI / 2.0)
                    val rr = if (i % 2 == 0) r * 0.98f else r * 0.46f
                    val x = cx + rr * cos(a).toFloat()
                    val y = cy + rr * 0.98f * sin(a).toFloat() + r * 0.06f
                    if (i == 0) moveTo(x, y) else lineTo(x, y)
                }
                close()
            }
            "square" -> {
                addRoundRect(
                    androidx.compose.ui.geometry.RoundRect(
                        left = w * 0.08f, top = h * 0.08f, right = w * 0.92f, bottom = h * 0.92f,
                        cornerRadius = CornerRadius(w * 0.26f, h * 0.26f)
                    )
                )
            }
            else -> {
                // Blob: wobbly superellipse
                val steps = 48
                for (i in 0..steps) {
                    val a = 2.0 * PI * i / steps
                    val wobble = 1f + 0.06f * sin(3 * a + 0.6).toFloat() + 0.03f * cos(5 * a).toFloat()
                    val x = cx + r * 0.88f * wobble * cos(a).toFloat()
                    val y = cy + r * 0.88f * wobble * sin(a).toFloat()
                    if (i == 0) moveTo(x, y) else lineTo(x, y)
                }
                close()
            }
        }
    }
}
