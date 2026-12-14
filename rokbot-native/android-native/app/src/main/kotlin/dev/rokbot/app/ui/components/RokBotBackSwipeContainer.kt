package dev.rokbot.app.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import dev.rokbot.app.ui.chat.LocalTableHorizontalDragLock
import dev.rokbot.app.ui.theme.RokBotPalette
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Critically damped spring `{ mass = 1f, stiffness = 300f, damping = 34f }`
 * (`dampingRatio = c / (2 * sqrt(m * k)) = 34 / (2 * sqrt(300)) ≈ 0.9815`).
 */
val ChatCriticallyDampedSpring: SpringSpec<Float> = spring(
    dampingRatio = 34f / (2f * sqrt(300f)),
    stiffness = 300f
)

/**
 * Rubber-band curve past [limitDp]: `limit + sqrt(drag - limit) * 2` (in dp).
 */
fun chatRubberBandDp(dragDp: Float, limitDp: Float): Float {
    if (dragDp <= 0f) return 0f
    if (dragDp <= limitDp) return dragDp
    return limitDp + sqrt((dragDp - limitDp).coerceAtLeast(0f)) * 2f
}

/**
 * Underlying parallax offset fraction for interactive back swipe (`-30% -> 0%`).
 */
fun computeBackSwipeParallaxFraction(progress: Float): Float {
    val clamped = progress.coerceIn(0f, 1f)
    return -0.30f * (1f - clamped)
}

@Stable
class BackSwipeLockState {
    var suppressed by mutableStateOf(false)
    var activeProgress by mutableFloatStateOf(0f)
}

val LocalInsideBackSwipeContainer = staticCompositionLocalOf { false }
val LocalBackSwipeLock = compositionLocalOf<BackSwipeLockState?> { null }

/**
 * Interactive left-edge back swipe container:
 * - `24.dp` left edge hitSlop
 * - `12.dp` horizontal activation threshold
 * - `500 dp/s` velocity commit (or >= 35% width drag)
 * - Live `-30% -> 0%` underlying parallax
 * - Velocity-preserving critically damped settle spring `{ mass = 1f, stiffness = 300f, damping = 34f }`
 */
