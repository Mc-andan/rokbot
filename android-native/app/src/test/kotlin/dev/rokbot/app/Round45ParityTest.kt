package dev.rokbot.app

import dev.rokbot.app.data.remote.HostApiService
import dev.rokbot.app.ui.chat.MD_LINK_REGEX
import dev.rokbot.app.ui.chat.extractSandMessageId
import dev.rokbot.app.ui.chat.extractSkillLinkTarget
import dev.rokbot.app.ui.components.RouteScrollRegistry
import dev.rokbot.app.ui.detail.applyMarkdownSnippet
import dev.rokbot.app.ui.detail.stripMarkdownForSubtitle
import dev.rokbot.nativeapp.ComputerViewerActivity
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Round45ParityTest {

    @Test
    fun `vnc url normalization folds double slash and keeps the socket path absolute`() {
        assertEquals(
            "/vnc/desktop/websockify?token=1&ticket=abc",
            ComputerViewerActivity.normalizeVncDoubleSlashTarget("//vnc/desktop/websockify?token=1&ticket=abc")
        )
        assertTrue(ComputerViewerActivity.targetCarriesVncTicket("/vnc/desktop/websockify?ticket=xyz"))
        assertFalse(ComputerViewerActivity.targetCarriesVncTicket("/vnc/desktop/vnc.html"))

        val enforced = ComputerViewerActivity.enforceVncQueryParams(
            "https://host.example/vnc/desktop/vnc.html?path=%2Fvnc%2Fdesktop%2Fwebsockify&host=evil&port=9999&encrypt=1",
            false,
            "scale",
            "trackpad"
        )
        assertTrue("expected an absolute socket path: $enforced", enforced.contains("path=%2Fvnc%2Fdesktop%2Fwebsockify&"))
        assertFalse(enforced.contains("host=evil"))
        assertFalse(enforced.contains("port=9999"))
        assertTrue(enforced.contains("encrypt=0"))
        assertTrue(enforced.contains("pointer_mode=trackpad"))
    }

    @Test
    fun `viewer socket path resolves to the socket route for both Host url shapes`() {
        fun socketPath(rawPath: String): String {
            val page = ComputerViewerActivity.enforceVncQueryParams("/vnc/fork/vnc.html?path=$rawPath&ticket=t", true, "scale")
            val encoded = page.substringAfter("path=").substringBefore('&')
            val path = java.net.URLDecoder.decode(encoded, "UTF-8")
            return java.net.URI("http://127.0.0.1:1234/vnc/fork/vnc.html").resolve(path).toString()
        }
        val socket = "http://127.0.0.1:1234/vnc/fork/websockify?token=9&ticket=t"
        assertEquals(socket, socketPath("%2Fvnc%2Ffork%2Fwebsockify%3Ftoken%3D9%26ticket%3Dt"))
        assertEquals(socket, socketPath("vnc%2Ffork%2Fwebsockify%3Ftoken%3D9%26ticket%3Dt"))
        assertEquals(socket, socketPath("%2F%2Fvnc%2Ffork%2Fwebsockify%3Ftoken%3D9%26ticket%3Dt"))
        assertEquals("http://127.0.0.1:1234/vnc/fork/websockify", socketPath("websockify"))
        assertEquals("http://127.0.0.1:1234/vnc/fork/evil.example/x", socketPath("%2F%2Fevil.example%2Fx"))
    }

    @Test
    fun `viewer hides the h264 decoder ahead of the noVNC modules`() {
        val page = ComputerViewerActivity.withoutH264Probe(
            "<!DOCTYPE html><html><head lang=\"en\"><script type=\"module\" src=\"app/ui.js\"></script></head></html>"
        )
        assertTrue(page, page.startsWith("<!DOCTYPE html><html><head lang=\"en\"><script>delete window.VideoDecoder;</script><script type=\"module\""))
    }

    @Test
    fun `viewer opens a desktop that is stopped or not used yet`() {
        assertTrue(ComputerViewerActivity.isWakeableBoxState("stopped"))
        assertTrue(ComputerViewerActivity.isWakeableBoxState("absent"))
        listOf("running", "starting", "error", "unknown", "", null).forEach {
            assertFalse("$it", ComputerViewerActivity.isWakeableBoxState(it))
        }
    }

    @Test
    fun `skill and message link parsers handle official sand schemes`() {
        val wf = extractSkillLinkTarget("sand-workflow:skill-1797430731067")
        assertNotNull(wf)
        assertNull(wf!!.agentId)
        assertEquals("skill-1797430731067", wf.skillId)

        val sk = extractSkillLinkTarget("sand-skill:bot-1/my-skill")
        assertNotNull(sk)
        assertEquals("bot-1", sk!!.agentId)
        assertEquals("my-skill", sk.skillId)

        val skOnly = extractSkillLinkTarget("sand-skill:solo-skill")
        assertNotNull(skOnly)
        assertNull(skOnly!!.agentId)
        assertEquals("solo-skill", skOnly.skillId)

        assertEquals("entry-99", extractSandMessageId("sand-msg:entry-99"))
        assertNull(extractSkillLinkTarget("https://example.com"))

        val m = MD_LINK_REGEX.find("我先按[琉璃剧场开发规范](sand-workflow:skill-1797430731067)核对")
        assertNotNull(m)
        assertEquals("琉璃剧场开发规范", m!!.groupValues[1])
        assertEquals("sand-workflow:skill-1797430731067", m.groupValues[2])

        val mail = MD_LINK_REGEX.find("[联系](mailto:hi@rokbot.dev)")
        assertNotNull(mail)
        assertEquals("mailto:hi@rokbot.dev", mail!!.groupValues[2])
    }

    @Test
    fun `route scroll registry stores and clears scroll positions`() {
        val reg = RouteScrollRegistry()
        reg.setOffset("settings", 420)
        assertEquals(420, reg.getOffset("settings"))
        reg.setListPosition("exchange:a:b", 3, 18)
        assertEquals(3 to 18, reg.getListPosition("exchange:a:b"))
        reg.clear()
        assertEquals(0, reg.getOffset("settings"))
        assertEquals(0 to 0, reg.getListPosition("exchange:a:b"))
    }

    @Test
    fun `markdown helpers format snippets and strip punctuation for subtitles`() {
        val bolded = applyMarkdownSnippet(TextFieldValue("hello", TextRange(0, 5)), "**", "**", "text")
        assertEquals("**hello**", bolded.text)
        assertEquals("重要规则 立即执行", stripMarkdownForSubtitle("## **重要规则** `立即执行`"))
    }

    @Test
    fun `legacy host memory extraction reads memory section from system prompt and context json`() {
        val extracted = HostApiService.extractMemoryFromSystemPrompt(
            "System intro\n\n## Long-Term Memory\n- Prefers concise Chinese.\n\n## Available Tools\nnone"
        )
        assertTrue("expected memory extracted: $extracted", extracted.contains("Prefers concise Chinese."))

        val fromCtx = HostApiService.extractMemoryFromContextJson(
            """{"items":[{"role":"system","content":"# Instructions\nHi\n\n## 长期记忆\n- 喜欢黑白主题\n\n## Tools\nx"}]}"""
        )
        assertTrue("expected context memory extracted: $fromCtx", fromCtx.contains("喜欢黑白主题"))
    }
}
