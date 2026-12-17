package dev.rokbot.app

import dev.rokbot.app.ui.chat.ChatRowModel
import dev.rokbot.app.ui.chat.ChatScrollMode
import dev.rokbot.app.ui.chat.formatComposerPlaceholder
import dev.rokbot.app.ui.chat.isUnreadDividerAboveViewport
import dev.rokbot.app.ui.chat.resolveLazyUnreadDividerIndex
import dev.rokbot.app.ui.chat.resolveScrollModeAfterJumpToUnread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Round6TrackCUnitTest {

    @Test
    fun `C1 resolveLazyUnreadDividerIndex accounts for living_bot_activity_row at index 0`() {
        val noDivider = listOf(
            ChatRowModel.TimestampHeader("ts-1", "Today")
        )
        assertEquals(-1, resolveLazyUnreadDividerIndex(noDivider))

        val dividerAtZero = listOf(
            ChatRowModel.NewUnreadDivider(),
            ChatRowModel.TimestampHeader("ts-1", "Today")
        )
        assertEquals(1, resolveLazyUnreadDividerIndex(dividerAtZero))

        val dividerAtThree = listOf(
            ChatRowModel.TimestampHeader("ts-3", "Now"),
            ChatRowModel.QueuedDivider(),
            ChatRowModel.TimestampHeader("ts-2", "10:00"),
            ChatRowModel.NewUnreadDivider()
        )
        assertEquals(4, resolveLazyUnreadDividerIndex(dividerAtThree))
    }

    @Test
    fun `C1 isUnreadDividerAboveViewport detects offscreen divider in reverseLayout`() {
        // Above visible viewport (lazyDividerIdx 12 > lastVisibleIndex 8)
        assertTrue(
            isUnreadDividerAboveViewport(
                lazyDividerIdx = 12,
                lastVisibleIndex = 8,
                isMultiSelect = false,
                showFindBar = false
            )
        )

        // Visible or below visible viewport (lazyDividerIdx <= lastVisibleIndex)
        assertFalse(
            isUnreadDividerAboveViewport(
                lazyDividerIdx = 8,
                lastVisibleIndex = 8,
                isMultiSelect = false,
                showFindBar = false
            )
        )
        assertFalse(
            isUnreadDividerAboveViewport(
                lazyDividerIdx = 5,
                lastVisibleIndex = 8,
                isMultiSelect = false,
                showFindBar = false
            )
        )

        // Hidden when missing divider, before initial layout, in multi-select, or in find bar
        assertFalse(isUnreadDividerAboveViewport(-1, 0, isMultiSelect = false, showFindBar = false))
        assertFalse(isUnreadDividerAboveViewport(12, null, isMultiSelect = false, showFindBar = false))
        assertFalse(isUnreadDividerAboveViewport(12, 8, isMultiSelect = true, showFindBar = false))
        assertFalse(isUnreadDividerAboveViewport(12, 8, isMultiSelect = false, showFindBar = true))
        assertEquals(ChatScrollMode.FREE, resolveScrollModeAfterJumpToUnread())
    }

    @Test
    fun `C2 formatComposerPlaceholder appends @ mention hint only for group chats`() {
        assertEquals("Ask Alice", formatComposerPlaceholder("Alice", isGroupChat = false, isZh = false))
        assertEquals("向 Alice 提问", formatComposerPlaceholder("Alice", isGroupChat = false, isZh = true))
        assertEquals(
            "Ask Engineering Team · @ to mention",
            formatComposerPlaceholder("Engineering Team", isGroupChat = true, isZh = false)
        )
        assertEquals(
            "向 工程组 提问 · @ 提及成员",
            formatComposerPlaceholder("工程组", isGroupChat = true, isZh = true)
        )
    }
}
