package dev.rokbot.app.ui.home

import android.view.WindowManager
import android.widget.Toast
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogWindowProvider
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.RokBotLivingAvatar
import dev.rokbot.app.ui.components.buildCanonicalShapePath
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.components.rokBotPressScale
import dev.rokbot.app.ui.theme.AvatarColorSwatch
import dev.rokbot.app.ui.theme.AvatarHelpers
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch

/** 13 canonical organic silhouettes (5/row, 60×60.dp cell, 40.dp mark, Fluid Orb #1 official). */
internal val CreateBotShapes: List<Triple<String, String, String>> = listOf(
    Triple("blob", "流体", "Blob"),
    Triple("cloud", "云朵", "Cloud"),
    Triple("tile", "圆角", "Tile"),
    Triple("sparkle", "星芒", "Sparkle"),
    Triple("clover", "四叶", "Clover"),
    Triple("heart", "心形", "Heart"),
    Triple("flower", "花瓣", "Flower"),
    Triple("teardrop", "水滴", "Drop"),
    Triple("tablet", "胶囊", "Tablet"),
    Triple("wedge", "三角", "Wedge"),
    Triple("house", "小屋", "House"),
    Triple("star", "星形", "Star"),
    Triple("hex", "六边形", "Hex")
)

/** 2×6 spectrum-ordered 12 GROK_BOT_COLORS. */
private val SPECTRUM_COLOR_ORDER = listOf(
    "black", "brown", "red", "orange", "yellow", "lemon",
    "green", "cyan", "blue", "violet", "magenta", "gray"
)

internal val CreateBotSwatches: List<AvatarColorSwatch> = SPECTRUM_COLOR_ORDER.mapNotNull { id ->
    AvatarHelpers.swatchFor(id)
}

internal val CreateBotColors: List<Pair<String, Color>> =
    CreateBotSwatches.map { it.id to it.color }

