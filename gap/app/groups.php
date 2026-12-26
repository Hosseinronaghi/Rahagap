<?php
declare(strict_types=1);
function groupSummary(PDO $db,int $uid): array {
 return query($db,'SELECT g.id,g.owner_id,g.title,g.generation,m.accepted,(SELECT COUNT(*) FROM group_posts p JOIN group_envelopes e ON e.post_id=p.id LEFT JOIN group_reads r ON r.group_id=g.id AND r.user_id=m.user_id WHERE p.group_id=g.id AND e.recipient_id=m.user_id AND p.sender_id<>m.user_id AND p.expires_at>UTC_TIMESTAMP() AND p.id>COALESCE(r.read_id,0)) AS unread,(SELECT MAX(p.id) FROM group_posts p JOIN group_envelopes e ON e.post_id=p.id WHERE p.group_id=g.id AND e.recipient_id=m.user_id AND p.sender_id<>m.user_id AND p.expires_at>UTC_TIMESTAMP()) AS last_post FROM chat_groups g JOIN group_members m ON m.group_id=g.id WHERE m.user_id=? ORDER BY g.id DESC LIMIT 50',[$uid])->fetchAll();
}
function groupHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
 if(!in_array($action,['groups','group_create','group_join','group_leave','group_kick','group_transfer','group_close','group_poll','group_send','group_ack','group_send_status'],true))return null;
 $uid=(int)$me['id'];
 if($action==='groups')return ['groups'=>groupSummary($db,$uid)];
 if($action==='group_create'){
  requestLimit($db,'group-create:'.$uid,10,3600);$title=displayName($data['title']??'');$ids=$data['members']??null;
  if($title===''||!is_array($ids)||count($ids)<1||count($ids)>7)fail('عنوان و یک تا هفت دوست را انتخاب کنید.');
  $ids=array_unique(array_map('positiveId',$ids));if(in_array($uid,$ids,true))fail('حساب خودتان از قبل عضو است.');
  $db->beginTransaction();try{
   $lockIds=[$uid,...$ids];sort($lockIds,SORT_NUMERIC);$locked=[];
   foreach($lockIds as $member)$locked[$member]=query($db,'SELECT id,auth_version,disabled_at FROM users WHERE id=? FOR UPDATE',[$member])->fetch();
   if(!$locked[$uid]||$locked[$uid]['disabled_at']!==null||(int)$locked[$uid]['auth_version']!==(int)$me['auth_version'])fail('نشست تغییر کرده است.',401);
   if((int)query($db,'SELECT COUNT(*) FROM chat_groups WHERE owner_id=?',[$uid])->fetchColumn()>=20)fail('حداکثر ۲۰ گروه برای هر سازنده مجاز است.',429);
   foreach([$uid,...$ids]as $member)if((int)query($db,'SELECT COUNT(*) FROM group_members WHERE user_id=?',[$member])->fetchColumn()>=50)fail('سقف گروه‌های یکی از اعضا تکمیل است.',429);
   foreach($ids as $id)if(!canSend($db,$uid,$id)||!query($db,'SELECT id FROM users WHERE id=? AND disabled_at IS NULL',[$id])->fetch())fail('فقط دوستان پذیرفته‌شده را دعوت کنید.',403);
   query($db,'INSERT INTO chat_groups(owner_id,title) VALUES (?,?)',[$uid,$title]);$id=(int)$db->lastInsertId();
   query($db,'INSERT INTO group_members(group_id,user_id,accepted) VALUES (?,?,1)',[$id,$uid]);foreach($ids as $member)query($db,'INSERT INTO group_members(group_id,user_id) VALUES (?,?)',[$id,$member]);
   $db->commit();return ['id'=>$id];
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 $id=positiveId($data['group_id']??null);$db->beginTransaction();try{
  $g=query($db,'SELECT * FROM chat_groups WHERE id=? FOR UPDATE',[$id])->fetch();$membership=query($db,'SELECT accepted FROM group_members WHERE group_id=? AND user_id=?',[$id,$uid])->fetch();
  if(!$g||!$membership)fail('گروه در دسترس نیست.',404);
  if(in_array($action,['group_join','group_leave','group_kick','group_transfer','group_close','group_send'],true)){$account=query($db,'SELECT auth_version,disabled_at FROM users WHERE id=? FOR UPDATE',[$uid])->fetch();if(!$account||$account['disabled_at']!==null||(int)$account['auth_version']!==(int)$me['auth_version'])fail('نشست تغییر کرده است.',401);}
  if($action==='group_transfer'){
   if((int)$g['owner_id']!==$uid)fail('فقط مالک گروه اجازهٔ انتقال دارد.',403);
   $target=positiveId($data['user_id']??null);
   if($target===$uid||!query($db,'SELECT 1 FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? AND m.user_id=? AND m.accepted=1 AND u.disabled_at IS NULL FOR UPDATE',[$id,$target])->fetchColumn())fail('عضو فعال و پذیرفته‌شده را انتخاب کنید.',409);
   if((int)query($db,'SELECT COUNT(*) FROM chat_groups WHERE owner_id=?',[$target])->fetchColumn()>=20)fail('سقف مالکیت گروه برای این عضو پر است.',429);
   query($db,'UPDATE chat_groups SET owner_id=?,generation=generation+1 WHERE id=?',[$target,$id]);
   $db->commit();return ['ok'=>true,'owner_id'=>$target];
  }
  if($action==='group_join'){
   if(!canSend($db,$uid,(int)$g['owner_id']))fail('ابتدا دوستی با سازنده را بررسی کنید.',403);
   if(!$membership['accepted']){query($db,'UPDATE group_members SET accepted=1 WHERE group_id=? AND user_id=?',[$id,$uid]);query($db,'UPDATE chat_groups SET generation=generation+1 WHERE id=?',[$id]);}$db->commit();return ['ok'=>true];
  }
  if(in_array($action,['group_leave','group_kick','group_close'],true)){
   if($action!=='group_leave'&&(int)$g['owner_id']!==$uid)fail('فقط سازندهٔ گروه اجازه دارد.',403);
   if($action==='group_close'){query($db,'DELETE a FROM attachments a JOIN group_files f ON f.file_id=a.id WHERE f.group_id=?',[$id]);query($db,'DELETE FROM chat_groups WHERE id=?',[$id]);}
   else{$other=$action==='group_kick'?positiveId($data['user_id']??null):$uid;if($other===(int)$g['owner_id'])fail('مالک برای خروج باید مالکیت را واگذار کند یا گروه را ببندد.',409);query($db,'DELETE FROM group_members WHERE group_id=? AND user_id=?',[$id,$other]);query($db,'UPDATE chat_groups SET generation=generation+1 WHERE id=?',[$id]);}
   $db->commit();return ['ok'=>true];
  }
  if(!$membership['accepted'])fail('ابتدا دعوت گروه را بپذیرید.',403);
  $members=query($db,'SELECT u.id,u.username,u.display_name,u.public_key,u.signing_public_key,u.disabled_at,m.accepted FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY u.id',[$id])->fetchAll();
  if($action==='group_send_status'){
   $uuid=uuidValue($data['message_uuid']??null);$post=query($db,'SELECT id FROM group_posts WHERE group_id=? AND sender_id=? AND message_uuid=?',[$id,$uid,$uuid])->fetchColumn();
   $db->commit();return ['accepted'=>$post!==false,'id'=>$post===false?null:(int)$post];
  }
  if($action==='group_ack'){
   $post=positiveId($data['post_id']??null);$visible=($data['read']??false)===true;
   if(!query($db,'SELECT 1 FROM group_posts p JOIN group_envelopes e ON e.post_id=p.id WHERE p.group_id=? AND p.id=? AND e.recipient_id=? AND p.expires_at>UTC_TIMESTAMP()',[$id,$post,$uid])->fetch())fail('پیام در دسترس نیست.',404);
   query($db,'INSERT INTO group_reads(group_id,user_id,delivered_id,read_id) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE delivered_id=GREATEST(delivered_id,VALUES(delivered_id)),read_id=GREATEST(read_id,VALUES(read_id))',[$id,$uid,$post,$visible?$post:0]);$db->commit();return ['ok'=>true];
  }
  if($action==='group_poll'){
   $after=$data['after']??0;if(!is_int($after)||$after<0)fail('نشانگر معتبر نیست.');
   if(isset($data['known_generation'])&&(int)$data['known_generation']!==(int)$g['generation'])$after=0;
   $rows=query($db,'SELECT p.id,p.sender_id,p.message_uuid,p.generation,p.expires_at,e.envelope FROM group_posts p JOIN group_envelopes e ON e.post_id=p.id WHERE p.group_id=? AND e.recipient_id=? AND p.id>? AND p.expires_at>UTC_TIMESTAMP() ORDER BY p.id LIMIT 30',[$id,$uid,$after])->fetchAll();
   $receipts=query($db,'SELECT r.user_id,r.delivered_id,r.read_id FROM group_reads r JOIN users u ON u.id=r.user_id WHERE r.group_id=? AND u.show_read_receipts=1',[$id])->fetchAll();
   $db->commit();foreach($members as &$m){$m['unavailable']=$m['disabled_at']!==null;unset($m['disabled_at']);}return ['group'=>$g,'members'=>$members,'messages'=>$rows,'receipts'=>$receipts];
  }
  $epoch=positiveId($data['generation']??null);if($epoch!==(int)$g['generation'])fail('اعضای گروه تغییر کرده‌اند؛ دوباره بارگیری کنید.',409);
  $uuid=uuidValue($data['message_uuid']??null);$envelopes=$data['envelopes']??null;$active=array_values(array_filter($members,fn($m)=>(bool)$m['accepted']));
  if(!is_array($envelopes)||count($envelopes)!==count($active)||count($envelopes)>8)fail('برای تمام اعضای فعال بستهٔ جداگانه لازم است.');
  $old=query($db,'SELECT id FROM group_posts WHERE message_uuid=? AND group_id=? AND sender_id=?',[$uuid,$id,$uid])->fetchColumn();
  $rows=[];$expires=null;
  foreach($active as $m){$other=(int)$m['id'];if($m['disabled_at']!==null||($other!==$uid&&blocked($db,$uid,$other)))fail('یکی از اعضا غیرفعال یا مسدود است.',403);
   $packet=$envelopes[(string)$other]??null;if(!is_array($packet))fail('عضو بدون بسته است.');$row=messageV3($db,$me,$other,$packet);
   if($row['chat_epoch']!==$epoch||$row['purpose']!=='control'||$row['attachment_id']!=='')fail('بستهٔ گروه معتبر نیست.');
   if($expires!==null&&$expires!==$row['expires_at'])fail('انقضای بسته‌های گروه باید یکسان باشد.');$expires=$row['expires_at'];$rows[$other]=$row;
  }
  if($old){foreach($rows as $other=>$row){$previous=query($db,'SELECT envelope FROM group_envelopes WHERE post_id=? AND recipient_id=?',[$old,$other])->fetchColumn();if(!$previous||!hash_equals(json_decode($previous,true)['signature'],$row['signature']))fail('شناسهٔ گروه با بستهٔ متفاوت تکرار شده است.',409);}$db->commit();return ['id'=>(int)$old];}
  $file=$data['file_id']??null;if($file!==null){$file=uuidValue($file);$f=query($db,'SELECT a.owner_id,u.complete,u.chat_epoch,f.group_id,f.post_id FROM group_files f JOIN attachments a ON a.id=f.file_id JOIN file_uploads u ON u.id=a.id WHERE f.file_id=? AND a.expires_at>UTC_TIMESTAMP() FOR UPDATE',[$file])->fetch();if(!$f||(int)$f['owner_id']!==$uid||!$f['complete']||(int)$f['group_id']!==$id||$f['post_id']!==null||(int)$f['chat_epoch']!==$epoch)fail('پیوست گروه معتبر نیست.',409);}
  messageRate($db,$uid);query($db,'INSERT INTO group_posts(group_id,sender_id,message_uuid,generation,expires_at) VALUES (?,?,?,?,?)',[$id,$uid,$uuid,$epoch,gmdate('Y-m-d H:i:s',strtotime($expires))]);$post=(int)$db->lastInsertId();
  foreach($rows as $other=>$row)query($db,'INSERT INTO group_envelopes(post_id,recipient_id,envelope) VALUES (?,?,?)',[$post,$other,json_encode($row,JSON_THROW_ON_ERROR)]);
  if($file!==null){query($db,'UPDATE group_files SET post_id=? WHERE file_id=?',[$post,$file]);query($db,'UPDATE attachments SET expires_at=? WHERE id=?',[gmdate('Y-m-d H:i:s',strtotime($expires)),$file]);}
  foreach($active as $member)if((int)$member['id']!==$uid)query($db,'INSERT INTO wake_jobs(user_id,group_id,post_id,expires_at) VALUES (?,?,?,?)',[$member['id'],$id,$post,gmdate('Y-m-d H:i:s',strtotime($expires))]);
  $db->commit();return ['id'=>$post];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
