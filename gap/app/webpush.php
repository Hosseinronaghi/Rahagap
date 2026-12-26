<?php
declare(strict_types=1);
// Empty Web Push wake-ups: no message text, keys, sender or identity payload is sent to the push provider.
function webpushB64(string $bytes): string {return rtrim(strtr(base64_encode($bytes),'+/','-_'),'=');}
function webpushKeys(?string $subject=null): array {
 $path=dirname(__DIR__).'/webpush-vapid.json';
 if($subject!==null){
  $lock=fopen($path.'.lock','c');if(!$lock||!flock($lock,LOCK_EX))throw new RuntimeException('Push key lock failed');
  try{
   $keys=is_file($path)?json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR):[];
   if(!$keys){$key=openssl_pkey_new(['private_key_type'=>OPENSSL_KEYTYPE_EC,'curve_name'=>'prime256v1']);if(!$key||!openssl_pkey_export($key,$pem))throw new RuntimeException('Push key generation failed');$ec=openssl_pkey_get_details($key)['ec'];$keys=['private'=>$pem,'public'=>webpushB64("\x04".str_pad($ec['x'],32,"\0",STR_PAD_LEFT).str_pad($ec['y'],32,"\0",STR_PAD_LEFT))];}
   $keys['subject']=$subject;$temp=$path.'.'.bin2hex(random_bytes(6));$raw=json_encode($keys,JSON_THROW_ON_ERROR);$f=fopen($temp,'x');if(!$f)throw new RuntimeException('Push key write failed');
   try{if(!chmod($temp,0600)||fwrite($f,$raw)!==strlen($raw)||!fflush($f))throw new RuntimeException('Push key write incomplete');}finally{fclose($f);}
   if(!rename($temp,$path))throw new RuntimeException('Push key rename failed');
  }finally{flock($lock,LOCK_UN);fclose($lock);}
 }
 return is_file($path)?json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR):[];
}
function webpushEndpoint(string $url): array {
 $p=parse_url($url);$host=strtolower($p['host']??'');
 $allowed=in_array($host,['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'],true)||str_ends_with($host,'.notify.windows.com');
 if(!$allowed||($p['scheme']??'')!=='https'||isset($p['user'])||isset($p['pass'])||isset($p['fragment'])||isset($p['port'])&&$p['port']!==443)fail('آدرس سرویس Push پشتیبانی نمی‌شود.');
 return $p;
}
function webpushRawSignature(string $der): string {
 if(strlen($der)<8||ord($der[0])!==48||ord($der[2])!==2)throw new RuntimeException('Bad VAPID signature');
 $n=ord($der[3]);$r=substr($der,4,$n);$offset=4+$n;if(ord($der[$offset])!==2)throw new RuntimeException('Bad VAPID signature');$s=substr($der,$offset+2,ord($der[$offset+1]));
 return str_pad(ltrim($r,"\0"),32,"\0",STR_PAD_LEFT).str_pad(ltrim($s,"\0"),32,"\0",STR_PAD_LEFT);
}
function webpushAuthorization(string $endpoint,array $keys,?int $now=null): string {
 $p=webpushEndpoint($endpoint);$aud='https://'.strtolower($p['host']);
 $input=webpushB64('{"typ":"JWT","alg":"ES256"}').'.'.webpushB64(json_encode(['aud'=>$aud,'exp'=>($now??time())+3600,'sub'=>$keys['subject']],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
 if(!openssl_sign($input,$der,$keys['private'],OPENSSL_ALGO_SHA256))throw new RuntimeException('VAPID signing failed');
 return 'vapid t='.$input.'.'.webpushB64(webpushRawSignature($der)).', k='.$keys['public'];
}
function webpushSend(string $endpoint,array $keys): int {
 $p=webpushEndpoint($endpoint);$host=strtolower($p['host']);$addresses=dns_get_record($host,DNS_A|DNS_AAAA);$ip=null;
 foreach($addresses?:[]as $record){$candidate=$record['ip']??$record['ipv6']??'';if(filter_var($candidate,FILTER_VALIDATE_IP,FILTER_FLAG_NO_PRIV_RANGE|FILTER_FLAG_NO_RES_RANGE)){$ip=$candidate;break;}}
 if(!$ip)throw new RuntimeException('Push public address unavailable');
 $c=curl_init($endpoint);curl_setopt_array($c,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>'',CURLOPT_HTTPHEADER=>['Authorization: '.webpushAuthorization($endpoint,$keys),'TTL: 60','Urgency: normal','Content-Length: 0'],CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>5,CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,CURLOPT_PROXY=>'',CURLOPT_RESOLVE=>[$host.':443:'.(str_contains($ip,':')?'['.$ip.']':$ip)],CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2]);
 try{curl_exec($c);return (int)curl_getinfo($c,CURLINFO_HTTP_CODE);}finally{curl_close($c);}
}
function dispatchWebpush(PDO $db,int $limit=20,?callable $transport=null): array {
 $keys=webpushKeys();if(!$keys||!extension_loaded('curl')&&!$transport)return ['sent'=>0,'retry'=>0,'configured'=>false];
 if((int)query($db,"SELECT GET_LOCK('raha_push_dispatch',0)")->fetchColumn()!==1)return ['busy'=>true];
 $sent=0;$retry=0;
 try{
  $jobs=query($db,'SELECT j.*,m.expires_at FROM push_jobs j JOIN (SELECT MAX(id) AS id FROM push_jobs WHERE available_at<=UTC_TIMESTAMP() GROUP BY user_id,peer_id) due ON due.id=j.id JOIN messages m ON m.id=j.message_id ORDER BY j.id LIMIT '.max(1,min(100,$limit)))->fetchAll();
  foreach($jobs as $j){$uid=(int)$j['user_id'];$peer=(int)$j['peer_id'];
   $dialogRead=(int)(query($db,'SELECT read_id FROM dialogs WHERE user_id=? AND peer_id=?',[$uid,$peer])->fetchColumn()?:0);
   $unread=pushStatus($db,['id'=>$uid]);if((int)$j['message_id']<=$dialogRead||strtotime($j['expires_at'].' UTC')<=time()||$unread['message_id']<(int)$j['message_id']||!canSend($db,$uid,$peer)){query($db,'DELETE FROM push_jobs WHERE user_id=? AND peer_id=? AND id<=?',[$uid,$peer,$j['id']]);continue;}
   $mute=query($db,'SELECT 1 FROM chat_preferences WHERE user_id=? AND peer_id=? AND muted_until>UTC_TIMESTAMP()',[$uid,$peer])->fetch();if($mute){query($db,'DELETE FROM push_jobs WHERE user_id=? AND peer_id=? AND id<=?',[$uid,$peer,$j['id']]);continue;}
   $subs=query($db,'SELECT p.*,s.ready_at,s.peer_id FROM push_subscriptions p JOIN account_sessions s ON s.id=p.session_id JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.disabled_at IS NULL LIMIT 10',[$uid])->fetchAll();$failed=false;
   foreach($subs as $sub){if($sub['ready_at']&&strtotime($sub['ready_at'].' UTC')>time()-15&&(int)$sub['peer_id']===$peer)continue;
    try{$status=$transport?$transport($sub['endpoint'],$keys):webpushSend($sub['endpoint'],$keys);}catch(Throwable $e){$status=0;}
    pushDiagnostic($db,'web',$status);
    if(in_array($status,[404,410],true))query($db,'DELETE FROM push_subscriptions WHERE id=?',[$sub['id']]);elseif($status>=200&&$status<300)$sent++;else $failed=true;
   }
   if($failed&&(int)$j['attempts']<3){query($db,'UPDATE push_jobs SET attempts=attempts+1,available_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 60 SECOND) WHERE user_id=? AND peer_id=? AND id<=?',[$uid,$peer,$j['id']]);$retry++;}
   else query($db,'DELETE FROM push_jobs WHERE user_id=? AND peer_id=? AND id<=?',[$uid,$peer,$j['id']]);
  }
 }finally{query($db,"SELECT RELEASE_LOCK('raha_push_dispatch')");}
 return ['sent'=>$sent,'retry'=>$retry,'configured'=>true];
}
