<?php
declare(strict_types=1);
function engagementHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 $uid=(int)$me['id'];
 if($action==='send_status'){
  $other=positiveId($data['other']??null);$uuid=uuidValue($data['message_uuid']??null);$signature=b64($data,'signature',88,88);
  $row=query($db,'SELECT id,signature FROM messages WHERE sender_id=? AND recipient_id=? AND message_uuid=?',[$uid,$other,$uuid])->fetch();
  if($row&&!hash_equals($row['signature'],$signature))fail('شناسهٔ پیام با بستهٔ دیگر استفاده شده است.',409);
  $deleted=query($db,'SELECT 1 FROM message_deletions WHERE sender_id=? AND recipient_id=? AND message_uuid=?',[$uid,$other,$uuid])->fetch();
  return ['accepted'=>(bool)$row,'deleted'=>(bool)$deleted,'id'=>(int)($row['id']??0)];
 }
 if($action==='typing'){
  $other=positiveId($data['other']??null);if(!is_bool($data['active']??null))fail('وضعیت تایپ معتبر نیست.');
  if(!canSend($db,$uid,$other))fail('دوستی معتبر لازم است.',403);
  if(query($db,'SELECT show_typing FROM account_security WHERE user_id=?',[$uid])->fetchColumn()===0)return ['ok'=>true];
  requestLimit($db,'typing:'.$uid,90,60);
  query($db,'UPDATE account_sessions SET typing_peer=?,typing_at='.($data['active']?'UTC_TIMESTAMP()':'NULL').' WHERE id=? AND user_id=?',[$other,$_SESSION['session_ref'],$uid]);return ['ok'=>true];
 }
 if($action==='chat_notify'){
  $other=positiveId($data['other']??null);peerRecord($db,$me,$other);
  $minutes=$data['minutes']??null;if(!is_int($minutes)||!in_array($minutes,[0,60,480,1440,-1],true))fail('مدت بی‌صداکردن معتبر نیست.');
  $until=$minutes===0?null:($minutes===-1?'9999-12-31 23:59:59':gmdate('Y-m-d H:i:s',time()+$minutes*60));
  query($db,'INSERT INTO chat_preferences(user_id,peer_id,muted_until) VALUES (?,?,?) ON DUPLICATE KEY UPDATE muted_until=VALUES(muted_until)',[$uid,$other,$until]);return ['ok'=>true,'muted_until'=>$until];
 }
 if($action==='push_config'){
  $keys=webpushKeys();return ['enabled'=>isset($keys['public'])&&extension_loaded('curl'),'public_key'=>$keys['public']??''];
 }
 if($action==='push_admin'){
  if($me['role']!=='admin')fail('دسترسی ندارید.',403);
  if(isset($data['subject'])){
   $subject=requiredString($data,'subject',8,254);if(!str_starts_with($subject,'mailto:')||!filter_var(substr($subject,7),FILTER_VALIDATE_EMAIL))fail('ایمیل تماس معتبر لازم است.');
   webpushKeys($subject);
  }
  $keys=webpushKeys();return ['configured'=>isset($keys['public']),'curl'=>extension_loaded('curl'),'subject'=>$keys['subject']??''];
 }
 if($action==='push_subscribe'){
  if(!webpushKeys()||!extension_loaded('curl'))fail('ابتدا مدیر Web Push و افزونهٔ cURL را فعال کند.',503);
  $endpoint=requiredString($data,'endpoint',20,2048);webpushEndpoint($endpoint);
  if(!is_bool($data['sound']??null))fail('تنظیم صدا معتبر نیست.');
  requestLimit($db,'push-subscribe:'.$uid,20,60);
  $hash=hash('sha256',$endpoint);$db->beginTransaction();try{
   query($db,'DELETE FROM push_subscriptions WHERE session_id=? AND endpoint_hash<>?',[$_SESSION['session_ref'],$hash]);
   query($db,'INSERT INTO push_subscriptions(user_id,session_id,endpoint,endpoint_hash,sound) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),session_id=VALUES(session_id),sound=VALUES(sound)',[$uid,$_SESSION['session_ref'],$endpoint,$hash,(int)$data['sound']]);
   $db->commit();
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}return ['ok'=>true];
 }
 if($action==='push_unsubscribe'){
  query($db,'DELETE FROM push_subscriptions WHERE user_id=? AND session_id=?',[$uid,$_SESSION['session_ref']]);return ['ok'=>true];
 }
 return null;
}
function pushStatus(PDO $db,array $me): array {
 $uid=(int)$me['id'];
 $row=query($db,"SELECT m.id,m.sender_id FROM messages m LEFT JOIN dialogs d ON d.user_id=m.recipient_id AND d.peer_id=m.sender_id
 LEFT JOIN chat_preferences p ON p.user_id=m.recipient_id AND p.peer_id=m.sender_id
 JOIN users u ON u.id=m.sender_id
 WHERE m.recipient_id=? AND m.id>COALESCE(d.read_id,0) AND m.expires_at>UTC_TIMESTAMP() AND u.disabled_at IS NULL
 AND (p.muted_until IS NULL OR p.muted_until<=UTC_TIMESTAMP())
 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=m.recipient_id AND b.blocked_id=m.sender_id) OR (b.blocker_id=m.sender_id AND b.blocked_id=m.recipient_id))
 ORDER BY m.id DESC LIMIT 1",[$uid])->fetch();
 $group=query($db,'SELECT p.id,p.group_id FROM group_posts p JOIN group_envelopes e ON e.post_id=p.id JOIN group_members m ON m.group_id=p.group_id AND m.user_id=e.recipient_id LEFT JOIN group_reads r ON r.group_id=p.group_id AND r.user_id=m.user_id WHERE e.recipient_id=? AND m.accepted=1 AND p.sender_id<>? AND p.id>COALESCE(r.read_id,0) AND p.expires_at>UTC_TIMESTAMP() ORDER BY p.id DESC LIMIT 1',[$uid,$uid])->fetch();
 $test=query($db,'SELECT id FROM wake_jobs WHERE user_id=? AND group_id IS NULL AND expires_at>UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1',[$uid])->fetchColumn();
 return ['uid'=>$uid,'message_id'=>(int)($row['id']??$group['id']??$test?:0),'peer_id'=>(int)($row['sender_id']??0),'notification_key'=>$row?'message:'.$row['id']:($group?'group:'.$group['id']:($test?'test:'.$test:''))];
}

function typingVisible(PDO $db,int $peer,int $viewer): bool {
 return (bool)query($db,"SELECT 1 FROM account_sessions s JOIN users u ON u.id=s.user_id JOIN friendships f ON f.low_id=? AND f.high_id=? WHERE s.user_id=? AND s.typing_peer=? AND f.status='accepted' AND u.disabled_at IS NULL AND COALESCE((SELECT show_typing FROM account_security WHERE user_id=s.user_id),1)=1 AND s.typing_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 SECOND) AND s.ready_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 15 SECOND) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=?) OR (b.blocker_id=? AND b.blocked_id=?)) LIMIT 1",[min($peer,$viewer),max($peer,$viewer),$peer,$viewer,$peer,$viewer,$viewer,$peer])->fetch();
}
