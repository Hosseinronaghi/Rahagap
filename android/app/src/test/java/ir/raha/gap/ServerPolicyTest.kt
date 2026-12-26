package ir.raha.gap
import org.junit.Assert.*
import org.junit.Test
class ServerPolicyTest {
 @Test fun canonicalFolder() {assertEquals("https://example.com/gap/",ServerPolicy.normalize("https://EXAMPLE.com/gap"))}
 @Test fun pastedLoginAddress() {assertEquals("https://example.com/gap/",ServerPolicy.normalize("\u200F HTTPS://EXAMPLE.com:443/gap/index.php\u200E"))}
 @Test fun copiedEndpointAddress() {assertEquals("https://example.com/gap/",ServerPolicy.normalize("https://example.com/gap/api.php"))}
 @Test fun denyInteriorDirectionMarker() {assertThrows(Exception::class.java) {ServerPolicy.normalize("https://exa\u200Fmple.com/gap")}}
 @Test fun normalizeDefaultPort() {assertEquals("https://example.com/gap/",ServerPolicy.normalize("https://example.com:443/gap"))}
 @Test fun noHttp() {assertThrows(Exception::class.java) {ServerPolicy.normalize("http://example.com/gap")}}
 @Test fun noEmbeddedPasswords() {assertThrows(Exception::class.java) {ServerPolicy.normalize("https://user:secret@example.com/gap")}}
 @Test fun noQueries() {assertThrows(Exception::class.java) {ServerPolicy.normalize("https://example.com/gap?token=secret")}}
 @Test fun noTraversal() {assertThrows(Exception::class.java) {ServerPolicy.normalize("https://example.com/a/../gap")}}
 @Test fun noEncodedPaths() {assertThrows(Exception::class.java) {ServerPolicy.normalize("https://example.com/%2e%2e/gap")}}
 @Test fun noPhpFile() {assertThrows(Exception::class.java) {ServerPolicy.normalize("https://example.com/gap/update.php")}}
 @Test fun allowExactScope() {assertTrue(ServerPolicy.inScope("https://example.com/gap/","https://example.com/gap/api.php"))}
 @Test fun denyOtherOrigins() {assertFalse(ServerPolicy.inScope("https://example.com/gap/","https://example.com.attacker.invalid/gap/"))}
 @Test fun denyPathPrefixConfusion() {assertFalse(ServerPolicy.inScope("https://example.com/gap/","https://example.com/gap-attacker/"))}
 @Test fun denyRedirectEscape() {assertFalse(ServerPolicy.inScope("https://example.com/gap/","https://example.com/gap/../private"))}
 @Test fun denyPortChanges() {assertFalse(ServerPolicy.inScope("https://example.com/gap/","https://example.com:444/gap/"))}
}
