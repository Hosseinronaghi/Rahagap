<?php
declare(strict_types=1);
require dirname(__DIR__).'/app/bootstrap.php';
$config=require $argv[1];$db=db($config);$name=(string)$db->query('SELECT DATABASE()')->fetchColumn();
if(!str_starts_with($name,'raha_gap_test'))exit(2);
session_start();$_SESSION['csrf']='race-csrf';$_SERVER['REMOTE_ADDR']='127.0.0.1';
$data=json_decode(file_get_contents($argv[2]),true,512,JSON_THROW_ON_ERROR);$data['csrf']='race-csrf';
if(($argv[3]??'')==='app'){try{appActivate($db,$data);echo json_encode(['status'=>200]);}catch(ApiError $e){echo json_encode(['status'=>$e->status]);}exit;}
try{$result=handle($db,$config,'register',$data,($argv[3]??'')==='admin');echo json_encode(['status'=>200,'role'=>$result['user']['role']]);}
catch(ApiError $e){echo json_encode(['status'=>$e->status]);}