@Composable
fun RokBotBackSwipeContainer(
    onBack: () -> Unit,
    enabled: Boolean = true,
    hapticsEnabled: Boolean = true,
    modifier: Modifier = Modifier,
    underlyingContent: (@Composable (parallaxOffsetPx: Float, progress: Float) -> Unit)? = null,
    content: @Composable () -> Unit
) {
    val colors = RokBotPalette
    val density = LocalDensity.current
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    val lockState = remember { BackSwipeLockState() }
    val tableDragLock = LocalTableHorizontalDragLock.current ?: remember { mutableStateOf(false) }
    val currentOnBack by rememberUpdatedState(onBack)

    val edgeHitSlopPx = with(density) { 20.dp.toPx() }
    val activationPx = with(density) { 12.dp.toPx() }
    val verticalFailPx = with(density) { 12.dp.toPx() }
    val velocityCommitPxPerSec = with(density) { 500.dp.toPx() }
    var dragOffsetPx by remember { mutableFloatStateOf(0f) }
    val settleAnim = remember { Animatable(0f) }
    var settleJob by remember { mutableStateOf<Job?>(null) }
    var isCompleting by remember { mutableStateOf(false) }

    val effectiveEnabled = enabled && !lockState.suppressed && !isCompleting

    CompositionLocalProvider(
        LocalInsideBackSwipeContainer provides true,
        LocalBackSwipeLock provides lockState,
        LocalTableHorizontalDragLock provides tableDragLock
    ) {
        BoxWithConstraints(
            modifier = modifier
                .fillMaxSize()
                .pointerInput(effectiveEnabled, edgeHitSlopPx, activationPx, verticalFailPx, velocityCommitPxPerSec, hapticsEnabled) {
                    if (!effectiveEnabled) return@pointerInput
                    val widthPx = size.width.toFloat().coerceAtLeast(1f)
                    val distanceThresholdPx = widthPx * 0.35f
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (down.position.x > edgeHitSlopPx) return@awaitEachGesture
                        if (tableDragLock?.value == true) return@awaitEachGesture

                        val velocityTracker = VelocityTracker()
                        var totalDx = 0f
                        var totalDy = 0f
                        var active = false
                        var detentFired = false

                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val change = event.changes.firstOrNull { it.id == down.id } ?: break
                            if (!change.pressed) break
                            if (tableDragLock?.value == true) {
                                if (active) {
                                    val startVal = dragOffsetPx
                                    settleJob?.cancel()
                                    settleJob = scope.launch {
                                        settleAnim.snapTo(startVal)
                                        settleAnim.animateTo(0f, ChatCriticallyDampedSpring) {
                                            dragOffsetPx = value
                                        }
                                    }
                                }
                                return@awaitEachGesture
                            }
                            val dx = change.position.x - change.previousPosition.x
                            val dy = change.position.y - change.previousPosition.y
                            if (!active) {
                                totalDx += dx
                                totalDy += dy
                                if (abs(totalDy) > verticalFailPx && abs(totalDy) >= abs(totalDx)) {
                                    return@awaitEachGesture
                                }
                                if (totalDx < -activationPx && abs(totalDx) > abs(totalDy)) {
                                    return@awaitEachGesture
                                }
                                if (totalDx >= activationPx && abs(totalDx) > abs(totalDy) * 1.35f) {
                                    active = true
                                    settleJob?.cancel()
                                    change.consume()
                                    velocityTracker.addPosition(change.uptimeMillis, change.position)
                                    val startOffset = (totalDx - activationPx).coerceAtLeast(0f)
                                    lockState.activeProgress = (startOffset / widthPx).coerceIn(0f, 1f)
                                    dragOffsetPx = startOffset
                                }
                            } else {
                                change.consume()
                                velocityTracker.addPosition(change.uptimeMillis, change.position)
                                val next = (dragOffsetPx + dx).coerceIn(0f, widthPx)
                                if (!detentFired && next >= distanceThresholdPx) {
                                    detentFired = true
                                    if (hapticsEnabled) RokBotHaptics.selection(view)
                                } else if (detentFired && next < distanceThresholdPx * 0.85f) {
                                    detentFired = false
                                }
                                lockState.activeProgress = (next / widthPx).coerceIn(0f, 1f)
                                dragOffsetPx = next
                            }
                        }

                        if (active) {
                            val vx = velocityTracker.calculateVelocity().x
                            velocityTracker.resetTracking()
                            val currentOffset = dragOffsetPx
                            val shouldCommit = currentOffset >= distanceThresholdPx || vx >= velocityCommitPxPerSec
                            if (shouldCommit) {
                                isCompleting = true
                                settleJob?.cancel()
                                settleJob = scope.launch {
                                    settleAnim.snapTo(currentOffset)
                                    settleAnim.animateTo(
                                        targetValue = widthPx,
                                        animationSpec = ChatCriticallyDampedSpring,
                                        initialVelocity = vx.coerceAtLeast(0f)
                                    ) {
                                        dragOffsetPx = value
                                    }
                                    lockState.activeProgress = 0f
                                    currentOnBack()
                                }
                            } else {
                                settleJob?.cancel()
                                settleJob = scope.launch {
                                    settleAnim.snapTo(currentOffset)
                                    settleAnim.animateTo(
                                        targetValue = 0f,
                                        animationSpec = ChatCriticallyDampedSpring,
                                        initialVelocity = vx
                                    ) {
                                        dragOffsetPx = value
                                    }
                                    lockState.activeProgress = 0f
                                }
                            }
                        }
                    }
                }
        ) {
            val containerWidthPx = constraints.maxWidth.toFloat().coerceAtLeast(1f)
            val progress = (dragOffsetPx / containerWidthPx).coerceIn(0f, 1f)
            val parallaxPx = computeBackSwipeParallaxFraction(progress) * containerWidthPx

            if (dragOffsetPx > 0.5f) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(colors.bgPaper)
                        .graphicsLayer { translationX = parallaxPx }
                ) {
                    underlyingContent?.invoke(parallaxPx, progress)
                }
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Color.Black.copy(alpha = 0.22f * (1f - progress)))
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { translationX = dragOffsetPx }
            ) {
                content()
            }

            if (dragOffsetPx > 0.5f) {
                val shadowWidthPx = with(density) { 14.dp.toPx() }
                Box(
                    modifier = Modifier
                        .graphicsLayer { translationX = dragOffsetPx - shadowWidthPx }
                        .width(14.dp)
                        .fillMaxHeight()
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(
                                    Color.Transparent,
                                    Color.Black.copy(alpha = 0.16f * (1f - progress))
                                )
                            )
                        )
                )
            }
        }
    }
}
