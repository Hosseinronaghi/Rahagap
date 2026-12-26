import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {spawnSync} from 'node:child_process';import {makeConfig} from '../../public_html/gap/assets/config-builder.js';
test('configuration builder safely quotes punctuation, Unicode and trailing backslash for PHP',()=>{
 const dir=mkdtempSync(join(tmpdir(),'raha-config-'));try{for(const password of ["a'b\\c$`123",'رمز فارسی ۱۲۳','trailing\\',"double\"quote'and\\"]){
 const path=join(dir,'config.php');writeFileSync(path,makeConfig({host:'localhost',database:'account_rahagap',user:'test_user',password,token:'a'.repeat(64),basePath:'/gap'}));
 const result=spawnSync(process.env.PHP_BIN||'php',['-r','$c=require $argv[1];echo json_encode($c["db_password"]);',path],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr||result.stdout);assert.equal(JSON.parse(result.stdout),password);
 }}finally{rmSync(dir,{recursive:true,force:true});}
});
