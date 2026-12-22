package gh.voicefinance.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class TestLogBufferTest {
    @Test
    fun shortensLongNumbersButKeepsMenuWords() {
        val line = TestLogBuffer.safe("Flow: decision=Reply(what=phone, value=0244001250, label=null) amount 100 *170#")
        assertEquals("Flow: decision=Reply(what=phone, value=•••250, label=null) amount 100 *170#", line)
        assertFalse(line.contains("0244001250"))
    }

    @Test
    fun bankAccountNumbersAreShortenedToo() {
        assertEquals("account •••789", TestLogBuffer.safe("account 1234567890123456789"))
    }

    @Test
    fun keepsOnlyTheNewestLines() {
        val b = TestLogBuffer(max = 3)
        (1..5).forEach { b.add("line $it") }
        assertEquals(listOf("line 3", "line 4", "line 5"), b.all())
        b.clear()
        assertEquals(emptyList<String>(), b.all())
    }

    @Test
    fun oneEntryStaysOneLine() {
        val b = TestLogBuffer()
        b.add("question=Enter amount\nCancel")
        assertEquals(listOf("question=Enter amount/Cancel"), b.all())
    }
}
