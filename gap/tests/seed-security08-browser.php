<?php
// Run after security08-server.test.php --seed-only, on an isolated test DB only.
declare(strict_types=1);require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/migrate.php';
if(PHP_SAPI!=='cli'||!isset($argv[1]))exit('Use CLI with test config');$db=db(require $argv[1]);
if(!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test'))exit('Test DB only');
$f=json_decode(file_get_contents(__DIR__.'/security08-fixture.json'),true,512,JSON_THROW_ON_ERROR);$u=$f['member'];
query($db,'INSERT INTO users(id,username,password_hash,role,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv) VALUES (2,?,?,?,?,?,?,?,?,?,?)',[$u['username'],password_hash('memberlogin888',PASSWORD_ARGON2ID),'member',$u['public_key'],$u['encrypted_private_key'],$u['key_salt'],$u['key_iv'],$u['signing_public_key'],$u['encrypted_signing_key'],$u['signing_iv']]);
query($db,"INSERT INTO friendships(low_id,high_id,requester_id,status) VALUES (1,2,1,'accepted')");migrateCurrent($db);echo "Browser security fixture ready\n";
