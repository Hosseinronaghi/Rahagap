<?php
declare(strict_types=1);
require_once __DIR__.'/release.php';
require_once __DIR__.'/update-trust.php';
function verifyReleaseSignature(string $manifest,string $signature,array $trusted=RAHA_UPDATE_KEYS): void {
 if(!function_exists('sodium_crypto_sign_verify_detached'))fail('برای ارتقای امضاشده افزونهٔ Sodium لازم است.',503);
 try{$s=json_decode($signature,true,4,JSON_THROW_ON_ERROR);}catch(Throwable $e){fail('امضای ناشر معتبر نیست.');}
 if(!is_array($s)||!is_string($s['key_id']??null)||!is_string($s['signature']??null))fail('امضای ناشر معتبر نیست.');
 $pub=$trusted[$s['key_id']]??null;$sig=base64_decode($s['signature']??'',true);
 if(!$pub||$sig===false||strlen($sig)!==64||!sodium_crypto_sign_verify_detached($sig,"raha-release-v1\0".$manifest,base64_decode($pub,true)))fail('امضای ناشر بسته معتبر نیست.');
}

function removeUpdateTree(string $path): void {
    if(is_link($path)||is_file($path)){unlink($path);return;}
    if(!is_dir($path))return;
    foreach(new DirectoryIterator($path) as $item)if(!$item->isDot())removeUpdateTree($item->getPathname());rmdir($path);
}
function updatePath(string $name): bool {
    if(!preg_match('~^(?:gap/(?:app/|upgrades/|tools/)[A-Za-z0-9_./-]+|gap/schema\.sql|gap/config\.example\.php|public_html/gap/[A-Za-z0-9_./-]+)$~D',$name))return false;
    if(str_contains($name,'..')||str_contains($name,'//')||str_ends_with($name,'/')||preg_match('~(?:^|/)\.(?!htaccess$)~',$name))return false;
    return !str_ends_with($name,'config.php') && !preg_match('~\.(?:pem|key|log|zip)$~i',$name);
}
function updateTarget(string $name,string $private,string $public): string {
    if(!updatePath($name))fail('مسیر فایل بسته مجاز نیست.');
    $base=str_starts_with($name,'gap/')?$private:$public;
    $relative=substr($name,str_starts_with($name,'gap/')?4:16);
    $target=$base.'/'.$relative;$parent=$base;
    foreach(explode('/',$relative) as $part){$parent.='/'.$part;if(is_link($parent))fail('مسیر نمادین برای ارتقا مجاز نیست.');}
    return $target;
}
function stageUpdate(string $zipPath,string $expected,string $private,string $public,array $trusted=RAHA_UPDATE_KEYS): array {
    if(!class_exists(ZipArchive::class))fail('افزونه PHP ZipArchive روی هاست فعال نیست.',503);
    if(!preg_match('/^[a-f0-9]{64}$/D',$expected)||!hash_equals($expected,hash_file('sha256',$zipPath)))fail('SHA-256 بسته با مقدار واردشده یکسان نیست.');
    $zip=new ZipArchive();if($zip->open($zipPath)!==true)fail('فایل ZIP باز نشد.');
    $stage=$private.'/updates/'.bin2hex(random_bytes(16));$total=0;$names=[];
    try{
        if($zip->numFiles<2||$zip->numFiles>300)fail('تعداد فایل بسته مجاز نیست.');
        for($i=0;$i<$zip->numFiles;$i++){
            $stat=$zip->statIndex($i);if(!$stat)fail('فهرست ZIP معتبر نیست.');$name=$stat['name'];
            if(isset($names[$name])||(!in_array($name,['release.json','release.sig'],true)&&!updatePath($name)))fail('بسته مسیر نامعتبر یا تکراری دارد.');
            $opsys=0;$attrs=0;$zip->getExternalAttributesIndex($i,$opsys,$attrs);
            if(($attrs>>16&0170000)===0120000)fail('فایل نمادین در ZIP مجاز نیست.');
            if($stat['size']>5000000||($total+=$stat['size'])>30000000)fail('حجم بازشده بسته بیش از حد مجاز است.');
            $names[$name]=$stat;
        }
        if(!isset($names['release.json'])||$names['release.json']['size']>150000)fail('manifest نسخه موجود یا معتبر نیست.');
        if(!isset($names['release.sig'])||$names['release.sig']['size']>1024)fail('امضای ناشر در بسته موجود نیست.');
        $rawManifest=$zip->getFromName('release.json');verifyReleaseSignature($rawManifest,$zip->getFromName('release.sig'),$trusted);
        $manifest=json_decode($rawManifest,true,16,JSON_THROW_ON_ERROR);
        if(($manifest['application']??'')!=='raha-gap'||!preg_match('/^\d+\.\d+\.\d+$/D',$manifest['version']??'')||version_compare($manifest['version'],RAHA_VERSION,'<=')||!is_array($manifest['files']??null))fail('این بسته نسخهٔ جدید معتبر رها گپ نیست.');
        if(version_compare(RAHA_VERSION,$manifest['minimum_version']??'99.0.0','<'))fail('ابتدا نسخهٔ میانی موردنیاز را نصب کنید.');
        $required=['gap/app/bootstrap.php','gap/app/migrate.php','gap/app/updater.php','public_html/gap/index.php','public_html/gap/api.php','public_html/gap/update.php','public_html/gap/asset-map.json'];
        foreach($required as $name)if(!isset($manifest['files'][$name]))fail('فایل ضروری بسته موجود نیست.');
        if(count($manifest['files'])!==count($names)-2)fail('فهرست و محتوای بسته همسان نیستند.');
        if(!is_dir($stage)&&!mkdir($stage,0700,true))fail('ساخت پوشه خصوصی ارتقا ممکن نیست.',503);
        foreach($manifest['files'] as $name=>$hash){
            if(!is_string($hash)||!preg_match('/^[a-f0-9]{64}$/D',$hash)||!isset($names[$name]))fail('هش فایل بسته معتبر نیست.');
            $target=updateTarget($name,$private,$public);if(file_exists($target)&&!is_writable($target))fail('فایل مقصد قابل نوشتن نیست.',503);
            $ancestor=dirname($target);while(!is_dir($ancestor))$ancestor=dirname($ancestor);if(!is_writable($ancestor))fail('پوشه مقصد قابل نوشتن نیست.',503);
            $stream=$zip->getStream($name);if(!$stream)fail('خواندن فایل ZIP ممکن نیست.');
            $bytes=stream_get_contents($stream,5000001);fclose($stream);
            if($bytes===false||strlen($bytes)!==$names[$name]['size']||!hash_equals($hash,hash('sha256',$bytes)))fail('محتوای فایل با manifest تطبیق ندارد.');
            $dest=$stage.'/new/'.$name;if(!is_dir(dirname($dest)))mkdir(dirname($dest),0700,true);
            if(file_put_contents($dest,$bytes,LOCK_EX)!==strlen($bytes))fail('فضای ذخیره‌سازی ارتقا کافی نیست.',503);
        }
        file_put_contents($stage.'/job.json',json_encode(['manifest'=>$manifest,'applied'=>[]],JSON_THROW_ON_ERROR),LOCK_EX);
        return ['stage'=>$stage,'version'=>$manifest['version'],'count'=>count($manifest['files'])];
    }catch(Throwable $e){removeUpdateTree($stage);throw $e;}finally{$zip->close();}
}
function rollbackUpdate(string $stage,string $private,string $public): void {
    $job=json_decode(file_get_contents($stage.'/job.json'),true,16,JSON_THROW_ON_ERROR);
    foreach(array_reverse($job['applied']) as $name){$target=updateTarget($name,$private,$public);$old=$stage.'/old/'.$name;
        if(is_file($old)){if(!copy($old,$target))throw new RuntimeException('Rollback copy failed');}elseif(is_file($target))unlink($target);
        if(function_exists('opcache_invalidate'))opcache_invalidate($target,true);
    }
    @unlink($private.'/maintenance.lock');
}
function applyUpdate(string $stage,string $private,string $public): void {
    $job=json_decode(file_get_contents($stage.'/job.json'),true,16,JSON_THROW_ON_ERROR);
    if(is_file($private.'/maintenance.lock'))fail('ارتقای دیگری تکمیل نشده است.',409);
    if($job['applied'])fail('این بسته قبلاً اعمال شده است.',409);
    if(file_put_contents($private.'/maintenance.lock',json_encode(['started'=>time(),'stage'=>basename($stage)]),LOCK_EX)===false)fail('فعال‌کردن حالت نگهداری ممکن نیست.',503);
    try{
        foreach($job['manifest']['files'] as $name=>$hash){
            $source=$stage.'/new/'.$name;if(!hash_equals($hash,hash_file('sha256',$source)))fail('فایل آمادهٔ ارتقا تغییر کرده است.');
            $target=updateTarget($name,$private,$public);$old=$stage.'/old/'.$name;
            if(is_file($target)){if(!is_dir(dirname($old)))mkdir(dirname($old),0700,true);if(!copy($target,$old))fail('ذخیره نسخه قبلی کد ممکن نیست.',503);}
            if(!is_dir(dirname($target)))mkdir(dirname($target),0755,true);
            // Log before mutation so an interrupted write is reversible.
            $job['applied'][]=$name;file_put_contents($stage.'/job.json',json_encode($job,JSON_THROW_ON_ERROR),LOCK_EX);
            $temp=$target.'.upgrade-'.bin2hex(random_bytes(5));
            if(!copy($source,$temp)||!chmod($temp,str_starts_with($name,'gap/')?0600:0644)||!rename($temp,$target))fail('نوشتن نسخه جدید ممکن نیست.',503);
            if(function_exists('opcache_invalidate'))opcache_invalidate($target,true);
        }
    }catch(Throwable $e){rollbackUpdate($stage,$private,$public);throw $e;}
}