private const val COLOR_FOLD_MS = 220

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
    val density = LocalDensity.current
    val focusManager = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var name by remember { mutableStateOf("") }
    var shape by remember { mutableStateOf("blob") }
    val defaultBlueIndex = remember { CreateBotSwatches.indexOfFirst { it.id == "blue" }.coerceAtLeast(0) }
    var colorIndex by remember { mutableIntStateOf(defaultBlueIndex) }
    var creating by remember { mutableStateOf(false) }

    val activeSwatch = CreateBotSwatches.getOrElse(colorIndex) { CreateBotSwatches.first() }
    val activeColor = if (colors.isDark) activeSwatch.darkColor else activeSwatch.color

    ModalBottomSheet(
        onDismissRequest = { if (!creating) onDismiss() },
        sheetState = sheetState,
        dragHandle = null,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        val dialogView = LocalView.current
        DisposableEffect(dialogView) {
            (dialogView.parent as? DialogWindowProvider)?.window?.let { w ->
                @Suppress("DEPRECATION")
                w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            }
            onDispose {}
        }

        // Continuous IME-driven shrink: 168.dp -> 64.dp
        val imeBottomPx = WindowInsets.ime.getBottom(density)
        var maxObservedImePx by remember { mutableFloatStateOf(with(density) { 260.dp.toPx() }) }
        LaunchedEffect(imeBottomPx) {
            if (imeBottomPx > maxObservedImePx) {
                maxObservedImePx = imeBottomPx.toFloat()
            }
        }
        val imeProgress = if (maxObservedImePx > 0f) {
            (imeBottomPx.toFloat() / maxObservedImePx).coerceIn(0f, 1f)
        } else 0f
        val avatarSize = lerp(168.dp, 64.dp, imeProgress)

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.95f)
                .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
        ) {
            // Header: "New Bot" + "x" close
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp)
            ) {
                Text(
                    text = tr("新建 Bot", "New Bot"),
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.align(Alignment.Center)
                )
                IconButton(
                    onClick = { if (!creating) onDismiss() },
                    enabled = !creating,
                    modifier = Modifier
                        .align(Alignment.CenterEnd)
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(colors.bgSurface2)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = tr("关闭", "Close"),
                        tint = colors.textPrimary,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            // Strictly 3 body blocks: 1. Live Avatar -> 2. Centered NameField -> 3. CharacterPicker
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Block 1: Live 168.dp -> 64.dp Fluid Orb #1 official Avatar
                Box(
                    modifier = Modifier
                        .padding(top = lerp(12.dp, 4.dp, imeProgress), bottom = lerp(12.dp, 6.dp, imeProgress))
                        .size(avatarSize),
                    contentAlignment = Alignment.Center
                ) {
                    RokBotLivingAvatar(
                        id = "new-bot-preview",
                        style = BotAvatarStyle.orb,
                        shapeKey = shape,
                        baseColor = activeColor,
                        size = avatarSize,
                        isActive = creating
                    )
                }

                // Block 2: Centered 22.sp semibold NameField directly below avatar
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center
                ) {
                    if (name.isEmpty()) {
                        Text(
                            text = tr("输入 Bot 名称", "Bot name"),
                            color = colors.textMuted,
                            fontSize = 22.sp,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center
                        )
                    }
                    BasicTextField(
                        value = name,
                        onValueChange = { if (!creating) name = it.take(48) },
                        enabled = !creating,
                        singleLine = true,
                        textStyle = TextStyle(
                            color = colors.textPrimary,
                            fontSize = 22.sp,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center
                        ),
                        cursorBrush = SolidColor(colors.blueAccent),
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Words,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = { focusManager.clearFocus() }
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                Spacer(Modifier.height(14.dp))

                // Block 3: CharacterPicker (13 shapes 5/row 60x60/40dp + 2x6 12 GROK_BOT_COLORS 44/26/34dp 220ms fold)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .animateContentSize(animationSpec = tween(COLOR_FOLD_MS)),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    // 13 shapes: 5 per row, 60x60.dp cell, 40.dp mark
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        CreateBotShapes.chunked(5).forEach { rowShapes ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceEvenly
                            ) {
                                rowShapes.forEach { (key, zh, en) ->
                                    ShapeGridCell(
                                        shapeKey = key,
                                        label = if (isZh) zh else en,
                                        selected = shape == key,
                                        tint = activeColor,
                                        onClick = {
                                            haptics.tick()
                                            shape = key
                                        }
                                    )
                                }
                                repeat(5 - rowShapes.size) {
                                    Spacer(Modifier.size(60.dp))
                                }
                            }
                        }
                    }

                    // 2x6 spectrum-ordered 12 GROK_BOT_COLORS: 44.dp cell, 26.dp dot / 34.dp ring, 220ms fold
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 4.dp, bottom = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        CreateBotSwatches.chunked(6).forEachIndexed { rowIdx, rowSwatches ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceEvenly
                            ) {
                                rowSwatches.forEachIndexed { colIdx, swatch ->
                                    val idx = rowIdx * 6 + colIdx
                                    val selected = idx == colorIndex
                                    val swatchColor = if (colors.isDark) swatch.darkColor else swatch.color
                                    val ringSize by animateDpAsState(
                                        targetValue = if (selected) 34.dp else 26.dp,
                                        animationSpec = tween(COLOR_FOLD_MS),
                                        label = "swatch_ring"
                                    )
                                    val ringColor by animateColorAsState(
                                        targetValue = if (selected) colors.textPrimary else Color.Transparent,
                                        animationSpec = tween(COLOR_FOLD_MS),
                                        label = "swatch_ring_color"
                                    )
                                    val interaction = remember(swatch.id) { MutableInteractionSource() }
                                    Box(
                                        modifier = Modifier
                                            .size(44.dp)
                                            .rokBotPressScale(pressedScale = 0.92f, interactionSource = interaction)
                                            .clickable(
                                                interactionSource = interaction,
                                                indication = null
                                            ) {
                                                haptics.tick()
                                                colorIndex = idx
                                            },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(ringSize)
                                                .border(BorderStroke(2.dp, ringColor), CircleShape),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(26.dp)
                                                    .clip(CircleShape)
                                                    .background(swatchColor)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Sticky full-width 48.dp accent "Create" solidFooter
            Surface(
                color = colors.bgHeader,
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 12.dp)
                ) {
                    Button(
                        onClick = {
                            if (creating) return@Button
                            creating = true
                            haptics.tick()
                            scope.launch {
                                runCatching {
                                    repository.createBot(
                                        name = name.trim(),
                                        title = null,
                                        description = null,
                                        avatarShape = shape,
                                        avatarColor = activeSwatch.id,
                                        avatarStyle = BotAvatarStyle.orb.id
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
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.accent,
                            contentColor = colors.accentText
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        if (creating) {
                            CircularProgressIndicator(
                                color = colors.accentText,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(tr("创建中…", "Creating…"), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        } else {
                            Text(tr("创建", "Create"), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ShapeGridCell(
    shapeKey: String,
    label: String,
    selected: Boolean,
    tint: Color,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    val border by animateColorAsState(
        targetValue = if (selected) tint else Color.Transparent,
        animationSpec = tween(COLOR_FOLD_MS),
        label = "shape_cell_border"
    )
    val interaction = remember(shapeKey) { MutableInteractionSource() }
    Surface(
        onClick = onClick,
        interactionSource = interaction,
        shape = RoundedCornerShape(16.dp),
        color = if (selected) tint.copy(alpha = 0.14f) else colors.bgCard.copy(alpha = 0.65f),
        border = BorderStroke(if (selected) 2.dp else RokBotSize.border, if (selected) border else colors.borderSubtle),
        modifier = Modifier
            .size(60.dp)
            .rokBotPressScale(pressedScale = 0.94f, interactionSource = interaction)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Canvas(modifier = Modifier.size(40.dp)) {
                val path = buildCanonicalShapePath(shapeKey, size.minDimension)
                if (selected) {
                    drawPath(path, color = tint)
                } else {
                    drawPath(path, color = colors.textSecondary.copy(alpha = 0.18f))
                    drawPath(path, color = colors.textSecondary.copy(alpha = 0.72f), style = Stroke(width = 1.6.dp.toPx()))
                }
            }
        }
    }
}
