package dev.rokbot.app.ui.chat

import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Reply
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import dev.rokbot.app.ui.components.RokBotHaptics
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The 7 quick reactions shown in the floating pill bar. */
val QuickReactionEmojis = listOf("👍", "❤️", "😂", "😮", "😢", "🔥", "👎")

/** Expanded 28-emoji grid picker (opened from the `+` button). */
val ExpandedReactionEmojis = listOf(
    "👍", "❤️", "😂", "😮", "😢", "🔥", "👎",
    "🎉", "🙏", "👏", "🤔", "😍", "😎", "🥳",
    "💯", "✅", "❌", "👀", "🚀", "💡", "⭐",
    "🤝", "😅", "🙌", "💪", "🤯", "😴", "🫡"
)

/** A message lifted by long-press: the item plus its bubble bounds in *screen* coordinates (px). */
data class LongPressTarget(
    val itemKey: String,
    val entryId: String,
    val isUser: Boolean,
    val screenBounds: Rect,
    val reactable: Boolean
)

data class OverlayAction(
    val id: String,
    val labelZh: String,
    val labelEn: String,
    val icon: ImageVector,
    val destructive: Boolean = false
)

/**
 * Full-screen, edge-to-edge long-press overlay:
 *  - animated dimmed scrim (0.42 light / 0.62 dark),
 *  - lifted focused bubble preview anchored at its original position (clamped to safe bounds),
 *  - frosted 7-emoji reaction pill bar above (+ 28-emoji grid picker),
 *  - frosted action card below.
 */
