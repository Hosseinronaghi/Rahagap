<?php
// Requires an EMPTY isolated database named raha_gap_test*; never use production.
declare(strict_types=1);
ob_start();
require dirname(__DIR__).'/app/bootstrap.php';
require dirname(__DIR__).'/app/installer.php';
if(PHP_SAPI!=='cli'||!isset($argv[1]))exit('Usage: php install-server.test.php TEST_CONFIG.php');
$config=require $argv[1];$db=db($config);
if(!str_starts_with((string)$db->query('SELECT DATABASE()')->fetchColumn(),'raha_gap_test') || $db->query('SHOW TABLES')->fetch())exit('Refusing: use an EMPTY raha_gap_test* database.');
session_start();$_SESSION['csrf']='installer-csrf';$_SERVER['REMOTE_ADDR']='127.0.0.1';
$config['setup_token']='installer-test-'.str_repeat('x',40);
function ok(bool $value,string $message): void {if(!$value)throw new RuntimeException($message);echo "PASS: $message\n";}
function denied(callable $fn,int $status): void {try{$fn();}catch(ApiError $e){ok($e->status===$status,"HTTP $status rejected");return;}throw new RuntimeException('Unexpected success');}
$data=['csrf'=>$_SESSION['csrf'],'setup_token'=>$config['setup_token']];
ok(installRequest($db,$config,'install_status',[])['open'],'fresh database allows installation');
denied(fn()=>installRequest($db,$config,'install_prepare',[...$data,'setup_token'=>str_repeat('z',40)]),403);
ok(!$db->query('SHOW TABLES')->fetch(),'wrong token creates no tables');
installRequest($db,$config,'install_prepare',$data);installRequest($db,$config,'install_prepare',$data);
ok(count($db->query('SHOW TABLES')->fetchAll())===35,'schema preparation can resume without duplicate tables');
$fixture=json_decode(file_get_contents(__DIR__.'/fixture.json'),true,512,JSON_THROW_ON_ERROR);
$admin=[...$data,...$fixture['a'],'password'=>'test admin password 123'];
denied(fn()=>handle($db,$config,'register',[...$admin,'invite'=>$config['setup_token']]),409);
ok(!$db->inTransaction(),'public first-registration failure rolls back');
$result=installRequest($db,$config,'install_admin',$admin);
ok($result['user']['role']==='admin','installer creates first administrator');
ok(!installRequest($db,$config,'install_status',[])['open'],'installation closes after first account');
denied(fn()=>installRequest($db,$config,'install_admin',$admin),409);
denied(fn()=>installRequest($db,$config,'install_prepare',$data),409);
ok((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===1,'repeat install preserves the only administrator');
