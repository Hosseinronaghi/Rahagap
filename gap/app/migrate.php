<?php
declare(strict_types=1);
function schema06Ready(PDO $db): bool {
    try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='6';}
    catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate06(PDO $db): void {
    if(schema06Ready($db)||schema07Ready($db)||schema08Ready($db)||(schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
    $name='raha_migrate_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,44);
    if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری در حال اجراست.',409);
    try{
        if(schema06Ready($db)||schema07Ready($db)||schema08Ready($db)||(schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
        $columns=[
            ['users','display_name',"VARCHAR(80) NOT NULL DEFAULT ''"],['users','auth_version','INT UNSIGNED NOT NULL DEFAULT 1'],
            ['users','recovery_auth_hash','CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL'],['users','recovery_cipher','TEXT NULL'],
            ['users','recovery_salt','VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL'],['users','recovery_iv','VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL'],
            ['invites','revoked_at','DATETIME NULL'],
        ];
        foreach($columns as [$table,$column,$definition]){
            $exists=query($db,'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[$table,$column])->fetch();
            if(!$exists)$db->exec("ALTER TABLE `$table` ADD COLUMN `$column` $definition");
        }
        $exists=query($db,"SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND INDEX_NAME='conversation'")->fetch();
        if(!$exists)$db->exec('ALTER TABLE messages ADD INDEX conversation (recipient_id,sender_id,id)');
        $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_6.sql');
        if($sql===false)throw new RuntimeException('Upgrade SQL missing');
        foreach(explode(';',str_replace('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ',$sql)) as $part)if(trim($part)!=='')$db->exec($part);
        // Initial backfill never rewrites ciphertext, keys or message ids. Old history starts as read.
        foreach([['sender_id','recipient_id'],['recipient_id','sender_id']] as [$user,$peer])
            $db->exec("INSERT INTO dialogs(user_id,peer_id,last_message_id,last_at,read_id,unread_count)
                SELECT $user,$peer,MAX(id),MAX(created_at),MAX(id),0 FROM messages GROUP BY $user,$peer
                ON DUPLICATE KEY UPDATE last_message_id=GREATEST(last_message_id,VALUES(last_message_id)),
                last_at=GREATEST(last_at,VALUES(last_at)),read_id=GREATEST(read_id,VALUES(read_id))");
        // Existing long invitation codes are retired once, before any new short code can be issued.
        $db->exec('UPDATE invites SET revoked_at=UTC_TIMESTAMP() WHERE used_by IS NULL AND revoked_at IS NULL');
        $db->exec("INSERT INTO app_settings(setting_key,setting_value) VALUES ('schema_version','6') ON DUPLICATE KEY UPDATE setting_value='6'");
    }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}

function schema07Ready(PDO $db): bool {
    try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='7';}
    catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate07(PDO $db): void {
    if(schema07Ready($db)||schema08Ready($db)||(schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
    migrate06($db);
    $name='raha_migrate07_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
    if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری در حال اجراست.',409);
    try{
        if(schema07Ready($db)||schema08Ready($db)||(schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
        foreach([['purpose',"VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'message'"],['expires_at','DATETIME NULL'],['expiry_signed','VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL'],
            ['chat_epoch','INT UNSIGNED NOT NULL DEFAULT 1'],['attachment_id','CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL']] as [$column,$definition]){
            if(!query($db,'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['messages',$column])->fetch())$db->exec("ALTER TABLE messages ADD COLUMN `$column` $definition");
        }
        if(!query($db,"SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND INDEX_NAME='message_expiry'")->fetch())$db->exec('ALTER TABLE messages ADD INDEX message_expiry(expires_at)');
        $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_7.sql');if($sql===false)throw new RuntimeException('Upgrade SQL missing');
        foreach(explode(';',str_replace('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ',$sql)) as $part)if(trim($part)!=='')$db->exec($part);
        // Announced one-day transition: retain old ciphertext briefly, never silently delete on migration.
        $db->exec('UPDATE messages SET expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY) WHERE expires_at IS NULL');
        $db->exec("UPDATE app_settings SET setting_value='7' WHERE setting_key='schema_version'");
    }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}
function schema08Ready(PDO $db): bool {
 try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='8';}
 catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate08(PDO $db): void {
 if(schema08Ready($db)||(schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;migrate07($db);securitySecrets(true);
 $name='raha_migrate08_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
 if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری فعال است.',409);
 try{if(schema08Ready($db)||(schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
  if(!query($db,"SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='vault_version'")->fetch())$db->exec('ALTER TABLE users ADD COLUMN vault_version TINYINT UNSIGNED NOT NULL DEFAULT 0');
  $db->exec('UPDATE invites SET revoked_at=UTC_TIMESTAMP() WHERE used_by IS NULL AND revoked_at IS NULL');
  $db->exec('DELETE FROM login_attempts');$db->exec('DELETE FROM request_limits');$db->exec('DELETE FROM rtc_signals');
  $db->exec("UPDATE app_settings SET setting_value='8' WHERE setting_key='schema_version'");
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}
function schema09Ready(PDO $db): bool {
 try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='9';}
 catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate09(PDO $db): void {
 if((schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
 migrate08($db);
 $name='raha_migrate09_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
 if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری فعال است.',409);
 try{
  if((schema09Ready($db)||schema10Ready($db)||(schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))))return;
  $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_9.sql');
  if($sql===false)throw new RuntimeException('Upgrade SQL missing');
  foreach(explode(';',$sql) as $part)if(trim($part)!=='')$db->exec($part);
  $db->exec("UPDATE app_settings SET setting_value='9' WHERE setting_key='schema_version'");
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}

function schema10Ready(PDO $db): bool {
 try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='10';}
 catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate10(PDO $db): void {
 if(schema10Ready($db)||schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))return;migrate09($db);
 $name='raha_migrate10_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
 if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری فعال است.',409);
 try{
  if(schema10Ready($db)||schema11Ready($db)||(schema12Ready($db)||schemaReady($db)))return;
  foreach([['users','show_read_receipts','TINYINT UNSIGNED NOT NULL DEFAULT 1'],['dialogs','delivered_id','BIGINT UNSIGNED NOT NULL DEFAULT 0']] as [$table,$column,$definition])
   if(!query($db,'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[$table,$column])->fetch())$db->exec("ALTER TABLE `$table` ADD COLUMN `$column` $definition");
  $db->exec('ALTER TABLE app_settings MODIFY setting_value TEXT NOT NULL');
  $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_10.sql');if($sql===false)throw new RuntimeException('Upgrade SQL missing');
  foreach(explode(';',$sql) as $part)if(trim($part)!=='')$db->exec($part);
  $db->exec("UPDATE app_settings SET setting_value='10' WHERE setting_key='schema_version'");
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}

function schema11Ready(PDO $db): bool {
 try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='11';}
 catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate11(PDO $db): void {
 if((schema11Ready($db)||(schema12Ready($db)||schemaReady($db))))return;migrate10($db);
 $name='raha_migrate11_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
 if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری فعال است.',409);
 try{
  if((schema11Ready($db)||(schema12Ready($db)||schemaReady($db))))return;
  foreach(['typing_at'=>'DATETIME NULL','typing_peer'=>'BIGINT UNSIGNED NULL']as $column=>$definition)
   if(!query($db,'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['account_sessions',$column])->fetch())$db->exec("ALTER TABLE account_sessions ADD COLUMN `$column` $definition");
  $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_11.sql');if($sql===false)throw new RuntimeException('Upgrade SQL missing');
  foreach(explode(';',$sql)as $part)if(trim($part)!=='')$db->exec($part);
  $db->exec("UPDATE app_settings SET setting_value='11' WHERE setting_key='schema_version'");
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}

function schema12Ready(PDO $db): bool {
 try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='12';}
 catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrate12(PDO $db): void {
 if((schema12Ready($db)||schemaReady($db)))return;migrate11($db);
 $name='raha_migrate12_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
 if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری فعال است.',409);
 try{if((schema12Ready($db)||schemaReady($db)))return;
  foreach(['use_limit','use_count']as $column)if(!query($db,'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['invites',$column])->fetch())$db->exec("ALTER TABLE invites ADD COLUMN `$column` TINYINT UNSIGNED NOT NULL DEFAULT ".($column==='use_limit'?'1':'0'));
  $db->exec('UPDATE invites SET use_count=1 WHERE used_by IS NOT NULL AND use_count=0');
  $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_12.sql');
  if($sql===false)throw new RuntimeException('Upgrade SQL missing');
  foreach(explode(';',$sql)as $part)if(trim($part)!=='')$db->exec($part);
  $db->exec("UPDATE app_settings SET setting_value='12' WHERE setting_key='schema_version'");
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}

function schemaReady(PDO $db): bool {
 try{return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn()==='13';}
 catch(PDOException $e){if(in_array($e->getCode(),['42S02','42S22'],true))return false;throw $e;}
}
function migrateCurrent(PDO $db): void {
 if(schemaReady($db))return;migrate12($db);
 $name='raha_migrate13_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,40);
 if((int)query($db,'SELECT GET_LOCK(?,10)',[$name])->fetchColumn()!==1)fail('ارتقای دیگری فعال است.',409);
 try{if(schemaReady($db))return;
  if(!query($db,"SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='login_attempts' AND COLUMN_NAME='account_id'")->fetch()){
   $db->exec('DELETE FROM login_attempts');
   $db->exec('ALTER TABLE login_attempts ADD COLUMN account_id BIGINT UNSIGNED NULL, ADD CONSTRAINT login_owner FOREIGN KEY(account_id) REFERENCES users(id) ON DELETE CASCADE');
  }
  if(!query($db,"SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversations' AND COLUMN_NAME='settings_version'")->fetch())$db->exec('ALTER TABLE conversations ADD COLUMN settings_version INT UNSIGNED NOT NULL DEFAULT 0');
  $sql=file_get_contents(dirname(__DIR__).'/upgrades/tables_0_13.sql');foreach(explode(';',$sql)as $part)if(trim($part)!=='')$db->exec($part);
  $db->exec("UPDATE app_settings SET setting_value='13' WHERE setting_key='schema_version'");
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}
}
