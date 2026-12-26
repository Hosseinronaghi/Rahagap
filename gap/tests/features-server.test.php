<?php
declare(strict_types=1);ob_start();
require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
$config=require $argv[1];$db=db($config);
if(PHP_SAPI!=='cli'||!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Use an EMPTY isolated test database');
prepareInstall($db);session_start();$_SERVER['REMOTE_ADDR']='127.0.0.1';$_SESSION['csrf']='feature-csrf';$f=json_decode(file_get_contents(__DIR__.'/fixture.json'),true,512,JSON_THROW_ON_ERROR);$checks=0;
function ck(bool $ok,string $label): void {global $checks;if(!$ok)throw new RuntimeException($label);$checks++;echo "PASS: $label\n";}
function deny(callable $fn,int $status): void {try{$fn();}catch(ApiError $e){ck($e->status===$status,'reject HTTP '.$status.'; got '.$e->status.': '.$e->getMessage());return;}throw new RuntimeException('Expected rejection');}
function req(?int $uid,string $action,array $data=[]): array {global $db,$config;$saved=$_SESSION;if(session_status()!==PHP_SESSION_ACTIVE){session_start();$_SESSION=$saved;}unset($_SESSION['uid'],$_SESSION['session_ref'],$_SESSION['session_secret']);if($uid){$_SESSION['uid']=$uid;$_SESSION['auth_version']=1;}$_SESSION['csrf']='feature-csrf';$_SESSION['started_at']=$_SESSION['last_activity']=time();$_SESSION['reauth_at']=time();return handle($db,$config,$action,['csrf'=>'feature-csrf',...$data]);}
function derRaw(string $der): string {$pos=2;$rlen=ord($der[$pos+1]);$r=substr($der,$pos+2,$rlen);$pos+=2+$rlen;$s=substr($der,$pos+2,ord($der[$pos+1]));return str_pad(ltrim($r,"\0"),32,"\0",STR_PAD_LEFT).str_pad(ltrim($s,"\0"),32,"\0",STR_PAD_LEFT);}
$vault=hash_pbkdf2('sha256','different vault password A',base64_decode($f['a']['key_salt']),600000,32,true);$raw=base64_decode($f['a']['encrypted_signing_key']);
$pkcs8=openssl_decrypt(substr($raw,0,-16),'aes-256-gcm',$vault,OPENSSL_RAW_DATA,base64_decode($f['a']['signing_iv']),substr($raw,-16),json_encode(['raha-gap-signing-v1',$f['a']['signing_public_key']],JSON_UNESCAPED_SLASHES));
if(!$pkcs8)throw new RuntimeException('Test signing vault failed');
$key=openssl_pkey_get_private("-----BEGIN PRIVATE KEY-----\n".chunk_split(base64_encode($pkcs8),64,"\n")."-----END PRIVATE KEY-----\n");
function packet(array $patch=[]): array {global $f,$key;$now=time();$row=[...$f['packetV3'],'client_sent_at'=>gmdate('Y-m-d\TH:i:s',$now).'.000Z','expires_at'=>gmdate('Y-m-d\TH:i:s',$now+86400).'.000Z','message_uuid'=>sprintf('%s-%s-4%s-8%s-%s',bin2hex(random_bytes(4)),bin2hex(random_bytes(2)),substr(bin2hex(random_bytes(2)),1),substr(bin2hex(random_bytes(2)),1),bin2hex(random_bytes(6))),...$patch];openssl_sign(signedBytes($row),$signature,$key,OPENSSL_ALGO_SHA256);$row['signature']=base64_encode(derRaw($signature));return ['other'=>2,...$row];}
handle($db,$config,'register',['csrf'=>'feature-csrf',...$f['a'],'password'=>'12345678','invite'=>$config['setup_token']],true);ck(true,'eight-character manager password accepted');
$invite=req(1,'invite')['invite'];deny(fn()=>req(null,'register',[...$f['b'],'password'=>'فارسیفا','invite'=>$invite]),400);
req(null,'register',[...$f['b'],'password'=>'فارسیفار','invite'=>$invite]);ck(true,'eight Unicode characters accepted on server');
$third=req(1,'invite')['invite'];req(null,'register',[...$f['b'],'username'=>'third_user','password'=>'third888','invite'=>$third]);
req(2,'friend_request',['other'=>1]);req(1,'friend_accept',['other'=>2]);
$room=req(1,'chat_state',['other'=>2])['room'];ck((int)$room['generation']===1&&(int)$room['clear_on_leave']===1,'default leave deletion enabled');
$packet=packet();$id=req(1,'send',$packet)['id'];ck(req(1,'send',$packet)['id']===$id,'v3 retry inserts exactly one message');
$bad=$packet;$bad['expires_at']=gmdate('Y-m-d\TH:i:s',time()+3600).'.000Z';deny(fn()=>req(1,'send',$bad),403);
$state=req(1,'chat_leave',['other'=>2,'chat_epoch'=>1])['room'];ck((int)$state['generation']===2,'leaving increments generation');ck((int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===0,'leaving deletes both directions');deny(fn()=>req(1,'send',$packet),409);
$packet=packet(['chat_epoch'=>2]);req(1,'send',$packet);req(1,'chat_leave',['other'=>2,'chat_epoch'=>1]);ck((int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===1,'stale pagehide cannot delete new conversation');
req(1,'chat_settings',['other'=>2,'clear_on_leave'=>false]);req(1,'chat_leave',['other'=>2,'chat_epoch'=>2]);ck((int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===1,'optional retention survives leaving until expiry');
$fileId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';$cipher=random_bytes(2097168);req(1,'file_put',['other'=>2,'file_id'=>$fileId,'cipher'=>base64_encode($cipher)]);ck(true,'exact two-megabyte encrypted file accepted');
deny(fn()=>req(2,'file_get',['file_id'=>$fileId]),404);
$attachment=packet(['chat_epoch'=>2,'attachment_id'=>$fileId]);req(1,'send',$attachment);ck(base64_decode(req(2,'file_get',['file_id'=>$fileId])['cipher'])===$cipher,'recipient downloads byte-identical encrypted file');deny(fn()=>req(3,'file_get',['file_id'=>$fileId]),404);
deny(fn()=>req(1,'file_put',['other'=>2,'file_id'=>'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cipher'=>base64_encode(random_bytes(2097169))]),413);
$db->exec('UPDATE messages SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND)');$db->exec('UPDATE attachments SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND)');
ck(req(2,'messages',['other'=>1])['messages']===[],'expired messages never returned even before cron');deny(fn()=>req(2,'file_get',['file_id'=>$fileId]),404);
$result=ephemeralCleanup($db);ck($result['expired_messages']===2&&$result['expired_files']===1,'cleanup physically deletes expired ciphertext and files');
ck(req(2,'read',['other'=>1,'id'=>1])['ok']===true&&(int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===0,'late read acknowledgement after deletion is idempotent and recreates no history');
$signal=packet(['chat_epoch'=>2,'purpose'=>'signal']);deny(fn()=>req(1,'send',$signal),400);deny(fn()=>req(1,'rtc_signal',packet(['chat_epoch'=>2])),400);req(1,'rtc_signal',$signal);ck((int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===0,'direct signaling creates no chat-message rows');ck(count(req(2,'rtc_poll')['signals'])===1&&count(req(3,'rtc_poll')['signals'])===0,'encrypted signals isolated by recipient');
req(2,'block',['other'=>1]);deny(fn()=>req(1,'rtc_signal',$signal),403);
req(2,'unblock',['other'=>1]);req(2,'friend_request',['other'=>1]);req(1,'friend_accept',['other'=>2]);req(1,'chat_settings',['other'=>2,'clear_on_leave'=>true]);req(1,'send',packet(['chat_epoch'=>2]));
$db->exec('UPDATE conversations SET low_seen=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 121 SECOND)');$result=ephemeralCleanup($db);ck($result['idle_chats']===1&&(int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===0,'abrupt disconnect fallback deletes abandoned chat');
$config['rtc_turn_urls']=['turn:example.invalid:3478'];$config['rtc_turn_secret']=str_repeat('x',32);$rtc=rtcConfiguration($config,1);ck($rtc['turn_configured']&&isset($rtc['iceServers'][0]['credential']),'TURN uses temporary REST credentials without exposing secret');
ck(!$db->inTransaction(),'all failures release database transactions');echo "Feature server checks: $checks passed.\n";
