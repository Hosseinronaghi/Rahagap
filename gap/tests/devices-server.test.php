<?php
declare(strict_types=1);ob_start();require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
$config=require $argv[1];$db=db($config);
if(PHP_SAPI!=='cli'||!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Use EMPTY test DB only');
prepareInstall($db);$checks=0;$_SERVER['REMOTE_ADDR']='127.0.0.1';
function dc(bool $ok,string $label): void {global $checks;if(!$ok)throw new RuntimeException($label);$checks++;echo "PASS: $label\n";}
function dr(callable $f,int $status): void {try{$f();}catch(ApiError $e){dc($e->status===$status,'reject HTTP '.$status);return;}throw new RuntimeException('Expected rejection');}
$admin=['id'=>1,'role'=>'admin'];$member=['id'=>2,'role'=>'member'];
dc(!appEnabled($db),'Android access disabled on new install');
dr(fn()=>appAdminHandle($db,'app_code',[],$member),403);
dr(fn()=>appAdminHandle($db,'app_toggle',['enabled'=>1],$admin),400);
dr(fn()=>appAdminHandle($db,'app_code',[],$admin),409);
appAdminHandle($db,'app_toggle',['enabled'=>true],$admin);
$code=appAdminHandle($db,'app_code',[],$admin)['code'];dc((bool)preg_match('/^[A-F0-9]{32}$/D',$code),'128-bit activation code');
$stored=$db->query('SELECT code_hash FROM app_activation_codes')->fetchColumn();dc($stored!==$code&&$stored!==hash('sha256',$code),'activation uses domain-separated HMAC');
dr(fn()=>appActivate($db,['code'=>str_repeat('Z',32),'label'=>'phone']),403);
$result=appActivate($db,['code'=>$code,'label'=>'گوشی آزمایشی']);dc(strlen($result['token'])===64,'256-bit device bearer');dc(appDevice($db,$result['token'])['id']===$result['device']['id'],'authorized device recognized');
dr(fn()=>appActivate($db,['code'=>$code,'label'=>'second']),403);
dc((int)$db->query('SELECT COUNT(*) FROM app_devices')->fetchColumn()===1,'replayed activation creates no extra device');
dr(fn()=>appDevice($db,str_repeat('a',64)),403);
$rows=appAdminHandle($db,'app_admin',[],$admin)['devices'];dc(!isset($rows[0]['token_hash'])&&!isset($rows[0]['token']),'device list exposes no token/hash');
$_COOKIE['raha_device']=$result['token'];appDeviceGate($db);dc(true,'device cookie checked before API');
appAdminHandle($db,'app_revoke',['device_id'=>$result['device']['id']],$admin);dr(fn()=>appDeviceGate($db),403);
unset($_COOKIE['raha_device']);appDeviceGate($db);dc(true,'authorized web path remains independent of app devices');
$code=appAdminHandle($db,'app_code',[],$admin)['code'];query($db,'UPDATE app_activation_codes SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE code_hash=?',[securityDigest('activation',$code)]);dr(fn()=>appActivate($db,['code'=>$code,'label'=>'expired']),403);
$code=appAdminHandle($db,'app_code',[],$admin)['code'];appAdminHandle($db,'app_revoke_codes',[],$admin);dr(fn()=>appActivate($db,['code'=>$code,'label'=>'revoked']),403);
$code=appAdminHandle($db,'app_code',[],$admin)['code'];$result=appActivate($db,['code'=>$code,'label'=>'second valid']);appAdminHandle($db,'app_toggle',['enabled'=>false],$admin);dr(fn()=>appDevice($db,$result['token']),403);
appAdminHandle($db,'app_toggle',['enabled'=>true],$admin);dc(appDevice($db,$result['token'])['id']===$result['device']['id'],'global access toggle preserves registered devices');
dc(!$db->inTransaction(),'activation error paths release all transactions');
$newCode=appAdminHandle($db,'app_code',[],$admin);
$available=appAdminHandle($db,'app_admin',[],$admin)['codes'];
$entry=array_values(array_filter($available,fn($r)=>$r['id']===$newCode['code_id']))[0];
dc($entry['state']==='active'&&!isset($entry['code_hash'])&&!isset($entry['code']),'activation admin list uses opaque identifiers');
dr(fn()=>appAdminHandle($db,'app_delete_code',['code_id'=>$newCode['code_id']],$member),403);
appAdminHandle($db,'app_delete_code',['code_id'=>$newCode['code_id']],$admin);
dc(!query($db,'SELECT 1 FROM app_activation_codes WHERE code_hash=?',[securityDigest('activation',$newCode['code'])])->fetch(),'delete physically removes unused code');
dr(fn()=>appActivate($db,['code'=>$newCode['code'],'label'=>'deleted']),403);
dr(fn()=>appAdminHandle($db,'app_delete_code',['code_id'=>$newCode['code_id']],$admin),404);
$used=activationCodeID(securityDigest('activation',$code));
appAdminHandle($db,'app_delete_code',['code_id'=>$used],$admin);
dc(appDevice($db,$result['token'])['id']===$result['device']['id'],'deleting a consumed code does not revoke the device');
$db->exec('DELETE FROM request_limits');
$single=appAdminHandle($db,'app_code',[],$admin);$one=$single['code'];$codeId=$single['code_id'];
dr(fn()=>appAdminHandle($db,'app_disable_code',['code_id'=>$codeId],$member),403);
appAdminHandle($db,'app_disable_code',['code_id'=>$codeId],$admin);
dr(fn()=>appActivate($db,['code'=>$one,'label'=>'inactive']),403);
appAdminHandle($db,'app_delete_code',['code_id'=>$codeId],$admin);
$raceCode=appAdminHandle($db,'app_code',[],$admin)['code'];$jobs=[];$files=[];
try{
 for($i=0;$i<2;$i++){$file=tempnam(sys_get_temp_dir(),'raha-app-race-');$files[]=$file;file_put_contents($file,json_encode(['code'=>$raceCode,'label'=>'race-'.$i]));$pipes=[];$proc=proc_open([getenv('PHP_BIN')?:PHP_BINARY,__DIR__.'/race-worker.php',$argv[1],$file,'app'],[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);fclose($pipes[0]);$jobs[]=[$proc,$pipes];}
 $statuses=[];foreach($jobs as [$proc,$pipes]){$body=stream_get_contents($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);dc(proc_close($proc)===0,'parallel activation worker completes without DB deadlock');$statuses[]=json_decode($body,true,512,JSON_THROW_ON_ERROR)['status'];}sort($statuses);dc($statuses===[200,403],'single code authorizes exactly one simultaneous activation');
}finally{foreach($files as $file)unlink($file);}
dr(fn()=>appActivate($db,['code'=>str_repeat('A',32),'label'=>"bad\u{202e}label"]),400);
query($db,'INSERT INTO app_activation_codes(code_hash,created_by,expires_at) VALUES (?,1,DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY))',[securityDigest('activation','OLD-CLEANUP')]);
dc(cleanup($db)['activation_codes']>=1&&!query($db,'SELECT 1 FROM app_activation_codes WHERE code_hash=?',[securityDigest('activation','OLD-CLEANUP')])->fetch(),'maintenance removes expired activation hashes');
echo "Device server checks: $checks passed.\n";
