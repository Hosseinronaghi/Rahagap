package ir.raha.gap

object ProtocolPolicy {
    fun supports(protocol: Int, version: String): Boolean = protocol == 1 && (Regex("""1\.(?:0|[1-9][0-9]{0,3})\.(?:0|[1-9][0-9]{0,3})""").matches(version) || version in setOf("0.9.3", "0.10.0", "0.11.0", "0.12.0", "0.13.0", "0.13.1"))
}
