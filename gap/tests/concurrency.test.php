<?php
// Uses two independent PHP processes and real InnoDB locks. Dedicated empty test database only.
declare(strict_types=1);
require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
if(PHP_SAPI!=='cli'||!isset($argv[1]))exit('Usage: php concurrency.test.php EMPTY_TEST_CONFIG.php');
$config=require $argv[1];$db=db($config);
if(!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Refusing: EMPTY raha_gap_test* only.');
prepareInstall($db);$fixture=json_decode(file_get_contents(__DIR__.'/fixture.json'),true,512,JSON_THROW_ON_ERROR);
function race(array $payloads,string $mode,string $configFile): array {
    $jobs=[];$paths=[];$php=getenv('PHP_BIN')?:PHP_BINARY;
    try{
        foreach($payloads as $body){$file=tempnam(sys_get_temp_dir(),'raha-race-');$paths[]=$file;file_put_contents($file,json_encode($body,JSON_THROW_ON_ERROR));
            $pipes=[];$proc=proc_open([$php,__DIR__.'/race-worker.php',$configFile,$file,$mode],[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);fclose($pipes[0]);$jobs[]=[$proc,$pipes];}
        $results=[];foreach($jobs as [$proc,$pipes]){$out=stream_get_contents($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);$exit=proc_close($proc);if($exit!==0)throw new RuntimeException('Worker failed: '.$err.$out);$results[]=json_decode($out,true,512,JSON_THROW_ON_ERROR);}return $results;
    }finally{foreach($paths as $file)unlink($file);}
}
function checkR(bool $ok,string $label): void {if(!$ok)throw new RuntimeException($label);echo "PASS: $label\n";}
$setup='race-setup-'.str_repeat('x',40);$temporary=tempnam(sys_get_temp_dir(),'raha-race-config-');
file_put_contents($temporary,'<?php return '.var_export([...$config,'setup_token'=>$setup],true).';');
try{
    $first=[];foreach([0,1] as $i)$first[]=[...$fixture['a'],'username'=>'first_'.$i,'password'=>'first admin pass 123','invite'=>$setup];
    $out=race($first,'admin',$temporary);$success=array_filter($out,fn($x)=>$x['status']===200);
    checkR(count($success)===1&&(int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===1,'two simultaneous first signups create exactly one account');
    checkR((int)$db->query("SELECT COUNT(*) FROM users WHERE role='admin'")->fetchColumn()===1,'only one administrator wins first-run race');
    $u=$fixture['b'];for($id=2;$id<=499;$id++)query($db,'INSERT INTO users(id,username,password_hash,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv) VALUES (?,?,?,?,?,?,?,?,?,?)',[$id,'seed_'.$id,'seed-only',$u['public_key'],$u['encrypted_private_key'],$u['key_salt'],$u['key_iv'],$u['signing_public_key'],$u['encrypted_signing_key'],$u['signing_iv']]);
    $requests=[];foreach(['ABC234','ABC235'] as $i=>$code){query($db,'INSERT INTO invites(code_hash,created_by,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY))',[securityDigest('invite',$code)]);$requests[]=[...$fixture['b'],'username'=>'last_'.$i,'password'=>'last member pass 123','invite'=>$code];}
    $out=race($requests,'member',$temporary);$statuses=array_column($out,'status');sort($statuses);
    checkR($statuses===[200,403],'only one parallel signup wins the final account slot');
    checkR((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===500,'capacity remains exactly five hundred accounts');
    checkR((int)$db->query('SELECT COUNT(*) FROM invites WHERE used_by IS NOT NULL')->fetchColumn()===1,'only successful signup consumes its invitation');
}finally{unlink($temporary);}
