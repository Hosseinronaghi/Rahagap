<?php
declare(strict_types=1);
require_once __DIR__.'/migrate.php';

// Only used by the first-run installer. Never overwrites users, keys or tables.
function installRequirements(): array {
    return [
        'php'=>PHP_VERSION_ID>=80200,
        'pdo_mysql'=>class_exists(PDO::class) && in_array('mysql',PDO::getAvailableDrivers(),true),
        'openssl'=>extension_loaded('openssl'),
        'argon2id'=>defined('PASSWORD_ARGON2ID'),'sodium'=>function_exists('sodium_crypto_sign_verify_detached'),
    ];
}
function installOpen(PDO $db): bool {
    $exists=query($db,'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',['users'])->fetch();
    return !$exists || (int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===0;
}
function installToken(array $config,array $data): string {
    $expected=(string)($config['setup_token']??'');
    if(strlen($expected)<32 || $expected==='REPLACE_WITH_LONG_RANDOM_SETUP_TOKEN')
        fail('ابتدا setup_token را در gap/config.php به یک کد تصادفی حداقل ۳۲ کاراکتری تغییر دهید.',503);
    $given=requiredString($data,'setup_token',32,256);
    if(!hash_equals($expected,$given))fail('کد نصب صحیح نیست.',403);
    return $given;
}
function prepareInstall(PDO $db): void {
    securitySecrets(true);
    $name='raha_install_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,45);
    if((int)query($db,'SELECT GET_LOCK(?,5)',[$name])->fetchColumn()!==1)
        fail('نصب دیگری در حال اجراست؛ کمی بعد دوباره تلاش کنید.',409);
    try {
        if(!installOpen($db))fail('نصب قبلاً انجام شده است؛ وارد حساب مدیر شوید.',409);
        $allowed=['users','registration_lock','invites','messages','login_attempts','request_limits','friendships','blocks','dialogs','app_settings','conversations','attachments','rtc_signals','app_devices','app_activation_codes','account_sessions','message_reactions','message_deletions','chat_preferences','push_subscriptions','push_jobs','file_uploads','file_chunks','account_security','security_events','message_edits','chat_groups','group_members','group_posts','group_envelopes','native_push_subscriptions','native_push_jobs','group_files','group_reads','wake_jobs'];
        foreach($db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $table)
            if(!in_array($table,$allowed,true))fail('برای نصب از یک دیتابیس اختصاصی رها گپ استفاده کنید؛ جدول‌های موجود تغییر نکردند.',409);
        $schema=file_get_contents(dirname(__DIR__).'/schema.sql');
        if($schema===false)throw new RuntimeException('Installer schema missing');
        // Idempotent DDL permits resuming a partial first install; it never alters existing columns.
        $schema=preg_replace('/CREATE TABLE (?!IF NOT EXISTS )/','CREATE TABLE IF NOT EXISTS ',$schema);
        $schema=str_replace(['INSERT INTO registration_lock','INSERT INTO app_settings'],['INSERT IGNORE INTO registration_lock','INSERT IGNORE INTO app_settings'],$schema);
        foreach(explode(';',$schema) as $sql)if(trim($sql)!=='')$db->exec($sql);
        // Refuse older/incompatible schemas instead of silently replacing data.
        query($db,'SELECT signing_public_key,encrypted_signing_key,signing_iv,disabled_at FROM users LIMIT 0');
        query($db,'SELECT protocol_version,message_uuid,client_sent_at,signature FROM messages LIMIT 0');
    } catch(PDOException $e) {
        error_log('Raha Gap installer schema: '.$e->getMessage());
        fail('آماده‌سازی جدول‌ها کامل نشد؛ مجوز CREATE کاربر دیتابیس را بررسی کنید. برای دیتابیس قدیمی ابتدا ابزار ارتقا را اجرا کنید. جزئیات در گزارش Errors هاست است.',503);
    } finally {query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}
function installRequest(PDO $db,array $config,string $action,array $data): array {
    if($action==='install_status')return ['csrf'=>$_SESSION['csrf'],'open'=>installOpen($db),'upgrade_needed'=>!schemaReady($db),'requirements'=>installRequirements()];
    csrf($data);
    if(!installOpen($db))fail('نصب قبلاً انجام شده است؛ ساخت مدیر جدید از این مسیر بسته است.',409);
    $token=installToken($config,$data);
    if($action==='install_prepare'){
        prepareInstall($db);return ['ready'=>true];
    }
    if($action==='install_admin'){
        $data['invite']=$token;
        return handle($db,$config,'register',$data,true);
    }
    fail('درخواست نصب معتبر نیست.',400);
}
