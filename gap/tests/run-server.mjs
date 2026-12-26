// Destructive operations are limited to creating NEW isolated raha_gap_test* databases.
import {spawnSync} from 'node:child_process';import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
const php=process.env.PHP_BIN||'php',prefix=process.env.RAHA_TEST_DB_PREFIX;
if(!/^raha_gap_test[a-z0-9_]{1,30}$/.test(prefix||''))throw Error('Set RAHA_TEST_DB_PREFIX=raha_gap_test_<unique_run>; a new dedicated local test DB is created for every suite.');
const host=process.env.RAHA_TEST_DB_HOST||'127.0.0.1',port=Number(process.env.RAHA_TEST_DB_PORT||3306);
if(!['127.0.0.1','localhost'].includes(host)||!Number.isInteger(port)||port<1||port>65535)throw Error('Only a local test database is accepted.');
const base={db_dsn:`mysql:host=${host};port=${port};charset=utf8mb4`,db_user:process.env.RAHA_TEST_DB_USER||'root',db_password:process.env.RAHA_TEST_DB_PASSWORD||'',base_path:'/gap',setup_token:'local-test-setup-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'};
const dir=mkdtempSync(join(tmpdir(),'raha09-tests-')),tests=fileURLToPath(new URL('./',import.meta.url));
function run(cmd,args,options={}){const r=spawnSync(cmd,args,{stdio:'inherit',...options});if(r.status!==0)throw Error('Check failed: '+args[0]);}
try{
 run(process.execPath,[join(tests,'crypto.test.mjs')]);run(process.execPath,[join(tests,'security08.test.mjs')]);
 for(const suite of ['server','features-server','install-server','migration','migration09','migration13','security08-server','concurrency','devices-server','admin-delete','chat10-server','chat11-server','release12-server','release13-server','load13']){
  const name=prefix+'_'+suite.replaceAll('-','_');
  const create='$c=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);$db=new PDO($c["db_dsn"],$c["db_user"],$c["db_password"],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);$name=$argv[1];$st=$db->prepare("SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?");$st->execute([$name]);if($st->fetchColumn())throw new RuntimeException("Refusing existing test database");$db->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");';
  run(php,['-r',create,name],{stdio:['pipe','inherit','inherit'],input:JSON.stringify(base)});
  const config={...base,db_dsn:base.db_dsn.replace(';charset=',`;dbname=${name};charset=`)},path=join(dir,suite+'.php');
  writeFileSync(path,"<?php return json_decode(base64_decode('"+Buffer.from(JSON.stringify(config)).toString('base64')+"'),true,512,JSON_THROW_ON_ERROR);",{mode:0o600});
  console.log('Checking '+suite);run(php,[join(tests,suite+'.test.php'),path],{env:{...process.env,PHP_BIN:php}});
 }
 run(php,[join(tests,'updater.test.php')]);
}finally{rmSync(dir,{recursive:true,force:true});}
console.log('All isolated PHP suites passed. Test databases are retained for inspection; no existing database was changed.');
