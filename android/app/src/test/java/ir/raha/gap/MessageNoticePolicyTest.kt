package ir.raha.gap
import org.junit.Assert.*
import org.junit.Test
class MessageNoticePolicyTest {
 @Test fun validLocalizedNoticeRetainsText() { assertEquals("سلام", MessageNoticePolicy.validate("1:23", "رها گپ", "سلام")?.body) }
 @Test fun rejectsOversizedOrUnstructuredId() { assertNull(MessageNoticePolicy.validate("x".repeat(161), "title", "body"));assertNull(MessageNoticePolicy.validate("<script>","title","body")) }
 @Test fun stripsControlAndDirectionOverride() { assertEquals("abc", MessageNoticePolicy.validate("1:23", "رها", "a\u0000b\u202ec")?.body) }
 @Test fun rejectsOversizedContent() { assertNull(MessageNoticePolicy.validate("1:23","t","x".repeat(301))) }
}
