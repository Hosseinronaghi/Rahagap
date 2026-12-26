<?php
declare(strict_types=1);ob_start();require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
$config=require $argv[1];$db=db($config);
if(PHP_SAPI!=='cli'||!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Use EMPTY test DB only');
prepareInstall($db);$checks=0;$_SERVER['REMOTE_ADDR']='127.0.0.1';
function ac(bool $ok,string $name):void{global $checks;if(!$ok)throw new RuntimeException($name);$checks++;echo "PASS: $name\n";}
function ar(callable $f,int $status):void{try{$f();}catch(ApiError $e){ac($e->status===$status,'reject '.$status);return;}throw new RuntimeException('Expected rejection');}
$pass='manager password 123';$hash=password_hash($pass,PASSWORD_ARGON2ID);
foreach([[1,'manager','admin'],[2,'deleted_member','member'],[3,'survivor','member']] as [$id,$name,$role])query($db,'INSERT INTO users(id,username,password_hash,role,public_key,encrypted_private_key,key_salt,key_iv) VALUES (?,?,?,?,?,?,?,?)',[$id,$name,$hash,$role,'public','private','salt','iv']);
$admin=['id'=>1,'role'=>'admin','auth_version'=>1];$member=['id'=>2,'role'=>'member'];
$data=['user_id'=>2,'confirm'=>'deleted_member','password'=>$pass];
ar(fn()=>adminDelete($db,'admin_delete_user',$data,$member),403);
ar(fn()=>adminDelete($db,'admin_delete_user',[...$data,'password'=>'incorrect password'],$admin),403);
ar(fn()=>adminDelete($db,'admin_delete_user',[...$data,'confirm'=>'survivor'],$admin),400);
ar(fn()=>adminDelete($db,'admin_delete_user',[...$data,'user_id'=>1,'confirm'=>'manager'],$admin),403);
ac((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===3,'rejected deletions change no users');
foreach([[1,null,null],[2,2,null],[3,null,'2020-01-01 00:00:00'],[4,null,null]] as [$id,$used,$revoked])query($db,'INSERT INTO invites(id,code_hash,created_by,used_by,revoked_at,expires_at) VALUES (?,?,1,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))',[$id,hash('sha256',(string)$id),$used,$revoked]);
foreach([1,2,3] as $id){adminDelete($db,'admin_delete_invite',['invite_id'=>$id,'confirm'=>(string)$id,'password'=>$pass],$admin);ac(!query($db,'SELECT 1 FROM invites WHERE id=?',[$id])->fetch(),'permanent invite deletion '.$id);}
ac((bool)query($db,'SELECT 1 FROM users WHERE id=2')->fetch(),'deleting used invitation preserves registered account');
query($db,'UPDATE invites SET used_by=2 WHERE id=4');
query($db,"INSERT INTO friendships(low_id,high_id,requester_id,status) VALUES(2,3,2,'accepted')");
query($db,'INSERT INTO blocks(blocker_id,blocked_id) VALUES(2,1)');
query($db,'INSERT INTO conversations(low_id,high_id) VALUES(2,3)');
query($db,"INSERT INTO attachments(id,owner_id,cipher,expires_at) VALUES ('peer-file',3,'cipher',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY)),('own-file',2,'cipher',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY)),('keep-file',3,'cipher',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))");
query($db,"INSERT INTO messages(sender_id,recipient_id,ciphertext,iv,sender_key,recipient_key,attachment_id) VALUES(3,2,'cipher','iv','s','r','peer-file'),(2,3,'cipher','iv','s','r','own-file')");
query($db,'INSERT INTO dialogs(user_id,peer_id,last_message_id,last_at) VALUES(2,3,1,UTC_TIMESTAMP()),(3,2,2,UTC_TIMESTAMP())');
query($db,"INSERT INTO rtc_signals(sender_id,recipient_id,envelope,expires_at) VALUES(2,3,'signal',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))");
$_SESSION=['uid'=>2,'auth_version'=>1];identity($db);
query($db,"INSERT INTO invites(id,code_hash,created_by,used_by,expires_at,use_limit,use_count) VALUES (5,?,1,2,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY),3,1)",[hash('sha256','multiple')]);
query($db,"INSERT INTO chat_groups(owner_id,title) VALUES (2,'retained')");
ar(fn()=>adminDelete($db,'admin_delete_user',$data,$admin),409);
query($db,'DELETE FROM chat_groups WHERE owner_id=2');
adminDelete($db,'admin_delete_user',$data,$admin);
ac((int)$db->query('SELECT COUNT(*) FROM invites WHERE id=5 AND used_by IS NULL AND use_count=1 AND use_limit=3')->fetchColumn()===1,'deleting member preserves unused invitation capacity');
query($db,'DELETE FROM invites WHERE id=5');
ac(!query($db,'SELECT 1 FROM users WHERE id=2')->fetch(),'account permanently removed');
foreach(['messages','dialogs','friendships','blocks','conversations','rtc_signals','invites'] as $table)ac((int)$db->query('SELECT COUNT(*) FROM '.$table)->fetchColumn()===0,$table.' dependencies removed');
ac((int)$db->query('SELECT COUNT(*) FROM attachments')->fetchColumn()===1&&(bool)query($db,"SELECT 1 FROM attachments WHERE id='keep-file'")->fetch(),'peer attachment removed, unrelated file retained');
ar(fn()=>identity($db),401);
ac((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===2,'manager and unrelated member retained');
ar(fn()=>adminDelete($db,'admin_delete_user',$data,$admin),404);
ac(!$db->inTransaction(),'no transaction remains after missing target');
echo "Admin deletion checks: $checks passed.\n";
