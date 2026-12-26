package ir.raha.gap

import org.json.JSONObject
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException

class AppServerException(val status: Int, message: String, val revoked: Boolean = false): Exception(message)

object AppApi {
    fun request(server: String, action: String, token: String? = null, code: String? = null, label: String = "Android"): JSONObject {
        val connection = URL(server + "app.php").openConnection() as HttpsURLConnection
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 15000; connection.readTimeout = 20000
        connection.requestMethod = "POST"; connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("X-Raha-Protocol", "1")
        token?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
        try {
            val body = JSONObject().put("action", action)
            code?.let { body.put("code", it).put("label", label) }
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            if(status in 300..399) throw AppServerException(status,"سرور تغییر مسیر داد؛ نشانی نهایی صفحهٔ رها گپ را در مرورگر باز کنید و آدرس HTTPS همان پوشه را وارد کنید.")
            val stream = if(status in 200..299)connection.inputStream else connection.errorStream
            val bytes = stream?.use { input ->
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(1024)
                while(output.size() <= 8192) {
                    val n = input.read(buffer,0,minOf(buffer.size,8193-output.size()))
                    if(n < 0)break
                    output.write(buffer,0,n)
                }
                output.toByteArray()
            } ?: byteArrayOf()
            if(bytes.size > 8192) throw AppServerException(status,"پاسخ سرویس رها گپ بیش از اندازه است؛ تنظیمات هاست را بررسی کنید.")
            val result = runCatching { JSONObject(String(bytes, Charsets.UTF_8)) }.getOrNull()
            if(status !in 200..299) {
                val error = result?.optString("error").orEmpty()
                val revoked = action == "status" && status == 403 &&
                    (result?.optString("code") == "device_revoked" || error == "مجوز دستگاه: دسترسی لغو شده است؛ با مدیر تماس بگیرید.")
                if(error.isNotBlank()) throw AppServerException(status,error,revoked)
                throw AppServerException(status,when(status) {
                    401,403 -> "هاست درخواست اپ را مسدود کرده است (HTTP $status). دسترسی به app.php را بررسی کنید."
                    404 -> "سرویس اپ پیدا نشد (HTTP 404). مسیر نصب رها گپ و وجود app.php را بررسی کنید."
                    429 -> "درخواست‌های زیادی ارسال شده؛ کمی بعد دوباره تلاش کنید."
                    in 500..599 -> "سرویس رها گپ روی هاست در دسترس نیست (HTTP $status)."
                    else -> "هاست پاسخ نامعتبر داد (HTTP $status)؛ سرویس app.php را بررسی کنید."
                })
            }
            if(result == null) throw AppServerException(status,"سرور به‌جای پاسخ سرویس رها گپ، پاسخ دیگری داد؛ نصب نسخهٔ وب و صفحهٔ امنیتی هاست را بررسی کنید.")
            if(result.optInt("min_protocol", 1) > 1 || !ProtocolPolicy.supports(result.optInt("protocol"), result.optString("release",result.optString("version")))) {
                throw AppServerException(status,"نسخهٔ وب و اپ سازگار نیستند؛ نسخهٔ نصب‌شده روی هاست و اندروید را بررسی کنید.")
            }
            return result
        } catch(e: SSLException) {
            throw AppServerException(0,"اتصال HTTPS تأیید نشد؛ تاریخ گوشی و گواهی و زنجیرهٔ گواهی سرور را بررسی کنید.")
        } catch(e: UnknownHostException) {
            throw AppServerException(0,"دامنهٔ سرور پیدا نشد؛ آدرس و اتصال اینترنت یا DNS گوشی را بررسی کنید.")
        } catch(e: SocketTimeoutException) {
            throw AppServerException(0,"زمان انتظار برای پاسخ سرور تمام شد؛ شبکهٔ دیگری را امتحان کنید.")
        } catch(e: ConnectException) {
            throw AppServerException(0,"اتصال به سرور برقرار نشد؛ در دسترس بودن هاست را بررسی کنید.")
        } catch(e: IOException) {
            throw AppServerException(0,"ارتباط شبکه با سرور کامل نشد؛ دوباره تلاش کنید.")
        } finally { connection.disconnect() }
    }
}
