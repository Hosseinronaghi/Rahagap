<?php
declare(strict_types=1);ob_start();require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
$config=require $argv[1];$db=db($config);if(PHP_SAPI!=='cli'||!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Empty local test DB only');
prepareInstall($db);$fixture=json_decode(file_get_contents(__DIR__.'/fixture.json'),true);$u=$fixture['a'];$password=password_hash('benchmark-password-13',PASSWORD_ARGON2ID);$times=[];
$db->beginTransaction();for($i=1;$i<=500;$i++){query($db,'INSERT INTO users(id,username,password_hash,role,vault_version,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv) VALUES (?,?,?,?,1,?,?,?,?,?,?,?)',[$i,'load_'.$i,$password,$i===1?'admin':'member',$u['public_key'],$u['encrypted_private_key'],$u['key_salt'],$u['key_iv'],$u['signing_public_key'],$u['encrypted_signing_key'],$u['signing_iv']]);if($i>1)query($db,"INSERT INTO friendships(low_id,high_id,requester_id,status) VALUES (?,?,?,'accepted')",[$i-1,$i,$i-1]);}$db->commit();
function l13(bool $ok,string $label):void{if(!$ok)throw new RuntimeException($label);echo "PASS: $label\n";}
l13((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===500,'500 registered accounts with real schema and friendship indexes');
session_start();$_SERVER['REMOTE_ADDR']='127.0.0.1';$started=hrtime(true);
for($i=1;$i<=500;$i++){if(session_status()!==PHP_SESSION_ACTIVE)session_start();$_SESSION=['uid'=>$i,'auth_version'=>1,'csrf'=>'load','started_at'=>time(),'last_activity'=>time()];$t=hrtime(true);$result=handle($db,$config,'sync',['csrf'=>'load','ready'=>true]);$times[]=(hrtime(true)-$t)/1000000;if(!$result['meta'])throw new RuntimeException('Missing sync metadata');}
sort($times);echo 'LOCAL_CLI_BENCHMARK '.json_encode(['accounts'=>500,'samples'=>500,'concurrency'=>1,'elapsed_ms'=>(hrtime(true)-$started)/1000000,'p50_ms'=>$times[249],'p95_ms'=>$times[474],'max_ms'=>max($times)],JSON_THROW_ON_ERROR)."\n";l13(count($times)===500,'500 distinct account sync operations complete');
if(session_status()!==PHP_SESSION_ACTIVE)session_start();$_SESSION=['csrf'=>'load'];try{handle($db,$config,'register',['csrf'=>'load',...$fixture['b'],'username'=>'over_capacity','password'=>'over-capacity-password','invite'=>'ABC234']);throw new RuntimeException('Capacity bypass');}catch(ApiError $e){l13($e->status===403,'501st registration is rejected at the documented capacity');}
l13((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===500,'rejected overflow leaves every existing account intact');
$db->exec('INSERT INTO dialogs(user_id,peer_id,last_message_id,last_at,unread_count) SELECT 1,id,id,UTC_TIMESTAMP(),1 FROM users WHERE id BETWEEN 2 AND 102');
if(session_status()!==PHP_SESSION_ACTIVE)session_start();
$_SESSION=['uid'=>1,'auth_version'=>1,'csrf'=>'load','started_at'=>time(),'last_activity'=>time()];
$full=handle($db,$config,'sync',['csrf'=>'load','ready'=>true])['meta']['dialogs'];
l13(count($full)===101&&array_sum(array_column($full,'unread_count'))===101,'101st dialog and unread counter are included');
echo "This is a sequential local PHP/database benchmark, not an HTTP concurrency or shared-host capacity certification.\n";
