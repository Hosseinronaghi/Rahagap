package ir.raha.gap

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.webkit.CookieManager
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class RahaMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        if (RahaApp.foreground || message.data["kind"] != "wake") return
        val prefs = getSharedPreferences("native_push", MODE_PRIVATE)
        if (!prefs.getBoolean("enabled", false)) return
        val server = prefs.getString("server", null) ?: return
        if (runCatching { ServerPolicy.normalize(server) }.isFailure) return
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        // Confirm the current authenticated inbox before showing a generic card.
        val valid = runCatching {
            val cookie = CookieManager.getInstance().getCookie(server) ?: return
            val connection = URL(server + "api.php").openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false; connection.connectTimeout = 4000; connection.readTimeout = 5000
                connection.requestMethod = "POST"; connection.doOutput = true
                connection.setRequestProperty("Cookie", cookie); connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write("{\"action\":\"push_status\"}".toByteArray()) }
                if (connection.responseCode != 200) false else {
                    val text = connection.inputStream.bufferedReader().use { it.readText().take(4096) }
                    JSONObject(text).optLong("message_id") > 0
                }
            } finally { connection.disconnect() }
        }.getOrDefault(false)
        if (!valid || RahaApp.foreground) return
        val manager = getSystemService(NotificationManager::class.java)
        val audible = message.data["sound"] == "1"
        val channelId = if (audible) "raha-background" else "raha-background-silent"
        val channel = NotificationChannel(channelId, if(audible) "پیام‌های پس‌زمینه" else "پیام‌های بی‌صدا", NotificationManager.IMPORTANCE_DEFAULT)
        if(!audible){channel.setSound(null,null);channel.enableVibration(false)}
        manager.createNotificationChannel(channel)
        val intent = PendingIntent.getActivity(this, 7, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = Notification.Builder(this, channelId).setSmallIcon(R.drawable.ic_gap).setContentTitle("رها گپ")
            .setContentText("پیام تازه دارید؛ برای مشاهده و پاسخ، صندوق را باز کنید.").setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(intent).setAutoCancel(true).addAction(Notification.Action.Builder(null, "پاسخ", intent).build()).build()
        manager.notify(711, notification)
    }
    override fun onNewToken(token: String) {
        // Registration is bound to the next unlocked, authenticated account; never store account passwords here.
        getSharedPreferences("native_push", MODE_PRIVATE).edit().putBoolean("token_changed", true).apply()
    }
}
