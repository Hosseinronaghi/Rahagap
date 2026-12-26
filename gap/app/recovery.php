<?php
declare(strict_types=1);
function recoveryBundle(array $data): array {
    $token=b64($data,'recovery_auth_token',44,44);
    if(strlen(base64_decode($token,true))!==32)fail('بستهٔ بازیابی معتبر نیست.');
    $cipher=b64($data,'recovery_cipher',1800,12000);
    $salt=b64($data,'recovery_salt',24,24);$iv=b64($data,'recovery_iv',16,16);
    if(strlen(base64_decode($salt,true))!==16||strlen(base64_decode($iv,true))!==12)fail('بستهٔ بازیابی معتبر نیست.');
    return [hash('sha256',$token),$cipher,$salt,$iv];
}
function verifyRecoveryProof(array $user,array $data,string $mode): void {
    $signature=base64_decode(b64($data,'recovery_proof',88,88),true);
    $fields=$mode==='set'?['raha-recovery-set-v1',$user['username'],$data['recovery_auth_token'],$data['recovery_cipher'],$data['recovery_salt'],$data['recovery_iv']]:
        ['raha-recovery-reset-v1',$user['username'],hash('sha256',$data['password']),$data['encrypted_private_key'],$data['key_salt'],$data['key_iv'],
        $data['encrypted_signing_key'],$data['signing_iv'],$data['recovery_auth_token'],$data['recovery_cipher'],$data['recovery_salt'],$data['recovery_iv']];
    $bytes=json_encode($fields,JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
    if(!$user['signing_public_key']||openssl_verify($bytes,ecdsaDer($signature),publicKey($user['signing_public_key'],'ec'),OPENSSL_ALGO_SHA256)!==1)
        fail('اثبات مالکیت کلید بازیابی معتبر نیست.',403);
}
function recoverySet(PDO $db,array $data,array $me): array {
    requestLimit($db,'recovery-set:'.$me['id'],5,900);
    $password=requiredString($data,'password',1,256);$bundle=recoveryBundle($data);verifyRecoveryProof($me,$data,'set');
    $db->beginTransaction();try{
        $row=query($db,'SELECT password_hash,auth_version,disabled_at FROM users WHERE id=? FOR UPDATE',[$me['id']])->fetch();
        if(!$row||$row['disabled_at']!==null||(int)$row['auth_version']!==(int)$me['auth_version']||!password_verify($password,$row['password_hash']))fail('گذرواژهٔ ورود معتبر نیست.',403);
        query($db,'UPDATE users SET recovery_auth_hash=?,recovery_cipher=?,recovery_salt=?,recovery_iv=? WHERE id=?',[...$bundle,$me['id']]);securityEvent($db,(int)$me['id'],'recovery_rotated');
        $db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    $_SESSION['last_activity']=time();return ['ok'=>true];
}
function recoveryAnonymous(PDO $db,string $action,array $data,string $ip): array {
    requestLimit($db,'recovery-ip:'.$ip,10,900);
    $username=requiredString($data,'username',3,40);
    requestLimit($db,'recovery-user:'.hash('sha256',$username),10,900);
    $auth=b64($data,'auth_token',44,44);$hash=hash('sha256',$auth);
    $row=query($db,'SELECT id,username,vault_version,public_key,signing_public_key,recovery_auth_hash,recovery_cipher,recovery_salt,recovery_iv,disabled_at FROM users WHERE username=?',[$username])->fetch();
    if(!$row||$row['disabled_at']!==null||!$row['recovery_auth_hash']||!hash_equals($row['recovery_auth_hash'],$hash))fail('نام کاربری یا کد بازیابی معتبر نیست.',400);
    if($action==='recovery_fetch'){
        unset($row['recovery_auth_hash'],$row['disabled_at']);return ['recovery'=>$row];
    }
    $password=requiredString($data,'password',8,256);if(preg_match_all('/./us',$password)<8)fail('گذرواژه حداقل ۸ نویسه داشته باشد.');
    $private=b64($data,'encrypted_private_key',1500,4500);$salt=b64($data,'key_salt',24,24);$iv=b64($data,'key_iv',16,16);
    $sign=b64($data,'encrypted_signing_key',100,1000);$signIv=b64($data,'signing_iv',16,16);
    if(strlen(base64_decode($salt,true))!==16||strlen(base64_decode($iv,true))!==12||strlen(base64_decode($signIv,true))!==12)fail('صندوق کلید معتبر نیست.');
    $bundle=recoveryBundle($data);verifyRecoveryProof($row,$data,'reset');
    if(hash_equals($bundle[0],$hash))fail('پس از بازیابی باید کد تازه ساخته شود.');
    $passwordHash=password_hash($password,PASSWORD_ARGON2ID,['memory_cost'=>65536,'time_cost'=>4,'threads'=>1]);
    $db->beginTransaction();try{
        $current=query($db,'SELECT recovery_auth_hash,disabled_at FROM users WHERE id=? FOR UPDATE',[$row['id']])->fetch();
        if(!$current||$current['disabled_at']!==null||!hash_equals((string)$current['recovery_auth_hash'],$hash))fail('کد بازیابی قبلاً مصرف یا لغو شده است.',409);
        consumeFactor($db,(int)$row['id'],(string)($data['mfa_code']??''));
        query($db,'UPDATE users SET password_hash=?,encrypted_private_key=?,key_salt=?,key_iv=?,encrypted_signing_key=?,signing_iv=?,
            recovery_auth_hash=?,recovery_cipher=?,recovery_salt=?,recovery_iv=?,vault_version=1,auth_version=auth_version+1 WHERE id=?',
            [$passwordHash,$private,$salt,$iv,$sign,$signIv,...$bundle,$row['id']]);
        query($db,'DELETE FROM account_sessions WHERE user_id=?',[$row['id']]);securityEvent($db,(int)$row['id'],'recovery_reset');
        $db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
    return ['ok'=>true];
}
