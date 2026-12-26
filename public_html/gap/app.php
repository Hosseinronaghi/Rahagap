<?php
declare(strict_types=1);
// Stateless activation endpoint: no account password, vault password or PHP session is accepted here.
ini_set('display_errors','0');
header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
$root=dirname(__DIR__,2).'/gap';$db=null;
try{
    require $root.'/app/bootstrap.php';require_once $root.'/app/migrate.php';
    $config=require $root.'/config.php';
    if(is_file($root.'/maintenance.lock'))fail('در حال ارتقا؛ کمی بعد تلاش کنید.',503);
    require_once $root.'/app/transport.php';$https=requestHttps($config,$_SERVER);
    if(!$https&&!in_array($_SERVER['REMOTE_ADDR']??'',['127.0.0.1','::1'],true))fail('HTTPS لازم است.',403);
    if($https)header('Strict-Transport-Security: max-age=31536000');
    if(($_SERVER['REQUEST_METHOD']??'')!=='POST')fail('درخواست نامعتبر است.',405);
    if(!preg_match('~^application/json(?:\s*;|\s*$)~i',(string)($_SERVER['CONTENT_TYPE']??'')))fail('نوع داده نامعتبر است.',415);
    if((int)($_SERVER['CONTENT_LENGTH']??0)>4096)fail('درخواست بزرگ است.',413);
    $raw=file_get_contents('php://input',false,null,0,4097);if($raw===false||strlen($raw)>4096)fail('درخواست بزرگ است.',413);
    $data=json_decode($raw,true,8,JSON_THROW_ON_ERROR);if(!is_array($data))fail('داده نامعتبر است.');
    $db=db($config);if(!schemaReady($db))fail('ساختار دیتابیس سرور باید به‌روزرسانی شود.',409);
    $action=requiredString($data,'action',2,20);
    if($action==='activate')$result=appActivate($db,$data);
    elseif($action==='status'||$action==='release'){
        $auth=(string)($_SERVER['HTTP_AUTHORIZATION']??'');
        if(!preg_match('/^Bearer ([a-f0-9]{64})$/D',$auth,$m))fail('مجوز دستگاه معتبر نیست.',403);
        $device=appDevice($db,$m[1]);
        if($action==='release')query($db,'UPDATE app_devices SET revoked_at=UTC_TIMESTAMP() WHERE id=?',[$device['id']]);
        $result=['device'=>$device,'version'=>RAHA_VERSION,'protocol'=>1,'ok'=>true];
    }else fail('درخواست معتبر نیست.',404);
    $result['release']=RAHA_VERSION;
    $result['min_protocol']=1;
    if(!isset($_SERVER['HTTP_X_RAHA_PROTOCOL']))$result['version']='1.0.3';
    echo json_encode($result,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
}catch(Throwable $e){
    if($db instanceof PDO&&$db->inTransaction())$db->rollBack();
    $status=$e instanceof ApiError?$e->status:($e instanceof JsonException?400:500);http_response_code($status);
    if($status===500)error_log('Raha Gap app endpoint: '.$e->getMessage());
    echo json_encode(['error'=>$e instanceof ApiError?$e->getMessage():'پاسخ سرور آماده نیست؛ تنظیمات و ارتقای وب را بررسی کنید.'],JSON_UNESCAPED_UNICODE);
}
