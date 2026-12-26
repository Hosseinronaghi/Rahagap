<?php
declare(strict_types=1);

function adminDelete(PDO $db,string $action,array $data,array $me): array {
    if($me['role']!=='admin')fail('دسترسی ندارید.',403);
    requestLimit($db,'admin-delete:'.$me['id'],20,900);
    $password=requiredString($data,'password',8,256);
    $admin=query($db,'SELECT password_hash FROM users WHERE id=? AND role=\'admin\' AND disabled_at IS NULL',[$me['id']])->fetch();
    if(!$admin||!password_verify($password,$admin['password_hash']))fail('رمز ورود مدیر نادرست است.',403);
    $id=positiveId($data[$action==='admin_delete_user'?'user_id':'invite_id']??null);
    $confirm=requiredString($data,'confirm',1,80);
    $db->beginTransaction();
    try {
        // Registration takes this lock before consuming an invitation. Deletion uses
        // the same order so a deleted invitation cannot finish registering an account.
        query($db,'SELECT id FROM registration_lock WHERE id=1 FOR UPDATE');
        $actor=query($db,'SELECT role,disabled_at,auth_version FROM users WHERE id=? FOR UPDATE',[$me['id']])->fetch();
        if(!$actor||$actor['role']!=='admin'||$actor['disabled_at']!==null||(int)$actor['auth_version']!==(int)$me['auth_version'])fail('دسترسی مدیریت تغییر کرده است.',403);
        if($action==='admin_delete_invite') {
            $invite=query($db,'SELECT id FROM invites WHERE id=? FOR UPDATE',[$id])->fetch();
            if(!$invite)fail('کد دعوت پیدا نشد.',404);
            if($confirm!==(string)$id)fail('شناسهٔ دعوت برای تأیید یکسان نیست.');
            query($db,'DELETE FROM invites WHERE id=?',[$id]);
        } else {
            $target=query($db,'SELECT id,username,role FROM users WHERE id=? FOR UPDATE',[$id])->fetch();
            if(!$target)fail('کاربر پیدا نشد.',404);
            // Keep every administrator protected, including the last administrator.
            if($id===(int)$me['id']||$target['role']==='admin')fail('حذف حساب مدیر از این بخش مجاز نیست.',403);
            if(!hash_equals($target['username'],$confirm))fail('نام کاربری برای تأیید یکسان نیست.');
            $owned=(int)query($db,'SELECT COUNT(*) FROM chat_groups WHERE owner_id=?',[$id])->fetchColumn();
            if($owned)fail("این کاربر مالک $owned گروه است. ابتدا مالکیت را واگذار کنید یا گروه را ببندید.",409);
            query($db,'UPDATE invites SET used_by=NULL WHERE used_by=? AND use_limit>1',[$id]);
            query($db,'DELETE FROM invites WHERE created_by=? OR used_by=?',[$id,$id]);
            // Also remove ciphertext files owned by a peer but attached to messages
            // exchanged with the deleted user. Collect before removing envelopes.
            query($db,'DELETE a FROM attachments a JOIN messages m ON m.attachment_id=a.id WHERE m.sender_id=? OR m.recipient_id=?',[$id,$id]);
            foreach([
                ['message_reactions','sender_id','recipient_id'],['message_deletions','sender_id','recipient_id'],['rtc_signals','sender_id','recipient_id'],['messages','sender_id','recipient_id'],
                ['dialogs','user_id','peer_id'],['friendships','low_id','high_id'],
                ['blocks','blocker_id','blocked_id'],['conversations','low_id','high_id'],

            ] as [$table,$left,$right])query($db,"DELETE FROM $table WHERE $left=? OR $right=?",[$id,$id]);
            query($db,'UPDATE chat_groups g JOIN group_members m ON m.group_id=g.id SET g.generation=g.generation+1 WHERE m.user_id=?',[$id]);
            query($db,'DELETE a FROM attachments a JOIN file_uploads u ON u.id=a.id WHERE u.recipient_id=?',[$id]);
            query($db,'DELETE FROM attachments WHERE owner_id=?',[$id]);
            query($db,'DELETE FROM app_activation_codes WHERE created_by=?',[$id]);
            query($db,'DELETE FROM app_devices WHERE created_by=?',[$id]);
            query($db,'DELETE FROM login_attempts WHERE account_id=?',[$id]);
            query($db,'DELETE FROM account_sessions WHERE user_id=?',[$id]);
            query($db,'DELETE FROM users WHERE id=?',[$id]);
            // identity() checks the account on every request: all existing sessions
            // now fail, without retaining a tombstone or reusable account identity.
        }
        securityEvent($db,(int)$me['id'],$action,(string)$id);
        $db->commit();return ['ok'=>true];
    } catch(Throwable $e) {if($db->inTransaction())$db->rollBack();throw $e;}
}
