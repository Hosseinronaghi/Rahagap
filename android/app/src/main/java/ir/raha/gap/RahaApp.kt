package ir.raha.gap

import android.app.Application
import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import org.json.JSONObject

class RahaApp : Application() {
    companion object {
        @Volatile var foreground = false
        fun configure(context: Context, json: JSONObject) {
            val options = FirebaseOptions.Builder().setProjectId(json.getString("project_id"))
                .setApplicationId(json.getString("app_id")).setApiKey(json.getString("api_key"))
                .setGcmSenderId(json.getString("sender_id")).build()
            val old = FirebaseApp.getApps(context).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }
            if (old != null && old.options != options) old.delete()
            if (FirebaseApp.getApps(context).none { it.name == FirebaseApp.DEFAULT_APP_NAME }) FirebaseApp.initializeApp(context, options)
        }
    }
    override fun onCreate() {
        super.onCreate()
        val raw = getSharedPreferences("native_push", MODE_PRIVATE).getString("config", null)
        if (raw != null) runCatching { configure(this, JSONObject(raw)) }
    }
}
