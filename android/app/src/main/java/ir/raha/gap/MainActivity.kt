package ir.raha.gap

import android.Manifest
import android.app.KeyguardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Build
import android.webkit.*
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowCompat
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayInputStream

class MainActivity : ComponentActivity() {
    private lateinit var store: DeviceStore
    private val options by lazy { getSharedPreferences("options", MODE_PRIVATE) }
    private var session by mutableStateOf<DeviceSession?>(null)
    private var screen by mutableStateOf("checking")
    private var message by mutableStateOf("")
    private var busy by mutableStateOf(false)
    private var settings by mutableStateOf(false)
    private var integratedToolbar by mutableStateOf(false)
    private var theme by mutableStateOf("system")
    private var webTheme = "light"
    private var lockEnabled by mutableStateOf(false)
    private var serverInput by mutableStateOf("")
    private var codeInput by mutableStateOf("")
    private var web: WebView? = null
    private var externalFlow = false
    private var initialized = false
    private var foreground = false
    private var accessGeneration = 0
    private var verifiedAt = 0L
    private var pendingPermission: PermissionRequest? = null
    private var chooser: ValueCallback<Array<Uri>>? = null
    private var pendingFile: ByteArray? = null
    private val fileAssembler = NativeFileAssembler()
    private var needsUnlock = true
    private var periodic: kotlinx.coroutines.Job? = null

