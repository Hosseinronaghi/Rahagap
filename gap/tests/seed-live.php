<?php
declare(strict_types=1);ob_start();require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/installer.php';
$config=require $argv[1];$db=db($config);if(!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Empty test DB required');
prepareInstall($db);session_start();$_SESSION['csrf']='seed-live';$_SERVER['REMOTE_ADDR']='127.0.0.1';$f=json_decode(file_get_contents(__DIR__.'/fixture.json'),true);
handle($db,$config,'register',['csrf'=>'seed-live',...$f['a'],'password'=>'different vault password A','invite'=>$config['setup_token']],true);
handle($db,$config,'reauth',['csrf'=>'seed-live','password'=>'different vault password A']);
$invite=handle($db,$config,'invite',['csrf'=>'seed-live'])['invite'];if(session_status()!==PHP_SESSION_ACTIVE)session_start();unset($_SESSION['uid']);
handle($db,$config,'register',['csrf'=>'seed-live',...$f['b'],'password'=>'different vault password B','invite'=>$invite]);echo "Seed ready\n";
