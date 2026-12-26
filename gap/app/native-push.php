<?php
declare(strict_types=1);
function nativePushConfig(array $config): array {
 $public=$config['firebase_android']??[];
 foreach(['project_id','app_id','api_key','sender_id']as $key)if(!isset($public[$key])||!is_string($public[$key])||strlen($public[$key])<3||strlen($public[$key])>200)return [];
 if(!preg_match('/^[a-z][a-z0-9-]{4,62}$/D',$public['project_id'])||!preg_match('/^[0-9]+$/D',$public['sender_id']))return [];
 return array_intersect_key($public,array_flip(['project_id','app_id','api_key','sender_id']));
}
function nativePushHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 if($action==='native_push_config')return ['configured'=>(bool)nativePushConfig($config)&&is_file(dirname(__DIR__).'/firebase-service-account.json')&&extension_loaded('curl'),'config'=>nativePushConfig($config)];
 if($action==='native_push_register'){
  if(!nativePushConfig($config))fail('مدیر باید تنظیم اعلان اندروید را تکمیل کند.',503);
  requestLimit($db,'native-push:'.$me['id'],20,60);$token=requiredString($data,'token',20,512);
  if(!preg_match('/^[A-Za-z0-9_:\-]+$/D',$token)||!is_bool($data['sound']??null))fail('توکن یا تنظیم اعلان معتبر نیست.');
  $hash=hash('sha256',$token);$db->beginTransaction();try{
   query($db,'SELECT id FROM users WHERE id=? FOR UPDATE',[$me['id']]);
   query($db,'DELETE FROM native_push_subscriptions WHERE session_id=? AND token_hash<>?',[$_SESSION['session_ref'],$hash]);
   if(!query($db,'SELECT 1 FROM native_push_subscriptions WHERE token_hash=? AND user_id=?',[$hash,$me['id']])->fetch()&&(int)query($db,'SELECT COUNT(*) FROM native_push_subscriptions WHERE user_id=?',[$me['id']])->fetchColumn()>=10)fail('حداکثر ده دستگاه اعلان برای هر حساب مجاز است.',429);
   query($db,'INSERT INTO native_push_subscriptions(token_hash,token,user_id,session_id,sound) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),session_id=VALUES(session_id),sound=VALUES(sound)',[$hash,$token,$me['id'],$_SESSION['session_ref'],(int)$data['sound']]);$db->commit();return ['ok'=>true];
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 if($action==='native_push_remove'){query($db,'DELETE FROM native_push_subscriptions WHERE user_id=? AND session_id=?',[$me['id'],$_SESSION['session_ref']]);return ['ok'=>true];}
 return null;
}
// Fixed Google endpoints only; service-account JSON lives outside public_html and is never returned.
function nativePushHttp(string $url,string $body,array $headers): array {
 if(!preg_match('~^https://(?:oauth2\.googleapis\.com/token|fcm\.googleapis\.com/v1/projects/[a-z0-9-]+/messages:send)$~D',$url))throw new RuntimeException('Invalid FCM endpoint');
 $c=curl_init($url);curl_setopt_array($c,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>$body,CURLOPT_HTTPHEADER=>$headers,CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>8,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2]);
 try{$raw=curl_exec($c);return [(int)curl_getinfo($c,CURLINFO_HTTP_CODE),$raw===false?'':$raw];}finally{curl_close($c);}
}
function nativePushAccess(array $config): array {
 $public=nativePushConfig($config);if(!$public||!extension_loaded('curl'))return [];
 $path=dirname(__DIR__).'/firebase-service-account.json';if(!is_file($path))return [];$s=json_decode(file_get_contents($path),true,16,JSON_THROW_ON_ERROR);
 if(($s['project_id']??null)!==$public['project_id']||!filter_var($s['client_email']??'',FILTER_VALIDATE_EMAIL))throw new RuntimeException('FCM project mismatch');
 $now=time();$header=webpushB64('{"alg":"RS256","typ":"JWT"}');$claims=webpushB64(json_encode(['iss'=>$s['client_email'],'scope'=>'https://www.googleapis.com/auth/firebase.messaging','aud'=>'https://oauth2.googleapis.com/token','iat'=>$now,'exp'=>$now+3600],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));$input=$header.'.'.$claims;
 if(!openssl_sign($input,$signature,$s['private_key']??'',OPENSSL_ALGO_SHA256))throw new RuntimeException('FCM signing failed');
 [$status,$raw]=nativePushHttp('https://oauth2.googleapis.com/token',http_build_query(['grant_type'=>'urn:ietf:params:oauth:grant-type:jwt-bearer','assertion'=>$input.'.'.webpushB64($signature)]),['Content-Type: application/x-www-form-urlencoded']);
 $body=json_decode($raw,true);if($status!==200||empty($body['access_token']))throw new RuntimeException('FCM authorization failed');return ['project'=>$public['project_id'],'token'=>$body['access_token']];
}
function dispatchNativePush(PDO $db,array $config,?callable $transport=null): array {
 if(!$transport){$access=nativePushAccess($config);if(!$access)return ['configured'=>false,'sent'=>0];}else $access=[];
 $lock='raha_native_push_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,30);
 if((int)query($db,'SELECT GET_LOCK(?,0)',[$lock])->fetchColumn()!==1)return ['busy'=>true];$sent=0;$failed=0;
 try{
  $jobs=$db->query('SELECT j.*,m.expires_at FROM native_push_jobs j JOIN (SELECT MAX(message_id) AS message_id FROM native_push_jobs WHERE available_at<=UTC_TIMESTAMP() GROUP BY user_id,peer_id) due ON due.message_id=j.message_id JOIN messages m ON m.id=j.message_id ORDER BY j.message_id LIMIT 20')->fetchAll();
  foreach($jobs as $job){$uid=(int)$job['user_id'];$peer=(int)$job['peer_id'];$id=(int)$job['message_id'];
   $read=(int)(query($db,'SELECT read_id FROM dialogs WHERE user_id=? AND peer_id=?',[$uid,$peer])->fetchColumn()?:0);$mute=query($db,'SELECT 1 FROM chat_preferences WHERE user_id=? AND peer_id=? AND muted_until>UTC_TIMESTAMP()',[$uid,$peer])->fetch();
   if($read>=$id||$mute||strtotime($job['expires_at'].' UTC')<=time()||!canSend($db,$uid,$peer)){query($db,'DELETE FROM native_push_jobs WHERE message_id=?',[$id]);continue;}
   $subs=query($db,'SELECT p.*,s.ready_at,s.peer_id FROM native_push_subscriptions p JOIN account_sessions s ON s.id=p.session_id JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.disabled_at IS NULL LIMIT 10',[$uid])->fetchAll();$retry=false;
   foreach($subs as $sub){if($sub['ready_at']&&strtotime($sub['ready_at'].' UTC')>time()-15&&(int)$sub['peer_id']===$peer)continue;
    $payload=['message'=>['token'=>$sub['token'],'data'=>['kind'=>'wake','sound'=>$sub['sound']?'1':'0'],'android'=>['priority'=>'high','ttl'=>'60s','collapse_key'=>'raha-inbox']]];
    try{if($transport)$status=$transport($payload);else{[$status]=nativePushHttp('https://fcm.googleapis.com/v1/projects/'.$access['project'].'/messages:send',json_encode($payload,JSON_THROW_ON_ERROR),['Content-Type: application/json','Authorization: Bearer '.$access['token']]);}}catch(Throwable $e){$status=0;}
    pushDiagnostic($db,'native',$status);
    if($status===404)query($db,'DELETE FROM native_push_subscriptions WHERE token_hash=?',[$sub['token_hash']]);elseif($status>=200&&$status<300)$sent++;else $retry=true;
   }
   if($retry&&(int)$job['attempts']<3){query($db,'UPDATE native_push_jobs SET attempts=attempts+1,available_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 60 SECOND) WHERE message_id=?',[$id]);$failed++;}else query($db,'DELETE FROM native_push_jobs WHERE user_id=? AND peer_id=? AND message_id<=?',[$uid,$peer,$id]);
  }
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$lock]);}return ['configured'=>true,'sent'=>$sent,'retry'=>$failed];
}
