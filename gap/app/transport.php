<?php
declare(strict_types=1);
// Only the direct peer may attest TLS; never trust an arbitrary forwarded header.
function requestHttps(array $config,array $server): bool {
 if(!empty($server['HTTPS'])&&strtolower((string)$server['HTTPS'])!=='off')return true;
 $remote=@inet_pton($server['REMOTE_ADDR']??'');if($remote===false)return false;
 foreach($config['trusted_proxy_ips']??[] as $ip)if(is_string($ip)&&@inet_pton($ip)===$remote)return ($server['HTTP_X_FORWARDED_PROTO']??'')==='https';
 return false;
}
