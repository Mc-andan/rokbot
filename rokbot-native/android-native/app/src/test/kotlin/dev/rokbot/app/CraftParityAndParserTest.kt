package dev.rokbot.app

import androidx.compose.ui.graphics.Color
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.repo.TranscriptNormalizer
import dev.rokbot.app.ui.chat.MarkdownBlock
import dev.rokbot.app.ui.chat.RokBotMarkdownParser
import dev.rokbot.app.ui.chat.TableAlign
import dev.rokbot.app.ui.pairing.ConnectDeepLink
import dev.rokbot.app.ui.theme.AvatarHelpers
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.nativeapp.RokBotAvatarShapes
import dev.rokbot.nativeapp.RokBotAvatarStyle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CraftParityAndParserTest {

    @Test
    fun `markdown parser separates prose and wide GFM table without clipping`() {
        val md = """
            Here is a summary paragraph that should wrap cleanly to full width.

            | Name | Status | Latency |
            | :--- | :---: | ---: |
            | Host | Online | 12ms |
            | CUA | Ready | 24ms |

            Trailing prose after the table.
        """.trimIndent()

        val blocks = RokBotMarkdownParser.parseBlocks(md)
        assertEquals(3, blocks.size)

        val p1 = blocks[0] as MarkdownBlock.Prose
        assertTrue(p1.markdown.contains("summary paragraph"))

        val table = blocks[1] as MarkdownBlock.Table
        assertEquals(listOf("Name", "Status", "Latency"), table.headers)
        assertEquals(listOf(TableAlign.LEFT, TableAlign.CENTER, TableAlign.RIGHT), table.alignments)
        assertEquals(2, table.rows.size)
        assertEquals(listOf("Host", "Online", "12ms"), table.rows[0])

        val p2 = blocks[2] as MarkdownBlock.Prose
        assertTrue(p2.markdown.contains("Trailing prose"))
    }

    @Test
    fun `markdown parser handles unclosed streaming code fence`() {
        val streamingMd = """
            Intro line
            ```kotlin
            fun greet() {
                println("hello")
        """.trimIndent()

        val blocks = RokBotMarkdownParser.parseBlocks(streamingMd)
        assertEquals(2, blocks.size)
        assertTrue(blocks[0] is MarkdownBlock.Prose)
        val code = blocks[1] as MarkdownBlock.CodeBlock
        assertEquals("kotlin", code.lang)
        assertFalse(code.isClosed)
        assertTrue(code.code.contains("fun greet()"))
    }

    @Test
    fun `fluid orb is ranked #1 official default in both Kotlin tokens and Java style store`() {
        assertEquals(BotAvatarStyle.orb, BotAvatarStyle.defaultStyle)
        assertEquals(BotAvatarStyle.orb, BotAvatarStyle.all.first())
        assertTrue(BotAvatarStyle.orb.isDefault)
        assertEquals(5, BotAvatarStyle.all.size)
        assertEquals(BotAvatarStyle.orb, BotAvatarStyle.fromId("unknown-legacy"))

        assertEquals(RokBotAvatarStyle.ORB, RokBotAvatarStyle.DEFAULT)
        assertEquals(RokBotAvatarStyle.ORB, RokBotAvatarStyle.IDS[0])
        assertEquals(5, RokBotAvatarStyle.IDS.size)
        assertFalse(RokBotAvatarStyle.isValid("official"))
        assertEquals(RokBotAvatarStyle.ORB, RokBotAvatarStyle.resolve(null))
    }

    @Test
    fun `connect deep link parses rokbot-local and rokbot password-login URIs accurately`() {
        val uri = "rokbot-local://connect?url=https%3A%2F%2Fbot.example.com%3A8443&username=alice&password=secret123&auto=1&tab=connectors&theme=dark"
        val parsed = ConnectDeepLink.parse(uri)
        assertNotNull(parsed)
        assertEquals("https://bot.example.com:8443", parsed!!.url)
        assertEquals("alice", parsed.username)
        assertEquals("secret123", parsed.password)
        assertTrue(parsed.autoPair)
        assertEquals("connectors", parsed.tab)
        assertEquals("dark", parsed.theme)

        val tabOnly = ConnectDeepLink.parse("rokbot-local://connect?tab=avatar&theme=light")
        assertNotNull(tabOnly)
        assertNull(tabOnly!!.url)
        assertEquals("avatar", tabOnly.tab)
        assertEquals("light", tabOnly.theme)

        val legacy = ConnectDeepLink.parse("rokbot://connect?url=http%3A%2F%2F127.0.0.1%3A18990")
        assertNotNull(legacy)
        assertEquals("http://127.0.0.1:18990", legacy!!.url)
        assertFalse(legacy.autoPair)

        assertNull(ConnectDeepLink.parse("grokbot://connect?url=http://localhost"))
        assertNull(ConnectDeepLink.parse("rokbot-local://agent/main"))
    }

    @Test
    fun `flatSortAgents orders pinned first then newest activity and excludes hidden bots`() {
        val a1 = AgentSummary(id = "a1", name = "Old", lastMessageAt = 100L)
        val a2 = AgentSummary(id = "a2", name = "Newest", lastMessageAt = 500L)
        val a3 = AgentSummary(id = "a3", name = "PinnedOlder", lastMessageAt = 50L)
        val a4 = AgentSummary(id = "a4", name = "PinnedFirst", lastMessageAt = 20L)
        val hidden = AgentSummary(id = "h1", name = "Hidden", lastMessageAt = 999L, isHiddenFromSidebar = true)

        val flat = TranscriptNormalizer.flatSortAgents(
            agents = listOf(a1, a2, a3, a4, hidden),
            pinnedIds = listOf("a4", "a3")
        )
        assertEquals(listOf("a4", "a3", "a2", "a1"), flat.map { it.id })
    }

    @Test
    fun `canonical organic avatar shapes include all 6 picker silhouettes`() {
        for (shape in listOf("blob", "cloud", "hex", "heart", "star", "tile", "square")) {
            assertTrue("Expected canonical shape $shape", RokBotAvatarShapes.hasShape(shape))
        }
    }

    @Test
    fun `named avatar colors resolve identically to their canonical hex codes`() {
        val expected = listOf(
            "blue" to "#1084FE",
            "violet" to "#9159FE",
            "purple" to "#9159FE",
            "orange" to "#FF6700",
            "magenta" to "#FF309B",
            "pink" to "#FF309B",
            "cyan" to "#00BCA6",
            "teal" to "#00BCA6",
            "green" to "#00C972",
            "emerald" to "#00C972",
            "red" to "#FF263C",
            "yellow" to "#FF9800",
            "black" to "#141414",
            "gray" to "#777777",
            "grey" to "#777777",
            "brown" to "#936439"
        )
        for ((name, hex) in expected) {
            val fromName = AvatarHelpers.parseColor(name)
            val fromUpper = AvatarHelpers.parseColor("  ${name.uppercase()}  ")
            val fromHex = AvatarHelpers.parseColor(hex)
            assertNotNull("Expected named color $name to resolve", fromName)
            assertNotNull("Expected hex color $hex to resolve", fromHex)
            assertEquals("Expected $name to match $hex", fromHex, fromName)
            assertEquals("Expected case-insensitive $name to match $hex", fromHex, fromUpper)
        }
        assertEquals(Color(0xFF1084FE), AvatarHelpers.parseColor("blue"))
        assertEquals(Color(0xFF00BCA6), AvatarHelpers.parseColor("teal"))
        assertEquals(Color(0xFF9159FE), AvatarHelpers.parseColor("purple"))
        assertEquals(Color(0xFFFF309B), AvatarHelpers.parseColor("pink"))
        assertEquals(Color(0xFFFF6700), AvatarHelpers.parseColor("orange"))
        assertEquals(Color(0xFF00C972), AvatarHelpers.parseColor("green"))
        assertNull(AvatarHelpers.parseColor(""))
        assertNull(AvatarHelpers.parseColor("not-a-color"))
    }
}
