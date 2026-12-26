<?php
declare(strict_types=1);
// Only the disposable service in GitHub Actions. Never overwrite an existing config.
if(PHP_SAPI!=='cli'||getenv('CI')!=='true'||!in_array($argv[1]??'', ['ui','live'],true))exit(1);
$path=dirname(__DIR__).'/config.php';
$name='raha_gap_test_ci_'.$argv[1];
$c=require dirname(__DIR__).'/config.example.php';
$c['db_password']=getenv('RAHA_TEST_DB_PASSWORD');
$c['db_user']='root';$c['setup_token']=bin2hex(random_bytes(24));
$pdo=new PDO('mysql:host=127.0.0.1','root',$c['db_password']);
$pdo->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$c['db_dsn']="mysql:host=127.0.0.1;dbname=$name;charset=utf8mb4";
umask(0077);
$fp=fopen($path,'x');if(!$fp)exit(1);
fwrite($fp,'<?php return '.var_export($c,true).';');fclose($fp);
$argv[1]=$path;require __DIR__.'/seed-live.php';
