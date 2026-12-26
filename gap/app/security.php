<?php
declare(strict_types=1);
// Only outside public_html. Never ship this generated file, write it to logs, or store it in SQL.
function securitySecrets(bool $create=false): array {
 $path=dirname(__DIR__).'/secrets.json';
 if(!is_file($path)&&$create){
  $lock=fopen(dirname(__DIR__).'/secrets.lock','c');if(!$lock||!flock($lock,LOCK_EX))fail('ساخت کلید محرمانه ممکن نیست.',503);
  try{if(!is_file($path)){
   $temp=$path.'.'.bin2hex(random_bytes(8));$payload=json_encode(['v'=>1,'invite'=>bin2hex(random_bytes(32)),'rate'=>bin2hex(random_bytes(32))],JSON_THROW_ON_ERROR);
   $file=fopen($temp,'x');if(!$file)fail('پوشه خصوصی gap باید برای ساخت secrets.json قابل نوشتن باشد.',503);
   try{if(!chmod($temp,0600)||fwrite($file,$payload)!==strlen($payload)||!fflush($file))fail('ذخیره کلید محرمانه کامل نشد.',503);}finally{fclose($file);}
   if(!rename($temp,$path))fail('ثبت کلید محرمانه کامل نشد.',503);
  }}finally{flock($lock,LOCK_UN);fclose($lock);}
 }
 $raw=is_file($path)?file_get_contents($path):false;
 if(!$raw)fail('فایل خصوصی secrets.json موجود نیست؛ نصب یا ارتقا را تکمیل کنید.',503);
 try{$data=json_decode($raw,true,8,JSON_THROW_ON_ERROR);}catch(JsonException $e){fail('فایل secrets.json آسیب دیده است؛ نسخه اصلی را بازیابی کنید.',503);}
 foreach(['invite','rate'] as $field)if(!isset($data[$field])||!is_string($data[$field])||!preg_match('/^[a-f0-9]{64}$/D',$data[$field]))fail('کلید محرمانه معتبر نیست؛ فایل اصلی secrets.json را بازیابی کنید.',503);
 return $data;
}
function securityDigest(string $domain,string $value): string {
 $keys=securitySecrets();$key=hex2bin($keys[$domain==='invite'?'invite':'rate']);
 return hash_hmac('sha256',$domain."\0".$value,$key);
}
function migrateVault(PDO $db,array $data,array $me): array {
 if((int)$me['vault_version']===1)fail('صندوق قبلاً ارتقا یافته است.',409);
 requestLimit($db,'vault-migrate:'.$me['id'],5,900);
 $password=requiredString($data,'password',1,256);
 $private=b64($data,'encrypted_private_key',1500,4500);$salt=b64($data,'key_salt',24,24);$iv=b64($data,'key_iv',16,16);
 $sign=b64($data,'encrypted_signing_key',100,1000);$siv=b64($data,'signing_iv',16,16);$recovery=recoveryBundle($data);
 if(strlen(base64_decode($salt))!==16||strlen(base64_decode($iv))!==12||strlen(base64_decode($siv))!==12)fail('بسته صندوق معتبر نیست.');
 $fields=['raha-vault-migrate-v1',(string)$me['id'],(int)$me['auth_version'],hash('sha256',$password),$private,$salt,$iv,$sign,$siv,$data['recovery_auth_token'],$data['recovery_cipher'],$data['recovery_salt'],$data['recovery_iv']];
 $proof=base64_decode(b64($data,'proof',88,88),true);
 if(!$me['signing_public_key']||openssl_verify(json_encode($fields,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR),ecdsaDer($proof),publicKey($me['signing_public_key'],'ec'),OPENSSL_ALGO_SHA256)!==1)fail('اثبات مالکیت صندوق معتبر نیست.',403);
 $db->beginTransaction();try{
  $row=query($db,'SELECT password_hash,auth_version,vault_version,disabled_at,key_salt,encrypted_private_key,recovery_auth_hash FROM users WHERE id=? FOR UPDATE',[$me['id']])->fetch();
  if(!$row||$row['disabled_at']!==null||(int)$row['auth_version']!==(int)$me['auth_version']||(int)$row['vault_version']!==0)fail('وضعیت حساب تغییر کرده است؛ دوباره وارد شوید.',409);
  if(!password_verify($password,$row['password_hash']))fail('رمز ورود درست نیست.',403);
  if(hash_equals($row['key_salt'],$salt)||hash_equals($row['encrypted_private_key'],$private)||hash_equals((string)$row['recovery_auth_hash'],$recovery[0]))fail('صندوق و کد بازیابی باید تازه ساخته شوند.');
  query($db,'UPDATE users SET encrypted_private_key=?,key_salt=?,key_iv=?,encrypted_signing_key=?,signing_iv=?,recovery_auth_hash=?,recovery_cipher=?,recovery_salt=?,recovery_iv=?,vault_version=1,auth_version=auth_version+1 WHERE id=?',[$private,$salt,$iv,$sign,$siv,...$recovery,$me['id']]);$db->commit();
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 startAccount((int)$me['id'],(int)$me['auth_version']+1);return ['user'=>identity($db,true)];
}
