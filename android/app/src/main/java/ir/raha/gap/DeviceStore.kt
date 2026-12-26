package ir.raha.gap

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class DeviceSession(val server: String, val token: String, val id: String)
class DeviceStore(context: Context) {
    private val prefs = context.getSharedPreferences("device", Context.MODE_PRIVATE)
    private val alias = "raha_gap_device_v1"
    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    fun save(session: DeviceSession) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val bytes = JSONObject().put("server", session.server).put("token", session.token).put("id", session.id).toString().toByteArray()
        try {
            val packed = cipher.iv + cipher.doFinal(bytes)
            check(prefs.edit().putString("sealed", Base64.encodeToString(packed, Base64.NO_WRAP)).commit()) { "ذخیرهٔ مجوز ممکن نیست." }
        } finally { bytes.fill(0) }
    }
    fun load(): DeviceSession? = runCatching {
        val raw = prefs.getString("sealed", null) ?: return null
        val bytes = Base64.decode(raw, Base64.NO_WRAP)
        require(bytes.size > 28)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12))) }
        val clear = cipher.doFinal(bytes.copyOfRange(12, bytes.size))
        try { val j = JSONObject(String(clear)); DeviceSession(ServerPolicy.normalize(j.getString("server")), j.getString("token").also { require(it.matches(Regex("[a-f0-9]{64}"))) }, j.getString("id")) } finally { clear.fill(0) }
    }.getOrNull()
    fun clear() { prefs.edit().remove("sealed").commit() }
}
