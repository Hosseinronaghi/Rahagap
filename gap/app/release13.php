<?php
declare(strict_types=1);
function pushDiagnostic(PDO $db,string $provider,int $code): void {
 query($db,"INSERT INTO app_settings(setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",['push_last_'.$provider,json_encode(['at'=>gmdate('c'),'http'=>$code],JSON_THROW_ON_ERROR)]);
}
function release13Handle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 $uid=(int)$me['id'];
 if($action==='recovery_revoke'){
  $db->beginTransaction();try{$current=query($db,'SELECT auth_version,disabled_at FROM users WHERE id=? FOR UPDATE',[$uid])->fetch();if(!$current||$current['disabled_at']!==null||(int)$current['auth_version']!==(int)$me['auth_version'])fail('نشست تغییر کرده است.',401);
   query($db,'UPDATE users SET recovery_auth_hash=NULL,recovery_cipher=NULL,recovery_salt=NULL,recovery_iv=NULL WHERE id=?',[$uid]);securityEvent($db,$uid,'recovery_revoked');$db->commit();return ['ok'=>true];
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 if($action==='admin_transfer'){
  if($me['role']!=='admin')fail('دسترسی ندارید.',403);$target=positiveId($data['user_id']??null);
  if($target===$uid||($data['confirm']??'')!=='انتقال مدیریت')fail('کاربر مقصد و عبارت انتقال مدیریت را بررسی کنید.');
  $db->beginTransaction();try{
   query($db,'SELECT id FROM registration_lock WHERE id=1 FOR UPDATE');
   $ids=[$uid,$target];sort($ids);$users=[];foreach($ids as $id)$users[$id]=query($db,'SELECT id,role,username,disabled_at,auth_version FROM users WHERE id=? FOR UPDATE',[$id])->fetch();
   if(!$users[$uid]||$users[$uid]['role']!=='admin'||$users[$uid]['disabled_at']!==null||(int)$users[$uid]['auth_version']!==(int)$me['auth_version'])fail('دسترسی مدیریت تغییر کرده است.',403);
   if(!$users[$target]||$users[$target]['disabled_at']!==null||$users[$target]['role']!=='member')fail('مقصد باید یک کاربر فعال عادی باشد.',409);
   if(($data['username']??'')!==$users[$target]['username'])fail('نام کاربری مقصد یکسان نیست.');
   query($db,"UPDATE users SET role='member',auth_version=auth_version+1 WHERE id=?",[$uid]);query($db,"UPDATE users SET role='admin',auth_version=auth_version+1 WHERE id=?",[$target]);
   query($db,'UPDATE invites SET created_by=? WHERE created_by=?',[$target,$uid]);query($db,'UPDATE app_devices SET created_by=? WHERE created_by=?',[$target,$uid]);query($db,'UPDATE app_activation_codes SET created_by=? WHERE created_by=?',[$target,$uid]);
   query($db,'DELETE FROM account_sessions WHERE user_id IN (?,?)',[$uid,$target]);securityEvent($db,$uid,'admin_transferred',(string)$target);securityEvent($db,$target,'admin_received',(string)$uid);$db->commit();
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
  $_SESSION=[];return ['ok'=>true,'login_required'=>true];
 }
 if($action==='notify_diagnostics'){
  $sid=$_SESSION['session_ref'];$keys=webpushKeys();$cron=query($db,"SELECT setting_value FROM app_settings WHERE setting_key='last_maintenance'")->fetchColumn();$attempt=query($db,"SELECT setting_value FROM app_settings WHERE setting_key='last_maintenance_attempt'")->fetchColumn();
  $out=['web_configured'=>(bool)$keys,'native_configured'=>(bool)nativePushConfig($config)&&is_file(dirname(__DIR__).'/firebase-service-account.json'),'web_registered'=>(bool)query($db,'SELECT 1 FROM push_subscriptions WHERE user_id=? AND session_id=?',[$uid,$sid])->fetch(),'native_registered'=>(bool)query($db,'SELECT 1 FROM native_push_subscriptions WHERE user_id=? AND session_id=?',[$uid,$sid])->fetch(),'cron_at'=>$cron?:null,'cron_attempt_at'=>$attempt?:null];
  if($me['role']==='admin')foreach(['web','native']as $p){$v=query($db,'SELECT setting_value FROM app_settings WHERE setting_key=?',['push_last_'.$p])->fetchColumn();$out['last_'.$p]=$v?json_decode($v,true):null;}
  return $out;
 }
 if($action==='push_test'){
  requestLimit($db,'push-test:'.$uid,3,300);query($db,'INSERT INTO wake_jobs(user_id,expires_at) VALUES (?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE))',[$uid]);return ['ok'=>true,'id'=>(int)$db->lastInsertId()];
 }
 return null;
}
// Generic wakes carry no group id/title/text to either provider. Retry state is separate per provider.
function dispatchWakeJobs(PDO $db,array $config,?callable $web=null,?callable $native=null): array {
 $name='raha_wake_'.substr(hash('sha256',(string)$db->query('SELECT DATABASE()')->fetchColumn()),0,30);if((int)query($db,'SELECT GET_LOCK(?,0)',[$name])->fetchColumn()!==1)return ['busy'=>true];
 $count=0;try{
  query($db,'DELETE FROM wake_jobs WHERE expires_at<=UTC_TIMESTAMP()');$vapid=webpushKeys();$access=[];
  foreach(query($db,'SELECT j.* FROM wake_jobs j JOIN (SELECT MAX(id) AS id FROM wake_jobs WHERE available_at<=UTC_TIMESTAMP() GROUP BY user_id,group_id) due ON due.id=j.id ORDER BY j.id LIMIT 20')->fetchAll()as $job){
   if($job['group_id']){$valid=query($db,'SELECT 1 FROM group_members m JOIN group_envelopes e ON e.recipient_id=m.user_id JOIN group_posts p ON p.id=e.post_id LEFT JOIN group_reads r ON r.group_id=m.group_id AND r.user_id=m.user_id WHERE m.group_id=? AND m.user_id=? AND m.accepted=1 AND e.post_id=? AND p.expires_at>UTC_TIMESTAMP() AND p.id>COALESCE(r.read_id,0)',[$job['group_id'],$job['user_id'],$job['post_id']])->fetch();if(!$valid){query($db,'DELETE FROM wake_jobs WHERE id=?',[$job['id']]);continue;}}
   foreach(['web','native']as $provider){if($job[$provider.'_done'])continue;$failed=false;
    $table=$provider==='web'?'push_subscriptions':'native_push_subscriptions';$subs=query($db,"SELECT p.* FROM $table p JOIN account_sessions s ON s.id=p.session_id JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.disabled_at IS NULL LIMIT 10",[$job['user_id']])->fetchAll();
    foreach($subs as $sub){$status=0;try{
     if($provider==='web'){if(!$vapid)throw new RuntimeException('not configured');$status=$web?$web($sub['endpoint'],$vapid):webpushSend($sub['endpoint'],$vapid);}
     else{$payload=['message'=>['token'=>$sub['token'],'data'=>['kind'=>'wake','sound'=>$sub['sound']?'1':'0'],'android'=>['priority'=>'high','ttl'=>'60s','collapse_key'=>'raha-inbox']]];if($native)$status=$native($payload);else{if(!$access)$access=nativePushAccess($config);if(!$access)throw new RuntimeException('not configured');[$status]=nativePushHttp('https://fcm.googleapis.com/v1/projects/'.$access['project'].'/messages:send',json_encode($payload,JSON_THROW_ON_ERROR),['Content-Type: application/json','Authorization: Bearer '.$access['token']]);}}
    }catch(Throwable $e){$status=0;}pushDiagnostic($db,$provider,$status);
     if(in_array($status,[404,410],true))query($db,"DELETE FROM $table WHERE ".($provider==='web'?'id':'token_hash').'=?',[$sub[$provider==='web'?'id':'token_hash']]);elseif($status<200||$status>=300)$failed=true;
    }
    $attempts=(int)$job[$provider.'_attempts']+1;$done=!$failed||$attempts>=4;query($db,"UPDATE wake_jobs SET {$provider}_done=?,{$provider}_attempts=?,available_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 60 SECOND) WHERE id=?",[(int)$done,$attempts,$job['id']]);
   }query($db,'DELETE FROM wake_jobs WHERE user_id=? AND group_id<=>? AND id<?',[$job['user_id'],$job['group_id'],$job['id']]);$count++;
  }query($db,'DELETE FROM wake_jobs WHERE web_done=1 AND native_done=1');
 }finally{query($db,'SELECT RELEASE_LOCK(?)',[$name]);}return ['processed'=>$count];
}