@Composable
fun MessageLongPressOverlay(
    target: LongPressTarget,
    reactedEmojis: Set<String>,
    actions: List<OverlayAction>,
    onDismiss: () -> Unit,
    onReact: (String) -> Unit,
    onAction: (String) -> Unit,
    preview: @Composable () -> Unit
) {
    val colors = RokBotPalette
    val view = LocalView.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()

    var entered by remember { mutableStateOf(false) }
    var exiting by remember { mutableStateOf(false) }
    var showPicker by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { entered = true }

    val scrimTarget = if (colors.isDark) 0.62f else 0.42f
    val scrimAlpha by animateFloatAsState(
        targetValue = if (entered && !exiting) scrimTarget else 0f,
        animationSpec = tween(if (exiting) 140 else 220),
        label = "overlay_scrim"
    )
    val liftScale by animateFloatAsState(
        targetValue = if (entered && !exiting) 1.025f else 1f,
        animationSpec = spring(dampingRatio = 0.62f, stiffness = Spring.StiffnessMedium),
        label = "overlay_lift"
    )
    val chromeAlpha by animateFloatAsState(
        targetValue = if (entered && !exiting) 1f else 0f,
        animationSpec = tween(if (exiting) 120 else 180),
        label = "overlay_chrome"
    )
    val cardScale by animateFloatAsState(
        targetValue = if (entered && !exiting) 1f else 0.88f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow),
        label = "overlay_card"
    )

    fun close(after: () -> Unit = {}) {
        if (exiting) return
        exiting = true
        scope.launch {
            delay(140L)
            // Run the action first: dismissing removes this composition (and cancels its scope).
            after()
            onDismiss()
        }
    }

    Dialog(
        onDismissRequest = { close() },
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
            dismissOnBackPress = true,
            dismissOnClickOutside = false
        )
    ) {
        // Disable the platform dim: we draw our own animated scrim.
        val dialogView = LocalView.current
        SideEffect {
            (dialogView.parent as? DialogWindowProvider)?.window?.let { w ->
                w.setDimAmount(0f)
                w.setLayout(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
            }
        }
        // Translate the screen-space bubble rect into this dialog window's coordinates.
        var dialogOrigin by remember { mutableStateOf(Offset.Zero) }
        val localBounds = remember(target, dialogOrigin) {
            target.screenBounds.translate(-dialogOrigin.x, -dialogOrigin.y)
        }

        val safeInsets = WindowInsets.safeDrawing
        val safeTopPx = safeInsets.getTop(density) + with(density) { 8.dp.roundToPx() }
        val safeBottomPx = safeInsets.getBottom(density) + with(density) { 12.dp.roundToPx() }
        val gapPx = with(density) { 10.dp.roundToPx() }
        val marginPx = with(density) { 12.dp.roundToPx() }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = scrimAlpha))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null
                ) { if (showPicker) showPicker = false else close() }
                .onGloballyPositioned {
                    val loc = IntArray(2)
                    dialogView.getLocationOnScreen(loc)
                    val next = Offset(loc[0].toFloat(), loc[1].toFloat())
                    if (next != dialogOrigin) dialogOrigin = next
                }
        ) {
            Layout(
                modifier = Modifier.fillMaxSize(),
                content = {
                    Box(Modifier.layoutId("emoji").graphicsLayer { alpha = chromeAlpha }) {
                        if (target.reactable) {
                            EmojiReactionPillBar(
                                reacted = reactedEmojis,
                                visible = entered && !exiting,
                                onPick = { emoji ->
                                    RokBotHaptics.emojiPop(view)
                                    close { onReact(emoji) }
                                },
                                onExpand = {
                                    RokBotHaptics.menuSelect(view)
                                    showPicker = true
                                }
                            )
                        }
                    }
                    Box(
                        Modifier
                            .layoutId("bubble")
                            .clipToBounds()
                            .graphicsLayer {
                                scaleX = liftScale
                                scaleY = liftScale
                                transformOrigin = TransformOrigin(if (target.isUser) 1f else 0f, 0.5f)
                            }
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null
                            ) { /* swallow taps on the preview */ }
                    ) {
                        preview()
                    }
                    Box(
                        Modifier
                            .layoutId("card")
                            .graphicsLayer {
                                alpha = chromeAlpha
                                scaleX = cardScale
                                scaleY = cardScale
                                transformOrigin = TransformOrigin(if (target.isUser) 1f else 0f, 0f)
                            }
                    ) {
                        if (actions.isNotEmpty()) {
                            FrostedActionCard(
                                actions = actions,
                                onAction = { id ->
                                    RokBotHaptics.menuSelect(view)
                                    close { onAction(id) }
                                }
                            )
                        }
                    }
                }
            ) { measurables, constraints ->
                val width = constraints.maxWidth
                val height = constraints.maxHeight
                val loose = Constraints(maxWidth = (width - marginPx * 2).coerceAtLeast(0), maxHeight = height)
                val emojiP = measurables.first { it.layoutId == "emoji" }.measure(loose)
                val cardP = measurables.first { it.layoutId == "card" }.measure(loose)

                val bubbleW = localBounds.width.toInt().coerceIn(1, width)
                val availableForBubble = (height - safeTopPx - safeBottomPx - emojiP.height - cardP.height - gapPx * 2)
                    .coerceAtLeast(with(density) { 72.dp.roundToPx() })
                val bubbleP = measurables.first { it.layoutId == "bubble" }.measure(
                    Constraints(
                        minWidth = bubbleW,
                        maxWidth = bubbleW,
                        minHeight = 0,
                        maxHeight = minOf(localBounds.height.toInt().coerceAtLeast(1), availableForBubble)
                    )
                )

                val emojiBlock = if (emojiP.height > 0) emojiP.height + gapPx else 0
                val cardBlock = if (cardP.height > 0) cardP.height + gapPx else 0
                val minTop = safeTopPx + emojiBlock
                val maxTop = (height - safeBottomPx - cardBlock - bubbleP.height).coerceAtLeast(minTop)
                val bubbleTop = localBounds.top.toInt().coerceIn(minTop, maxTop)
                val bubbleLeft = localBounds.left.toInt().coerceIn(0, (width - bubbleW).coerceAtLeast(0))

                fun sideX(childW: Int): Int {
                    val raw = if (target.isUser) bubbleLeft + bubbleW - childW else bubbleLeft
                    return raw.coerceIn(marginPx, (width - marginPx - childW).coerceAtLeast(marginPx))
                }

                layout(width, height) {
                    bubbleP.place(bubbleLeft, bubbleTop)
                    emojiP.place(sideX(emojiP.width), bubbleTop - emojiBlock)
                    cardP.place(sideX(cardP.width), bubbleTop + bubbleP.height + gapPx)
                }
            }

            // 28-emoji grid picker sheet (slides up inside the overlay window)
            AnimatedVisibility(
                visible = showPicker && !exiting,
                enter = slideInVertically(spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow)) { it } + fadeIn(),
                exit = slideOutVertically(tween(160)) { it } + fadeOut(tween(120)),
                modifier = Modifier.align(Alignment.BottomCenter)
            ) {
                EmojiGridPickerSheet(
                    reacted = reactedEmojis,
                    onPick = { emoji ->
                        RokBotHaptics.emojiPop(view)
                        showPicker = false
                        close { onReact(emoji) }
                    },
                    onClose = { showPicker = false }
                )
            }
        }
    }
}

@Composable
private fun EmojiReactionPillBar(
    reacted: Set<String>,
    visible: Boolean,
    onPick: (String) -> Unit,
    onExpand: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(28.dp),
        color = colors.bgCard.copy(alpha = if (colors.isDark) 0.92f else 0.95f),
        border = BorderStroke(0.5.dp, colors.border.copy(alpha = 0.7f)),
        shadowElevation = 14.dp,
        tonalElevation = 0.dp
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            QuickReactionEmojis.forEachIndexed { index, emoji ->
                StaggeredPop(index = index, visible = visible) {
                    val active = emoji in reacted
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(if (active) colors.blueAccent.copy(alpha = 0.18f) else Color.Transparent)
                            .clickable { onPick(emoji) },
                        contentAlignment = Alignment.Center
                    ) {
                        Text(emoji, fontSize = 23.sp)
                    }
                }
            }
            StaggeredPop(index = QuickReactionEmojis.size, visible = visible) {
                Box(
                    modifier = Modifier
                        .padding(start = 2.dp)
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(colors.bgSurface2)
                        .clickable(onClick = onExpand),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Rounded.Add,
                        contentDescription = tr("更多表情", "More reactions"),
                        tint = colors.textSecondary,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }
    }
}

