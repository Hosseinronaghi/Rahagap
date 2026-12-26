package ir.raha.gap
import android.content.Context
import android.Manifest
import android.content.pm.PackageManager
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
@RunWith(AndroidJUnit4::class)
class AndroidSmokeTest {
 @Test fun deviceCredentialRoundTripUsesKeystore() {
  val context=ApplicationProvider.getApplicationContext<Context>();val store=DeviceStore(context);store.clear()
  val session=DeviceSession("https://example.com/gap/","a".repeat(64),"b".repeat(32));store.save(session)
  assertEquals(session,store.load())
  val stored=context.getSharedPreferences("device",Context.MODE_PRIVATE).getString("sealed","").orEmpty()
  assertFalse(stored.contains(session.token));assertFalse(stored.contains(session.server));store.clear();assertNull(store.load())
 }
 @Test fun activityStartsAndRecreates() {
  val context=ApplicationProvider.getApplicationContext<Context>();DeviceStore(context).clear()
  ActivityScenario.launch(MainActivity::class.java).use { scenario ->
   scenario.onActivity {assertFalse(it.isFinishing)};scenario.recreate();scenario.onActivity {assertFalse(it.isFinishing)}
  }
 }
 @Test fun microphoneIsNotGrantedOnInstall() {assertEquals(PackageManager.PERMISSION_DENIED,ApplicationProvider.getApplicationContext<Context>().checkSelfPermission(Manifest.permission.RECORD_AUDIO))}
 @Test fun backupIsDisabled() {val c=ApplicationProvider.getApplicationContext<Context>();assertEquals(0,c.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_ALLOW_BACKUP)}
}
