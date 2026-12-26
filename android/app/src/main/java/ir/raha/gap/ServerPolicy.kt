package ir.raha.gap

import java.net.URI
import java.net.URISyntaxException
import java.util.Locale

object ServerPolicy {
    fun normalize(raw: String): String {
        val cleaned = raw.trim { it.isWhitespace() || it in "\u200E\u200F\u061C\u200B\uFEFF" }
        val u = try { URI(cleaned) } catch (_: URISyntaxException) {
            throw IllegalArgumentException("قالب آدرس درست نیست؛ نشانی HTTPS صفحهٔ رها گپ را کپی کنید.")
        }
        require(u.scheme.equals("https", ignoreCase = true) && !u.host.isNullOrBlank() && u.rawUserInfo == null && u.rawQuery == null && u.rawFragment == null) { "آدرس کامل HTTPS، بدون رمز یا پارامتر وارد کنید." }
        require(u.port == -1 || u.port in 1..65535) { "پورت معتبر نیست." }
        val path = u.rawPath.orEmpty().replace(Regex("/(?:index|app|api)\\.php$"), "/")
        require(!path.contains("%", true) && !path.contains("\\") && !path.contains("//") && path.split('/').none { it == "." || it == ".." }) { "مسیر سرور معتبر نیست." }
        require(!path.endsWith(".php")) { "آدرس پوشهٔ رها گپ را وارد کنید؛ نه api.php." }
        return URI("https", null, u.host.lowercase(Locale.ROOT), if(u.port==443)-1 else u.port, path.trimEnd('/') + "/", null, null).toASCIIString()
    }
    fun inScope(base: String, candidate: String): Boolean = runCatching {
        val b = URI(base); val u = URI(candidate)
        u.scheme == "https" && u.host.equals(b.host, true) && port(u) == port(b) && u.rawUserInfo == null && u.normalize().rawPath.startsWith(b.rawPath) &&
            !u.rawPath.contains("%", true) && !u.rawPath.contains("\\")
    }.getOrDefault(false)
    fun origin(base: String): String = URI(base).let { "https://${it.host}" + if (it.port != -1 && it.port != 443) ":${it.port}" else "" }
    private fun port(u: URI): Int = if (u.port == -1) 443 else u.port
}
