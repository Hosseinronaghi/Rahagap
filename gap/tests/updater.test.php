<?php
declare(strict_types=1);require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/updater.php';
$base=sys_get_temp_dir().'/raha-updater-test-'.bin2hex(random_bytes(8));mkdir($base,0700);$private=$base.'/gap';$public=$base.'/public_html/gap';mkdir($private,0700,true);mkdir($public,0700,true);$checks=0;$testPair=sodium_crypto_sign_keypair();$testSecret=sodium_crypto_sign_secretkey($testPair);$testTrusted=['test'=>base64_encode(sodium_crypto_sign_publickey($testPair))];
function verifyU(bool $ok,string $label): void{global $checks;if(!$ok)throw new RuntimeException($label);$checks++;echo "PASS: $label\n";}
function rejectedU(callable $fn): void{try{$fn();}catch(ApiError $e){verifyU(true,'unsafe package rejected: '.$e->getMessage());return;}throw new RuntimeException('Unsafe package accepted');}
function bundleU(string $path,array $entries,?array $manifest=null): void {
 $zip=new ZipArchive();$zip->open($path,ZipArchive::CREATE|ZipArchive::OVERWRITE);
 foreach($entries as $name=>$bytes)$zip->addFromString($name,$bytes);
 if($manifest===null){$hashes=[];foreach($entries as $name=>$bytes)$hashes[$name]=hash('sha256',$bytes);$manifest=['application'=>'raha-gap','version'=>'1.2.0','minimum_version'=>'0.9.0','files'=>$hashes];}
 $raw=json_encode($manifest);$zip->addFromString('release.json',$raw);global $testSecret;$zip->addFromString('release.sig',json_encode(['key_id'=>'test','signature'=>base64_encode(sodium_crypto_sign_detached("raha-release-v1\0".$raw,$testSecret))]));$zip->close();
}
try{
 file_put_contents($private.'/config.php','PRIVATE SENTINEL');
 $entries=[];foreach(['gap/app/bootstrap.php','gap/app/migrate.php','gap/app/updater.php','public_html/gap/index.php','public_html/gap/api.php','public_html/gap/update.php','public_html/gap/asset-map.json'] as $name)$entries[$name]='new bytes '.$name;
 $entries['gap/schema.sql']='new schema';$entries['public_html/gap/.htaccess']='new rules';
 $zip=$base.'/test.zip';bundleU($zip,$entries);
 rejectedU(fn()=>stageUpdate($zip,str_repeat('0',64),$private,$public,$testTrusted));
 $safeHash=hash_file('sha256',$zip);rejectedU(fn()=>stageUpdate($zip,$safeHash,$private,$public));
 $stage=stageUpdate($zip,$safeHash,$private,$public,$testTrusted);verifyU(!file_exists($public.'/index.php'),'preview does not change installed files');
 file_put_contents($public.'/index.php','ORIGINAL');applyUpdate($stage['stage'],$private,$public,$testTrusted);verifyU(file_get_contents($public.'/index.php')==='new bytes public_html/gap/index.php','approved package applied');
 verifyU(file_get_contents($private.'/config.php')==='PRIVATE SENTINEL','private configuration preserved');verifyU(is_file($private.'/maintenance.lock'),'maintenance remains until fresh-process migration succeeds');
 rejectedU(fn()=>applyUpdate($stage['stage'],$private,$public,$testTrusted));rollbackUpdate($stage['stage'],$private,$public,$testTrusted);verifyU(file_get_contents($public.'/index.php')==='ORIGINAL'&&!file_exists($public.'/api.php'),'rollback restores old code and removes new files');verifyU(!is_file($private.'/maintenance.lock'),'rollback releases maintenance');
 foreach(['../escape.php','public_html/gap/../escape.php','gap/config.php','public_html/gap/assets/../../config.php','public_html/gap/.user.ini'] as $bad){bundleU($zip,[...$entries,$bad=>'bad']);rejectedU(fn()=>stageUpdate($zip,hash_file('sha256',$zip),$private,$public,$testTrusted));}
 bundleU($zip,$entries);$z=new ZipArchive();$z->open($zip);$z->setExternalAttributesName('public_html/gap/index.php',ZipArchive::OPSYS_UNIX,(0120777<<16));$z->close();rejectedU(fn()=>stageUpdate($zip,hash_file('sha256',$zip),$private,$public,$testTrusted));
 $manifest=['application'=>'raha-gap','version'=>'1.2.0','minimum_version'=>'0.9.0','files'=>array_map(fn($s)=>hash('sha256',$s),$entries)];$manifest['files']['public_html/gap/index.php']=str_repeat('0',64);bundleU($zip,$entries,$manifest);rejectedU(fn()=>stageUpdate($zip,hash_file('sha256',$zip),$private,$public,$testTrusted));
 $manifest['version']='0.9.0';bundleU($zip,$entries,$manifest);rejectedU(fn()=>stageUpdate($zip,hash_file('sha256',$zip),$private,$public,$testTrusted));
 bundleU($zip,[...$entries,'public_html/gap/assets/bomb.txt'=>str_repeat('x',5000001)]);rejectedU(fn()=>stageUpdate($zip,hash_file('sha256',$zip),$private,$public,$testTrusted));
 verifyU(!file_exists($base.'/escape.php'),'no files escape approved roots');echo "Updater checks: $checks passed.\n";
}finally{removeUpdateTree($base);}
