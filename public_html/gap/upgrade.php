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
header('Content-Security-Policy: default-src \'none\'; script-src \'self\'; style-src \'self\'; font-src \'self\'; connect-src \'self\'; img-src \'self\' blob:; worker-src \'self\'; manifest-src \'self\'; base-uri \'none\'; form-action \'self\'; frame-ancestors \'none\'');
if ($https) header('Strict-Transport-Security: max-age=31536000');
?><!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ارتقای رها گپ</title><link rel="stylesheet" href="assets/style.a8d2475b0c63.css"></head><body><main><section class="auth-card"><h1>ارتقا به رها گپ ۰٫۱۳٫۰</h1><p id="upgradeStatus" role="status">در حال بررسی…</p><form id="upgradeForm" hidden><p class="hint">از دیتابیس و فایل‌ها بکاپ بگیرید. سپس در gap/config.php یک setup_token تصادفی حداقل ۳۲ کاراکتری تنظیم و اینجا وارد کنید. حساب‌ها، کلیدها و دوستان حفظ می‌شوند. پیام‌های قبلی حداکثر یک روز پس از ارتقا باقی می‌مانند و با خروج از گفتگوی دارای حذف هنگام خروج، زودتر پاک می‌شوند. دعوت‌های نسخهٔ ۰٫۵ هنگام ارتقا لغو می‌شوند؛ دعوت‌های ۶ کاراکتری نسخهٔ ۰٫۶ حفظ می‌شوند.</p><label>کد ارتقا<input id="upgradeToken" autocomplete="off" minlength="32" maxlength="256" required></label><label class="check-label"><input id="upgradeBackup" type="checkbox" required>پشتیبان گرفته‌ام و حذف زمان‌دار پیام‌ها را می‌پذیرم.</label><button class="primary full">اجرای ارتقا</button></form><p id="upgradeError" role="alert"></p><a id="upgradeDone" href="./" hidden>ورود به رها گپ</a><p class="hint">پس از ارتقا setup_token را خالی کنید. تغییرات ساختار دیتابیس اتمیک نیست؛ در صورت خطای میانی، علت را رفع و دوباره اجرا کنید یا بکاپ را برگردانید.</p></section></main><script src="assets/upgrade.900df0e512e1.js" type="module"></script></body></html>