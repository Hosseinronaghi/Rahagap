<?php
declare(strict_types=1);
$transportRoot=dirname(__DIR__,2).'/gap';require_once $transportRoot.'/app/transport.php';
$transportConfig=is_file($transportRoot.'/config.php')?require $transportRoot.'/config.php':[];
$https=requestHttps($transportConfig,$_SERVER);
if (!$https && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    $host = (string)($_SERVER['HTTP_HOST'] ?? '');
    $uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
    if (!preg_match('/^[A-Za-z0-9.-]+(?::[0-9]+)?$/D', $host) || preg_match('/[\r\n]/', $uri)) { http_response_code(400); exit; }
    header('Location: https://' . $host . $uri, true, 308); exit;
}
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Content-Security-Policy: default-src \'none\'; script-src \'self\'; style-src \'self\'; font-src \'self\'; connect-src \'self\'; img-src \'self\'; base-uri \'none\'; form-action \'self\'; frame-ancestors \'none\'');
if ($https) header('Strict-Transport-Security: max-age=31536000');
?><!doctype html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>نصب رها گپ</title><link rel="stylesheet" href="assets/style.a8d2475b0c63.css"></head><body><main>
<section class="auth-card"><h1>نصب رها گپ</h1>
<p id="installStatus" role="status">در حال بررسی اتصال و وضعیت نصب…</p>
<form id="installForm" hidden>
<label>کد نصب<input id="setupToken" required autocomplete="off" minlength="32" maxlength="256"></label>
<p class="hint">مقدار setup_token در فایل خصوصی gap/config.php؛ فقط برای ساخت اولین مدیر است.</p>
<label>نام کاربری مدیر<input id="adminUsername" required autocomplete="username" minlength="3" maxlength="40" pattern="[A-Za-z0-9_.-]+"></label>
<label>گذرواژه<input id="adminPassword" type="password" required autocomplete="new-password" minlength="8"></label>
<label>تکرار گذرواژه<input id="adminConfirm" type="password" required autocomplete="new-password" minlength="8"></label>
<p class="hint">دیتابیس را در پنل هاست بسازید و اطلاعات اتصال را در config.php وارد کنید. این نصب‌کننده جدول‌ها و حساب مدیر را می‌سازد؛ پیام یا حساب موجود را حذف نمی‌کند.</p>
<label>رمز صندوق؛ متفاوت از ورود و فقط در مرورگر<input id="adminVault" type="password" required autocomplete="new-password"></label><label>تکرار رمز صندوق<input id="adminVaultConfirm" type="password" required autocomplete="new-password"></label><button id="installSubmit" type="submit">نصب و ساخت حساب مدیر</button>
</form>
<div id="installSuccess" hidden><p>حساب مدیر ساخته شد. مقدار setup_token را در فایل تنظیمات خالی کنید. ورود کاربران بعدی فقط با دعوت مدیر است.</p><div id="installRecovery" hidden><h2>کد بازیابی مدیر</h2><p>این کد را جدا از گذرواژه در جای مطمئن نگه دارید. برای بازیابی پیام‌های قبلی لازم است.</p><code id="installRecoveryCode" class="recovery-code" dir="ltr"></code><button id="copyInstallRecovery" class="subtle" type="button">کپی کد بازیابی</button><label class="check-label"><input id="installSaved" type="checkbox">کد را ذخیره کردم.</label></div><a id="enterApp" href="./">ورود به رها گپ</a><p><a id="upgradeInstallLink" href="upgrade.php" hidden>ارتقای دیتابیس موجود</a></p></div>
<p id="installError" role="alert"></p><p><a href="config-builder.html">ساخت فایل config.php بدون ویرایش دستی کد</a></p><button id="installRetry" type="button" hidden>بررسی دوباره</button>
</section></main><script src="assets/install.6c84d9029006.js" type="module"></script></body></html>
