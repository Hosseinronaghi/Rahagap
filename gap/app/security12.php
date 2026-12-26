<?php
declare(strict_types=1);
function securityEvent(PDO $db,int $uid,string $action,?string $target=null): void {
 query($db,'INSERT INTO security_events(user_id,action,target_id) VALUES (?,?,?)',[$uid,$action,$target]);
}
function asciiDigits(string $value): string {
 return strtr($value,['۰'=>'0','۱'=>'1','۲'=>'2','۳'=>'3','۴'=>'4','۵'=>'5','۶'=>'6','۷'=>'7','۸'=>'8','۹'=>'9','٠'=>'0','١'=>'1','٢'=>'2','٣'=>'3','٤'=>'4','٥'=>'5','٦'=>'6','٧'=>'7','٨'=>'8','٩'=>'9']);
}
function base32Secret(string $bytes): string {
 $out='';$bits=0;$value=0;$alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 foreach(unpack('C*',$bytes) as $byte){$value=($value<<8)|$byte;$bits+=8;while($bits>=5){$bits-=5;$out.=$alphabet[($value>>$bits)&31];}$value&=(1<<$bits)-1;}
 if($bits)$out.=$alphabet[($value<<(5-$bits))&31];return $out;
}
function totpCode(string $secret,int $step,int $digits=6,string $algorithm='sha1'): string {
 $mac=hash_hmac($algorithm,pack('N2',intdiv($step,4294967296),$step%4294967296),$secret,true);$offset=ord(substr($mac,-1))&15;
 $value=unpack('N',substr($mac,$offset,4))[1]&0x7fffffff;return str_pad((string)($value%(10**$digits)),$digits,'0',STR_PAD_LEFT);
}
function totpSeal(string $value): string {
 $key=hash_hmac('sha256','raha-totp-key-v1',hex2bin(securitySecrets()['rate']),true);$iv=random_bytes(12);$tag='';
 $cipher=openssl_encrypt($value,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,'raha-totp-v1');if($cipher===false)throw new RuntimeException('TOTP encryption');return base64_encode($iv.$tag.$cipher);
}
function totpOpen(string $value): string {
 $raw=base64_decode($value,true);if($raw===false||strlen($raw)<29)throw new RuntimeException('TOTP record');
 $key=hash_hmac('sha256','raha-totp-key-v1',hex2bin(securitySecrets()['rate']),true);
 $clear=openssl_decrypt(substr($raw,28),'aes-256-gcm',$key,OPENSSL_RAW_DATA,substr($raw,0,12),substr($raw,12,16),'raha-totp-v1');
 if($clear===false)fail('کلید ورود دومرحله‌ای قابل خواندن نیست؛ فایل secrets.json اصلی را بازیابی کنید.',503);return $clear;
}
// Caller owns transaction and locks this row. Every successful code is consumed atomically.
function consumeFactor(PDO $db,int $uid,string $code): void {
 $row=query($db,'SELECT totp_cipher,last_step,recovery_hashes FROM account_security WHERE user_id=? FOR UPDATE',[$uid])->fetch();
 if(!$row||!$row['totp_cipher'])return;
 $code=strtoupper(preg_replace('/[\s-]+/u','',asciiDigits($code)));
 if(preg_match('/^[0-9]{6}$/D',$code)){
  $step=intdiv(time(),30);$secret=totpOpen($row['totp_cipher']);
  foreach([$step,$step-1,$step+1]as $candidate)if($candidate>(int)$row['last_step']&&hash_equals(totpCode($secret,$candidate),$code)){
   query($db,'UPDATE account_security SET last_step=? WHERE user_id=?',[$candidate,$uid]);return;
  }
 }elseif(preg_match('/^[A-F0-9]{16}$/D',$code)){
  $hashes=json_decode($row['recovery_hashes']??'[]',true,16,JSON_THROW_ON_ERROR);$digest=securityDigest('mfa-recovery',$uid.':'.$code);
  foreach($hashes as $i=>$hash)if(hash_equals($hash,$digest)){unset($hashes[$i]);query($db,'UPDATE account_security SET recovery_hashes=? WHERE user_id=?',[json_encode(array_values($hashes),JSON_THROW_ON_ERROR),$uid]);return;}
 }
 fail('کد دومرحله‌ای نادرست، مصرف‌شده یا منقضی است.',403);
}
function verifyPassword(PDO $db,array $me,array $data): void {
 requestLimit($db,'reauth:'.$me['id'],10,900);$password=requiredString($data,'password',1,256);
 $row=query($db,'SELECT password_hash,auth_version,disabled_at FROM users WHERE id=?',[$me['id']])->fetch();
 if(!$row||$row['disabled_at']!==null||(int)$row['auth_version']!==(int)$me['auth_version']||!password_verify($password,$row['password_hash']))fail('گذرواژهٔ ورود درست نیست.',403);
}
function security12Login(PDO $db,array $data): array {
 requestLimit($db,'mfa-login:'.($_SERVER['REMOTE_ADDR']??'unknown'),20,900);
 $p=$_SESSION['mfa_pending']??null;
 if(!$p||$p['expires']<time()||$p['attempts']>=5){unset($_SESSION['mfa_pending']);fail('درخواست ورود منقضی است؛ دوباره رمز ورود را وارد کنید.',401);}
 $_SESSION['mfa_pending']['attempts']++;
 $db->beginTransaction();try{
  $user=query($db,'SELECT auth_version,disabled_at FROM users WHERE id=? FOR UPDATE',[$p['uid']])->fetch();
  if(!$user||$user['disabled_at']!==null||(int)$user['auth_version']!==$p['version'])fail('حساب تغییر کرده است؛ دوباره وارد شوید.',401);
  consumeFactor($db,$p['uid'],requiredString($data,'code',1,80));$db->commit();
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 unset($_SESSION['mfa_pending']);startAccount($p['uid'],$p['version']);return ['user'=>identity($db,true)];
}
function security12Handle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 $uid=(int)$me['id'];
 if($action==='admin_bulk_delete'){
  if($me['role']!=='admin')fail('دسترسی ندارید.',403);
  if(($data['confirm']??null)!=='حذف')fail('برای تأیید عبارت حذف را وارد کنید.');
  $kind=$data['kind']??null;$ids=$data['ids']??null;
  if(!in_array($kind,['user','invite'],true)||!is_array($ids)||count($ids)<1||count($ids)>20)fail('یک تا بیست مورد را انتخاب کنید.');
  $ids=array_unique(array_map('positiveId',$ids));$password=requiredString($data,'password',8,256);$results=[];
  foreach($ids as $id){try{
   $confirm=$kind==='user'?query($db,'SELECT username FROM users WHERE id=?',[$id])->fetchColumn():(string)$id;
   if($confirm===false)fail('مورد پیدا نشد.',404);
   adminDelete($db,$kind==='user'?'admin_delete_user':'admin_delete_invite',['password'=>$password,'confirm'=>$confirm,($kind==='user'?'user_id':'invite_id')=>$id],$me);
   $results[]=['id'=>$id,'ok'=>true];
  }catch(ApiError $e){$results[]=['id'=>$id,'ok'=>false,'error'=>$e->getMessage()];}}
  return ['results'=>$results];
 }
 if($action==='message_edit'){
  requestLimit($db,'edits:'.$uid,30,60);$other=positiveId($data['other']??null);$target=uuidValue($data['target']??null);$envelope=messageV3($db,$me,$other,$data);
  if($envelope['purpose']!=='control'||$envelope['attachment_id']!=='')fail('بستهٔ ویرایش معتبر نیست.');
  $db->beginTransaction();try{
   $locked=lockPair($db,$uid,$other);if(!$locked[$uid]||(int)$locked[$uid]['auth_version']!==(int)$me['auth_version']||$locked[$uid]['disabled_at']!==null||!canSend($db,$uid,$other))fail('دسترسی گفتگو تغییر کرده است.',403);
   $original=query($db,'SELECT attachment_id,expires_at,chat_epoch,client_sent_at FROM messages WHERE message_uuid=? AND sender_id=? AND recipient_id=? FOR UPDATE',[$target,$uid,$other])->fetch();
   if(!$original||$original['attachment_id']||strtotime($original['expires_at'].' UTC')<=time()||time()-strtotime($original['client_sent_at'])>900)fail('ویرایش فقط تا ۱۵ دقیقه و پیش از حذف یا انقضا ممکن است.',409);
   if($envelope['chat_epoch']!==(int)$original['chat_epoch']||strtotime($envelope['expires_at'])>strtotime($original['expires_at'].' UTC'))fail('زمان و نسل ویرایش معتبر نیست.',409);
   $old=query($db,'SELECT client_stamp FROM message_edits WHERE target_uuid=?',[$target])->fetchColumn();
   if($old!==false&&strcmp($envelope['client_sent_at'],$old)<=0)fail('ویرایش قدیمی یا تکراری است.',409);
   query($db,'INSERT INTO message_edits(target_uuid,sender_id,recipient_id,envelope,expires_at,client_stamp) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE envelope=VALUES(envelope),client_stamp=VALUES(client_stamp)',[$target,$uid,$other,json_encode($envelope,JSON_THROW_ON_ERROR),$original['expires_at'],$envelope['client_sent_at']]);
   $db->commit();return ['ok'=>true];
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 if($action==='security_status'){
  $s=query($db,'SELECT totp_cipher,show_online,show_typing FROM account_security WHERE user_id=?',[$uid])->fetch();
  return ['current'=>$_SESSION['session_ref']??'', 'mfa'=>(bool)($s['totp_cipher']??null),'show_online'=>(bool)($s['show_online']??1),'show_typing'=>(bool)($s['show_typing']??1),'events'=>query($db,'SELECT id,action,target_id,created_at FROM security_events WHERE user_id=? ORDER BY id DESC LIMIT 30',[$uid])->fetchAll()];
 }
 if($action==='reauth'){
  verifyPassword($db,$me,$data);$db->beginTransaction();try{consumeFactor($db,$uid,(string)($data['code']??''));$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
  $_SESSION['reauth_at']=time();return ['ok'=>true];
 }
 if($action==='mfa_setup'){
  verifyPassword($db,$me,$data);
  if(query($db,'SELECT totp_cipher FROM account_security WHERE user_id=?',[$uid])->fetchColumn())fail('ابتدا دومرحله‌ای فعلی را غیرفعال کنید.',409);
  $secret=random_bytes(20);$_SESSION['mfa_setup']=['secret'=>base64_encode($secret),'expires'=>time()+300];
  $b32=base32Secret($secret);$label=rawurlencode('RahaGap:'.$me['username']);return ['secret'=>$b32,'uri'=>'otpauth://totp/'.$label.'?secret='.$b32.'&issuer=RahaGap&algorithm=SHA1&digits=6&period=30'];
 }
 if($action==='mfa_enable'){
  $pending=$_SESSION['mfa_setup']??null;if(!$pending||$pending['expires']<time())fail('درخواست راه‌اندازی منقضی شده است.',409);
  requestLimit($db,'mfa-enable:'.$uid,5,300);$code=asciiDigits(requiredString($data,'code',6,24));$secret=base64_decode($pending['secret'],true);$step=intdiv(time(),30);$match=null;
  foreach([$step,$step-1,$step+1] as $s)if(hash_equals(totpCode($secret,$s),$code)){$match=$s;break;}if($match===null)fail('کد رمزساز درست نیست.',403);
  $codes=[];$hashes=[];for($i=0;$i<8;$i++){$c=strtoupper(bin2hex(random_bytes(8)));$codes[]=implode('-',str_split($c,4));$hashes[]=securityDigest('mfa-recovery',$uid.':'.$c);}
  $db->beginTransaction();try{
   query($db,'SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
   query($db,'INSERT IGNORE INTO account_security(user_id) VALUES (?)',[$uid]);
   if(query($db,'SELECT totp_cipher FROM account_security WHERE user_id=? FOR UPDATE',[$uid])->fetchColumn())fail('دومرحله‌ای قبلاً فعال شده است.',409);
   query($db,'UPDATE account_security SET totp_cipher=?,last_step=?,recovery_hashes=? WHERE user_id=?',[totpSeal($secret),$match,json_encode($hashes,JSON_THROW_ON_ERROR),$uid]);
   query($db,'UPDATE users SET auth_version=auth_version+1 WHERE id=?',[$uid]);$_SESSION['auth_version']=(int)$me['auth_version']+1;
   query($db,'DELETE FROM account_sessions WHERE user_id=? AND id<>?',[$uid,$_SESSION['session_ref']]);securityEvent($db,$uid,'mfa_enabled');$db->commit();
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
  unset($_SESSION['mfa_setup']);return ['codes'=>$codes,'user'=>identity($db,true)];
 }
 if($action==='mfa_disable'){
  verifyPassword($db,$me,$data);$db->beginTransaction();try{
   query($db,'SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);consumeFactor($db,$uid,requiredString($data,'code',1,80));
   query($db,'UPDATE account_security SET totp_cipher=NULL,last_step=-1,recovery_hashes=NULL WHERE user_id=?',[$uid]);
   query($db,'UPDATE users SET auth_version=auth_version+1 WHERE id=?',[$uid]);$_SESSION['auth_version']=(int)$me['auth_version']+1;
   query($db,'DELETE FROM account_sessions WHERE user_id=? AND id<>?',[$uid,$_SESSION['session_ref']]);securityEvent($db,$uid,'mfa_disabled');$db->commit();
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}return ['ok'=>true,'user'=>identity($db,true)];
 }
 if($action==='privacy_settings'){
  foreach(['show_online','show_typing']as $field)if(!is_bool($data[$field]??null))fail('تنظیم معتبر نیست.');
  query($db,'INSERT INTO account_security(user_id,show_online,show_typing) VALUES (?,?,?) ON DUPLICATE KEY UPDATE show_online=VALUES(show_online),show_typing=VALUES(show_typing)',[$uid,(int)$data['show_online'],(int)$data['show_typing']]);
  if(!$data['show_typing'])query($db,'UPDATE account_sessions SET typing_at=NULL WHERE user_id=?',[$uid]);return ['ok'=>true];
 }
 if($action==='session_label'){
  $id=requiredString($data,'session_id',32,32);$label=displayName($data['label']??'');if($label==='')fail('نام دستگاه خالی است.');
  query($db,'UPDATE account_sessions SET label=? WHERE id=? AND user_id=?',[$label,$id,$uid]);return ['ok'=>true];
 }
 if($action==='admin_health'){
  if($me['role']!=='admin')fail('دسترسی ندارید.',403);
  $get=fn($key)=>query($db,'SELECT setting_value FROM app_settings WHERE setting_key=?',[$key])->fetchColumn();
  return ['version'=>RAHA_VERSION,'schema'=>$get('schema_version'),'php'=>PHP_VERSION,'zip'=>class_exists('ZipArchive'),'curl'=>extension_loaded('curl'),'cron_at'=>$get('last_maintenance')?:null,'push_jobs'=>(int)$db->query('SELECT COUNT(*) FROM push_jobs')->fetchColumn(),'users'=>(int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn(),'file_bytes'=>(int)$db->query('SELECT COALESCE(SUM(COALESCE(u.cipher_size,OCTET_LENGTH(a.cipher))),0) FROM attachments a LEFT JOIN file_uploads u ON u.id=a.id')->fetchColumn(),'pending_files'=>(int)$db->query('SELECT COUNT(*) FROM file_uploads WHERE complete=0')->fetchColumn(),'events'=>query($db,'SELECT id,user_id,action,target_id,created_at FROM security_events ORDER BY id DESC LIMIT 100')->fetchAll()];
 }
 return null;
}
