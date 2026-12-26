<?php
declare(strict_types=1);
// Device authorization is separate from account authentication. Browser access stays available.
function appEnabled(PDO $db): bool {
    return query($db,"SELECT setting_value FROM app_settings WHERE setting_key='android_enabled'")->fetchColumn()==='1';
}
function appDevice(PDO $db,string $token): array {
    if(!appEnabled($db))fail('مجوز دستگاه: دسترسی اپ توسط مدیر غیرفعال است.',403);
    if(!preg_match('/^[a-f0-9]{64}$/D',$token))fail('مجوز دستگاه: فعال‌سازی دوباره لازم است.',403);
    $row=query($db,'SELECT id,label,revoked_at FROM app_devices WHERE token_hash=?',[securityDigest('device',$token)])->fetch();
    if(!$row||$row['revoked_at']!==null)fail('مجوز دستگاه: دسترسی لغو شده است؛ با مدیر تماس بگیرید.',403);
    unset($row['revoked_at']);return $row;
}
function appDeviceGate(PDO $db): void {
    // This is not app attestation: a modified client may use the separately authorized web interface.
    if(isset($_COOKIE['raha_device']))appDevice($db,(string)$_COOKIE['raha_device']);
}
function appActivate(PDO $db,array $data): array {
    requestLimit($db,'app-activate:'.($_SERVER['REMOTE_ADDR']??'unknown'),10,900);
    if(!appEnabled($db))fail('دسترسی اپ هنوز توسط مدیر فعال نشده است.',403);
    $code=strtoupper(preg_replace('/[\s-]/','',codeAscii(requiredString($data,'code',32,240))));
    if(!preg_match('/^[A-F0-9]{32}$/D',$code))fail('کد فعال‌سازی معتبر نیست.',403);
    $label=trim(requiredString($data,'label',1,160));
    if(preg_match_all('/./us',$label)>60||preg_match('/[\x00-\x1f\x7f\x{202A}-\x{202E}\x{2066}-\x{2069}]/u',$label))fail('نام دستگاه معتبر نیست.');
    $digest=securityDigest('activation',$code);$token=bin2hex(random_bytes(32));$id=bin2hex(random_bytes(16));
    $db->beginTransaction();
    try{
        // Lock the settings row so disable and activation cannot cross unnoticed.
        if(query($db,"SELECT setting_value FROM app_settings WHERE setting_key='android_enabled' FOR UPDATE")->fetchColumn()!=='1')fail('دسترسی اپ غیرفعال است.',403);
        $row=query($db,'SELECT created_by,used_at,expires_at FROM app_activation_codes WHERE code_hash=? FOR UPDATE',[$digest])->fetch();
        if(!$row||$row['used_at']!==null||strtotime($row['expires_at'].' UTC')<=time())fail('کد فعال‌سازی نادرست، مصرف‌شده یا منقضی است.',403);
        if((int)$db->query('SELECT COUNT(*) FROM app_devices WHERE revoked_at IS NULL')->fetchColumn()>=500)fail('ظرفیت دستگاه‌ها تکمیل شده است.',409);
        query($db,'INSERT INTO app_devices(id,token_hash,label,created_by) VALUES (?,?,?,?)',[$id,securityDigest('device',$token),$label,$row['created_by']]);
        query($db,'UPDATE app_activation_codes SET used_at=UTC_TIMESTAMP() WHERE code_hash=?',[$digest]);
        $db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    return ['device'=>['id'=>$id,'label'=>$label],'token'=>$token,'version'=>RAHA_VERSION,'protocol'=>1];
}
function activationCodeRows(PDO $db): array {
    return $db->query('SELECT code_hash,created_at,expires_at,used_at FROM app_activation_codes ORDER BY created_at DESC,code_hash DESC LIMIT 500')->fetchAll();
}
function activationCodeID(string $hash): string {
    return securityDigest('activation-management',$hash);
}
function appAdminHandle(PDO $db,string $action,array $data,array $me): ?array {
    if(!in_array($action,['app_admin','app_toggle','app_code','app_revoke','app_revoke_codes','app_disable_code','app_delete_code'],true))return null;
    if($me['role']!=='admin')fail('دسترسی مدیر لازم است.',403);
    if($action==='app_admin'){
        $codes=array_map(static function(array $row): array {
            $row['id']=activationCodeID($row['code_hash']);unset($row['code_hash']);
            $row['state']=$row['used_at']!==null?'used':(strtotime($row['expires_at'].' UTC')<=time()?'inactive':'active');
            return $row;
        },activationCodeRows($db));
        return ['enabled'=>appEnabled($db),'codes'=>$codes,'devices'=>query($db,'SELECT id,label,created_at,revoked_at FROM app_devices ORDER BY (revoked_at IS NULL) DESC,created_at DESC,id DESC LIMIT 500')->fetchAll()];
    }
    if($action==='app_delete_code'||$action==='app_disable_code'){
        $id=requiredString($data,'code_id',64,64);
        if(!preg_match('/^[a-f0-9]{64}$/D',$id))fail('شناسهٔ کد معتبر نیست.');
        foreach(activationCodeRows($db) as $row){
            if(!hash_equals(activationCodeID($row['code_hash']),$id))continue;
            if($action==='app_disable_code'){
                $changed=query($db,'UPDATE app_activation_codes SET expires_at=UTC_TIMESTAMP() WHERE code_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP()',[$row['code_hash']])->rowCount();
                if(!$changed)fail('کد قبلاً مصرف شده یا فعال نیست.',409);
                return ['ok'=>true];
            }
            if(query($db,'DELETE FROM app_activation_codes WHERE code_hash=?',[$row['code_hash']])->rowCount()===1)return ['ok'=>true];
            break;
        }
        fail('کد فعال‌سازی پیدا نشد؛ فهرست را تازه کنید.',404);
    }
    if($action==='app_toggle'){
        if(!is_bool($data['enabled']??null))fail('وضعیت معتبر نیست.');
        query($db,"UPDATE app_settings SET setting_value=? WHERE setting_key='android_enabled'",[$data['enabled']?'1':'0']);
        return ['enabled'=>appEnabled($db)];
    }
    if($action==='app_code'){
        if(!appEnabled($db))fail('ابتدا دسترسی اپ را فعال کنید.',409);
        requestLimit($db,'app-code:'.$me['id'],20,3600);
        $code=strtoupper(bin2hex(random_bytes(16)));
        $hash=securityDigest('activation',$code);
        query($db,'INSERT INTO app_activation_codes(code_hash,created_by,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))',[$hash,$me['id']]);
        return ['code'=>$code,'code_id'=>activationCodeID($hash),'expires_seconds'=>86400];
    }
    if($action==='app_revoke_codes'){
        query($db,'UPDATE app_activation_codes SET expires_at=UTC_TIMESTAMP() WHERE used_at IS NULL AND expires_at>UTC_TIMESTAMP()');return ['ok'=>true];
    }
    $id=requiredString($data,'device_id',32,32);if(!preg_match('/^[a-f0-9]{32}$/D',$id))fail('شناسه معتبر نیست.');
    query($db,'UPDATE app_devices SET revoked_at=COALESCE(revoked_at,UTC_TIMESTAMP()) WHERE id=?',[$id]);
    return ['ok'=>true];
}
