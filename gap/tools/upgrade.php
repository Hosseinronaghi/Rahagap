<?php
// CLI only. Re-runnable migration from standalone 0.1 or 0.4. No data deletion.
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require dirname(__DIR__).'/app/bootstrap.php';
$config=require ($argv[1]??dirname(__DIR__).'/config.php');
$pdo=db($config);
function addColumn(PDO $pdo,string $table,string $name,string $definition): void {
    $exists=query($pdo,'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[$table,$name])->fetch();
    if (!$exists) $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$name` $definition");
}
function addIndex(PDO $pdo,string $table,string $name,string $definition): void {
    $exists=query($pdo,'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?',[$table,$name])->fetch();
    if (!$exists) $pdo->exec("ALTER TABLE `$table` ADD $definition");
}
try {
    addColumn($pdo,'users','disabled_at','DATETIME NULL');
    addColumn($pdo,'users','signing_public_key','VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin NULL');
    addColumn($pdo,'users','encrypted_signing_key','TEXT NULL');
    addColumn($pdo,'users','signing_iv','VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL');
    addColumn($pdo,'messages','protocol_version','TINYINT UNSIGNED NOT NULL DEFAULT 1');
    addColumn($pdo,'messages','message_uuid','CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL');
    addColumn($pdo,'messages','client_sent_at','VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL');
    addColumn($pdo,'messages','signature','VARCHAR(88) CHARACTER SET ascii COLLATE ascii_bin NULL');
    addIndex($pdo,'messages','sender_uuid','UNIQUE KEY sender_uuid (sender_id,message_uuid)');
    addIndex($pdo,'login_attempts','attempts_age','INDEX attempts_age (updated_at)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS registration_lock (id TINYINT UNSIGNED PRIMARY KEY) ENGINE=InnoDB');
    $pdo->exec('INSERT IGNORE INTO registration_lock(id) VALUES (1)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS request_limits (bucket_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, attempts INT UNSIGNED NOT NULL DEFAULT 0, window_started DATETIME NOT NULL, expires_at DATETIME NOT NULL, INDEX limits_age(expires_at)) ENGINE=InnoDB');
    require dirname(__DIR__).'/app/migrate.php';
    migrate08($pdo);
    echo "Upgrade to 0.10.0 completed. Ciphertext and identities preserved.\n";
} catch(Throwable $e) { fwrite(STDERR,"Upgrade stopped: ".$e->getMessage()."\nDDL is not atomic. Fix the cause and rerun, or restore the backup.\n"); exit(1); }
