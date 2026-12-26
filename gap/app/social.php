<?php
declare(strict_types=1);
function positiveId(mixed $value): int {
    $id=filter_var($value,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);if(!$id)fail('شناسه معتبر نیست.');return (int)$id;
}
function displayName(mixed $name): string {
    if(!is_string($name)||!preg_match('//u',$name)||preg_match('/[\x00-\x1F\x7F\x{202A}-\x{202E}\x{2066}-\x{2069}]/u',$name))fail('نام نمایشی معتبر نیست.');
    $name=trim($name);if(preg_match_all('/./us',$name)>60||strlen($name)>240)fail('نام نمایشی حداکثر ۶۰ نویسه باشد.');return $name;
}
function lockPair(PDO $db,int $a,int $b): array {
    $rows=[];foreach([min($a,$b),max($a,$b)] as $id)$rows[$id]=query($db,'SELECT id,disabled_at,auth_version FROM users WHERE id=? FOR UPDATE',[$id])->fetch();
    return $rows;
}
function blocked(PDO $db,int $a,int $b): bool {
    return (bool)query($db,'SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1',[$a,$b,$b,$a])->fetch();
}
function relation(PDO $db,int $a,int $b): ?array {
    $row=query($db,'SELECT requester_id,status FROM friendships WHERE low_id=? AND high_id=?',[min($a,$b),max($a,$b)])->fetch();return $row?:null;
}
function canSend(PDO $db,int $a,int $b): bool {
    if(blocked($db,$a,$b))return false;$row=relation($db,$a,$b);return $row && $row['status']==='accepted';
}
function peerRecord(PDO $db,array $me,int $id): array {
    if($id===(int)$me['id'])fail('مخاطب معتبر نیست.');
    $rel=relation($db,(int)$me['id'],$id);
    $history=$rel?true:query($db,'SELECT 1 FROM dialogs WHERE user_id=? AND peer_id=?',[$me['id'],$id])->fetch();
    if(!$rel&&!$history)fail('ابتدا مخاطب را به دوستان اضافه کنید.',403);
    $peer=query($db,'SELECT id,username,display_name,public_key,signing_public_key,disabled_at FROM users WHERE id=?',[$id])->fetch();
    if(!$peer)fail('مخاطب در دسترس نیست.',404);
    $isBlocked=blocked($db,(int)$me['id'],$id);
    $peer['can_send']=$peer['disabled_at']===null && $rel && $rel['status']==='accepted' && !$isBlocked;
    $peer['blocked']=$isBlocked;$peer['friend_status']=$rel['status']??'none';
    unset($peer['disabled_at']);return $peer+peerPresence($db,$id,(int)$me['id']);
}
function messageRows(PDO $db,array $me,array $data,bool $checkPeer=true): array {
    $other=positiveId($data['other']??null);if($checkPeer)peerRecord($db,$me,$other);
    $after=filter_var($data['after']??0,FILTER_VALIDATE_INT,['options'=>['min_range'=>0]]);
    $before=filter_var($data['before']??0,FILTER_VALIDATE_INT,['options'=>['min_range'=>0]]);
    if($after===false||$before===false||($after>0&&$before>0))fail('نشانگر پیام معتبر نیست.');
    $unread=false;if(($data['unread_from']??false)===true&&$after===0&&$before===0){$d=query($db,'SELECT read_id,unread_count FROM dialogs WHERE user_id=? AND peer_id=?',[$me['id'],$other])->fetch();if($d&&(int)$d['unread_count']>0){$after=(int)$d['read_id'];$unread=true;}}
    $condition=$before>0?'id<? AND ':($after>0||$unread?'id>? AND ':'');
    $args=$before>0?[$before]:($after>0||$unread?[$after]:[]);
    $args=array_merge($args,[$me['id'],$other,$other,$me['id']]);
    $rows=query($db,'SELECT id,sender_id,recipient_id,ciphertext,iv,sender_key,recipient_key,created_at,
        protocol_version,message_uuid,client_sent_at,signature,purpose,COALESCE(expiry_signed,DATE_FORMAT(expires_at,\'%Y-%m-%dT%H:%i:%s.000Z\')) AS expires_at,chat_epoch,COALESCE(attachment_id,\'\') AS attachment_id FROM messages WHERE expires_at>UTC_TIMESTAMP() AND '.$condition.
        '((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) ORDER BY id '.($after>0||$unread?'ASC':'DESC').' LIMIT 25',$args)->fetchAll();
    return $after>0||$unread?$rows:array_reverse($rows);
}
function updateDialogs(PDO $db,int $sender,int $recipient,int $id): void {
    foreach([[$sender,$recipient,0],[$recipient,$sender,1]] as [$user,$peer,$unread])
        query($db,'INSERT INTO dialogs(user_id,peer_id,last_message_id,last_at,unread_count) VALUES (?,?,?,UTC_TIMESTAMP(),?)
            ON DUPLICATE KEY UPDATE last_message_id=VALUES(last_message_id),last_at=VALUES(last_at),unread_count=unread_count+VALUES(unread_count)',[$user,$peer,$id,$unread]);
}
function friendMeta(PDO $db,int $uid): array {
    return query($db,'SELECT u.id,u.username,u.display_name,f.status,f.requester_id,IF(f.status=\'accepted\',COALESCE((SELECT show_online FROM account_security WHERE user_id=u.id),1)=1 AND EXISTS(SELECT 1 FROM account_sessions sess WHERE sess.user_id=u.id AND sess.ready_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 15 SECOND)),0) AS online FROM friendships f
        JOIN users u ON u.id=IF(f.low_id=?,f.high_id,f.low_id)
        WHERE (f.low_id=? OR f.high_id=?) AND u.disabled_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=?))
        ORDER BY u.username',[$uid,$uid,$uid,$uid,$uid])->fetchAll();
}
function createInvite(PDO $db,array $me,array $data=[]): array {
    $uses=$data['uses']??1;if(!is_int($uses)||!in_array($uses,[1,3,5,10],true))fail('سقف مصرف دعوت معتبر نیست.');
    $hours=$data['hours']??168;if(!is_int($hours)||!in_array($hours,[1,24,168,720],true))fail('مدت دعوت معتبر نیست.');
    if($me['role']!=='admin')fail('دسترسی ندارید.',403);
    requestLimit($db,'invite-create:'.$me['id'],50,3600);
    $db->beginTransaction();try{
    $locked=query($db,'SELECT id,auth_version,disabled_at FROM users WHERE id=? FOR UPDATE',[$me['id']])->fetch();
    if(!$locked||$locked['disabled_at']!==null||(int)$locked['auth_version']!==(int)$me['auth_version'])fail('نشست منقضی شده است.',401);
    $active=(int)query($db,'SELECT COUNT(*) FROM invites WHERE use_count<use_limit AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP()')->fetchColumn();
    if($active>=100)fail('حداکثر ۱۰۰ دعوت فعال مجاز است؛ دعوت قبلی را لغو کنید.',429);
    $alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for($attempt=0;$attempt<10;$attempt++){
        $code='';for($i=0;$i<6;$i++)$code.=$alphabet[random_int(0,strlen($alphabet)-1)];
        try{query($db,'INSERT INTO invites(code_hash,created_by,expires_at,use_limit) VALUES (?,?,?,?)',[securityDigest('invite',$code),$me['id'],gmdate('Y-m-d H:i:s',time()+$hours*3600),$uses]);
            $db->commit();return ['invite'=>$code];
        }catch(PDOException $e){if($e->getCode()!=='23000')throw $e;}
    }
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    if($db->inTransaction())$db->rollBack();
    fail('ساخت کد دعوت ممکن نشد؛ دوباره تلاش کنید.',503);
}
function socialHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
    $uid=(int)$me['id'];
    if($action==='profile'){
        $name=displayName($data['display_name']??'');query($db,'UPDATE users SET display_name=? WHERE id=?',[$name,$uid]);
        $_SESSION['last_activity']=time();return ['display_name'=>$name];
    }
    if($action==='user_search'){
        requestLimit($db,'search:'.$uid,30,60);
        $name=trim(requiredString($data,'username',3,40));
        if(!preg_match('/^[a-zA-Z0-9_.-]{3,40}$/D',$name))fail('نام کاربری دقیق را وارد کنید.');
        $row=query($db,'SELECT id,username,display_name FROM users WHERE username=? AND id<>? AND disabled_at IS NULL',[$name,$uid])->fetch();
        if($row&&blocked($db,$uid,(int)$row['id']))$row=false;
        if($row){$rel=relation($db,$uid,(int)$row['id']);$row['friend_status']=$rel['status']??'none';$row['requester_id']=$rel['requester_id']??null;}
        return ['user'=>$row?:null];
    }
    if($action==='friends')return ['friends'=>friendMeta($db,$uid)];
    if($action==='blocked_users')return ['users'=>query($db,'SELECT u.id,u.username,u.display_name FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC',[$uid])->fetchAll()];
    if(in_array($action,['friend_request','friend_accept','friend_remove','block','unblock'],true)){
        requestLimit($db,'contacts:'.$uid,60,3600);$other=positiveId($data['other']??null);if($other===$uid)fail('حساب خودتان را نمی‌توانید اضافه کنید.');
        $db->beginTransaction();try{
            lockPair($db,$uid,$other);
            $peer=query($db,'SELECT id,disabled_at FROM users WHERE id=?',[$other])->fetch();if(!$peer)fail('کاربر پیدا نشد.',404);
            $pair=[min($uid,$other),max($uid,$other)];$rel=relation($db,$uid,$other);
            if($action==='block'){
                query($db,'INSERT IGNORE INTO blocks(blocker_id,blocked_id) VALUES (?,?)',[$uid,$other]);query($db,'DELETE FROM friendships WHERE low_id=? AND high_id=?',$pair);
            }elseif($action==='unblock')query($db,'DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?',[$uid,$other]);
            elseif($action==='friend_remove')query($db,'DELETE FROM friendships WHERE low_id=? AND high_id=?',$pair);
            else{
                if($peer['disabled_at']!==null||blocked($db,$uid,$other))fail('این کاربر در دسترس نیست.',403);
                if($action==='friend_accept'){
                    if(!$rel||$rel['status']!=='pending'||(int)$rel['requester_id']===$uid)fail('درخواست ورودی معتبر نیست.',409);
                    query($db,"UPDATE friendships SET status='accepted' WHERE low_id=? AND high_id=?",$pair);
                }else{
                    if($rel)fail($rel['status']==='accepted'?'این کاربر در دوستان شماست.':'درخواست دوستی از قبل وجود دارد.',409);
                    query($db,'INSERT INTO friendships(low_id,high_id,requester_id) VALUES (?,?,?)',[...$pair,$uid]);
                }
            }
            $db->commit();
        }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
        $_SESSION['last_activity']=time();return ['ok'=>true];
    }
    if($action==='peer')return ['peer'=>peerRecord($db,$me,positiveId($data['other']??null))];
    if($action==='read'){
        $other=positiveId($data['other']??null);$id=positiveId($data['id']??null);
        $db->beginTransaction();try{
            // Same pair lock order as send avoids read/send inversion and lost unread increments.
            lockPair($db,$uid,$other);
            $dialog=query($db,'SELECT last_message_id,read_id FROM dialogs WHERE user_id=? AND peer_id=? FOR UPDATE',[$uid,$other])->fetch();
            // A read acknowledgement may arrive after expiry/leave removed the dialog.
            // Treat it as an idempotent no-op; never recreate deleted history.
            if(!$dialog){$db->commit();return ['ok'=>true];}
            $read=max((int)$dialog['read_id'],min($id,(int)$dialog['last_message_id']));
            $unread=(int)query($db,'SELECT COUNT(*) FROM messages WHERE recipient_id=? AND sender_id=? AND expires_at>UTC_TIMESTAMP() AND id>?',[$uid,$other,$read])->fetchColumn();
            query($db,'UPDATE dialogs SET read_id=?,delivered_id=GREATEST(delivered_id,?),unread_count=? WHERE user_id=? AND peer_id=?',[$read,$read,$unread,$uid,$other]);$db->commit();
        }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}return ['ok'=>true];
    }
    if($action==='sync'){
        presenceTouch($db,$uid,($data['ready']??false)===true,(int)($data['other']??0));
        $friends=friendMeta($db,$uid);
        $dialogs=query($db,'SELECT d.peer_id AS id,u.username,u.display_name,d.last_message_id,d.last_at,d.unread_count,d.read_id,m.sender_id AS last_sender_id,
            (u.disabled_at IS NOT NULL) AS unavailable FROM dialogs d JOIN users u ON u.id=d.peer_id
            LEFT JOIN messages m ON m.id=d.last_message_id WHERE d.user_id=? ORDER BY d.last_message_id DESC,d.peer_id DESC',[$uid])->fetchAll();
        $prefs=query($db,'SELECT peer_id,muted_until FROM chat_preferences WHERE user_id=?',[$uid])->fetchAll();
        $meta=['friends'=>$friends,'dialogs'=>$dialogs,'preferences'=>$prefs,'groups'=>groupSummary($db,$uid)];$hash=hash('sha256',json_encode($meta,JSON_THROW_ON_ERROR));
        $rows=[];$peer=null;$other=(int)($data['other']??0);if($other>0){$peer=peerRecord($db,$me,$other);$rows=($data['direct']??false)===true?[]:messageRows($db,$me,$data,false);}
        return ['meta_hash'=>$hash,'meta'=>($data['meta_hash']??'')===$hash?null:$meta,'messages'=>$rows,'other'=>$other,'peer'=>$peer,'room'=>$other>0?conversation($db,$uid,$other):null,'extras'=>$other>0&&($data['direct']??false)!==true?storedExtras($db,$uid,$other,max(0,(int)($data['event_after']??0))):null];
    }
    return null;
}
