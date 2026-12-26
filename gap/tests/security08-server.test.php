<?php
declare(strict_types=1);ob_start();require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/migrate.php';
$config=require $argv[1];$db=db($config);if(PHP_SAPI!=='cli'||!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('EMPTY test DB only');
$schema=file_get_contents(__DIR__.'/schema_0_7.sql');
foreach(explode(';',$schema) as $part)if(trim($part)!=='')$db->exec($part);
$f=json_decode(file_get_contents(__DIR__.'/security08-fixture.json'),true,512,JSON_THROW_ON_ERROR);$u=$f['old'];
query($db,'INSERT INTO users(id,username,password_hash,role,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv,recovery_auth_hash) VALUES (1,?,?,?,?,?,?,?,?,?,?,?)',[$u['username'],password_hash($f['login'],PASSWORD_ARGON2ID),'admin',$u['public_key'],$u['encrypted_private_key'],$u['key_salt'],$u['key_iv'],$u['signing_public_key'],$u['encrypted_signing_key'],$u['signing_iv'],hash('sha256','old-recovery')]);
query($db,'INSERT INTO invites(code_hash,created_by,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))',[hash('sha256','ABC234')]);
$keys=$db->query('SELECT public_key,signing_public_key,encrypted_private_key FROM users')->fetch();
if(($argv[2]??'')==='--seed-only'){echo "0.7 legacy seeded\n";exit;}
$checks=0;function sk(bool $ok,string $label): void {global $checks;if(!$ok)throw new RuntimeException($label);$checks++;echo "PASS: $label\n";}
function no(callable $fn,int $status): void {try{$fn();}catch(ApiError $e){sk($e->status===$status,'reject '.$status);return;}throw new RuntimeException('Expected rejection');}
migrateCurrent($db);sk(schemaReady($db),'schema upgraded from seven to nine');sk((int)$db->query('SELECT vault_version FROM users')->fetchColumn()===0,'legacy vault requires migration');
sk($db->query('SELECT public_key,signing_public_key,encrypted_private_key FROM users')->fetch()===$keys,'schema migration never replaces existing keys or ciphertext');
sk((int)$db->query('SELECT COUNT(*) FROM invites WHERE revoked_at IS NOT NULL')->fetchColumn()===1,'old weak invite hashes revoked');
$secret=file_get_contents(dirname(__DIR__).'/secrets.json');migrateCurrent($db);sk(file_get_contents(dirname(__DIR__).'/secrets.json')===$secret,'migration rerun preserves private peppers');
sk(securityDigest('invite','ABC234')!==hash('sha256','ABC234'),'new invitation uses keyed HMAC');sk(securityDigest('login','name|127.0.0.1')!==hash('sha256','name|127.0.0.1'),'IP bucket is keyed rather than enumerable SHA256');
session_start();$_SESSION=['csrf'=>'s08','uid'=>1,'auth_version'=>1,'started_at'=>time(),'last_activity'=>time(),'reauth_at'=>time()];$_SERVER['REMOTE_ADDR']='127.0.0.1';
no(fn()=>handle($db,$config,'friends',['csrf'=>'s08']),409);
$bad=$f['migration'];$bad['encrypted_private_key'][0]=$bad['encrypted_private_key'][0]==='A'?'B':'A';no(fn()=>handle($db,$config,'vault_migrate',['csrf'=>'s08',...$bad]),403);sk(!$db->inTransaction(),'failed migration leaves no open transaction');
$result=handle($db,$config,'vault_migrate',['csrf'=>'s08',...$f['migration']]);sk((int)$result['user']['vault_version']===1&&(int)$result['user']['auth_version']===2,'successful rewrap marks separate vault and revokes other sessions');
sk($result['user']['public_key']===$keys['public_key']&&$result['user']['signing_public_key']===$keys['signing_public_key'],'migration preserves complete identity');
sk($result['user']['encrypted_private_key']===$f['bundle']['encrypted_private_key'],'server stores only client-generated rewrapped vault');sk($db->query('SELECT recovery_auth_hash FROM users')->fetchColumn()!==hash('sha256','old-recovery'),'recovery code is rotated');
$_SESSION['auth_version']=1;no(fn()=>identity($db),401);$_SESSION['uid']=1;$_SESSION['auth_version']=2;no(fn()=>handle($db,$config,'vault_migrate',['csrf'=>'s08',...$f['migration']]),409);
handle($db,$config,'reauth',['csrf'=>'s08','password'=>$f['login']]);
$code=handle($db,$config,'invite',['csrf'=>'s08'])['invite'];sk((bool)query($db,'SELECT 1 FROM invites WHERE code_hash=? AND revoked_at IS NULL',[securityDigest('invite',$code)])->fetch(),'new invitation lookup uses same HMAC');
$saved=$_SESSION;if(session_status()!==PHP_SESSION_ACTIVE){session_start();$_SESSION=$saved;}
$_SESSION['uid']=1;$_SESSION['auth_version']=2;$user=handle($db,$config,'status',[])['user'];sk((int)$user['vault_version']===1,'status communicates separated-vault state');
echo "Security server checks: $checks passed.\n";