/** Staggered spring pop-in (22ms stagger, medium-bouncy). */
@Composable
private fun StaggeredPop(index: Int, visible: Boolean, content: @Composable () -> Unit) {
    val scale = remember { Animatable(0.35f) }
    val alpha = remember { Animatable(0f) }
    LaunchedEffect(visible) {
        if (visible) {
            delay(22L * index)
            launch { alpha.animateTo(1f, tween(120)) }
            scale.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium))
        } else {
            launch { alpha.animateTo(0f, tween(100)) }
            scale.animateTo(0.6f, tween(100))
        }
    }
    Box(
        Modifier.graphicsLayer {
            scaleX = scale.value
            scaleY = scale.value
            this.alpha = alpha.value
        }
    ) { content() }
}

@Composable
private fun FrostedActionCard(
    actions: List<OverlayAction>,
    onAction: (String) -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = colors.bgCard.copy(alpha = if (colors.isDark) 0.94f else 0.96f),
        border = BorderStroke(0.5.dp, colors.border.copy(alpha = 0.7f)),
        shadowElevation = 16.dp,
        modifier = Modifier.width(232.dp)
    ) {
        Column(modifier = Modifier.padding(vertical = 6.dp)) {
            val normal = actions.filterNot { it.destructive }
            val destructive = actions.filter { it.destructive }
            normal.forEach { a -> ActionRow(a, onAction) }
            if (normal.isNotEmpty() && destructive.isNotEmpty()) {
                HorizontalDivider(
                    modifier = Modifier.padding(vertical = 4.dp, horizontal = 14.dp),
                    thickness = 0.5.dp,
                    color = colors.border
                )
            }
            destructive.forEach { a -> ActionRow(a, onAction) }
        }
    }
}

@Composable
private fun ActionRow(action: OverlayAction, onAction: (String) -> Unit) {
    val colors = RokBotPalette
    val tint = if (action.destructive) colors.danger else colors.textPrimary
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onAction(action.id) }
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = tr(action.labelZh, action.labelEn),
            color = tint,
            fontSize = 15.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.weight(1f)
        )
        Icon(action.icon, contentDescription = null, tint = tint, modifier = Modifier.size(19.dp))
    }
}

@Composable
private fun EmojiGridPickerSheet(
    reacted: Set<String>,
    onPick: (String) -> Unit,
    onClose: () -> Unit
) {
    val colors = RokBotPalette
    Surface(
        shape = RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp),
        color = colors.bgHeader,
        shadowElevation = 20.dp,
        modifier = Modifier
            .fillMaxWidth()
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null
            ) { /* consume */ }
    ) {
        Column(
            modifier = Modifier
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 10.dp)
        ) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .size(width = 36.dp, height = 4.dp)
                    .clip(CircleShape)
                    .background(colors.border)
            )
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    tr("选择表情回应", "Pick a reaction"),
                    color = colors.textPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f)
                )
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(colors.bgSurface2)
                        .clickable(onClick = onClose),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = tr("关闭", "Close"), tint = colors.textSecondary, modifier = Modifier.size(16.dp))
                }
            }
            LazyVerticalGrid(
                columns = GridCells.Fixed(7),
                modifier = Modifier.fillMaxWidth().heightIn(max = 260.dp),
                contentPadding = PaddingValues(vertical = 6.dp)
            ) {
                items(ExpandedReactionEmojis) { emoji ->
                    val active = emoji in reacted
                    Box(
                        modifier = Modifier
                            .padding(3.dp)
                            .aspectRatio(1f)
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (active) colors.blueAccent.copy(alpha = 0.18f) else Color.Transparent)
                            .clickable { onPick(emoji) },
                        contentAlignment = Alignment.Center
                    ) {
                        Text(emoji, fontSize = 26.sp)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

/** Standard overlay actions. */
object OverlayActions {
    val Copy = OverlayAction("copy", "复制", "Copy", Icons.Rounded.ContentCopy)
    val Reply = OverlayAction("reply", "引用回复", "Reply", Icons.AutoMirrored.Rounded.Reply)
    val ReadAloud = OverlayAction("read", "朗读", "Read aloud", Icons.AutoMirrored.Rounded.VolumeUp)
    val Retry = OverlayAction("retry", "重试", "Retry", Icons.Rounded.Refresh)
    val Select = OverlayAction("select", "多选", "Select", Icons.Rounded.CheckCircleOutline)
    val Delete = OverlayAction("delete", "删除", "Delete", Icons.Rounded.DeleteOutline, destructive = true)
}

/** API 31+ supports RenderEffect-backed `Modifier.blur`. */
val SupportsBackdropBlur: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
