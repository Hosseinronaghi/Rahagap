<?php
declare(strict_types=1);
require __DIR__.'/chat11-server.test.php';
require_once dirname(__DIR__).'/app/transport.php';
$baseChecks=$checks;
foreach([
 [[],['REMOTE_ADDR'=>'203.0.113.9','HTTP_X_FORWARDED_PROTO'=>'https'],false],
 [['trusted_proxy_ips'=>['203.0.113.9']],['REMOTE_ADDR'=>'203.0.113.9','HTTP_X_FORWARDED_PROTO'=>'https'],true],
 [['trusted_proxy_ips'=>['203.0.113.9']],['REMOTE_ADDR'=>'203.0.113.9','HTTP_X_FORWARDED_PROTO'=>'https,http'],false],
 [[],['HTTPS'=>'on','REMOTE_ADDR'=>'203.0.113.10'],true],
 [['trusted_proxy_ips'=>['2001:db8::1']],['REMOTE_ADDR'=>'2001:0db8:0:0::1','HTTP_X_FORWARDED_PROTO'=>'https'],true],
]as [$c,$s,$expected])c10(requestHttps($c,$s)===$expected,'HTTPS proxy boundary '.json_encode($s));
c10(asciiDigits('۰۱٢٣۴۵٦٧۸۹')==='0123456789','both Persian and Arabic digits are normalized');
query($db,'UPDATE account_sessions SET ready_at=UTC_TIMESTAMP() WHERE user_id=2');
$online=fn()=>(bool)array_column(friendMeta($db,1),'online','id')[2];
query($db,'INSERT INTO account_security(user_id,show_online) VALUES (2,1) ON DUPLICATE KEY UPDATE show_online=1');
c10($online(),'active friend visible when presence is enabled');
query($db,'UPDATE account_security SET show_online=0 WHERE user_id=2');
c10(!$online(),'active friend hidden when presence is disabled');
query($db,'UPDATE account_security SET show_online=1 WHERE user_id=2');
// A group invitation does not grant access until explicit acceptance.
$gid=request10('a',1,'group_create',['title'=>'Release13 group','members'=>[2]])['id'];
n10(fn()=>request10('b2',2,'group_poll',['group_id'=>$gid]),403);
n10(fn()=>request10('a',1,'group_transfer',['group_id'=>$gid,'user_id'=>2]),409);
request10('b2',2,'group_join',['group_id'=>$gid]);$group=request10('a',1,'group_poll',['group_id'=>$gid])['group'];$generation=(int)$group['generation'];
foreach(['group_join','group_leave','group_kick','group_transfer','group_close','group_send']as $action)n10(fn()=>groupHandle($db,$config,$action,['group_id'=>$gid,'user_id'=>2],['id'=>1,'auth_version'=>0]),401);
n10(fn()=>groupHandle($db,$config,'group_create',['title'=>'stale request','members'=>[2]],['id'=>1,'auth_version'=>0]),401);
$fid='13131313-1313-4131-8131-131313131313';$cipher=random_bytes(262161);$begin=['file_id'=>$fid,'group_id'=>$gid,'size'=>strlen($cipher),'digest'=>hash('sha256',$cipher),'chat_epoch'=>$generation];
request10('a',1,'file_begin',$begin);request10('a',1,'file_part',['file_id'=>$fid,'part'=>0,'cipher'=>base64_encode(substr($cipher,0,262144))]);request10('a',1,'file_part',['file_id'=>$fid,'part'=>1,'cipher'=>base64_encode(substr($cipher,262144))]);request10('a',1,'file_finish',['file_id'=>$fid]);
n10(fn()=>request10('b2',2,'file_manifest',['file_id'=>$fid]),404);
n10(fn()=>request10('c',3,'file_begin',[...$begin,'file_id'=>'23232323-2323-4232-8232-232323232323']),403);
$uuid='33333333-3333-4333-8333-333333333333';$envelopes=[];foreach([1,2]as $recipient)$envelopes[$recipient]=packet10(['recipient_id'=>(string)$recipient,'purpose'=>'control','chat_epoch'=>$generation]);
$post=request10('a',1,'group_send',['group_id'=>$gid,'generation'=>$generation,'message_uuid'=>$uuid,'envelopes'=>$envelopes,'file_id'=>$fid])['id'];
c10(request10('a',1,'group_send_status',['group_id'=>$gid,'message_uuid'=>$uuid])['accepted']===true,'sender resolves an ambiguous group send');
c10(request10('b2',2,'group_send_status',['group_id'=>$gid,'message_uuid'=>$uuid])['accepted']===false,'other group member cannot claim ownership of sent UUID');
c10(request10('a',1,'group_send_status',['group_id'=>$gid,'message_uuid'=>'99999999-9999-4999-8999-999999999999'])['accepted']===false,'unknown send status never invents acceptance');
n10(fn()=>request10('c',3,'group_send_status',['group_id'=>$gid,'message_uuid'=>$uuid]),404);
$retry=request10('a',1,'group_send',['group_id'=>$gid,'generation'=>$generation,'message_uuid'=>$uuid,'envelopes'=>$envelopes,'file_id'=>$fid]);c10((int)$retry['id']===(int)$post,'retry of exact group envelope returns the original post');
c10((int)query($db,'SELECT COUNT(*) FROM group_posts WHERE group_id=? AND message_uuid=?',[$gid,$uuid])->fetchColumn()===1,'group retry leaves exactly one server post');
c10(request10('b2',2,'file_manifest',['file_id'=>$fid])['parts']===2,'joined member reads attached chunk manifest');
$download='';for($part=0;$part<2;$part++)$download.=base64_decode(request10('b2',2,'file_chunk',['file_id'=>$fid,'part'=>$part])['cipher']);c10(hash_equals($cipher,$download),'group encrypted file is byte-identical across chunks');
n10(fn()=>request10('c',3,'file_chunk',['file_id'=>$fid,'part'=>0]),404);
n10(fn()=>request10('a',1,'file_cancel',['file_id'=>$fid]),409);
c10(count(request10('b2',2,'group_poll',['group_id'=>$gid])['messages'])===1,'group envelope only visible to intended joined member');
c10((int)request10('b2',2,'groups')['groups'][0]['unread']===1,'group list includes unread count');
request10('b2',2,'group_ack',['group_id'=>$gid,'post_id'=>$post,'read'=>true]);
c10((int)request10('b2',2,'groups')['groups'][0]['unread']===0,'ack clears actual group unread');
c10((int)request10('a',1,'group_poll',['group_id'=>$gid])['receipts'][0]['read_id']===$post,'group author receives permitted receipts');
n10(fn()=>request10('c',3,'group_ack',['group_id'=>$gid,'post_id'=>$post,'read'=>true]),404);
// Notification diagnostics never reveal tokens, endpoint credentials or private keys.
$d=request10('b2',2,'notify_diagnostics');c10(isset($d['web_configured'],$d['native_registered'])&&!isset($d['last_web']),'ordinary member sees own registration/configuration only');
$lastMessage=(int)$db->query('SELECT MAX(id) FROM messages WHERE recipient_id=2')->fetchColumn();request10('b2',2,'read',['other'=>1,'id'=>$lastMessage]);
$request=request10('b2',2,'push_test');$s=request10('b2',2,'push_status');c10(str_starts_with($s['notification_key'],'test:'),'test notification wake has separate deduplication domain');
$path=dirname(__DIR__).'/webpush-vapid.json';$old=is_file($path)?file_get_contents($path):null;
try{
 request10('a',1,'push_admin',['subject'=>'mailto:admin@example.com']);request10('b2',2,'push_subscribe',['endpoint'=>'https://fcm.googleapis.com/fcm/send/release13','sound'=>true]);
 $calls=0;dispatchWakeJobs($db,$config,function($endpoint,$keys)use(&$calls){$calls++;return 503;},fn()=>200);c10($calls===1,'background test uses empty web wake transport');
 c10((int)query($db,'SELECT web_attempts FROM wake_jobs WHERE id=?',[$request['id']])->fetchColumn()===1,'wake transport failure has bounded retry counter');
 c10(request10('a',1,'notify_diagnostics')['last_web']['http']===503,'admin can diagnose sanitized provider HTTP status');
 query($db,'UPDATE wake_jobs SET available_at=UTC_TIMESTAMP()');dispatchWakeJobs($db,$config,fn()=>410,fn()=>200);c10((int)query($db,'SELECT COUNT(*) FROM push_subscriptions WHERE user_id=2')->fetchColumn()===0,'expired subscription removed by generic wake dispatcher');
}finally{if($old===null)@unlink($path);else file_put_contents($path,$old);}
// Removing a member immediately denies file reads, closing deletes ciphertext too.
n10(fn()=>request10('b2',2,'group_transfer',['group_id'=>$gid,'user_id'=>1]),403);
request10('a',1,'group_transfer',['group_id'=>$gid,'user_id'=>2]);
$changed=request10('b2',2,'group_poll',['group_id'=>$gid,'known_generation'=>$generation,'after'=>$post]);
c10((int)$changed['group']['owner_id']===2&&count($changed['messages'])===1,'new generation reloads history and transfers ownership');
n10(fn()=>request10('a',1,'group_close',['group_id'=>$gid]),403);
request10('b2',2,'group_transfer',['group_id'=>$gid,'user_id'=>1]);
$db->exec("INSERT INTO group_posts(group_id,sender_id,message_uuid,generation,expires_at) VALUES ".implode(',',array_fill(0,501,"($gid,1,UUID(),1,'2020-01-01 00:00:00')")));
$removed=[];do{$round=ephemeralCleanup($db);$removed[]=$round['expired_groups'];}while(max($round)>=200&&count($removed)<6);
c10(array_sum($removed)===501&&count($removed)===3,'501 expired group messages removed in 3 batches');
request10('a',1,'group_kick',['group_id'=>$gid,'user_id'=>2]);n10(fn()=>request10('b2',2,'file_manifest',['file_id'=>$fid]),404);request10('a',1,'group_close',['group_id'=>$gid]);c10(!query($db,'SELECT 1 FROM attachments WHERE id=?',[$fid])->fetch(),'closing group removes attachment ciphertext and all chunks');
// Login-attempt ownership is independent of IP and is erased by account deletion.
limitLogin($db,'test_member_2|198.51.100.1',false,2);limitLogin($db,'test_member_2|198.51.100.2',false,2);limitLogin($db,'test_member_3|198.51.100.3',false,3);
request10('a',1,'admin_delete_user',['user_id'=>3,'confirm'=>$f['b']['username'].'_3','password'=>'password123']);
c10((int)$db->query('SELECT COUNT(*) FROM login_attempts WHERE account_id=3')->fetchColumn()===0&&(int)$db->query('SELECT COUNT(*) FROM login_attempts WHERE account_id=2')->fetchColumn()===2,'account deletion removes exactly owned login buckets for all IPs');
// Revocation works independently, with recent authentication enforced centrally.
$contexts['a']['reauth_at']=0;n10(fn()=>request10('a',1,'recovery_revoke'),428);request10('a',1,'reauth',['password'=>'password123']);request10('a',1,'recovery_revoke');
c10((int)request10('a',1,'status')['user']['recovery_enabled']===0,'independent recovery revocation clears authentication bundle');c10((bool)query($db,"SELECT 1 FROM security_events WHERE user_id=1 AND action='recovery_revoked'")->fetch(),'recovery revocation appears in audit');
// Ownership transfer is atomic and invalidates both sides' old sessions.
n10(fn()=>request10('b2',2,'admin_transfer',['user_id'=>1,'username'=>$f['a']['username'].'_1','confirm'=>'انتقال مدیریت']),403);
n10(fn()=>request10('a',1,'admin_transfer',['user_id'=>2,'username'=>'wrong','confirm'=>'انتقال مدیریت']),400);
request10('a',1,'admin_transfer',['user_id'=>2,'username'=>$f['b']['username'].'_2','confirm'=>'انتقال مدیریت']);
c10(query($db,'SELECT role FROM users WHERE id=1')->fetchColumn()==='member'&&query($db,'SELECT role FROM users WHERE id=2')->fetchColumn()==='admin','ownership transferred without leaving an administrator gap');c10((int)$db->query('SELECT COUNT(*) FROM account_sessions WHERE user_id IN (1,2)')->fetchColumn()===0,'both accounts sessions and push bindings revoked');n10(fn()=>request10('b2',2,'friends'),401);c10(!$db->inTransaction(),'release13 mutations leave no open transaction');
echo 'Independent release13 checks: '.($checks-$baseChecks)." passed.\n";
