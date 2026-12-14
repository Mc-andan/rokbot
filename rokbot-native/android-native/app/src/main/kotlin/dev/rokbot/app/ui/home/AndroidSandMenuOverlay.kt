package dev.rokbot.app.ui.home

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.model.SidebarSection
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.components.rokBotSoftShadow
import dev.rokbot.app.ui.theme.LocalReducedMotion
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import kotlin.math.roundToInt

internal enum class SandMenuPage {
    ROOT,
    MOVE_TO,
    MORE
}

internal data class HomeContextMenuRequest(
    val agent: AgentSummary,
    val anchorBoundsInWindow: Rect,
    val fromPinnedTile: Boolean
)

internal fun isMainBot(agent: AgentSummary): Boolean =
    agent.id == "main" ||
        agent.origin.equals("system", ignoreCase = true) ||
        agent.origin.equals("main", ignoreCase = true) ||
        agent.origin.equals("default", ignoreCase = true)

/**
 * Pure placement math for [AndroidSandMenuOverlay]:
 * - `10.dp` gap from trigger
 * - `12.dp` screen edge margin
 * - auto-flips above/below (`roomBelow` vs `roomAbove`)
 */
internal fun computeSandMenuOffset(
    containerSize: IntSize,
    anchorLocal: Rect,
    menuSize: IntSize,
    gapPx: Float,
    edgeMarginPx: Float
): Pair<IntOffset, Boolean> {
    if (containerSize.width <= 0 || containerSize.height <= 0) {
        return IntOffset(edgeMarginPx.roundToInt(), edgeMarginPx.roundToInt()) to true
    }
    val w = menuSize.width.toFloat().coerceAtLeast(1f)
    val h = menuSize.height.toFloat().coerceAtLeast(1f)
    val maxX = (containerSize.width - edgeMarginPx - w).coerceAtLeast(edgeMarginPx)
    val preferredX = (anchorLocal.center.x - w / 2f)
    val x = preferredX.coerceIn(edgeMarginPx, maxX)

    val roomBelow = containerSize.height - (anchorLocal.bottom + gapPx + edgeMarginPx)
    val roomAbove = anchorLocal.top - gapPx - edgeMarginPx
    val placeBelow = roomBelow >= h || roomBelow >= roomAbove

    val maxY = (containerSize.height - edgeMarginPx - h).coerceAtLeast(edgeMarginPx)
    val rawY = if (placeBelow) {
        anchorLocal.bottom + gapPx
    } else {
        anchorLocal.top - gapPx - h
    }
    val y = rawY.coerceIn(edgeMarginPx, maxY)
    return IntOffset(x.roundToInt(), y.roundToInt()) to placeBelow
}

/**
 * Cleanroom 1.31.0 anchored long-press context menu popover over a transparent dismiss layer
 * (NO dark scrim, NO layout jump).
 */
