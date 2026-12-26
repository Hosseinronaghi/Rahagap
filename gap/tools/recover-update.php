<?php
// Emergency code rollback, independent of application bootstrap or current PHP application files.
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$private=dirname(__DIR__);$id=$argv[1]??'';$public=$argv[2]??dirname($private).'/public_html/gap';
if(!preg_match('/^[a-f0-9]{32}$/D',$id)||!is_dir($public))exit("Usage: php recover-update.php STAGE_ID /home/USER/public_html/gap\n");
$stage=$private.'/updates/'.$id;$job=json_decode(file_get_contents($stage.'/job.json'),true,16,JSON_THROW_ON_ERROR);
$lock=fopen($private.'/update.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB))exit("Another updater is running.\n");
foreach(array_reverse($job['applied']) as $name){
 if(!preg_match('~^(?:gap/(?:app/|upgrades/|tools/)[A-Za-z0-9_./-]+|gap/schema\.sql|gap/config\.example\.php|public_html/gap/[A-Za-z0-9_./-]+)$~D',$name)||str_contains($name,'..')||str_contains($name,'//'))throw new RuntimeException('Unsafe path');
 $target=str_starts_with($name,'gap/')?$private.'/'.substr($name,4):$public.'/'.substr($name,16);
 $old=$stage.'/old/'.$name;if(is_file($old)){if(!copy($old,$target))throw new RuntimeException('Restore failed');}elseif(is_file($target))unlink($target);
 if(function_exists('opcache_invalidate'))opcache_invalidate($target,true);
}
unlink($private.'/maintenance.lock');echo "Code restored. Database changes require checking your separate database backup. Restart PHP workers if opcache still serves old code.\n";
