package ir.raha.gap

// Bounded, ordered bridge; no decrypted file is written to the app cache.
class NativeFileAssembler {
    companion object { const val MAX_BYTES = 20 * 1024 * 1024; const val PART_BYTES = 262144 }
    private var id: String? = null
    private var bytes: ByteArray? = null
    private var offset = 0
    private var next = 0
    fun begin(token: String, size: Int) {
        require(token.matches(Regex("[a-f0-9-]{36}")) && size in 1..MAX_BYTES)
        require(id == null)
        id = token; bytes = ByteArray(size); offset = 0; next = 0
    }
    fun part(token: String, number: Int, value: ByteArray) {
        val target = bytes ?: error("No transfer")
        require(id == token && number == next && value.isNotEmpty() && value.size <= PART_BYTES && offset + value.size <= target.size)
        value.copyInto(target, offset); offset += value.size; next++
    }
    fun finish(token: String): ByteArray {
        val target = bytes ?: error("No transfer")
        require(id == token && offset == target.size)
        id = null; bytes = null; offset = 0; next = 0
        return target
    }
    fun clear() { bytes?.fill(0); bytes = null; id = null; offset = 0; next = 0 }
}