@Composable
internal fun AndroidSandMenuOverlay(
    request: HomeContextMenuRequest,
    isPinned: Boolean,
    isUnread: Boolean,
    sections: List<SidebarSection>,
    onDismiss: () -> Unit,
    onToggleUnread: () -> Unit,
    onTogglePin: () -> Unit,
    onMoveToSection: (sectionId: String?, sectionName: String?) -> Unit,
    onCreateNewSection: () -> Unit,
    onRename: () -> Unit,
    onHide: () -> Unit,
    onCopyId: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = RokBotPalette
    val density = LocalDensity.current
    val haptics = rememberRokBotHaptics()
    val reducedMotion = LocalReducedMotion.current
    val destructiveRed = if (colors.isDark) Color(0xFFFF9592) else Color(0xFFCE2C31)
    val agent = request.agent
    val mainBot = remember(agent.id, agent.origin) { isMainBot(agent) }
    val currentSectionId = remember(agent.id, sections) {
        sections.find { agent.id in it.agentIds }?.id
    }

    var page by remember(agent.id) { mutableStateOf(SandMenuPage.ROOT) }
    var containerSize by remember { mutableStateOf(IntSize.Zero) }
    var containerOriginInWindow by remember { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }
    var menuSize by remember(agent.id) {
        mutableStateOf(
            with(density) { IntSize(268.dp.roundToPx(), 280.dp.roundToPx()) }
        )
    }

    var entered by remember(agent.id) { mutableStateOf(false) }
    LaunchedEffect(agent.id) { entered = true }

    val scale by animateFloatAsState(
        targetValue = if (entered) 1f else 0.92f,
        animationSpec = if (reducedMotion) snap() else spring(dampingRatio = 0.82f, stiffness = 520f),
        label = "sand_menu_scale"
    )
    val alpha by animateFloatAsState(
        targetValue = if (entered) 1f else 0f,
        animationSpec = if (reducedMotion) snap() else tween(130),
        label = "sand_menu_alpha"
    )

    BackHandler {
        if (page != SandMenuPage.ROOT) {
            page = SandMenuPage.ROOT
        } else {
            onDismiss()
        }
    }

    val anchorLocal = remember(request.anchorBoundsInWindow, containerOriginInWindow) {
        request.anchorBoundsInWindow.translate(-containerOriginInWindow.x, -containerOriginInWindow.y)
    }
    val gapPx = with(density) { 10.dp.toPx() }
    val edgeMarginPx = with(density) { 12.dp.toPx() }
    val (offset, placedBelow) = remember(containerSize, anchorLocal, menuSize, gapPx, edgeMarginPx) {
        computeSandMenuOffset(
            containerSize = containerSize,
            anchorLocal = anchorLocal,
            menuSize = menuSize,
            gapPx = gapPx,
            edgeMarginPx = edgeMarginPx
        )
    }
    val maxAllowedWidth = with(density) {
        val avail = (containerSize.width - edgeMarginPx * 2f).toDp()
        if (containerSize.width > 0) avail.coerceIn(248.dp, 360.dp) else 268.dp
    }

    // Transparent dismiss layer — zero dark scrim, zero layout jump
    Box(
        modifier = Modifier
            .fillMaxSize()
            .onGloballyPositioned { coords ->
                containerSize = coords.size
                containerOriginInWindow = coords.boundsInWindow().topLeft
            }
            .pointerInput(Unit) {
                detectTapGestures { onDismiss() }
            }
    ) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = colors.glassSurface,
            border = BorderStroke(1.dp, colors.glassStroke),
            shadowElevation = 0.dp,
            tonalElevation = 0.dp,
            modifier = Modifier
                .offset { offset }
                .width(maxAllowedWidth.coerceAtMost(276.dp).coerceAtLeast(248.dp))
                .heightIn(max = 420.dp)
                .onSizeChanged { menuSize = it }
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    this.alpha = alpha
                    transformOrigin = TransformOrigin(0.5f, if (placedBelow) 0f else 1f)
                }
                .rokBotSoftShadow(shapeRadiusDp = 22.dp)
                .pointerInput(Unit) {
                    detectTapGestures { /* consume taps inside menu */ }
                }
        ) {
            AnimatedContent(
                targetState = page,
                transitionSpec = {
                    val forward = targetState != SandMenuPage.ROOT
                    (slideInHorizontally { if (forward) it / 3 else -it / 3 } + fadeIn(tween(150))) togetherWith
                        (slideOutHorizontally { if (forward) -it / 3 else it / 3 } + fadeOut(tween(120)))
                },
                label = "sand_menu_page"
            ) { currentPage ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(vertical = 4.dp)
                ) {
                    when (currentPage) {
                        SandMenuPage.ROOT -> {
                            SandMenuRow(
                                label = if (isUnread) tr("标为已读", "Mark Read") else tr("标为未读", "Mark Unread"),
                                icon = if (isUnread) Icons.Rounded.MarkChatRead else Icons.Rounded.MarkChatUnread,
                                onClick = {
                                    haptics.menuSelect()
                                    onToggleUnread()
                                }
                            )
                            SandMenuDivider()
                            if (request.fromPinnedTile) {
                                SandMenuRow(
                                    label = tr("取消置顶", "Unpin"),
                                    icon = Icons.Rounded.PushPin,
                                    onClick = {
                                        haptics.menuSelect()
                                        onTogglePin()
                                    }
                                )
                            } else {
                                SandMenuRow(
                                    label = if (isPinned) tr("取消置顶", "Unpin") else tr("置顶", "Pin"),
                                    icon = Icons.Rounded.PushPin,
                                    onClick = {
                                        haptics.menuSelect()
                                        onTogglePin()
                                    }
                                )
                                SandMenuDivider()
                                SandMenuRow(
                                    label = tr("移入分组", "Move to"),
                                    icon = Icons.Rounded.LowPriority,
                                    hasSubmenu = true,
                                    onClick = {
                                        haptics.tick()
                                        page = SandMenuPage.MOVE_TO
                                    }
                                )
                            }
                            SandMenuDivider()
                            SandMenuRow(
                                label = tr("重命名", "Rename"),
                                icon = Icons.Rounded.Edit,
                                onClick = {
                                    haptics.menuSelect()
                                    onRename()
                                }
                            )
                            SandMenuDivider()
                            SandMenuRow(
                                label = tr("隐藏", "Hide"),
                                icon = Icons.Rounded.VisibilityOff,
                                tint = destructiveRed,
                                onClick = {
                                    haptics.menuSelect()
                                    onHide()
                                }
                            )
                            SandMenuDivider()
                            SandMenuRow(
                                label = tr("更多", "More"),
                                icon = Icons.Rounded.MoreHoriz,
                                hasSubmenu = true,
                                onClick = {
                                    haptics.tick()
                                    page = SandMenuPage.MORE
                                }
                            )
                        }

                        SandMenuPage.MOVE_TO -> {
                            SandMenuSubheader(
                                title = tr("移入分组", "Move to"),
                                onBack = {
                                    haptics.tick()
                                    page = SandMenuPage.ROOT
                                }
                            )
                            SandMenuDivider(insetStart = 0.dp)
                            SandMenuRow(
                                label = tr("其他 Bot（不分组）", "All Bots (Ungrouped)"),
                                icon = if (currentSectionId == null) Icons.Rounded.Check else Icons.Rounded.ViewAgenda,
                                tint = if (currentSectionId == null) colors.blueAccent else colors.textPrimary,
                                onClick = {
                                    haptics.menuSelect()
                                    onMoveToSection(null, null)
                                }
                            )
                            sections.forEach { sec ->
                                SandMenuDivider()
                                val selected = currentSectionId == sec.id
                                SandMenuRow(
                                    label = sec.displayTitle.ifBlank { sec.id },
                                    icon = if (selected) Icons.Rounded.Check else Icons.Rounded.BookmarkBorder,
                                    tint = if (selected) colors.blueAccent else colors.textPrimary,
                                    onClick = {
                                        haptics.menuSelect()
                                        onMoveToSection(sec.id, sec.displayTitle)
                                    }
                                )
                            }
                            SandMenuDivider()
                            SandMenuRow(
                                label = tr("新建分组并移入…", "New section…"),
                                icon = Icons.Rounded.Add,
                                tint = colors.blueAccent,
                                onClick = {
                                    haptics.menuSelect()
                                    onCreateNewSection()
                                }
                            )
                        }

                        SandMenuPage.MORE -> {
                            SandMenuSubheader(
                                title = tr("更多", "More"),
                                onBack = {
                                    haptics.tick()
                                    page = SandMenuPage.ROOT
                                }
                            )
                            SandMenuDivider(insetStart = 0.dp)
                            SandMenuRow(
                                label = tr("复制 ID", "Copy ID"),
                                icon = Icons.Rounded.ContentCopy,
                                onClick = {
                                    haptics.menuSelect()
                                    onCopyId()
                                }
                            )
                            if (!mainBot) {
                                SandMenuDivider()
                                SandMenuRow(
                                    label = tr("删除", "Delete"),
                                    icon = Icons.Rounded.DeleteOutline,
                                    tint = destructiveRed,
                                    onClick = {
                                        haptics.menuSelect()
                                        onDelete()
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SandMenuSubheader(
    title: String,
    onBack: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clickable(onClick = onBack)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
            contentDescription = tr("返回", "Back"),
            tint = colors.textPrimary,
            modifier = Modifier.size(20.dp)
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text = title,
            color = colors.textPrimary,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun SandMenuRow(
    label: String,
    icon: ImageVector,
    tint: Color = RokBotPalette.textPrimary,
    hasSubmenu: Boolean = false,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 22.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(20.dp)
        )
        Spacer(Modifier.width(12.dp))
        Text(
            text = label,
            color = tint,
            fontSize = 15.sp,
            fontWeight = FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
        )
        if (hasSubmenu) {
            Spacer(Modifier.width(8.dp))
            Icon(
                imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                contentDescription = null,
                tint = colors.textMuted,
                modifier = Modifier.size(18.dp)
            )
        }
    }
}

@Composable
private fun SandMenuDivider(insetStart: androidx.compose.ui.unit.Dp = 54.dp) {
    HorizontalDivider(
        modifier = Modifier.padding(start = insetStart),
        thickness = 0.6.dp,
        color = RokBotPalette.borderSubtle
    )
}
