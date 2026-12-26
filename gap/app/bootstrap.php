<?php
declare(strict_types=1);
require_once __DIR__.'/release.php';

final class ApiError extends RuntimeException {
    public function __construct(string $message, public readonly int $status = 400) { parent::__construct($message); }
}
function fail(string $message, int $status = 400): never { throw new ApiError($message, $status); }
function db(array $config): PDO {
    $pdo = new PDO($config['db_dsn'], $config['db_user'], $config['db_password'], [
        PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES=>false,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}
function query(PDO $db, string $sql, array $args=[]): PDOStatement {
    $st=$db->prepare($sql); $st->execute($args); return $st;
}
function codeAscii(string $value): string {
    return strtr(preg_replace('/[\x{061C}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u','',$value)??'',array_combine(preg_split('//u','۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',-1,PREG_SPLIT_NO_EMPTY),str_split('01234567890123456789')));
}
function requiredString(array $data, string $key, int $min, int $max): string {
    $v=$data[$key]??null;
    if (!is_string($v) || strlen($v)<$min || strlen($v)>$max) fail('ورودی نامعتبر است.');
    return $v;
}
function b64(array $data, string $key, int $min, int $max): string {
    $v=requiredString($data,$key,$min,$max); $raw=base64_decode($v,true);
    if ($raw===false || base64_encode($raw)!==$v) fail('دادهٔ رمز‌شده نامعتبر است.');
    return $v;
}
function publicKey(string $encoded, string $type): OpenSSLAsymmetricKey {
    $pem="-----BEGIN PUBLIC KEY-----\n".chunk_split($encoded,64,"\n")."-----END PUBLIC KEY-----\n";
    $key=openssl_pkey_get_public($pem);
    $info=$key ? openssl_pkey_get_details($key) : false;
    if (!$info || ($type==='rsa' && ($info['type']!==OPENSSL_KEYTYPE_RSA || $info['bits']!==3072)) ||
        ($type==='ec' && ($info['type']!==OPENSSL_KEYTYPE_EC || ($info['ec']['curve_name']??'')!=='prime256v1')))
        fail('کلید عمومی معتبر نیست.');
    return $key;
}
function signingBundle(array $data): array {
    $pub=b64($data,'signing_public_key',100,200); publicKey($pub,'ec');
    $private=b64($data,'encrypted_signing_key',100,1000);
    $iv=b64($data,'signing_iv',16,16);
    if (strlen(base64_decode($iv,true))!==12) fail('کلید امضا معتبر نیست.');
    return [$pub,$private,$iv];
}
function identity(PDO $db,bool $vault=false): array {
    $id=$_SESSION['uid']??0; if (!$id) fail('وارد حساب شوید.',401);
    $fields=$vault?',encrypted_private_key,key_salt,key_iv,encrypted_signing_key,signing_iv':'';
    $user=query($db,'SELECT id,username,display_name,role,vault_version,show_read_receipts,public_key,signing_public_key,auth_version,
        (recovery_auth_hash IS NOT NULL) AS recovery_enabled,disabled_at'.$fields.' FROM users WHERE id=?',[$id])->fetch();
    if (!$user || $user['disabled_at']!==null || (int)($_SESSION['auth_version']??1)!==(int)$user['auth_version']) {
        unset($_SESSION['uid']); fail('حساب غیرفعال یا نشست منقضی شده است؛ دوباره وارد شوید.',401);
    }
    unset($user['disabled_at']);sessionRecord($db,$user);return $user;
}
function csrf(array $data): void {
    $token=$data['csrf']??'';
    if (!is_string($token) || $token==='' || !hash_equals($_SESSION['csrf']??'', $token)) fail('نشست نامعتبر است؛ صفحه را تازه‌سازی کنید.',403);
}
function expireSession(array $config): void {
    if (!isset($_SESSION['uid'])) return;
    $now=time(); $idle=max(60,(int)($config['session_idle_seconds']??86400));
    $absolute=max($idle,(int)($config['session_absolute_seconds']??604800));
    if ($now-(int)($_SESSION['last_activity']??0)>$idle || $now-(int)($_SESSION['started_at']??0)>$absolute) {
        $_SESSION=[]; session_regenerate_id(true); $_SESSION['csrf']=bin2hex(random_bytes(32));
        fail('نشست منقضی شده است؛ دوباره وارد شوید.',401);
    }
}
function startAccount(int $id,int $version=1): void {
    session_regenerate_id(true);unset($_SESSION['session_ref'],$_SESSION['session_secret']); $_SESSION['uid']=$id; $_SESSION['auth_version']=$version;
    unset($_SESSION['reauth_at'],$_SESSION['mfa_setup']);$_SESSION['started_at']=$_SESSION['last_activity']=time();
}
function cleanup(PDO $db): array {
    $login=$db->exec('DELETE FROM login_attempts WHERE updated_at < DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY) LIMIT 1000');
    $limits=$db->exec('DELETE FROM request_limits WHERE expires_at < UTC_TIMESTAMP() LIMIT 1000');
    $activation=$db->exec('DELETE FROM app_activation_codes WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY) LIMIT 1000');
    return ['login_attempts'=>$login,'request_limits'=>$limits,'activation_codes'=>$activation];
}
// An independent IP bucket stops random usernames from creating unlimited rows per IP.
function requestLimit(PDO $db, string $key, int $max, int $seconds): void {
    $hash=securityDigest('rate',$key); $db->beginTransaction();
    try {
        query($db,'INSERT INTO request_limits(bucket_hash,attempts,window_started,expires_at) VALUES (?,0,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY)) ON DUPLICATE KEY UPDATE bucket_hash=VALUES(bucket_hash)',[$hash]);
        $row=query($db,'SELECT attempts,window_started FROM request_limits WHERE bucket_hash=? FOR UPDATE',[$hash])->fetch();
        $start=strtotime($row['window_started'].' UTC'); $count=(int)$row['attempts'];
        if (time()-$start>=$seconds) {
            $count=0; query($db,'UPDATE request_limits SET attempts=0,window_started=UTC_TIMESTAMP() WHERE bucket_hash=?',[$hash]);
        }
        if ($count>=$max) { $db->commit(); fail('تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.',429); }
        query($db,'UPDATE request_limits SET attempts=attempts+1,expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY) WHERE bucket_hash=?',[$hash]);
        $db->commit();
    } catch (Throwable $e) { if ($db->inTransaction()) $db->rollBack(); throw $e; }
}
function limitLogin(PDO $db,string $identity,?bool $success,?int $uid=null): void {
    $hash=securityDigest('login',$identity);
    if ($success===null) {
        $row=query($db,'SELECT locked_until FROM login_attempts WHERE identity_hash=?',[$hash])->fetch();
        if ($row && $row['locked_until'] && strtotime($row['locked_until'].' UTC')>time()) fail('ورود موقتاً محدود شده است.',429);
    } elseif ($success) query($db,'DELETE FROM login_attempts WHERE identity_hash=?',[$hash]);
    else query($db,"INSERT INTO login_attempts(identity_hash,failures,locked_until,account_id) VALUES (?,1,NULL,?)
        ON DUPLICATE KEY UPDATE failures=LEAST(65535,IF(locked_until IS NOT NULL AND locked_until<=UTC_TIMESTAMP(),1,failures+1)),
        locked_until=IF(failures>=5,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE),NULL), updated_at=UTC_TIMESTAMP(),account_id=VALUES(account_id)",[$hash,$uid]);
}
function signedBytes(array $row): string {
    if((int)($row['protocol_version']??2)===3)return json_encode(['raha-gap-msg',3,(string)$row['sender_id'],(string)$row['recipient_id'],$row['message_uuid'],$row['client_sent_at'],$row['expires_at'],(int)$row['chat_epoch'],$row['purpose']??'message',$row['attachment_id']??'',$row['ciphertext'],$row['iv'],$row['sender_key'],$row['recipient_key']],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
    return json_encode(['raha-gap-msg',2,(string)$row['sender_id'],(string)$row['recipient_id'],$row['message_uuid'],
        $row['client_sent_at'],$row['ciphertext'],$row['iv'],$row['sender_key'],$row['recipient_key']],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
}
function ecdsaDer(string $raw): string {
    if (strlen($raw)!==64) fail('امضای پیام معتبر نیست.');
    $integer=static function(string $v): string {
        $v=ltrim($v,"\0"); if ($v==='') $v="\0";
        if (ord($v[0])&0x80) $v="\0".$v;
        return "\x02".chr(strlen($v)).$v;
    };
    $parts=$integer(substr($raw,0,32)).$integer(substr($raw,32,32));
    return "\x30".chr(strlen($parts)).$parts;
}
function handle(PDO $db,array $config,string $action,array $data,bool $installAdmin=false): array {
    expireSession($config);
    // Periodic cleanup is claimed by API/cron; it no longer adds random latency to login/invite.
    if ($action==='status') {
        return ['csrf'=>$_SESSION['csrf'],'user'=>isset($_SESSION['uid'])?identity($db,true):null,
            'needs_setup'=>(int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===0,'version'=>RAHA_VERSION];
    }
    if($action==='push_status')return pushStatus($db,identity($db));
    csrf($data);
    $ip=$_SERVER['REMOTE_ADDR']??'unknown';
    if (in_array($action,['recovery_fetch','recovery_reset'],true))return recoveryAnonymous($db,$action,$data,$ip);
    if ($action==='register') {
        if(($data['vault_version']??null)!==1)fail('رمز صندوق جداگانه لازم است؛ صفحه را تازه کنید.');
        requestLimit($db,'register:'.$ip,10,3600);
        $username=trim(requiredString($data,'username',3,40));
        if (!preg_match('/^[a-zA-Z0-9_.-]{3,40}$/D',$username)) fail('نام کاربری باید ۳ تا ۴۰ نویسهٔ انگلیسی، عدد یا _. - باشد.');
        $password=requiredString($data,'password',8,256);
        if (preg_match_all('/./us',$password)<8) fail('گذرواژهٔ ورود حداقل ۸ نویسه داشته باشد.');
        $public=b64($data,'public_key',500,1200); publicKey($public,'rsa');
        $private=b64($data,'encrypted_private_key',1500,4500);
        $salt=b64($data,'key_salt',24,24); $iv=b64($data,'key_iv',16,16);
        if (strlen(base64_decode($salt,true))!==16 || strlen(base64_decode($iv,true))!==12) fail('کلید نامعتبر است.');
        [$signPub,$signPrivate,$signIv]=signingBundle($data);
        $display=displayName($data['display_name']??$username);
        $recovery=recoveryBundle($data);
        $db->beginTransaction();
        try {
            if (!$db->query('SELECT id FROM registration_lock WHERE id=1 FOR UPDATE')->fetch()) throw new RuntimeException('Missing registration lock');
            $count=(int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn();
            if ($count>=500) fail('ظرفیت ۵۰۰ حساب تکمیل شده است.',403);
            if ($count===0) {
                if (!$installAdmin) fail('ابتدا مدیر را از صفحهٔ نصب بسازید.',409);
                $setup=(string)($config['setup_token']??'');
                if (strlen($setup)<32 || $setup==='REPLACE_WITH_LONG_RANDOM_SETUP_TOKEN' || !hash_equals($setup,(string)($data['invite']??''))) fail('کد راه‌اندازی نامعتبر است.',403);
                $role='admin';
            } else {
                $role='member'; $code=strtoupper(trim(codeAscii(requiredString($data,'invite',6,100))));
                if(!preg_match('/^[A-Z2-9]{6}$/D',$code))fail('کد دعوت باید ۶ کاراکتر انگلیسی و عدد باشد.');
                $invite=query($db,'SELECT id FROM invites WHERE code_hash=? AND use_count<use_limit AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE',[securityDigest('invite',$code)])->fetch();
                if (!$invite) fail('دعوت‌نامه معتبر نیست.',403);
            }
            query($db,'INSERT INTO users(username,password_hash,role,public_key,encrypted_private_key,key_salt,key_iv,
                signing_public_key,encrypted_signing_key,signing_iv,display_name,recovery_auth_hash,recovery_cipher,recovery_salt,recovery_iv) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                [$username,password_hash($password,PASSWORD_ARGON2ID,['memory_cost'=>65536,'time_cost'=>4,'threads'=>1]),$role,$public,$private,$salt,$iv,$signPub,$signPrivate,$signIv,$display,$recovery[0],$recovery[1],$recovery[2],$recovery[3]]);
            $id=(int)$db->lastInsertId();query($db,'UPDATE users SET vault_version=1 WHERE id=?',[$id]);
            if ($count>0) query($db,'UPDATE invites SET used_by=?,use_count=use_count+1 WHERE id=?',[$id,$invite['id']]);
            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            if ($e instanceof PDOException && $e->getCode()==='23000') fail('نام کاربری تکراری است.');
            throw $e;
        }
        startAccount($id); return ['user'=>identity($db,true)];
    }
    if($action==='login_mfa')return security12Login($db,$data);
    if ($action==='login') {
        requestLimit($db,'login:'.$ip,30,900);
        $username=requiredString($data,'username',3,40); $password=requiredString($data,'password',1,256);
        $row=query($db,'SELECT id,password_hash,disabled_at,auth_version FROM users WHERE username=?',[$username])->fetch();
        $key=($row?strtolower($username):'__unknown__').'|'.$ip; limitLogin($db,$key,null);
        $dummy='$argon2id$v=19$m=65536,t=4,p=1$cmFoYS1nYXAtZHVtbXktc2FsdA$P4eGIP9J088k0nJ8ccAoEdixg+JnRNiW4l5dtgtYXJg';
        $valid=password_verify($password,$row?$row['password_hash']:$dummy);
        if (!$row || !$valid || $row['disabled_at']!==null) { limitLogin($db,$key,false,$row?(int)$row['id']:null); fail('نام کاربری یا گذرواژه نادرست است.',401); }
        limitLogin($db,$key,true);
        if(query($db,'SELECT totp_cipher FROM account_security WHERE user_id=?',[$row['id']])->fetchColumn()){
            session_regenerate_id(true);unset($_SESSION['uid'],$_SESSION['session_ref'],$_SESSION['session_secret']);
            $_SESSION['mfa_pending']=['uid'=>(int)$row['id'],'version'=>(int)$row['auth_version'],'expires'=>time()+300,'attempts'=>0];return ['mfa_required'=>true];
        }
        startAccount((int)$row['id'],(int)$row['auth_version']); return ['user'=>identity($db,true)];
    }
    if ($action==='logout') { if(isset($_SESSION['session_ref']))query($db,'DELETE FROM account_sessions WHERE id=? AND user_id=?',[$_SESSION['session_ref'],$_SESSION['uid']??0]);$_SESSION=[];session_regenerate_id(true);$_SESSION['csrf']=bin2hex(random_bytes(32));return ['csrf'=>$_SESSION['csrf']]; }
    $me=identity($db);
    if((int)$me['vault_version']!==1&&!in_array($action,['vault_migrate','signing_challenge','enroll_signing'],true))fail('ابتدا رمز صندوق جداگانه تنظیم کنید.',409);
    if($action==='vault_migrate')return migrateVault($db,$data,$me);
    // Persist activity before releasing the session lock, including mutations without session state.
    if(!in_array($action,['signing_challenge','enroll_signing','recovery_set','admin_transfer','session_revoke_others','session_revoke','reauth','mfa_setup','mfa_enable','mfa_disable'],true)&&session_status()===PHP_SESSION_ACTIVE){
        if(!in_array($action,['sync','messages','peer','friends','rtc_poll','rtc_config','chat_state'],true))$_SESSION['last_activity']=time();
        session_write_close();
    }
    if((in_array($action,['admin_toggle_user','admin_delete_user','admin_delete_invite','admin_bulk_delete','invite','revoke_invite','admin_transfer','app_toggle','app_code','app_revoke','app_revoke_codes','app_disable_code','app_delete_code'],true)||in_array($action,['connection_admin','push_admin'],true))&&$me['role']!=='admin')fail('دسترسی ندارید.',403);
    if(in_array($action,['admin_toggle_user','admin_delete_user','admin_delete_invite','admin_bulk_delete','invite','revoke_invite','admin_transfer','recovery_set','recovery_revoke','app_toggle','app_code','app_revoke','app_revoke_codes','app_disable_code','app_delete_code','session_revoke','session_revoke_others'],true)||($action==='connection_admin'&&array_key_exists('stun_urls',$data))||($action==='push_admin'&&isset($data['subject']))){if(time()-(int)($_SESSION['reauth_at']??0)>300)fail('برای این عملیات دوباره هویت خود را تأیید کنید.',428);}
    $releaseResult=release13Handle($db,$config,$action,$data,$me);if($releaseResult!==null)return $releaseResult;
    $nativeResult=nativePushHandle($db,$config,$action,$data,$me);if($nativeResult!==null)return $nativeResult;
    $groupResult=groupHandle($db,$config,$action,$data,$me);if($groupResult!==null)return $groupResult;
    $newResult=security12Handle($db,$config,$action,$data,$me);if($newResult!==null)return $newResult;
    $fileResult=fileHandle($db,$config,$action,$data,$me);if($fileResult!==null)return $fileResult;
    $featureResult=featuresHandle($db,$config,$action,$data,$me);if($featureResult!==null)return $featureResult;
    $appResult=appAdminHandle($db,$action,$data,$me);if($appResult!==null){if(in_array($action,['app_toggle','app_code','app_revoke','app_revoke_codes','app_disable_code','app_delete_code'],true))securityEvent($db,(int)$me['id'],$action,isset($data['device_id'])?(string)$data['device_id']:null);return $appResult;}
    $ephemeral=ephemeralHandle($db,$config,$action,$data,$me);if($ephemeral!==null)return $ephemeral;
    $social=socialHandle($db,$config,$action,$data,$me);
    if($social!==null)return $social;
    if($action==='recovery_set')return recoverySet($db,$data,$me);
    if ($action==='touch') { $_SESSION['last_activity']=time(); return ['ok'=>true]; }
    if ($action==='signing_challenge') {
        if ($me['signing_public_key']) fail('حساب قبلاً کلید امضا دارد.',409);
        $_SESSION['enroll_challenge']=bin2hex(random_bytes(32)); $_SESSION['enroll_expires']=time()+300;
        return ['challenge'=>$_SESSION['enroll_challenge']];
    }
    if ($action==='enroll_signing') {
        if ($me['signing_public_key']) fail('حساب قبلاً کلید امضا دارد.',409);
        if (($_SESSION['enroll_expires']??0)<time() || !isset($_SESSION['enroll_challenge'])) fail('درخواست ارتقای کلید منقضی شده است.',403);
        [$pub,$private,$iv]=signingBundle($data);
        $proof=base64_decode(b64($data,'proof',512,512),true);
        $bytes=json_encode(['raha-gap-enroll',(string)$me['id'],$_SESSION['enroll_challenge'],$pub,$private,$iv],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
        if (openssl_verify($bytes,$proof,publicKey($me['public_key'],'rsa'),OPENSSL_ALGO_SHA256)!==1) fail('اثبات مالکیت صندوق کلید نامعتبر است.',403);
        $st=query($db,'UPDATE users SET signing_public_key=?,encrypted_signing_key=?,signing_iv=? WHERE id=? AND signing_public_key IS NULL',[$pub,$private,$iv,$me['id']]);
        unset($_SESSION['enroll_challenge'],$_SESSION['enroll_expires']);
        if ($st->rowCount()!==1) fail('حساب در مرورگر دیگری ارتقا یافته است؛ دوباره وارد شوید.',409);
        return ['user'=>identity($db,true)];
    }
    if ($action==='users') {if($me['role']!=='admin')fail('فهرست کامل کاربران فقط برای مدیر است.',403);
        return ['users'=>query($db,'SELECT id,username,display_name,role FROM users ORDER BY id LIMIT 500')->fetchAll()];}
    if ($action==='invite') {$result=createInvite($db,$me,$data);securityEvent($db,(int)$me['id'],'invite_created');return $result;}
    if ($action==='invites') {if($me['role']!=='admin')fail('دسترسی ندارید.',403);
        return ['invites'=>query($db,'SELECT id,used_by,use_count,use_limit,revoked_at,expires_at,created_at FROM invites WHERE created_by=? ORDER BY id DESC LIMIT 500',[$me['id']])->fetchAll()];}
    if ($action==='revoke_invite') {if($me['role']!=='admin')fail('دسترسی ندارید.',403);
        $id=positiveId($data['invite_id']??null);query($db,'UPDATE invites SET revoked_at=UTC_TIMESTAMP() WHERE id=? AND created_by=? AND use_count<use_limit',[$id,$me['id']]);securityEvent($db,(int)$me['id'],'invite_revoked',(string)$id);return ['ok'=>true];}
    if ($action==='admin_users') {
        if ($me['role']!=='admin') fail('دسترسی ندارید.',403);
        return ['users'=>query($db,'SELECT id,username,display_name,role,disabled_at,created_at FROM users ORDER BY id LIMIT 500')->fetchAll()];
    }
    if (in_array($action,['admin_delete_user','admin_delete_invite'],true)) return adminDelete($db,$action,$data,$me);
    if ($action==='admin_toggle_user') {
        if ($me['role']!=='admin') fail('دسترسی ندارید.',403);
        $target=filter_var($data['user_id']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
        if (!$target || (int)$target===(int)$me['id']) fail('حساب نامعتبر است.');
        $st=query($db,"UPDATE users SET disabled_at=IF(disabled_at IS NULL,UTC_TIMESTAMP(),NULL) WHERE id=? AND role='member'",[$target]);
        if ($st->rowCount()!==1) fail('کاربر عادی یافت نشد.',404);
        securityEvent($db,(int)$me['id'],'admin_toggle_user',(string)$target);$_SESSION['last_activity']=time();return ['ok'=>true];
    }
    if ($action==='messages')return ['messages'=>messageRows($db,$me,$data)];
    if($result=engagementHandle($db,$config,$action,$data,$me))return $result;
    if ($action==='send') {
        if (!$me['signing_public_key']) fail('ابتدا صندوق کلید حساب را ارتقا دهید.',409);
        $other=filter_var($data['other']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
        $peer=$other?query($db,'SELECT signing_public_key FROM users WHERE id=? AND disabled_at IS NULL',[$other])->fetch():false;
        if (!$peer || !$peer['signing_public_key'] || (int)$other===(int)$me['id']) fail('مخاطب نامعتبر است یا هنوز کلید امضا ندارد.');
        if (!in_array(($data['protocol_version']??null),[2,3],true)) fail('ارسال پیام بدون امضا مجاز نیست.');
        $row=['sender_id'=>(string)$me['id'],'recipient_id'=>(string)$other];
        $v3=($data['protocol_version']??2)===3;if($v3){$row=messageV3($db,$me,(int)$other,$data);if($row['purpose']!=='message')fail('کاربرد بسته پیام معتبر نیست.');}else{
        $row['message_uuid']=requiredString($data,'message_uuid',36,36);
        if (!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$row['message_uuid'])) fail('شناسهٔ پیام معتبر نیست.');
        $row['client_sent_at']=requiredString($data,'client_sent_at',24,24);
        $date=DateTimeImmutable::createFromFormat('Y-m-d\TH:i:s.v\Z',$row['client_sent_at'],new DateTimeZone('UTC'));
        if (!$date || $date->format('Y-m-d\TH:i:s.v\Z')!==$row['client_sent_at']) fail('زمان پیام معتبر نیست.');
        $row['ciphertext']=b64($data,'ciphertext',24,65000);
        if (strlen(base64_decode($row['ciphertext'],true))>48016) fail('پیام بیش از ۴۸٬۰۰۰ بایت است.');
        $row['iv']=b64($data,'iv',16,16); $row['sender_key']=b64($data,'sender_key',512,512); $row['recipient_key']=b64($data,'recipient_key',512,512);
        $row['signature']=b64($data,'signature',88,88);
        if (openssl_verify(signedBytes($row),ecdsaDer(base64_decode($row['signature'],true)),publicKey($me['signing_public_key'],'ec'),OPENSSL_ALGO_SHA256)!==1)
            fail('امضای پیام معتبر نیست.',403);
        }
        // Serializes this sender's writes, rate checks and idempotent retries.
        $db->beginTransaction();
        try {
            $locked=lockPair($db,(int)$me['id'],(int)$other);
            if(!$locked[(int)$me['id']]||$locked[(int)$me['id']]['disabled_at']!==null||(int)$locked[(int)$me['id']]['auth_version']!==(int)$me['auth_version'])fail('نشست منقضی شده است.',401);
            if(!$locked[(int)$other]||$locked[(int)$other]['disabled_at']!==null)fail('مخاطب غیرفعال شده است.',403);
            if(!canSend($db,(int)$me['id'],(int)$other))fail('ارسال فقط بین دوستان پذیرفته‌شده و بدون مسدودی ممکن است.',403);
            $room=conversation($db,(int)$me['id'],(int)$other);
            if($v3&&(int)$room['generation']!==$row['chat_epoch'])fail('گفتگو پاک شده است؛ پیام قبلی دوباره ارسال نشد.',409);
            if(!$v3)fail('برای ارسال، صفحه را به نسخه جدید به‌روزرسانی کنید.',409);
            if(query($db,'SELECT 1 FROM message_deletions WHERE message_uuid=?',[$row['message_uuid']])->fetch())fail('پیام حذف شده است و دوباره ارسال نمی‌شود.',409);
            $collision=query($db,'SELECT sender_id FROM messages WHERE message_uuid=? AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) LIMIT 1',[$row['message_uuid'],$me['id'],$other,$other,$me['id']])->fetch();
            if($collision&&(int)$collision['sender_id']!==(int)$me['id'])fail('شناسهٔ پیام قبلاً استفاده شده است.',409);
            $existing=query($db,'SELECT id,signature FROM messages WHERE sender_id=? AND message_uuid=?',[$me['id'],$row['message_uuid']])->fetch();
            if ($existing) {
                if (!hash_equals($existing['signature'],$row['signature'])) fail('شناسهٔ پیام تکراری با محتوای متفاوت است.',409);
                $id=(int)$existing['id'];
            } else {
                messageRate($db,(int)$me['id']);
                if($row['attachment_id']!==''){
                    $file=query($db,'SELECT owner_id,expires_at FROM attachments WHERE id=? FOR UPDATE',[$row['attachment_id']])->fetch();
                    if(!$file||(int)$file['owner_id']!==(int)$me['id']||strtotime($file['expires_at'].' UTC')<=time())fail('فایل موقت موجود نیست.',409);
                    if($upload=query($db,'SELECT recipient_id,chat_epoch,complete FROM file_uploads WHERE id=?',[$row['attachment_id']])->fetch()){if(!$upload['complete']||(int)$upload['recipient_id']!==(int)$other||(int)$upload['chat_epoch']!==$row['chat_epoch'])fail('فایل ناقص است یا به این گفتگو تعلق ندارد.',409);}
                    if(query($db,'SELECT 1 FROM messages WHERE attachment_id=? LIMIT 1',[$row['attachment_id']])->fetch())fail('فایل قبلاً به پیام دیگری پیوست شده است.',409);
                    query($db,'UPDATE attachments SET expires_at=? WHERE id=?',[gmdate('Y-m-d H:i:s',strtotime($row['expires_at'])),$row['attachment_id']]);
                }
                query($db,'INSERT INTO messages(sender_id,recipient_id,ciphertext,iv,sender_key,recipient_key,protocol_version,message_uuid,client_sent_at,signature,expires_at,expiry_signed,chat_epoch,attachment_id) VALUES (?,?,?,?,?,?,3,?,?,?,?,?,?,?)',
                    [$me['id'],$other,$row['ciphertext'],$row['iv'],$row['sender_key'],$row['recipient_key'],$row['message_uuid'],$row['client_sent_at'],$row['signature'],gmdate('Y-m-d H:i:s',strtotime($row['expires_at'])),$row['expires_at'],$row['chat_epoch'],$row['attachment_id']?:null]);
                $id=(int)$db->lastInsertId();
                updateDialogs($db,(int)$me['id'],(int)$other,$id);
                query($db,'INSERT IGNORE INTO native_push_jobs(user_id,peer_id,message_id) VALUES (?,?,?)',[$other,$me['id'],$id]);
                query($db,'INSERT IGNORE INTO push_jobs(user_id,peer_id,message_id) VALUES (?,?,?)',[$other,$me['id'],$id]);
            }
            $db->commit();
        } catch (Throwable $e) { if ($db->inTransaction()) $db->rollBack(); throw $e; }
        $_SESSION['last_activity']=time(); return ['id'=>$id];
    }
    fail('درخواست نامعتبر است.',404);
}

require_once __DIR__.'/social.php';
require_once __DIR__.'/recovery.php';

require_once __DIR__.'/ephemeral.php';

require_once __DIR__.'/security.php';

require_once __DIR__.'/devices.php';

require_once __DIR__.'/admin.php';

require_once __DIR__.'/features.php';

require_once __DIR__.'/engagement.php';
require_once __DIR__.'/webpush.php';

require_once __DIR__.'/files.php';
require_once __DIR__.'/security12.php';

require_once __DIR__.'/groups.php';

require_once __DIR__.'/native-push.php';

require_once __DIR__.'/release13.php';
