<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require dirname(__DIR__).'/app/bootstrap.php';
$config=require ($argv[1]??dirname(__DIR__).'/config.php');
try {
    $db=db($config);query($db,"INSERT INTO app_settings(setting_key,setting_value) VALUES ('last_maintenance_attempt',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[gmdate('c')]);$total=cleanup($db);$cycles=0;
    do{$result=ephemeralCleanup($db);foreach($result as $key=>$count)$total[$key]=($total[$key]??0)+$count;$cycles++;}
    while($cycles<250&&(max($result)>=200||$result['idle_chats']>=20));
    $pushErrors=[];foreach(['push'=>fn()=>dispatchWebpush($db),'native_push'=>fn()=>dispatchNativePush($db,$config),'wake'=>fn()=>dispatchWakeJobs($db,$config)]as $name=>$dispatch){try{$total[$name]=$dispatch();}catch(Throwable $e){$pushErrors[]=$name;$total[$name]=['error'=>'provider_setup_or_transport'];error_log('Raha maintenance provider failed: '.$name);if($name!=='wake')pushDiagnostic($db,$name==='push'?'web':'native',0);}}
    if(!$pushErrors)query($db,"INSERT INTO app_settings(setting_key,setting_value) VALUES ('last_maintenance',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[gmdate('c')]);
    $db->exec('DELETE FROM security_events WHERE created_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY) LIMIT 1000');
    echo json_encode($total,JSON_THROW_ON_ERROR)."\n";if($pushErrors)exit(1);
}
catch(Throwable $e) { fwrite(STDERR,"Maintenance failed; inspect the private error log.\n"); error_log($e->getMessage());exit(1); }
