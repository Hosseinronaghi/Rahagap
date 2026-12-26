<?php
declare(strict_types=1);
function sessionRecord(PDO $db,array $user): void {
 $uid=(int)$user['id'];
 if(!isset($_SESSION['session_ref'])){
  $_SESSION['session_ref']=bin2hex(random_bytes(16));$_SESSION['session_secret']=bin2hex(random_bytes(32));
  $agent=$_SERVER['HTTP_USER_AGENT']??'';$label=str_contains($agent,'RahaGapAndroid/')?'اپ اندروید':(str_contains($agent,'Android')?'مرورگر اندروید':(str_contains($agent,'iPhone')?'مرورگر آیفون':'مرورگر وب'));
  query($db,'INSERT INTO account_sessions(id,user_id,token_hash,label) VALUES (?,?,?,?)',[$_SESSION['session_ref'],$uid,securityDigest('session',$_SESSION['session_secret']),$label]);
  securityEvent($db,$uid,'new_session',$_SESSION['session_ref']);
 }
 $record=query($db,'SELECT token_hash FROM account_sessions WHERE id=? AND user_id=?',[$_SESSION['session_ref'],$uid])->fetch();
 if(!$record||!hash_equals($record['token_hash'],securityDigest('session',(string)($_SESSION['session_secret']??'')))){unset($_SESSION['uid'],$_SESSION['session_ref'],$_SESSION['session_secret']);fail('نشست لغو شده است؛ دوباره وارد شوید.',401);}
 query($db,'UPDATE account_sessions SET last_seen=UTC_TIMESTAMP() WHERE id=? AND last_seen<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 SECOND)',[$_SESSION['session_ref']]);
}
function presenceTouch(PDO $db,int $uid,bool $ready,int $peer=0): void {
 if(!isset($_SESSION['session_ref']))return;
 query($db,'UPDATE account_sessions SET ready_at='.($ready?'UTC_TIMESTAMP()':'NULL').',peer_id=? WHERE id=? AND user_id=?',[$ready&&$peer>0?$peer:null,$_SESSION['session_ref'],$uid]);
}
function peerPresence(PDO $db,int $peer,int $viewer): array {
 // Only accepted friends get presence. Never expose exact last-seen times or IPs.
 if(query($db,'SELECT show_online FROM account_security WHERE user_id=?',[$peer])->fetchColumn()===0||!canSend($db,$peer,$viewer)||!query($db,'SELECT 1 FROM users WHERE id=? AND disabled_at IS NULL',[$peer])->fetch())return ['online'=>false,'in_chat'=>false,'typing'=>false];
 $rows=query($db,'SELECT peer_id FROM account_sessions WHERE user_id=? AND ready_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 15 SECOND)',[$peer])->fetchAll();
 $typing=query($db,'SELECT 1 FROM account_sessions WHERE COALESCE((SELECT show_typing FROM account_security WHERE user_id=?),1)=1 AND user_id=? AND typing_peer=? AND typing_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 SECOND) AND ready_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 15 SECOND) LIMIT 1',[$peer,$peer,$viewer])->fetch();
 return ['typing'=>(bool)$typing,'online'=>count($rows)>0,'in_chat'=>in_array($viewer,array_map(fn($x)=>(int)$x['peer_id'],$rows),true)];
}
function mutationBytes(string $action,int $uid,int $other,string $uuid,int $epoch): string {
 return json_encode(['raha-gap-action-v1',$action,(string)$uid,(string)$other,$uuid,(string)$epoch],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
}
function verifyMutation(array $me,int $other,string $uuid,int $epoch,string $proof): void {
 $raw=base64_decode($proof,true);if($raw===false||strlen($raw)!==64||!$me['signing_public_key']||openssl_verify(mutationBytes('delete',(int)$me['id'],$other,$uuid,$epoch),ecdsaDer($raw),publicKey($me['signing_public_key'],'ec'),OPENSSL_ALGO_SHA256)!==1)fail('امضای حذف معتبر نیست.',403);
}
function pairSummary(PDO $db,int $a,int $b): void {
 $latest=query($db,'SELECT id,created_at FROM messages WHERE expires_at>UTC_TIMESTAMP() AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) ORDER BY id DESC LIMIT 1',[$a,$b,$b,$a])->fetch();
 foreach([[$a,$b],[$b,$a]] as [$uid,$other]){
  if(!$latest){query($db,'DELETE FROM dialogs WHERE user_id=? AND peer_id=?',[$uid,$other]);continue;}
  $read=(int)(query($db,'SELECT read_id FROM dialogs WHERE user_id=? AND peer_id=?',[$uid,$other])->fetchColumn()?:0);
  $unread=(int)query($db,'SELECT COUNT(*) FROM messages WHERE sender_id=? AND recipient_id=? AND id>? AND expires_at>UTC_TIMESTAMP()',[$other,$uid,$read])->fetchColumn();
  query($db,'UPDATE dialogs SET last_message_id=?,last_at=?,unread_count=? WHERE user_id=? AND peer_id=?',[$latest['id'],$latest['created_at'],$unread,$uid,$other]);
 }
}
function storedExtras(PDO $db,int $uid,int $other,int $after): array {
 $reactions=query($db,'SELECT id,target_uuid,sender_id,recipient_id,envelope FROM message_reactions WHERE id>? AND expires_at>UTC_TIMESTAMP() AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) ORDER BY id LIMIT 100',[$after,$uid,$other,$other,$uid])->fetchAll();
 $deleted=query($db,'SELECT message_uuid,sender_id,recipient_id,chat_epoch,proof FROM message_deletions WHERE expires_at>UTC_TIMESTAMP() AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) LIMIT 1000',[$uid,$other,$other,$uid])->fetchAll();
 $receipt=query($db,'SELECT d.delivered_id,IF(u.show_read_receipts=1,d.read_id,0) AS read_id FROM dialogs d JOIN users u ON u.id=d.user_id WHERE d.user_id=? AND d.peer_id=?',[$other,$uid])->fetch();
 $edits=query($db,'SELECT target_uuid,sender_id,recipient_id,envelope FROM message_edits WHERE expires_at>UTC_TIMESTAMP() AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) LIMIT 1000',[$uid,$other,$other,$uid])->fetchAll();
 return ['edits'=>$edits,'reactions'=>$reactions,'deleted'=>$deleted,'receipt'=>$receipt?:['delivered_id'=>0,'read_id'=>0]];
}
function featuresHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 $uid=(int)$me['id'];
 if($action==='presence_leave'){presenceTouch($db,$uid,false);return ['ok'=>true];}
 if($action==='sessions')return ['sessions'=>query($db,'SELECT id,label,created_at,last_seen,ready_at FROM account_sessions WHERE user_id=? ORDER BY last_seen DESC LIMIT 100',[$uid])->fetchAll(),'current'=>$_SESSION['session_ref']??''];
 if($action==='session_revoke'){
  securityEvent($db,$uid,'session_revoked',(string)($data['session_id']??''));
  $id=requiredString($data,'session_id',32,32);if(!preg_match('/^[a-f0-9]{32}$/D',$id))fail('شناسهٔ نشست معتبر نیست.');
  query($db,'DELETE FROM account_sessions WHERE id=? AND user_id=?',[$id,$uid]);if($id===($_SESSION['session_ref']??''))unset($_SESSION['uid'],$_SESSION['session_ref'],$_SESSION['session_secret']);return ['ok'=>true];
 }
 if($action==='session_revoke_others'){
  $db->beginTransaction();try{
   query($db,'SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
   query($db,'UPDATE users SET auth_version=auth_version+1 WHERE id=?',[$uid]);
   $_SESSION['auth_version']=(int)query($db,'SELECT auth_version FROM users WHERE id=?',[$uid])->fetchColumn();
   query($db,'DELETE FROM account_sessions WHERE user_id=? AND id<>?',[$uid,$_SESSION['session_ref']]);$db->commit();return ['ok'=>true];
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 if($action==='receipt_settings'){
  if(!is_bool($data['enabled']??null))fail('تنظیم معتبر نیست.');query($db,'UPDATE users SET show_read_receipts=? WHERE id=?',[(int)$data['enabled'],$uid]);return ['ok'=>true];
 }
 if($action==='delivered'){
  $other=positiveId($data['other']??null);$id=positiveId($data['id']??null);
  $max=(int)(query($db,'SELECT MAX(id) FROM messages WHERE sender_id=? AND recipient_id=? AND id<=?',[$other,$uid,$id])->fetchColumn()?:0);
  if($max)query($db,'UPDATE dialogs SET delivered_id=GREATEST(delivered_id,?) WHERE user_id=? AND peer_id=?',[$max,$uid,$other]);return ['ok'=>true];
 }
 if($action==='connection_admin'){
  if($me['role']!=='admin')fail('دسترسی ندارید.',403);
  if(array_key_exists('stun_urls',$data)){
   if(!is_array($data['stun_urls'])||count($data['stun_urls'])>4)fail('حداکثر چهار آدرس STUN مجاز است.');
   foreach($data['stun_urls'] as $url)if(!is_string($url)||strlen($url)>180||!preg_match('~^stuns?:[A-Za-z0-9.-]+(?::[0-9]{1,5})?$~D',$url))fail('آدرس STUN معتبر نیست.');
   query($db,"INSERT INTO app_settings(setting_key,setting_value) VALUES ('rtc_stun_urls',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[json_encode(array_values(array_unique($data['stun_urls'])),JSON_THROW_ON_ERROR)]);securityEvent($db,$uid,'connection_admin');
  }
  $value=query($db,"SELECT setting_value FROM app_settings WHERE setting_key='rtc_stun_urls'")->fetchColumn();$urls=$value!==false?json_decode($value,true,8,JSON_THROW_ON_ERROR):($config['rtc_stun_urls']??[]);
  $rtc=rtcConfiguration($config,$uid);return ['stun_urls'=>$urls,'turn_configured'=>$rtc['turn_configured']];
 }
 if(in_array($action,['message_delete','chat_clear','reaction_set'],true)){
  $other=positiveId($data['other']??null);peerRecord($db,$me,$other);requestLimit($db,'message-actions:'.$uid,90,60);
  $db->beginTransaction();try{
   $locked=lockPair($db,$uid,$other);if(!$locked[$uid]||$locked[$uid]['disabled_at']!==null||(int)$locked[$uid]['auth_version']!==(int)$me['auth_version'])fail('نشست منقضی شده است.',401);
   if(!$locked[$other]||$locked[$other]['disabled_at']!==null||!canSend($db,$uid,$other))fail('دوستی معتبر لازم است.',403);
   $room=conversation($db,$uid,$other);
   if($action==='chat_clear'){clearConversation($db,$uid,$other);$next=conversation($db,$uid,$other);$db->commit();return ['room'=>$next];}
   $uuid=uuidValue($data['target_uuid']??null);
   $target=query($db,'SELECT id,sender_id,recipient_id,attachment_id,expires_at,chat_epoch FROM messages WHERE message_uuid=? AND expires_at>UTC_TIMESTAMP() AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) FOR UPDATE',[$uuid,$uid,$other,$other,$uid])->fetch();
   if($action==='message_delete'){
    $proof=b64($data,'proof',88,88);$epoch=positiveId($data['chat_epoch']??null);verifyMutation($me,$other,$uuid,$epoch,$proof);
    if(!$target){$deleted=query($db,'SELECT sender_id,proof FROM message_deletions WHERE message_uuid=?',[$uuid])->fetch();if($deleted&&(int)$deleted['sender_id']===$uid&&hash_equals($deleted['proof'],$proof)){$db->commit();return ['ok'=>true];}fail('پیام منقضی یا حذف شده است.',404);}
    if((int)$target['sender_id']!==$uid)fail('فقط پیام خودتان را می‌توانید برای دو طرف حذف کنید.',403);
    if($epoch!==(int)$room['generation']||$epoch!==(int)$target['chat_epoch'])fail('گفتگو تغییر کرده است.',409);
    query($db,'INSERT INTO message_deletions(message_uuid,sender_id,recipient_id,chat_epoch,proof,expires_at) VALUES (?,?,?,?,?,?)',[$uuid,$uid,$other,$epoch,$proof,$target['expires_at']]);
    query($db,'DELETE FROM message_reactions WHERE target_uuid=? AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))',[$uuid,$uid,$other,$other,$uid]);
    query($db,'DELETE FROM messages WHERE id=?',[$target['id']]);if($target['attachment_id'])query($db,'DELETE FROM attachments WHERE id=?',[$target['attachment_id']]);pairSummary($db,$uid,$other);
   }else{
    if(!$target)fail('پیام منقضی یا حذف شده است.',404);
    $row=messageV3($db,$me,$other,$data);if($row['purpose']!=='control'||$row['attachment_id']!==''||$row['chat_epoch']!==(int)$room['generation']||strtotime($row['expires_at'])>strtotime($target['expires_at'].' UTC')+1)fail('بستهٔ واکنش معتبر نیست.');
    $old=query($db,'SELECT client_stamp,envelope FROM message_reactions WHERE sender_id=? AND target_uuid=?',[$uid,$uuid])->fetch();
    $envelope=json_encode($row,JSON_THROW_ON_ERROR);
    if($old&&$old['client_stamp']>=$row['client_sent_at']){if($old['envelope']!==$envelope)fail('واکنش قدیمی دوباره اعمال نشد.',409);}
    else query($db,'INSERT INTO message_reactions(target_uuid,sender_id,recipient_id,envelope,expires_at,client_stamp) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=VALUES(id),envelope=VALUES(envelope),expires_at=VALUES(expires_at),client_stamp=VALUES(client_stamp)',[$uuid,$uid,$other,$envelope,$target['expires_at'],$row['client_sent_at']]);
   }
   $db->commit();return ['ok'=>true];
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 return null;
}
