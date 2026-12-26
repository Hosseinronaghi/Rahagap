<?php
// Requires a dedicated EMPTY raha_gap_test* database. No production data.
declare(strict_types=1);
ob_start();require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
if(PHP_SAPI!=='cli'||!isset($argv[1]))exit('Usage: php server.test.php TEST_CONFIG.php');
$config=require $argv[1];$db=db($config);
if(!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Refusing: use an EMPTY raha_gap_test* database.');
prepareInstall($db);$fixture=json_decode(file_get_contents(__DIR__.'/fixture.json'),true,512,JSON_THROW_ON_ERROR);
session_start();$_SERVER['REMOTE_ADDR']='127.0.0.1';$_SESSION['csrf']='test-csrf';$config['setup_token']='test-setup-'.str_repeat('a',40);
$checks=0;
function check(bool $ok,string $name): void {global $checks;if(!$ok)throw new RuntimeException($name);$checks++;echo "PASS: $name\n";}
function rejects(callable $fn,int $status): void {try{$fn();}catch(ApiError $e){check($e->status===$status,"HTTP $status rejected");return;}throw new RuntimeException('Expected rejection');}
function requestAs(?int $uid,string $action,array $data=[]): array {
 global $db,$config;
 $saved=$_SESSION;if(session_status()!==PHP_SESSION_ACTIVE){session_start();$_SESSION=$saved;}
 if((int)($_SESSION['uid']??0)!==(int)($uid??0))unset($_SESSION['session_ref'],$_SESSION['session_secret']);
 if($uid===null)unset($_SESSION['uid']);else{$_SESSION['uid']=$uid;$_SESSION['auth_version']=(int)query($db,'SELECT auth_version FROM users WHERE id=?',[$uid])->fetchColumn();}
 $_SESSION['started_at']=$_SESSION['last_activity']=time();$_SESSION['reauth_at']=time();$_SESSION['csrf']='test-csrf';
 return handle($db,$config,$action,['csrf'=>'test-csrf',...$data]);
}
$regA=['csrf'=>'test-csrf',...$fixture['a'],'password'=>'different vault password A','invite'=>'wrong-setup-token'];
rejects(fn()=>handle($db,$config,'register',$regA,true),403);check(!$db->inTransaction(),'failed registration rolls back');
$regA['invite']=$config['setup_token'];$a=handle($db,$config,'register',$regA,true)['user'];check($a['role']==='admin','first account is administrator');
$code=requestAs(1,'invite')['invite'];check(strlen($code)===6&&preg_match('/^[A-HJ-NP-Z2-9]{6}$/D',$code)===1,'invitation is six unambiguous characters');
$b=requestAs(null,'register',[...$fixture['b'],'password'=>'different vault password B','invite'=>$code])['user'];check($b['role']==='member','invitation creates member');
rejects(fn()=>requestAs(2,'invite'),403);rejects(fn()=>requestAs(2,'users'),403);
rejects(fn()=>requestAs(null,'register',[...$fixture['b'],'username'=>'another_user','password'=>'test pass 123456','invite'=>$code]),403);
$code2=requestAs(1,'invite')['invite'];$inviteId=(int)query($db,'SELECT id FROM invites WHERE code_hash=?',[securityDigest('invite',$code2)])->fetchColumn();requestAs(1,'revoke_invite',['invite_id'=>$inviteId]);
rejects(fn()=>requestAs(null,'register',[...$fixture['b'],'username'=>'revoked_user','password'=>'test pass 123456','invite'=>$code2]),403);
check(!$db->inTransaction(),'used and revoked invitation failures leave no transaction');
$search=requestAs(2,'user_search',['username'=>'test_admin']);check((int)$search['user']['id']===1,'exact username search works');
$send=[...$fixture['packetV3'],'other'=>2];rejects(fn()=>requestAs(1,'send',$send),403);
requestAs(2,'friend_request',['other'=>1]);rejects(fn()=>requestAs(2,'friend_accept',['other'=>1]),409);
requestAs(1,'friend_accept',['other'=>2]);check(requestAs(1,'friends')['friends'][0]['status']==='accepted','friend request requires recipient acceptance');
$id=requestAs(1,'send',$send)['id'];check(requestAs(1,'send',$send)['id']===$id,'signed send retry is idempotent');
check((int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===1,'retry inserts no duplicate');
$sync=requestAs(2,'sync');check((int)$sync['meta']['dialogs'][0]['unread_count']===1,'incoming dialog has one unread message');
requestAs(2,'read',['other'=>1,'id'=>$id]);check((int)requestAs(2,'sync')['meta']['dialogs'][0]['unread_count']===0,'read cursor clears unread count');
$bad=$send;$bad['ciphertext'][0]=$bad['ciphertext'][0]==='A'?'B':'A';rejects(fn()=>requestAs(1,'send',$bad),403);
$old=$send;$old['protocol_version']=1;rejects(fn()=>requestAs(1,'send',$old),400);
requestAs(2,'profile',['display_name'=>'دوست فارسی']);check(requestAs(1,'friends')['friends'][0]['display_name']==='دوست فارسی','display name updates for friends');
rejects(fn()=>requestAs(2,'profile',['display_name'=>"bad\u{202e}name"]),400);
requestAs(2,'block',['other'=>1]);rejects(fn()=>requestAs(1,'send',$send),403);check(requestAs(1,'user_search',['username'=>'test_member'])['user']===null,'block hides search result');
check(count(requestAs(1,'messages',['other'=>2])['messages'])===1,'blocking retains readable historical envelopes');
requestAs(2,'unblock',['other'=>1]);rejects(fn()=>requestAs(1,'send',$send),403);
requestAs(1,'friend_request',['other'=>2]);requestAs(2,'friend_accept',['other'=>1]);
for($i=0;$i<29;$i++)requestAs(1,'send',[...$fixture['bulkMessages'][$i],'other'=>2]);
rejects(fn()=>requestAs(1,'send',[...$fixture['bulkMessages'][29],'other'=>2]),429);check((int)$db->query('SELECT COUNT(*) FROM messages')->fetchColumn()===30,'rate limit enforces thirty messages per minute');
check(count(requestAs(2,'messages',['other'=>1])['messages'])===25,'history page is limited to twenty-five');
$auth=['username'=>'test_admin','auth_token'=>$fixture['a']['recovery_auth_token']];
check(requestAs(null,'recovery_fetch',$auth)['recovery']['public_key']===$fixture['a']['public_key'],'recovery authentication returns encrypted bundle');
rejects(fn()=>requestAs(null,'recovery_fetch',[...$auth,'auth_token'=>$fixture['b']['recovery_auth_token']]),400);
$reset=$fixture['recoveryReset'];$wrong=$reset;$wrong['password']='tampered password 123';rejects(fn()=>requestAs(null,'recovery_reset',$wrong),403);
requestAs(null,'recovery_reset',$reset);
check(query($db,'SELECT public_key,signing_public_key FROM users WHERE id=1')->fetch()['public_key']===$fixture['a']['public_key'],'reset preserves original encryption identity');
$_SESSION['uid']=1;$_SESSION['auth_version']=1;rejects(fn()=>identity($db),401);
rejects(fn()=>requestAs(null,'recovery_fetch',$auth),400);
$login=requestAs(null,'login',['username'=>'test_admin','password'=>$reset['password']]);check((int)$login['user']['auth_version']===2,'new password works and session version advances');
requestAs(1,'recovery_set',$fixture['recoverySet']);
rejects(fn()=>requestAs(null,'recovery_fetch',['username'=>'test_admin','auth_token'=>$reset['recovery_auth_token']]),400);
check(requestAs(1,'admin_users')['users'][1]['username']==='test_member','administrator has complete user list');
requestAs(1,'admin_toggle_user',['user_id'=>2]);rejects(fn()=>requestAs(2,'friends'),401);
query($db,'INSERT INTO login_attempts(identity_hash,failures,updated_at) VALUES (?,1,DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY))',[str_repeat('a',64)]);
check(cleanup($db)['login_attempts']>=1,'old rate-limit data is cleaned');
echo "Core server checks: $checks passed.\n";ob_end_flush();
