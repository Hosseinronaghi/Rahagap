package ir.raha.gap

object MessageNoticePolicy {
    data class Notice(val id: String, val title: String, val body: String)
    fun validate(id: String, title: String, body: String): Notice? {
        if (!id.matches(Regex("[A-Za-z0-9:.-]{1,160}")) || title.length > 120 || body.length > 300) return null
        fun clean(value: String) = value.filter { it >= ' ' && it !in '\u202a'..'\u202e' && it !in '\u2066'..'\u2069' }
        return Notice(id, clean(title).ifBlank { "رها گپ" }, clean(body))
    }
}
