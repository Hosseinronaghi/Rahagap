<?php
declare(strict_types=1);require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/migrate.php';
$config=require $argv[1];$db=db($config);if(PHP_SAPI!=='cli'||!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Empty test database required');
$sql=file_get_contents(__DIR__.'/schema_0_8.sql');foreach(explode(';',$sql) as $part)if(trim($part)!=='')$db->exec($part);
$f=json_decode(file_get_contents(__DIR__.'/fixture.json'),true,512,JSON_THROW_ON_ERROR);$u=$f['a'];
query($db,'INSERT INTO users(id,username,password_hash,role,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv,vault_version) VALUES (1,?,?,?,?,?,?,?,?,?,?,1)',[$u['username'],password_hash('test login',PASSWORD_ARGON2ID),'admin',$u['public_key'],$u['encrypted_private_key'],$u['key_salt'],$u['key_iv'],$u['signing_public_key'],$u['encrypted_signing_key'],$u['signing_iv']]);
$before=$db->query('SELECT * FROM users')->fetchAll();securitySecrets(true);$secrets=file_get_contents(dirname(__DIR__).'/secrets.json');
function m9(bool $ok,string $label): void {if(!$ok)throw new RuntimeException($label);echo "PASS: $label\n";}
m9(schema08Ready($db)&&!schemaReady($db),'schema eight identified without accepting it as current');migrateCurrent($db);
m9(schemaReady($db),'eight-to-nine migration completes');m9(array_map(function($row){unset($row['show_read_receipts']);return $row;},$db->query('SELECT * FROM users')->fetchAll())===$before,'all account fields, keys, hashes and vault metadata unchanged');m9(file_get_contents(dirname(__DIR__).'/secrets.json')===$secrets,'private HMAC secrets preserved');m9(!appEnabled($db),'upgraded host requires explicit owner opt-in to app access');
query($db,"UPDATE app_settings SET setting_value='1' WHERE setting_key='android_enabled'");migrateCurrent($db);m9(appEnabled($db),'migration rerun preserves owner access choice');m9(array_map(function($row){unset($row['show_read_receipts']);return $row;},$db->query('SELECT * FROM users')->fetchAll())===$before,'migration rerun preserves every account field');
