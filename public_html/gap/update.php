<?php
declare(strict_types=1);
$root=dirname(__DIR__,2).'/gap';
header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');header('Referrer-Policy: no-referrer');header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
ini_set('display_errors','0');ob_start();$pdo=null;$lock=null;
try{
    require $root.'/app/bootstrap.php';require $root.'/app/updater.php';require_once $root.'/app/migrate.php';
    $config=require $root.'/config.php';
    require_once $root.'/app/transport.php';$https=requestHttps($config,$_SERVER);
    if(!$https&&!in_array($_SERVER['REMOTE_ADDR']??'',['127.0.0.1','::1'],true))fail('HTTPS لازم است.',403);
    if($_SERVER['REQUEST_METHOD']!=='POST')fail('درخواست معتبر نیست.',405);
    ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');session_name('raha_session');
    session_set_cookie_params(['lifetime'=>0,'path'=>rtrim($config['base_path'],'/')?:'/','secure'=>$https,'httponly'=>true,'samesite'=>'Strict']);
    if(!session_start())fail('نشست هاست قابل ذخیره نیست.',503);expireSession($config);csrf($_POST);
    $pdo=db($config);if(schemaReady($pdo))appDeviceGate($pdo);$me=query($pdo,'SELECT id,role,auth_version,disabled_at FROM users WHERE id=?',[$_SESSION['uid']??0])->fetch();
    if(!$me||$me['disabled_at']!==null||(int)$me['auth_version']!==(int)($_SESSION['auth_version']??0))fail('نشست منقضی شده است.',401);
    if($me['role']!=='admin')fail('فقط مدیر مجاز است.',403);
    $action=$_POST['action']??'';
    if($action==='status'){
        $id=$_SESSION['update_stage']??'';$job=null;
        if(preg_match('/^[a-f0-9]{32}$/D',$id)&&is_file($root.'/updates/'.$id.'/job.json'))$job=json_decode(file_get_contents($root.'/updates/'.$id.'/job.json'),true,16,JSON_THROW_ON_ERROR);
        $body=['version'=>RAHA_VERSION,'schema'=>(string)query($pdo,"SELECT setting_value FROM app_settings WHERE setting_key='schema_version'")->fetchColumn(),'maintenance'=>is_file($root.'/maintenance.lock'),'staged_version'=>$job['manifest']['version']??null,'applied'=>!empty($job['applied']),'can_finish'=>$job!==null&&!empty($job['applied']),'can_apply'=>$job!==null&&empty($job['applied'])&&(int)($_SESSION['update_expires']??0)>=time()];
    }elseif($action==='stage'){
        if(($_POST['backup_ack']??'')!=='yes')fail('پشتیبان تنظیمات و دیتابیس را تأیید کنید.');
        requestLimit($pdo,'updates:'.$me['id'],5,3600);
        $password=requiredString($_POST,'password',1,256);$hash=query($pdo,'SELECT password_hash FROM users WHERE id=?',[$me['id']])->fetchColumn();
        if(!password_verify($password,$hash))fail('گذرواژه مدیر نادرست است.',403);
        $pdo->beginTransaction();try{consumeFactor($pdo,(int)$me['id'],(string)($_POST['code']??''));$pdo->commit();}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        $upload=$_FILES['package']??null;
        if(!$upload||$upload['error']!==UPLOAD_ERR_OK||$upload['size']>10000000||!is_uploaded_file($upload['tmp_name']))fail('بارگذاری ZIP کامل نشد؛ سقف upload_max_filesize و post_max_size هاست را بررسی کنید.');
        if(is_file($root.'/maintenance.lock'))fail('ارتقای ناتمام وجود دارد؛ ابتدا بازیابی کنید.',409);
        $result=stageUpdate($upload['tmp_name'],strtolower(trim($_POST['sha256']??'')),$root,__DIR__);
        if(isset($_SESSION['update_stage']))removeUpdateTree($root.'/updates/'.$_SESSION['update_stage']);
        $_SESSION['update_stage']=basename($result['stage']);$_SESSION['update_expires']=time()+900;
        unset($result['stage']);$body=$result;
    }elseif(in_array($action,['apply','finish','rollback'],true)){
        $id=$_SESSION['update_stage']??'';if(!preg_match('/^[a-f0-9]{32}$/D',$id)||($action==='apply'&&($_SESSION['update_expires']??0)<time()))fail('فرصت ارتقا پایان یافته؛ برای بازیابی راهنمای خصوصی را ببینید.',409);
        $stage=$root.'/updates/'.$id;if(!is_file($stage.'/job.json'))fail('بسته آماده موجود نیست.',409);
        $lock=fopen($root.'/update.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB))fail('ارتقای دیگری در حال اجراست.',409);
        if($action==='apply'){applyUpdate($stage,$root,__DIR__);$body=['ok'=>true,'needs_finish'=>true];}
        elseif($action==='rollback'){rollbackUpdate($stage,$root,__DIR__);removeUpdateTree($stage);unset($_SESSION['update_stage'],$_SESSION['update_expires']);$body=['ok'=>true];}
        else{
            $job=json_decode(file_get_contents($stage.'/job.json'),true,16,JSON_THROW_ON_ERROR);if(empty($job['applied'])||count($job['applied'])!==count($job['manifest']['files']))fail('ابتدا نصب کامل بسته را انجام دهید.',409);
            foreach($job['manifest']['files'] as $name=>$hash){$target=updateTarget($name,$root,__DIR__);if(!is_file($target)||!hash_equals($hash,hash_file('sha256',$target)))fail('فایل‌های نصب با بستهٔ بررسی‌شده یکسان نیستند؛ بازیابی کد و بررسی دوبارهٔ بسته لازم است.',409);}
            try{migrateCurrent($pdo);@unlink($root.'/maintenance.lock');removeUpdateTree($stage);unset($_SESSION['update_stage'],$_SESSION['update_expires']);$body=['ok'=>true,'version'=>RAHA_VERSION];}
            catch(Throwable $e){rollbackUpdate($stage,$root,__DIR__);throw $e;}
        }
    }else fail('عملیات معتبر نیست.');
    ob_clean();echo json_encode($body,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
}catch(Throwable $e){if($pdo instanceof PDO&&$pdo->inTransaction())$pdo->rollBack();$status=$e instanceof ApiError?$e->status:500;
    if($status===500)error_log('Raha update: '.$e->getMessage());http_response_code($status);ob_clean();echo json_encode(['error'=>$e instanceof ApiError?$e->getMessage():'ارتقا کامل نشد؛ حالت نگهداری و گزارش خطا را بررسی کنید.'],JSON_UNESCAPED_UNICODE);
}finally{if(is_resource($lock)){flock($lock,LOCK_UN);fclose($lock);}}
ob_end_flush();
