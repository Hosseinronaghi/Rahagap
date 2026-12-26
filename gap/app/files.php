<?php
declare(strict_types=1);
const FILE_MAX_BYTES=20971520;
const FILE_PART_BYTES=262144;
function fileHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 if(!in_array($action,['file_begin','file_part','file_finish','file_cancel','file_manifest','file_chunk'],true))return null;
 $uid=(int)$me['id'];$id=uuidValue($data['file_id']??null);
 if($action==='file_manifest'||$action==='file_chunk'){
  $upload=query($db,'SELECT u.* FROM file_uploads u JOIN attachments a ON a.id=u.id JOIN messages m ON m.attachment_id=a.id WHERE a.id=? AND u.complete=1 AND a.expires_at>UTC_TIMESTAMP() AND m.expires_at>UTC_TIMESTAMP() AND (m.sender_id=? OR m.recipient_id=?)',[$id,$uid,$uid])->fetch();
  if(!$upload)$upload=query($db,'SELECT u.* FROM file_uploads u JOIN attachments a ON a.id=u.id JOIN group_files f ON f.file_id=a.id JOIN group_posts p ON p.id=f.post_id JOIN group_envelopes e ON e.post_id=p.id JOIN group_members m ON m.group_id=p.group_id AND m.user_id=e.recipient_id WHERE a.id=? AND u.complete=1 AND a.expires_at>UTC_TIMESTAMP() AND p.expires_at>UTC_TIMESTAMP() AND e.recipient_id=? AND m.accepted=1',[$id,$uid])->fetch();
  if(!$upload)fail('فایل منقضی، حذف‌شده یا در دسترس نیست.',404);
  if($action==='file_manifest')return ['size'=>(int)$upload['cipher_size'],'digest'=>$upload['digest'],'parts'=>(int)ceil($upload['cipher_size']/FILE_PART_BYTES)];
  $part=$data['part']??null;if(!is_int($part)||$part<0||$part>=ceil($upload['cipher_size']/FILE_PART_BYTES))fail('شماره بخش معتبر نیست.');
  return ['cipher'=>base64_encode(query($db,'SELECT cipher FROM file_chunks WHERE file_id=? AND part=?',[$id,$part])->fetchColumn())];
 }
 if($action==='file_begin')requestLimit($db,'file-begin:'.$uid,20,3600);
 $db->beginTransaction();try{
  if($action==='file_begin'){
   $group=null;if(isset($data['group_id'])){
    $group=query($db,'SELECT g.* FROM chat_groups g JOIN group_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=? AND m.accepted=1 FOR UPDATE',[positiveId($data['group_id']),$uid])->fetch();if(!$group)fail('گروه در دسترس نیست.',403);$other=$uid;$locked=[$uid=>query($db,'SELECT id,disabled_at,auth_version FROM users WHERE id=? FOR UPDATE',[$uid])->fetch()];
   }else{$other=positiveId($data['other']??null);$locked=lockPair($db,$uid,$other);}
   if(!$locked[$uid]||$locked[$uid]['disabled_at']!==null||(int)$locked[$uid]['auth_version']!==(int)$me['auth_version'])fail('نشست تغییر کرده است.',401);
   if(!$group&&(!$locked[$other]||$locked[$other]['disabled_at']!==null||!canSend($db,$uid,$other)))fail('دوستی معتبر لازم است.',403);
   $size=$data['size']??null;$digest=$data['digest']??'';$epoch=positiveId($data['chat_epoch']??null);
   if(!is_int($size)||$size<17||$size>FILE_MAX_BYTES+16)fail('حداکثر حجم فایل ۲۰ مگابایت است.',413);
   if(!is_string($digest)||!preg_match('/^[a-f0-9]{64}$/D',$digest))fail('اثر فایل معتبر نیست.');
   if(($group?(int)$group['generation']:(int)conversation($db,$uid,$other)['generation'])!==$epoch)fail('گفتگو تغییر کرده است.',409);
   query($db,"INSERT IGNORE INTO app_settings(setting_key,setting_value) VALUES ('file_quota_lock','1')");
   query($db,"SELECT setting_value FROM app_settings WHERE setting_key='file_quota_lock' FOR UPDATE");
   $old=query($db,'SELECT a.owner_id,u.* FROM attachments a LEFT JOIN file_uploads u ON u.id=a.id WHERE a.id=? FOR UPDATE',[$id])->fetch();
   if($old){if((int)$old['owner_id']!==$uid||(int)$old['recipient_id']!==$other||(int)$old['chat_epoch']!==$epoch||(int)$old['cipher_size']!==$size||!hash_equals($old['digest'],$digest))fail('شناسه فایل قبلاً استفاده شده است.',409);}
   else{
    $quota=(int)query($db,'SELECT COALESCE(SUM(COALESCE(u.cipher_size,OCTET_LENGTH(a.cipher))),0) FROM attachments a LEFT JOIN file_uploads u ON u.id=a.id WHERE a.owner_id=?',[$uid])->fetchColumn();
    $total=(int)$db->query('SELECT COALESCE(SUM(COALESCE(u.cipher_size,OCTET_LENGTH(a.cipher))),0) FROM attachments a LEFT JOIN file_uploads u ON u.id=a.id')->fetchColumn();
    $userMax=max(FILE_MAX_BYTES+16,min(1073741824,(int)($config['file_user_quota_bytes']??104857680)));
    $serverMax=max($userMax,min(10737418240,(int)($config['file_server_quota_bytes']??1073742624)));
    if($quota+$size>$userMax||$total+$size>$serverMax)fail('سهم فایل‌های موقت تکمیل است؛ پس از حذف یا انقضا دوباره تلاش کنید.',429);
    if((int)query($db,'SELECT COUNT(*) FROM file_uploads u JOIN attachments a ON a.id=u.id WHERE a.owner_id=? AND u.complete=0',[$uid])->fetchColumn()>=3)fail('حداکثر سه فایل هم‌زمان مجاز است.',429);
    query($db,"INSERT INTO attachments(id,owner_id,cipher,expires_at) VALUES (?,?,'',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 MINUTE))",[$id,$uid]);
    query($db,'INSERT INTO file_uploads(id,recipient_id,chat_epoch,cipher_size,digest) VALUES (?,?,?,?,?)',[$id,$other,$epoch,$size,$digest]);
   }
   if($group){$existing=query($db,'SELECT group_id FROM group_files WHERE file_id=?',[$id])->fetchColumn();if($existing!==false&&(int)$existing!==(int)$group['id'])fail('شناسه فایل به گروه دیگری تعلق دارد.',409);query($db,'INSERT IGNORE INTO group_files(file_id,group_id) VALUES (?,?)',[$id,$group['id']]);}elseif(query($db,'SELECT 1 FROM group_files WHERE file_id=?',[$id])->fetch())fail('فایل گروه در گفتگو مجاز نیست.',409);
   $db->commit();return ['ok'=>true,'part_bytes'=>FILE_PART_BYTES];
  }
  $upload=query($db,'SELECT u.*,a.owner_id,a.expires_at FROM file_uploads u JOIN attachments a ON a.id=u.id WHERE a.id=? FOR UPDATE',[$id])->fetch();
  if(!$upload||(int)$upload['owner_id']!==$uid||strtotime($upload['expires_at'].' UTC')<=time())fail('فایل موقت در دسترس نیست.',404);
  if($action==='file_cancel'){
   if(query($db,'SELECT 1 FROM messages WHERE attachment_id=?',[$id])->fetch()||query($db,'SELECT 1 FROM group_files WHERE file_id=? AND post_id IS NOT NULL',[$id])->fetch())fail('فایل قبلاً ارسال شده است؛ پیام را حذف کنید.',409);
   query($db,'DELETE FROM attachments WHERE id=?',[$id]);$db->commit();return ['ok'=>true];
  }
  if($upload['complete']){$db->commit();return ['ok'=>true,'complete'=>true];}
  if($action==='file_part'){
   $part=$data['part']??null;$count=(int)ceil($upload['cipher_size']/FILE_PART_BYTES);
   if(!is_int($part)||$part<0||$part>=$count)fail('شماره بخش معتبر نیست.');
   $bytes=base64_decode(b64($data,'cipher',4,349528),true);$expected=$part===$count-1?(int)$upload['cipher_size']-$part*FILE_PART_BYTES:FILE_PART_BYTES;
   if(strlen($bytes)!==$expected)fail('اندازه بخش معتبر نیست.',413);
   $old=query($db,'SELECT SHA2(cipher,256) FROM file_chunks WHERE file_id=? AND part=?',[$id,$part])->fetchColumn();
   if($old!==false&&!hash_equals($old,hash('sha256',$bytes)))fail('بخش تکراری متفاوت است.',409);
   if($old===false)query($db,'INSERT INTO file_chunks(file_id,part,cipher) VALUES (?,?,?)',[$id,$part,$bytes]);
  }else{
   $st=query($db,'SELECT part,cipher FROM file_chunks WHERE file_id=? ORDER BY part',[$id]);$hash=hash_init('sha256');$size=0;$n=0;
   while($row=$st->fetch()){if((int)$row['part']!==$n++)fail('ارسال فایل کامل نشده است.',409);$size+=strlen($row['cipher']);hash_update($hash,$row['cipher']);}
   if($size!==(int)$upload['cipher_size']||!hash_equals($upload['digest'],hash_final($hash)))fail('فایل ناقص یا اثر فایل نادرست است.',409);
   query($db,'UPDATE file_uploads SET complete=1 WHERE id=?',[$id]);
  }
  $db->commit();return ['ok'=>true];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
