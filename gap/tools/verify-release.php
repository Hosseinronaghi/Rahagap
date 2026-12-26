<?php
declare(strict_types=1);
// Offline verifier: no configuration, network or installation writes.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/updater.php';
try{
 if(!isset($argv[1])||!is_file($argv[1]))throw new RuntimeException('Usage: php verify-release.php RELEASE.zip [DETACHED.sig] [EXPECTED_PUBLIC_KEY_BASE64]');
 $zip=new ZipArchive();if($zip->open($argv[1])!==true)throw new RuntimeException('ZIP cannot be opened');
 $manifest=$zip->getFromName('release.json');$signature=isset($argv[2])&&$argv[2]!=='-'?file_get_contents($argv[2]):$zip->getFromName('release.sig');
 $trusted=RAHA_UPDATE_KEYS;
 if(isset($argv[3])){if(strlen((string)base64_decode($argv[3],true))!==32)throw new RuntimeException('Public key must be 32 bytes');$trusted=['publisher-2026-01'=>$argv[3]];}
 if(!is_string($manifest)||!is_string($signature)||strlen($manifest)>150000||strlen($signature)>1024)throw new RuntimeException('Manifest/signature missing or oversized');
 verifyReleaseSignature($manifest,$signature,$trusted);$release=json_decode($manifest,true,16,JSON_THROW_ON_ERROR);
 if(($release['application']??'')!=='raha-gap'||!is_array($release['files']??null))throw new RuntimeException('Wrong application');
 $names=[];for($i=0;$i<$zip->numFiles;$i++){$name=$zip->getNameIndex($i);if(isset($names[$name])||!in_array($name,['release.json','release.sig'],true)&&!isset($release['files'][$name]))throw new RuntimeException('Unexpected or duplicate path');$names[$name]=true;}
 foreach($release['files']as $name=>$hash){if(!updatePath($name))throw new RuntimeException('Unsafe path');$stat=$zip->statName($name);if(!$stat||$stat['size']>5000000||!hash_equals($hash,hash('sha256',$zip->getFromName($name))))throw new RuntimeException('File hash mismatch');}
 echo 'Publisher signature and '.count($release['files']).' file hashes verified for '.$release['version'].PHP_EOL;
}catch(Throwable $e){fwrite(STDERR,'Verification failed: '.$e->getMessage().PHP_EOL);exit(1);}
