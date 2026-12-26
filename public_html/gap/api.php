<?php
declare(strict_types=1);

// Private files: /home/USER/gap/. Public entry point: /home/USER/public_html/gap/api.php.
// Change this once if your host uses a different layout.
$root = dirname(__DIR__, 2) . '/gap';
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Content-Security-Policy: default-src \'none\'; frame-ancestors \'none\'');
ob_start();
$pdo = null;
try {
    if (!is_file($root . '/config.php') || !is_file($root . '/app/bootstrap.php')) {
        throw new RuntimeException('Private files missing');
    }
    $config = require $root . '/config.php';
    if(is_file($root.'/maintenance.lock')){http_response_code(503);ob_clean();echo json_encode(['error'=>'ارتقای برنامه در حال اجراست؛ کمی بعد تلاش کنید.'],JSON_UNESCAPED_UNICODE);ob_end_flush();exit;}
    require $root . '/app/bootstrap.php';
    if (!is_array($config) || !isset($config['base_path'])) throw new RuntimeException('Invalid config');
    require_once $root.'/app/transport.php';$https=requestHttps($config,$_SERVER);
    if (!$https && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) fail('HTTPS لازم است.', 403);
    if ($https) header('Strict-Transport-Security: max-age=31536000');
    ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');
    session_name('raha_session');
    session_set_cookie_params(['lifetime'=>0,'path'=>rtrim((string)$config['base_path'], '/') ?: '/',
        'secure'=>$https,'httponly'=>true,'samesite'=>'Strict']);
    if(!session_start())fail('ذخیره نشست PHP ممکن نیست؛ session.save_path هاست را بررسی کنید.',503);
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('درخواست نامعتبر است.', 405);
    if (!preg_match('~^application/json(?:\s*;|\s*$)~i', (string)($_SERVER['CONTENT_TYPE'] ?? ''))) fail('نوع داده نامعتبر است.', 415);
    $maxBody=3000000;
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > $maxBody) fail('درخواست بیش از حد بزرگ است.', 413);
    $raw = file_get_contents('php://input', false, null, 0, $maxBody+1);
    if ($raw === false || strlen($raw) > $maxBody) fail('درخواست بیش از حد بزرگ است.', 413);
    $data = json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
    if (!is_array($data)) fail('داده نامعتبر است.');
    $action = requiredString($data, 'action', 2, 24);
    require $root . '/app/installer.php';
    require_once $root . '/app/migrate.php';
    $requirements=installRequirements();
    if(in_array(false,$requirements,true))fail('هاست به PHP 8.2+، PDO MySQL، OpenSSL، Sodium و Argon2id نیاز دارد.',503);
    try {$pdo = db($config);} catch(PDOException $e) {
        error_log('Raha Gap API database: '.$e->getMessage());
        fail('اتصال دیتابیس برقرار نشد؛ نام دیتابیس، کاربر، رمز و دسترسی کاربر را در gap/config.php بررسی کنید.',503);
    }
    if($action==='upgrade_prepare'){
        csrf($data);installToken($config,$data);
        if(installOpen($pdo))fail('برای نصب تازه از صفحهٔ نصب استفاده کنید.',409);
        migrateCurrent($pdo);$body=['ok'=>true];
    }else if(in_array($action,['install_status','install_prepare','install_admin'],true))$body=installRequest($pdo,$config,$action,$data);
    else if($action==='status' && installOpen($pdo))$body=['csrf'=>$_SESSION['csrf'],'user'=>null,'needs_setup'=>true];
    else if(!schemaReady($pdo)){
        if($action==='status')$body=['csrf'=>$_SESSION['csrf'],'user'=>null,'requires_upgrade'=>true];
        else fail('دیتابیس به ارتقا نیاز دارد؛ صفحهٔ upgrade.php را باز کنید.',503);
    }else {
        if(in_array($action,['sync','chat_state','file_put'],true)){
            query($pdo,"INSERT IGNORE INTO app_settings(setting_key,setting_value) VALUES ('last_cleanup','0')");
            $claim=query($pdo,"UPDATE app_settings SET setting_value=? WHERE setting_key='last_cleanup' AND CAST(setting_value AS UNSIGNED)<?",[(string)time(),time()-30]);
            if($claim->rowCount()){ephemeralCleanup($pdo);cleanup($pdo);}
        }
        appDeviceGate($pdo);
        $body=handle($pdo,$config,$action,$data);
    }
    $body['release']=RAHA_VERSION;
    $body['protocol']=RAHA_PROTOCOL;
    // Cached pre-1.0.4 pages still require the historical wire label.
    $body['version']=($_SERVER['HTTP_X_RAHA_PROTOCOL']??'')==='1'?RAHA_VERSION:'0.13.0';
    ob_clean();
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) $pdo->rollBack();
    $status = $e instanceof ApiError ? $e->status : ($e instanceof JsonException ? 400 : 500);
    $message = $e instanceof ApiError ? $e->getMessage() : ($e instanceof JsonException ? 'دادهٔ JSON معتبر نیست.' : ($e->getMessage()==='Private files missing' ? 'فایل‌های خصوصی پیدا نشدند؛ پوشهٔ gap را بیرون از public_html قرار دهید.' : 'خطای سرور. تنظیمات، ارتقای دیتابیس و گزارش خطا را بررسی کنید.'));
    if ($status === 500) error_log('Raha Gap API: ' . $e->getMessage());
    http_response_code($status);
    ob_clean();
    echo json_encode(['error'=>$message], JSON_UNESCAPED_UNICODE);
}
ob_end_flush();
