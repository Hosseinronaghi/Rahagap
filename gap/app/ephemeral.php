<?php
declare(strict_types=1);
const MESSAGE_TTLS=[60,300,900,1800,3600,10800,21600,43200,86400];
function uuidValue(mixed $value): string {
    if(!is_string($value)||!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$value))fail('شناسه معتبر نیست.');return $value;
}
function conversation(PDO $db,int $uid,int $other): array {
    $pair=[min($uid,$other),max($uid,$other)];
    query($db,'INSERT IGNORE INTO conversations(low_id,high_id) VALUES (?,?)',$pair);
    return query($db,'SELECT * FROM conversations WHERE low_id=? AND high_id=?',$pair)->fetch();
}
// Caller holds both users in ascending order. A generation prevents retries reviving a cleared chat.
function clearConversation(PDO $db,int $a,int $b): void {
    $pair=[min($a,$b),max($a,$b)];
    query($db,'UPDATE account_sessions SET typing_at=NULL WHERE (user_id=? AND typing_peer=?) OR (user_id=? AND typing_peer=?)',[$a,$b,$b,$a]);
    query($db,'DELETE a FROM attachments a JOIN messages m ON m.attachment_id=a.id WHERE (m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)',[$a,$b,$b,$a]);
    query($db,'DELETE FROM message_edits WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)',[$a,$b,$b,$a]);
    query($db,'DELETE FROM message_reactions WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)',[$a,$b,$b,$a]);
    query($db,'DELETE FROM message_deletions WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)',[$a,$b,$b,$a]);
    query($db,'DELETE FROM messages WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)',[$a,$b,$b,$a]);
    query($db,'DELETE FROM dialogs WHERE (user_id=? AND peer_id=?) OR (user_id=? AND peer_id=?)',[$a,$b,$b,$a]);
    query($db,'UPDATE conversations SET generation=generation+1,low_seen=NULL,high_seen=NULL WHERE low_id=? AND high_id=?',$pair);
}
function ephemeralCleanup(PDO $db): array {
    $cleared=0;$affected=$db->query('SELECT sender_id,recipient_id FROM messages WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200')->fetchAll();
    $stale=$db->query("SELECT low_id,high_id FROM conversations WHERE clear_on_leave=1 AND
      ((low_seen IS NOT NULL AND low_seen<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 120 SECOND)) OR
       (high_seen IS NOT NULL AND high_seen<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 120 SECOND))) LIMIT 20")->fetchAll();
    foreach($stale as $pair){$a=(int)$pair['low_id'];$b=(int)$pair['high_id'];$db->beginTransaction();try{
        lockPair($db,$a,$b);$room=conversation($db,$a,$b);
        if($room['clear_on_leave']&&(($room['low_seen']&&strtotime($room['low_seen'].' UTC')<time()-120)||($room['high_seen']&&strtotime($room['high_seen'].' UTC')<time()-120))){clearConversation($db,$a,$b);$cleared++;}
        $db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}}
    $files=$db->exec('DELETE FROM attachments WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    $messages=$db->exec('DELETE FROM messages WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    // Rebuild only affected summaries; an expired latest row must not hide older unexpired messages.
    $pairs=[];foreach($affected as $pair){$a=min((int)$pair['sender_id'],(int)$pair['recipient_id']);$b=max((int)$pair['sender_id'],(int)$pair['recipient_id']);$pairs[$a.':'.$b]=[$a,$b];}
    foreach($pairs as [$a,$b]){$db->beginTransaction();try{
        lockPair($db,$a,$b);
        $latest=query($db,'SELECT id,created_at FROM messages WHERE expires_at>UTC_TIMESTAMP() AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) ORDER BY id DESC LIMIT 1',[$a,$b,$b,$a])->fetch();
        foreach([[$a,$b],[$b,$a]] as [$uid,$other]){
            if(!$latest){query($db,'DELETE FROM dialogs WHERE user_id=? AND peer_id=?',[$uid,$other]);continue;}
            $read=(int)(query($db,'SELECT read_id FROM dialogs WHERE user_id=? AND peer_id=?',[$uid,$other])->fetchColumn()?:0);
            $unread=(int)query($db,'SELECT COUNT(*) FROM messages WHERE sender_id=? AND recipient_id=? AND id>? AND expires_at>UTC_TIMESTAMP()',[$other,$uid,$read])->fetchColumn();
            query($db,'INSERT INTO dialogs(user_id,peer_id,last_message_id,last_at,read_id,unread_count) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE last_message_id=VALUES(last_message_id),last_at=VALUES(last_at),unread_count=VALUES(unread_count)',[$uid,$other,$latest['id'],$latest['created_at'],$read,$unread]);
        }$db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}}
    $groupsRemoved=$db->exec('DELETE FROM group_posts WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    $db->exec('DELETE a FROM attachments a JOIN file_uploads u ON u.id=a.id LEFT JOIN group_files f ON f.file_id=a.id WHERE u.recipient_id=a.owner_id AND f.file_id IS NULL');
    $edits=$db->exec('DELETE FROM message_edits WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    $reactions=$db->exec('DELETE FROM message_reactions WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    $tombs=$db->exec('DELETE FROM message_deletions WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    $sessions=$db->exec('DELETE FROM account_sessions WHERE last_seen<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY) LIMIT 200');
    $signals=$db->exec('DELETE FROM rtc_signals WHERE expires_at<=UTC_TIMESTAMP() LIMIT 200');
    return ['expired_groups'=>$groupsRemoved,'expired_edits'=>$edits,'expired_reactions'=>$reactions,'expired_deletions'=>$tombs,'stale_sessions'=>$sessions,'expired_messages'=>$messages,'expired_files'=>$files,'expired_signals'=>$signals,'idle_chats'=>$cleared];
}
function messageV3(PDO $db,array $me,int $other,array $data): array {
    $row=['protocol_version'=>3,'sender_id'=>(string)$me['id'],'recipient_id'=>(string)$other,
        'message_uuid'=>uuidValue($data['message_uuid']??null),'client_sent_at'=>requiredString($data,'client_sent_at',24,24),
        'expires_at'=>requiredString($data,'expires_at',24,24),'chat_epoch'=>positiveId($data['chat_epoch']??null),
        'purpose'=>requiredString($data,'purpose',6,8),
        'attachment_id'=>($data['attachment_id']??'')===''?'':uuidValue($data['attachment_id'])];
    if(!in_array($row['purpose'],['message','signal','direct','control'],true))fail('کاربرد بسته معتبر نیست.');
    foreach(['client_sent_at','expires_at'] as $field){$date=DateTimeImmutable::createFromFormat('Y-m-d\TH:i:s.v\Z',$row[$field],new DateTimeZone('UTC'));
        if(!$date||$date->format('Y-m-d\TH:i:s.v\Z')!==$row[$field])fail('زمان پیام معتبر نیست.');}
    $sent=strtotime($row['client_sent_at']);$expiry=strtotime($row['expires_at']);
    if((!in_array($expiry-$sent,MESSAGE_TTLS,true)&&!(in_array($row['purpose'],['message','control'],true)&&$expiry>$sent&&$expiry-$sent<=86400))||abs(time()-$sent)>120||$expiry<=time())fail('زمان پیام منقضی یا ساعت دستگاه نادرست است.',409);
    foreach([['ciphertext',24,65000],['iv',16,16],['sender_key',512,512],['recipient_key',512,512],['signature',88,88]] as [$key,$min,$max])$row[$key]=b64($data,$key,$min,$max);
    if(strlen(base64_decode($row['ciphertext'],true))>48016)fail('پیام بیش از حد بلند است.');
    if(openssl_verify(signedBytes($row),ecdsaDer(base64_decode($row['signature'],true)),publicKey($me['signing_public_key'],'ec'),OPENSSL_ALGO_SHA256)!==1)fail('امضای پیام معتبر نیست.',403);
    return $row;
}
function rtcConfiguration(array $config,int $uid): array {
    $ice=[];if(isset($config['_db_stun']))$config['rtc_stun_urls']=$config['_db_stun'];
    foreach(($config['rtc_stun_urls']??[]) as $url)if(is_string($url)&&preg_match('~^stuns?:[^\s]+$~D',$url))$ice[]=['urls'=>$url];
    $urls=$config['rtc_turn_urls']??[];$secret=$config['rtc_turn_secret']??'';
    if($urls && is_string($secret)&&strlen($secret)>=32){
        foreach($urls as $url)if(!is_string($url)||!preg_match('~^turns?:[^\s]+$~D',$url))fail('تنظیم TURN معتبر نیست.',503);
        $username=(time()+3600).':'.$uid;
        $ice[]=['urls'=>$urls,'username'=>$username,'credential'=>base64_encode(hash_hmac('sha1',$username,$secret,true))];
    }
    return ['iceServers'=>$ice,'turn_configured'=>count($urls)>0&&strlen($secret)>=32];
}
function ephemeralHandle(PDO $db,array $config,string $action,array $data,array $me): ?array {
    $uid=(int)$me['id'];
    if($action==='rtc_config'){ $value=query($db,"SELECT setting_value FROM app_settings WHERE setting_key='rtc_stun_urls'")->fetchColumn();if($value!==false)$config['_db_stun']=json_decode($value,true,8,JSON_THROW_ON_ERROR);return rtcConfiguration($config,$uid);}
    if($action==='rtc_poll'){
        presenceTouch($db,$uid,($data['ready']??false)===true,(int)($data['view_peer']??0));
        $after=filter_var($data['after']??0,FILTER_VALIDATE_INT,['options'=>['min_range'=>0]]);if($after===false)fail('نشانگر معتبر نیست.');
        $rows=query($db,'SELECT id,sender_id,envelope FROM rtc_signals WHERE recipient_id=? AND id>? AND expires_at>UTC_TIMESTAMP() ORDER BY id LIMIT 30',[$uid,$after])->fetchAll();
        $other=(int)($data['other']??0);$allowed=true;
        if($other>0)$allowed=canSend($db,$uid,$other)&&(bool)query($db,'SELECT 1 FROM users WHERE id=? AND disabled_at IS NULL',[$other])->fetch();
        $view=max(0,(int)($data['view_peer']??0));return ['signals'=>$rows,'allowed'=>$allowed,'view_peer'=>$view,'typing'=>$view>0&&typingVisible($db,$view,$uid)];
    }
    if($action==='rtc_signal'){
        requestLimit($db,'rtc:'.$uid,120,60);$other=positiveId($data['other']??null);
        $db->beginTransaction();try{
            $locked=lockPair($db,$uid,$other);
            if(!$locked[$uid]||$locked[$uid]['disabled_at']!==null||(int)$locked[$uid]['auth_version']!==(int)$me['auth_version'])fail('نشست منقضی شده است.',401);
            if(!$locked[$other]||$locked[$other]['disabled_at']!==null||!canSend($db,$uid,$other))fail('دوستی معتبر لازم است.',403);
            $row=messageV3($db,$me,$other,$data);if($row['attachment_id']!==''||$row['purpose']!=='signal')fail('سیگنال معتبر نیست.');
            $room=conversation($db,$uid,$other);if((int)$room['generation']!==$row['chat_epoch'])fail('گفتگو تغییر کرده است.',409);
            query($db,'INSERT INTO rtc_signals(sender_id,recipient_id,envelope,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 60 SECOND))',[$uid,$other,json_encode($row,JSON_THROW_ON_ERROR)]);
            $db->commit();return ['ok'=>true];
        }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    }
    if(in_array($action,['chat_state','chat_leave','chat_settings'],true)){
        $other=positiveId($data['other']??null);peerRecord($db,$me,$other);
        $db->beginTransaction();try{
            lockPair($db,$uid,$other);$room=conversation($db,$uid,$other);
            if($action==='chat_settings'){
                if(!canSend($db,$uid,$other))fail('دوستی معتبر لازم است.',403);
                if(!is_bool($data['clear_on_leave']??null))fail('تنظیم معتبر نیست.');
                query($db,'UPDATE conversations SET clear_on_leave=?,settings_version=settings_version+1 WHERE low_id=? AND high_id=?',[(int)$data['clear_on_leave'],$room['low_id'],$room['high_id']]);
            }
            if($action==='chat_leave'){
                if((int)($data['chat_epoch']??0)===(int)$room['generation']&&$room['clear_on_leave'])clearConversation($db,$uid,$other);
                // Stale beacons never erase a later conversation.
            }else{$field=$uid===(int)$room['low_id']?'low_seen':'high_seen';query($db,"UPDATE conversations SET $field=UTC_TIMESTAMP() WHERE low_id=? AND high_id=?",[$room['low_id'],$room['high_id']]);}
            $room=conversation($db,$uid,$other);$db->commit();return ['room'=>$room];
        }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    }
    if($action==='file_get'){
        $id=uuidValue($data['file_id']??null);
        $row=query($db,'SELECT a.cipher FROM attachments a JOIN messages m ON m.attachment_id=a.id
            WHERE a.id=? AND a.expires_at>UTC_TIMESTAMP() AND m.expires_at>UTC_TIMESTAMP() AND (m.sender_id=? OR m.recipient_id=?) LIMIT 1',[$id,$uid,$uid])->fetch();
        if(!$row)fail('فایل منقضی یا حذف شده است.',404);
        return ['cipher'=>base64_encode($row['cipher'])];
    }
    if($action==='file_put'){
        requestLimit($db,'file:'.$uid,20,3600);
        $cipher=base64_decode(b64($data,'cipher',24,2796300),true);
        if(strlen($cipher)>2097168)fail('حجم فایل حداکثر ۲ مگابایت است.',413);
        $id=uuidValue($data['file_id']??null);$other=positiveId($data['other']??null);
        $db->beginTransaction();try{
            $locked=lockPair($db,$uid,$other);if(!$locked[$uid]||$locked[$uid]['disabled_at']!==null||(int)$locked[$uid]['auth_version']!==(int)$me['auth_version'])fail('نشست منقضی شده است.',401);
            if(!$locked[$other]||$locked[$other]['disabled_at']!==null||!canSend($db,$uid,$other))fail('دوستی معتبر لازم است.',403);
            query($db,"INSERT IGNORE INTO app_settings(setting_key,setting_value) VALUES ('file_quota_lock','1')");
            query($db,"SELECT setting_value FROM app_settings WHERE setting_key='file_quota_lock' FOR UPDATE")->fetch();
            $size=(int)query($db,'SELECT COALESCE(SUM(COALESCE(u.cipher_size,OCTET_LENGTH(a.cipher))),0) FROM attachments a LEFT JOIN file_uploads u ON u.id=a.id WHERE a.owner_id=?',[$uid])->fetchColumn();
            if($size+strlen($cipher)>10485840)fail('سهم فایل‌های فعال شما ۱۰ مگابایت است؛ تا حذف فایل قبلی صبر کنید.',429);
            $total=(int)$db->query('SELECT COALESCE(SUM(COALESCE(u.cipher_size,OCTET_LENGTH(a.cipher))),0) FROM attachments a LEFT JOIN file_uploads u ON u.id=a.id')->fetchColumn();
            if($total+strlen($cipher)>104858400)fail('ظرفیت فایل موقت سرور تکمیل است.',429);
            $existing=query($db,'SELECT owner_id,SHA2(cipher,256) AS digest FROM attachments WHERE id=?',[$id])->fetch();
            if($existing){if((int)$existing['owner_id']!==$uid||!hash_equals($existing['digest'],hash('sha256',$cipher)))fail('شناسه فایل تکراری است.',409);}
            else query($db,'INSERT INTO attachments(id,owner_id,cipher,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))',[$id,$uid,$cipher]);
            $db->commit();return ['ok'=>true];
        }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    }
    return null;
}

// Called inside the pair transaction. Independent of deleted history, so clearing cannot reset a sender's rate bucket.
function messageRate(PDO $db,int $uid): void {
    $hash=securityDigest('rate','messages:'.$uid);
    query($db,'INSERT IGNORE INTO request_limits(bucket_hash,attempts,window_started,expires_at) VALUES (?,0,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))',[$hash]);
    $row=query($db,'SELECT attempts,window_started FROM request_limits WHERE bucket_hash=? FOR UPDATE',[$hash])->fetch();
    $old=strtotime($row['window_started'].' UTC')<=time()-60;$count=$old?0:(int)$row['attempts'];
    if($count>=30)fail('محدودیت ارسال: ۳۰ پیام در دقیقه.',429);
    query($db,'UPDATE request_limits SET attempts=?,window_started=IF(?,UTC_TIMESTAMP(),window_started),expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY) WHERE bucket_hash=?',[$count+1,(int)$old,$hash]);
}