    private val pickFile = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        externalFlow = false
        chooser?.onReceiveValue(if(uri != null && uri.scheme == "content") arrayOf(uri) else null); chooser = null
    }
    private val saveFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        externalFlow = false
        val bytes = pendingFile; pendingFile = null
        if(bytes != null) lifecycleScope.launch {
            try { if(uri != null)withContext(Dispatchers.IO) { contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("save") } }
            catch(_: Exception) { message = "ذخیرهٔ فایل کامل نشد." }
            finally { bytes.fill(0) }
        }
    }
    private val noticePermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        externalFlow = false
        web?.evaluateJavascript("window.dispatchEvent(new CustomEvent('raha-notification-permission',{detail:" + granted + "}))", null)
    }
    private fun sendPushToken(view: WebView, nonce: String) {
        if(!nonce.matches(Regex("[a-f0-9-]{36}")))return
        runCatching {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if(web===view&&foreground&&screen=="web") {
                    val result=JSONObject().put("token",if(task.isSuccessful)task.result else "").put("ok",task.isSuccessful).put("nonce",nonce)
                    view.evaluateJavascript("window.dispatchEvent(new CustomEvent('raha-native-push-token',{detail:"+result.toString()+"}))",null)
                }
            }
        }
    }
    private fun clearNotices() { getSystemService(android.app.NotificationManager::class.java).cancelAll() }
    private fun showNotice(value: MessageNoticePolicy.Notice) {
        if(Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this,Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)return
        val manager = getSystemService(android.app.NotificationManager::class.java)
        val channel = android.app.NotificationChannel("raha-messages-silent", "پیام‌های رها گپ", android.app.NotificationManager.IMPORTANCE_DEFAULT)
        channel.setSound(null,null); channel.enableVibration(false); manager.createNotificationChannel(channel)
        val intent = android.app.PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT)
        val notice = android.app.Notification.Builder(this,channel.id).setSmallIcon(R.drawable.ic_gap).setContentTitle(value.title).setContentText(value.body).setVisibility(android.app.Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(intent).build()
        manager.notify(value.id.hashCode(),notice)
    }
    private val micPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        externalFlow = false
        val request = pendingPermission; pendingPermission = null
        if(request != null) {
            if(granted && screen == "web" && session?.let { request.origin.toString().trimEnd('/') == ServerPolicy.origin(it.server) } == true)
                request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else request.deny()
        }
    }
    private val deviceUnlock = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        externalFlow = false
        if(result.resultCode == RESULT_OK) { needsUnlock = false; verifyDevice() }
        else { screen = "locked"; message = "برای ادامه قفل دستگاه را باز کنید." }
    }
    private val qrScan = registerForActivityResult(ScanContract()) { result ->
        externalFlow = false
        result.contents?.let { raw ->
            runCatching {
                val uri = Uri.parse(raw)
                require(uri.scheme == "raha-gap" && uri.host == "activate")
                val address = ServerPolicy.normalize(uri.getQueryParameter("server") ?: "")
                val code = (uri.getQueryParameter("code") ?: "").also { require(it.matches(Regex("[A-F0-9]{32}"))) }
                serverInput = address; codeInput = code
                message = "آدرس سرور و کد خوانده شد؛ آدرس را بررسی و فعال‌سازی کنید."
            }.onFailure { message = "QR فعال‌سازی رها گپ معتبر نیست." }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        store = DeviceStore(this); session = store.load()
        theme = options.getString("theme", "system") ?: "system"; lockEnabled = options.getBoolean("lock", false)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        setContent { App() }
        initialized = true
    }
    override fun onResume() {
        super.onResume()
        foreground = true; RahaApp.foreground = true
        if(initialized && !externalFlow && !busy && screen != "web") unlockOrVerify()
        web?.onResume()
        if(initialized && periodic == null)periodic = lifecycleScope.launch {
            while(true) { kotlinx.coroutines.delay(15000); if(foreground && screen == "web" && System.currentTimeMillis() - verifiedAt > 15000)verifyDevice(true) }
        }
    }
    override fun onPause() {
        foreground = false; RahaApp.foreground = false
        clearNotices()
        if(!externalFlow)accessGeneration++
        if(!externalFlow) {
            web?.evaluateJavascript("window.dispatchEvent(new Event('raha-native-background'))", null)
            web?.onPause()
        }
        super.onPause()
    }
    override fun onStop() {
        super.onStop();periodic?.cancel();periodic = null
        if(!externalFlow) {
            needsUnlock = true
            disposeWeb()
            if(session != null)screen = "locked"
        }
    }
    override fun onDestroy() {
        disposeWeb();pendingFile?.fill(0);pendingFile = null;super.onDestroy()
    }
    private fun disposeWeb() {
        integratedToolbar = false
        fileAssembler.clear()
        chooser?.onReceiveValue(null);chooser = null;pendingPermission?.deny();pendingPermission = null
        web?.let { (it.parent as? android.view.ViewGroup)?.removeView(it); it.stopLoading();it.destroy() };web = null
    }
    private fun unlockOrVerify() {
        if(session == null) { screen = "activate"; return }
        if(lockEnabled && needsUnlock) {
            val manager = getSystemService(KEYGUARD_SERVICE) as KeyguardManager
            @Suppress("DEPRECATION") val intent = manager.createConfirmDeviceCredentialIntent("رها گپ", "برای بازکردن برنامه، هویت خود را تأیید کنید.")
            if(intent == null) { screen = "locked"; message = "ابتدا برای دستگاه رمز یا قفل تنظیم کنید."; return }
            externalFlow = true;deviceUnlock.launch(intent)
        } else verifyDevice()
    }
    private fun verifyDevice(silent: Boolean = false) {
        val current = session ?: run { screen = "activate";return }
        val generation = accessGeneration
        if(busy)return
        busy = true
        if(!silent)screen = "checking"
        lifecycleScope.launch {
            try {
                withContext(Dispatchers.IO) { AppApi.request(current.server,"status",current.token) }
                if(session == current) {
                    verifiedAt = System.currentTimeMillis()
                    if(foreground && generation == accessGeneration && !(lockEnabled && needsUnlock)) {screen = "web";message = ""}
                    else if(!externalFlow)screen = "locked"
                }
            } catch(e: Exception) {
                if(session != current)return@launch
                if(e is AppServerException && e.revoked) {
                    disposeWeb();store.clear();session = null;screen = "activate"
                    CookieManager.getInstance().removeAllCookies(null)
                    message = e.message ?: "مجوز دستگاه لغو شده است."
                } else {
                    // Fail closed: don't retain an active WebRTC call when authorization cannot be checked.
                    disposeWeb();screen = "retry";message = if(e is AppServerException)e.message.orEmpty() else "ارتباط امن با سرور برقرار نشد؛ اینترنت، آدرس و گواهی سرور را بررسی کنید."
                }
            } finally { busy = false }
        }
    }
    private fun activate() {
        if(busy)return
        val server = try { ServerPolicy.normalize(serverInput) }catch(e: Exception) {message = e.message ?: "آدرس معتبر نیست.";return}
        val code = codeInput.map { ch -> when(ch) {
            in '۰'..'۹' -> '0'+(ch-'۰')
            in '٠'..'٩' -> '0'+(ch-'٠')
            else -> ch
        }}.joinToString("").filterNot { it in "\u200e\u200f\u061c\u200b\ufeff" }.replace(Regex("[\\s-]"),"").uppercase()
        if(!code.matches(Regex("[A-F0-9]{32}"))) {message = "کد فعال‌سازی ۳۲ نویسه‌ای مدیر را وارد کنید.";return}
        val generation = accessGeneration
        busy = true;message = ""
        lifecycleScope.launch {
            try {
                val result = withContext(Dispatchers.IO) {AppApi.request(server,"activate",code = code,label = "${Build.MANUFACTURER} ${Build.MODEL}".take(60))}
                val fresh = DeviceSession(server,result.getString("token"),result.getJSONObject("device").getString("id"))
                require(fresh.token.matches(Regex("[a-f0-9]{64}")))
                store.save(fresh);session = fresh;codeInput = "";verifiedAt = System.currentTimeMillis();needsUnlock = !foreground || generation != accessGeneration
                CookieManager.getInstance().removeAllCookies { screen = if(foreground && !(lockEnabled && needsUnlock))"web" else "locked" }
            }catch(e: Exception) {message = if(e is AppServerException)e.message.orEmpty() else "فعال‌سازی کامل نشد؛ اتصال امن و آدرس سرور را بررسی کنید."}
            finally {busy = false}
        }
    }
    private fun disconnect() {
        getSharedPreferences("native_push",MODE_PRIVATE).edit().clear().apply()
        runCatching { com.google.firebase.messaging.FirebaseMessaging.getInstance().apply {isAutoInitEnabled=false;deleteToken()} }
        val old = session
        disposeWeb();session = null;store.clear();screen = "activate";settings = false;message = ""
        CookieManager.getInstance().removeAllCookies(null);WebStorage.getInstance().deleteAllData()
        if(old != null)lifecycleScope.launch {runCatching { withContext(Dispatchers.IO) {AppApi.request(old.server,"release",old.token)} }}
    }

    private fun lockNativeScreen() {
        if(screen!="web" || session==null)return
        settings=false;needsUnlock=true
        web?.evaluateJavascript("window.dispatchEvent(new Event('raha-native-lock'))",null)
        disposeWeb();screen="locked"
    }

    @Composable private fun App() {
        val dark = when(theme) {"dark" -> true;"light" -> false;else -> isSystemInDarkTheme()}
        val colors = if(dark)darkColorScheme(primary=Color(0xFF73D4C4),background=Color(0xFF17191D),surface=Color(0xFF202328)) else lightColorScheme(primary=Color(0xFF087F79),background=Color(0xFFF4F6F8),surface=Color.White)
        SideEffect {
            val resolvedTheme = if(dark)"dark" else "light"
            if(webTheme != resolvedTheme) {
                webTheme = resolvedTheme
                web?.evaluateJavascript("window.dispatchEvent(new CustomEvent('raha-native-theme',{detail:'$webTheme'}))",null)
            }
            @Suppress("DEPRECATION")
            window.statusBarColor = colors.background.toArgb()
            @Suppress("DEPRECATION")
            window.navigationBarColor = colors.background.toArgb()
            WindowCompat.getInsetsController(window,window.decorView).apply {
                isAppearanceLightStatusBars = !dark
                isAppearanceLightNavigationBars = !dark
            }
        }
        val family = FontFamily(Font(R.font.vazirmatn))
        val baseType = Typography()
        val type = baseType.copy(bodyLarge=baseType.bodyLarge.copy(fontFamily=family),bodyMedium=baseType.bodyMedium.copy(fontFamily=family),bodySmall=baseType.bodySmall.copy(fontFamily=family),titleLarge=baseType.titleLarge.copy(fontFamily=family),titleMedium=baseType.titleMedium.copy(fontFamily=family),headlineSmall=baseType.headlineSmall.copy(fontFamily=family),labelLarge=baseType.labelLarge.copy(fontFamily=family),labelMedium=baseType.labelMedium.copy(fontFamily=family))
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
            MaterialTheme(colorScheme=colors,typography=type) {
                Surface(Modifier.fillMaxSize()) {
                    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                        if(screen != "web" || !integratedToolbar) Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically) {
                            Icon(Icons.Default.Email,contentDescription=null,tint=colors.primary)
                            Spacer(Modifier.width(10.dp));Text("رها گپ",style=MaterialTheme.typography.titleLarge,modifier=Modifier.weight(1f))
                            if(screen == "web") {
                                IconButton(onClick={lockNativeScreen()}) {Icon(Icons.Default.Lock,contentDescription="قفل برنامه")}
                            }
                            IconButton(onClick={settings=true}) {Icon(Icons.Default.Settings,contentDescription="تنظیمات برنامه")}
                        }
                        if(message.isNotBlank())Text(message,Modifier.fillMaxWidth().padding(20.dp),color=colors.error,style=MaterialTheme.typography.bodyMedium)
                        when(screen) {
                            "activate" -> Activation()
                            "web" -> {
                                val current = session
                                if(current != null)AndroidView(factory={ createWeb(current) },modifier=Modifier.fillMaxWidth().weight(1f))
                            }
                            "checking" -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {Column(horizontalAlignment=Alignment.CenterHorizontally) {CircularProgressIndicator();Spacer(Modifier.height(20.dp));Text("بررسی مجوز دستگاه…")}}
                            else -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {Button(onClick={unlockOrVerify()},enabled=!busy) {Icon(Icons.Default.Lock,null);Spacer(Modifier.width(8.dp));Text(if(screen=="locked")"بازکردن برنامه" else "تلاش دوباره")}}
                        }
                    }
                }
                if(settings)AlertDialog(onDismissRequest={settings=false},title={Text("تنظیمات اپ")},text={Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text("ظاهر برنامه",style=MaterialTheme.typography.titleMedium)
                    Row {listOf("system" to "دستگاه","light" to "روز","dark" to "شب").forEach {(value,label)->FilterChip(selected=theme==value,onClick={theme=value;options.edit().putString("theme",value).apply()},label={Text(label)},modifier=Modifier.padding(end=6.dp))}}
                    Row(verticalAlignment=Alignment.CenterVertically) {Text("قفل با رمز دستگاه",Modifier.weight(1f));Switch(checked=lockEnabled,enabled=!(lockEnabled&&needsUnlock&&session!=null),onCheckedChange={enabled ->
                        val kg=getSystemService(KEYGUARD_SERVICE) as KeyguardManager
                        if(enabled&&!kg.isDeviceSecure)message="ابتدا قفل دستگاه را در تنظیمات اندروید فعال کنید."
                        else {lockEnabled=enabled;options.edit().putBoolean("lock",enabled).apply()}
                    })}
                    Text("با رفتن به پس‌زمینه، تماس قطع و صندوق قفل می‌شود. اعلان پس‌زمینه به فعال‌سازی سرویس اعلان توسط مدیر و مجوز گوشی نیاز دارد؛ تماس پس‌زمینه فعال نیست.",style=MaterialTheme.typography.bodySmall)
                    if(screen=="web" && integratedToolbar)TextButton(onClick={lockNativeScreen()}) {Text("قفل برنامه")}
                    session?.let {Spacer(Modifier.height(12.dp));Text(it.server,style=MaterialTheme.typography.bodySmall);TextButton(onClick={disconnect()}) {Text("قطع اتصال و حذف اطلاعات محلی")}}
                    Text("WebView: " + (WebViewCompat.getCurrentWebViewPackage(this@MainActivity)?.versionName ?: "نامشخص"),style=MaterialTheme.typography.bodySmall)
                    Text("نسخهٔ " + BuildConfig.VERSION_NAME,style=MaterialTheme.typography.bodySmall)
                }},confirmButton={TextButton(onClick={settings=false}) {Text("بستن")}})
                BackHandler(enabled=screen=="web") {val current=web
                    if(current==null) moveTaskToBack(true) else current.evaluateJavascript(
                        "window.dispatchEvent(new Event('raha-native-back',{cancelable:true}))"
                    ) { result -> if(result=="true" && web===current && screen=="web" && !settings) moveTaskToBack(true) }}
            }
        }
    }
    @Composable private fun Activation() {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=24.dp,vertical=24.dp),verticalArrangement=Arrangement.spacedBy(18.dp)) {
            Text("گفتگو، در فضای خودت",style=MaterialTheme.typography.headlineSmall)
            Text("آدرس رها گپ و کد فعال‌سازی مالک سرور را وارد کن. سپس با حساب قبلی وارد شو یا با دعوت مدیر حساب بساز.",style=MaterialTheme.typography.bodyMedium)
            OutlinedTextField(serverInput,{serverInput=it},label={Text("آدرس سرور")},placeholder={Text("https://example.com/gap/")},singleLine=true,modifier=Modifier.fillMaxWidth(),textStyle=LocalTextStyle.current.copy(textDirection=androidx.compose.ui.text.style.TextDirection.Ltr),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Uri))
            OutlinedTextField(codeInput,{codeInput=it.take(80)},label={Text("کد فعال‌سازی دستگاه")},singleLine=true,modifier=Modifier.fillMaxWidth(),visualTransformation=PasswordVisualTransformation(),textStyle=LocalTextStyle.current.copy(textDirection=androidx.compose.ui.text.style.TextDirection.Ltr),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Ascii))
            Button(onClick={activate()},enabled=!busy,modifier=Modifier.fillMaxWidth().height(52.dp)) {if(busy)CircularProgressIndicator(Modifier.size(22.dp),strokeWidth=2.dp)else Text("فعال‌سازی و ادامه")}
            OutlinedButton(onClick={externalFlow=true;qrScan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("QR فعال‌سازی مدیر را اسکن کنید").setBeepEnabled(false).setOrientationLocked(false))},enabled=!busy,modifier=Modifier.fillMaxWidth()) {Icon(Icons.Default.Search,null);Spacer(Modifier.width(8.dp));Text("اسکن QR فعال‌سازی")}
            Text("کد فعال‌سازی اپ با کد دعوت ثبت‌نام تفاوت دارد. رمز کنترل‌پنل هاست را اینجا وارد نکن.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    @Suppress("SetJavaScriptEnabled") private fun createWeb(current: DeviceSession): WebView {
        val view=WebView(this);web=view
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(view,false)
        val path=Uri.parse(current.server).path ?: "/"
        CookieManager.getInstance().setCookie(current.server,"raha_device=${current.token}; Path=$path; Secure; HttpOnly; SameSite=Strict")
        view.setBackgroundColor(android.graphics.Color.TRANSPARENT)
        view.settings.apply {
            javaScriptEnabled=true;domStorageEnabled=true;allowFileAccess=false;allowContentAccess=false
            useWideViewPort=true;loadWithOverviewMode=false;textZoom=100
            setSupportZoom(false);builtInZoomControls=false;displayZoomControls=false
            mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW;setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically=false;mediaPlaybackRequiresUserGesture=false
            cacheMode=WebSettings.LOAD_NO_CACHE;userAgentString=userAgentString+" RahaGapAndroid/"+BuildConfig.VERSION_NAME
            safeBrowsingEnabled=true;setGeolocationEnabled(false)
        }
        view.webViewClient=object:WebViewClient() {
            override fun shouldOverrideUrlLoading(v:WebView,request:WebResourceRequest):Boolean {
                if(ServerPolicy.inScope(current.server,request.url.toString()))return false
                if(request.isForMainFrame && request.hasGesture() && request.url.scheme in setOf("https","http","mailto","tel"))android.app.AlertDialog.Builder(this@MainActivity).setTitle("بازکردن لینک بیرونی؟").setMessage(request.url.host).setPositiveButton("بازکردن"){_,_->runCatching {startActivity(Intent(Intent.ACTION_VIEW,request.url))}}.setNegativeButton("لغو",null).show()
                return true
            }
            override fun shouldInterceptRequest(v:WebView,request:WebResourceRequest):WebResourceResponse? {
                if(ServerPolicy.inScope(current.server,request.url.toString()))return null
                if(!request.isForMainFrame&&request.url.scheme=="blob"&&request.url.toString().startsWith("blob:"+ServerPolicy.origin(current.server)+"/")&&v.url?.let{ServerPolicy.inScope(current.server,it)}==true)return null
                return WebResourceResponse("text/plain","utf-8",403,"Blocked",mapOf("Cache-Control" to "no-store"),ByteArrayInputStream(byteArrayOf()))
            }
            override fun onReceivedSslError(v:WebView,handler:SslErrorHandler,error:SslError) {handler.cancel();runOnUiThread {message="گواهی امنیتی سرور معتبر نیست.";disposeWeb();screen="retry"}}
            override fun onReceivedError(v:WebView,request:WebResourceRequest,error:WebResourceError) {if(request.isForMainFrame)runOnUiThread {message="صفحه بارگذاری نشد؛ اتصال اینترنت و سرور را بررسی کنید.";disposeWeb();screen="retry"}}
            override fun onRenderProcessGone(v:WebView,detail:RenderProcessGoneDetail):Boolean {
                // Do not leave a frozen vault form after the WebView renderer exits.
                accessGeneration++;needsUnlock=true;disposeWeb();screen="retry"
                message="نمایشگر برنامه متوقف شد. دوباره تلاش کنید و Android System WebView را به‌روز کنید."
                return true
            }
            override fun onPageStarted(v:WebView,url:String,favicon:android.graphics.Bitmap?) {
                if(web===v)integratedToolbar=false
            }
            override fun onPageFinished(v:WebView,url:String) {
                if(!ServerPolicy.inScope(current.server,url))return
                v.evaluateJavascript("""
                    document.documentElement.classList.add('native-app');
                    const activeScreen=['auth','unlock','chat'].find(id=>{const e=document.getElementById(id);return e&&!e.hidden;});
                    if(!window.RahaUI)document.documentElement.classList.add('native-fallback');
                    if(activeScreen&&window.RahaUI)RahaUI.postMessage(JSON.stringify({screen:activeScreen,toolbar:document.getElementById("nativeAppSettings")?.hidden===false}));
                    if(!window.isSecureContext||!window.crypto?.subtle||typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal){
                      const status=document.getElementById('unlockStatus');if(status)status.textContent='امکانات رمزگشایی یا فرم‌های امن در این نمایشگر در دسترس نیست. Android System WebView را به‌روز کنید.';
                    }
                    window.dispatchEvent(new CustomEvent('raha-native-theme',{detail:'$webTheme'}));
                    document.querySelectorAll('.install-app').forEach(e=>e.hidden=true);
                    const themeField=document.getElementById('themeSelect');if(themeField)themeField.closest('label').hidden=true;
                    const themeToggle=document.getElementById('themeToggle');if(themeToggle)themeToggle.hidden=true;
                    if(!window.rahaNativeFiles){window.rahaNativeFiles=true;document.addEventListener('click',async e=>{
                      const a=e.target.closest('a[download]');if(!a||!a.href.startsWith('blob:'))return;e.preventDefault();
                      if(!window.RahaFiles){alert('ذخیره فایل در این WebView پشتیبانی نمی‌شود؛ Android System WebView را به‌روز کنید.');return;}
                      try{
                        const blob=await(await fetch(a.href)).blob();if(blob.size<1||blob.size>20971520)throw Error('حداکثر حجم فایل ۲۰ مگابایت است.');const id=(crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5'));
                        const post=(data)=>new Promise((resolve,reject)=>{const listener=event=>{if(event.detail?.id!==id||event.detail?.part!==data.part)return;clearTimeout(timeout);window.removeEventListener('raha-file-ack',listener);event.detail.ok?resolve():reject(Error());};const timeout=setTimeout(()=>{window.removeEventListener('raha-file-ack',listener);reject(Error());},10000);window.addEventListener('raha-file-ack',listener);RahaFiles.postMessage(JSON.stringify({id,...data}));});
                        await post({type:'begin',part:-1,size:blob.size});
                        let n=0;for(let offset=0;offset<blob.size;offset+=262144){const b=new Uint8Array(await blob.slice(offset,offset+262144).arrayBuffer());let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));await post({type:'part',part:n++,data:btoa(s)});}
                        await post({type:'end',part:n,name:a.download||'file'});
                      }catch{alert('فایل ذخیره نشد؛ دوباره تلاش کنید.');}

                    },true);}
                """.trimIndent(),null)
            }
        }
        view.webChromeClient=object:WebChromeClient() {
            override fun onJsConfirm(v:WebView,url:String,text:String,result:JsResult):Boolean {
                if(!ServerPolicy.inScope(current.server,url)){result.cancel();return true}
                android.app.AlertDialog.Builder(this@MainActivity).setMessage(text).setPositiveButton("تأیید"){_,_->result.confirm()}.setNegativeButton("لغو"){_,_->result.cancel()}.setOnCancelListener{result.cancel()}.show();return true
            }
            override fun onPermissionRequest(request:PermissionRequest) {
                runOnUiThread {
                    if(request.origin.toString().trimEnd('/')!=ServerPolicy.origin(current.server)||screen!="web"||!request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)){request.deny();return@runOnUiThread}
                    if(ContextCompat.checkSelfPermission(this@MainActivity,Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    else {pendingPermission?.deny();pendingPermission=request;externalFlow=true;micPermission.launch(Manifest.permission.RECORD_AUDIO)}
                }
            }
            override fun onPermissionRequestCanceled(request:PermissionRequest) {if(pendingPermission===request)pendingPermission=null}
            override fun onShowFileChooser(v:WebView,callback:ValueCallback<Array<Uri>>,params:FileChooserParams):Boolean {
                if(screen!="web"||v.url?.let {ServerPolicy.inScope(current.server,it)}!=true){callback.onReceiveValue(null);return true}
                chooser?.onReceiveValue(null);chooser=callback;externalFlow=true;pickFile.launch(arrayOf("*/*"));return true
            }
        }
        if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view,"RahaNotice",setOf(ServerPolicy.origin(current.server))) {_,msg,origin,isMain,_ ->
                if(!isMain||origin.toString().trimEnd('/')!=ServerPolicy.origin(current.server)||screen!="web"||view.url?.let { ServerPolicy.inScope(current.server,it) }!=true)return@addWebMessageListener
                val raw=msg.data ?: return@addWebMessageListener
                if(raw.length>2500)return@addWebMessageListener
                val data=runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
                view.post {
                    if(web!==view)return@post
                    when(data.optString("type")) {
                        "fcm_disable" -> { getSharedPreferences("native_push",MODE_PRIVATE).edit().putBoolean("enabled",false).apply();runCatching {com.google.firebase.messaging.FirebaseMessaging.getInstance().isAutoInitEnabled=false} }
                        "fcm_resume" -> if(foreground && getSharedPreferences("native_push",MODE_PRIVATE).getBoolean("enabled",false) && getSharedPreferences("native_push",MODE_PRIVATE).getString("server",null)==current.server) {sendPushToken(view,data.optString("nonce"))}
                        "fcm_config" -> if(foreground) {
                            runCatching {
                                val config=data.getJSONObject("config");RahaApp.configure(this,config)
                                getSharedPreferences("native_push",MODE_PRIVATE).edit().putString("config",config.toString()).putString("server",current.server).putBoolean("enabled",true).apply()
                                com.google.firebase.messaging.FirebaseMessaging.getInstance().isAutoInitEnabled=true
                                sendPushToken(view,data.optString("nonce"))
                            }.onFailure { message="راه‌اندازی اعلان پس‌زمینه کامل نشد؛ تنظیمات سرویس را بررسی کنید." }
                        }
                        "clear" -> clearNotices()
                        "permission" -> if(foreground && Build.VERSION.SDK_INT>=33) { externalFlow=true;noticePermission.launch(Manifest.permission.POST_NOTIFICATIONS) }
                        "message" -> if(foreground)MessageNoticePolicy.validate(data.optString("id"),data.optString("title"),data.optString("body"))?.let { showNotice(it) }
                    }
                }
            }
            WebViewCompat.addWebMessageListener(view,"RahaUI",setOf(ServerPolicy.origin(current.server))) {_,msg,origin,isMain,_ ->
                if(!isMain||origin.toString().trimEnd('/')!=ServerPolicy.origin(current.server)||screen!="web")return@addWebMessageListener
                val raw=msg.data ?: return@addWebMessageListener
                if(raw.length>128)return@addWebMessageListener
                val data=runCatching {JSONObject(raw)}.getOrNull() ?: return@addWebMessageListener
                val page=data.optString("screen")
                val openSettings=data.optString("action")=="open_settings"
                val hideChatKeyboard=data.optString("action")=="hide_chat_keyboard"
                if(!openSettings&&!hideChatKeyboard&&page !in setOf("auth","unlock","chat"))return@addWebMessageListener
                view.post {
                    if(web !== view || screen!="web" || !foreground || view.url?.let { ServerPolicy.inScope(current.server,it) }!=true)return@post
                    if(openSettings) {
                        if(integratedToolbar)settings=true
                        return@post
                    }
                    if(hideChatKeyboard) {
                        WindowCompat.getInsetsController(window,window.decorView).hide(WindowInsetsCompat.Type.ime())
                        return@post
                    }
                    integratedToolbar=page=="chat"&&data.optBoolean("toolbar",false)
                    if(page=="chat") {
                        // Finish the password/IME transition before drawing the chat frame.
                        WindowCompat.getInsetsController(window,window.decorView).hide(WindowInsetsCompat.Type.ime())
                        view.clearFocus()
                    }
                    view.scrollTo(0,0);view.requestLayout();view.invalidate()
                    view.postVisualStateCallback(0L,object:WebView.VisualStateCallback(){
                        override fun onComplete(requestId:Long){
                            if(web===view&&screen=="web"){view.requestLayout();view.invalidate()}
                        }
                    })
                }
            }
            WebViewCompat.addWebMessageListener(view,"RahaFiles",setOf(ServerPolicy.origin(current.server))) {_,msg,origin,isMain,_ ->
                if(!isMain||origin.toString().trimEnd('/')!=ServerPolicy.origin(current.server)||screen!="web"||pendingFile!=null)return@addWebMessageListener
                val raw=msg.data ?: return@addWebMessageListener
                if(raw.length>350000)return@addWebMessageListener
                val j=runCatching {JSONObject(raw)}.getOrNull() ?: return@addWebMessageListener
                val id=j.optString("id");val part=j.optInt("part",-2)
                view.post {
                    if(web!==view||!foreground)return@post
                    var ok=true
                    try {
                        when(j.optString("type")) {
                            "begin" -> fileAssembler.begin(id,j.getInt("size"))
                            "part" -> {val bytes=android.util.Base64.decode(j.getString("data"),android.util.Base64.NO_WRAP);try{fileAssembler.part(id,part,bytes)}finally{bytes.fill(0)}}
                            "end" -> {
                                val name=j.optString("name","file").replace('\\','_').replace('/','_').filter { !it.isISOControl() }.take(120).ifBlank {"file"}
                                pendingFile=fileAssembler.finish(id);externalFlow=true;saveFile.launch(name)
                            }
                            else -> error("Invalid file operation")
                        }
                    }catch(_:Exception){ok=false;fileAssembler.clear();pendingFile?.fill(0);pendingFile=null;message="ذخیرهٔ فایل ممکن نیست."}
                    val result=JSONObject().put("id",id).put("part",part).put("ok",ok)
                    view.evaluateJavascript("window.dispatchEvent(new CustomEvent('raha-file-ack',{detail:"+result.toString()+"}))",null)
                }

            }
        }
        view.loadUrl(current.server)
        return view
    }
}
