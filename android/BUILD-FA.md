# ساخت اندروید و امضا

پوشهٔ android را با Android Studio باز کنید. JDK 17 و SDK/Build Tools 35 لازم است. local.properties را Android Studio می‌سازد؛ این فایل وارد Git نشود.

```sh
./gradlew testDebugUnitTest lintDebug assembleDebug assembleRelease
```

- debug: `app/build/outputs/apk/debug/app-debug.apk`؛ فقط برای توسعه، با امکان WebView debugging در BuildConfig.DEBUG.
- release: `app/build/outputs/apk/release/app-release-unsigned.apk`؛ کوچک‌سازی R8 روشن و debugging خاموش است؛ برای نصب امضا لازم دارد.
- آزمون دستگاه: `./gradlew connectedDebugAndroidTest`؛ شبیه‌ساز یا نصب آزمایشی جدا و Android SDK platform-tools لازم است. این آزمون مجوز محلی دستگاه را پاک می‌کند؛ روی نصب دارای حساب واقعی اجرا نکنید.

APK تحویل‌شده نسخهٔ release با همان امضای نسخه‌های قبلی است. کلید همان امضا جداگانه در بستهٔ خصوصی تحویل می‌شود؛ آن را وارد GitHub، هاست عمومی یا بستهٔ نصب وب نکنید. برای به‌روزرسانی روی همان نصب باید همان کلید استفاده شود. کلید debug سیستم خودتان با این امضا متفاوت است.

پس از ساخت release، با apksigner داخل Build Tools امضا کنید؛ مسیرها را مطابق محل فایل‌ها تغییر دهید:

```sh
apksigner sign --ks /private/raha-gap-alpha.p12 --ks-key-alias raha-gap \
  --ks-pass file:/private/keystore-password.txt \
  --out Raha-Gap-v1.1.0.apk app/build/outputs/apk/release/app-release-unsigned.apk
apksigner verify --verbose --print-certs Raha-Gap-v1.1.0.apk
```

نسخه‌های بعد علاوه بر همان امضا، باید versionCode بزرگ‌تر داشته باشند. امضا به معنی ممیزی امنیتی برنامه نیست.

## GitHub Actions

پوشهٔ .github مخفی است؛ هنگام کپی دستی فراموش نشود. Actions → Android checks and APK → Run workflow را اجرا کنید. خروجی‌ها در Artifact همان اجرا هستند. هیچ کلید خصوصی یا رمز واقعی در سورس وجود ندارد.

خروجی پیش‌فرض workflow، APK توسعه و release بدون امضاست. برای نصب release همان دستور بالا را با کلید خصوصی خودتان اجرا کنید. کلید امضا برای تماس با هاست استفاده نمی‌شود؛ مجوز سرور بعد از نصب داخل اپ فعال می‌شود.

## آزمون‌های PHP

پیش‌نیاز: MySQL/MariaDB محلی، PHP با افزونه‌های لازم و کاربری که فقط در محیط آزمایش اجازهٔ ساخت دیتابیس دارد. هیچ دیتابیس موجودی حذف یا استفاده نمی‌شود. برای هر اجرا پیشوند تازه انتخاب کنید:

```sh
RAHA_TEST_DB_PREFIX=raha_gap_test_local_01 npm run test:server
```

متغیرهای `RAHA_TEST_DB_USER`، `RAHA_TEST_DB_PASSWORD` و `RAHA_TEST_DB_PORT` برای اتصال محلی قابل تنظیم‌اند. این آزمون را روی دیتابیس عملیاتی اجرا نکنید؛ خود ابزار مقصد غیرمحلی و پیشوند نامعتبر را رد می‌کند. دیتابیس‌های آزمایشی برای بررسی نگه داشته می‌شوند.
