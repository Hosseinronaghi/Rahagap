<?php
declare(strict_types=1);
require dirname(__DIR__).'/app/bootstrap.php';require dirname(__DIR__).'/app/migrate.php';
if(PHP_SAPI!=='cli'||!isset($argv[1]))exit('Usage: php migration.test.php EMPTY_TEST_CONFIG.php');
$db=db(require $argv[1]);$name=(string)$db->query('SELECT DATABASE()')->fetchColumn();
if(!str_starts_with($name,'raha_gap_test')||$db->query('SHOW TABLES')->fetch())exit('Refusing: use an EMPTY raha_gap_test* database.');
foreach(explode(';',file_get_contents(__DIR__.'/schema_0_5.sql')) as $sql)if(trim($sql)!=='')$db->exec($sql);
$f=json_decode(file_get_contents(__DIR__.'/fixture.json'),true,512,JSON_THROW_ON_ERROR);
foreach(['a','b'] as $index){$u=$f[$index];query($db,'INSERT INTO users(id,username,password_hash,role,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[$u['id'],$u['username'],password_hash($index==='a'?'old login password A 123':'old login password B 123',PASSWORD_ARGON2ID),$index==='a'?'admin':'member',$u['public_key'],$u['encrypted_private_key'],$u['key_salt'],$u['key_iv'],$u['signing_public_key'],$u['encrypted_signing_key'],$u['signing_iv']]);}
$p=$f['packet'];query($db,'INSERT INTO messages(sender_id,recipient_id,ciphertext,iv,sender_key,recipient_key,protocol_version,message_uuid,client_sent_at,signature) VALUES (?,?,?,?,?,?,2,?,?,?)',[$p['sender_id'],$p['recipient_id'],$p['ciphertext'],$p['iv'],$p['sender_key'],$p['recipient_key'],$p['message_uuid'],$p['client_sent_at'],$p['signature']]);
query($db,'INSERT INTO invites(code_hash,created_by,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY))',[hash('sha256',str_repeat('a',48))]);
function snapshot(PDO $db): string{return hash('sha256',json_encode([$db->query('SELECT id,username,password_hash,public_key,encrypted_private_key,key_salt,key_iv,signing_public_key,encrypted_signing_key,signing_iv FROM users ORDER BY id')->fetchAll(),$db->query('SELECT id,sender_id,recipient_id,ciphertext,iv,sender_key,recipient_key,protocol_version,message_uuid,client_sent_at,signature,created_at FROM messages ORDER BY id')->fetchAll()],JSON_THROW_ON_ERROR));}
function checkM(bool $ok,string $label): void {if(!$ok)throw new RuntimeException($label);echo "PASS: $label\n";}
if(($argv[2]??'')==='--seed-only'){echo "Legacy fixture seeded.\n";exit;}
$before=snapshot($db);checkM(!schemaReady($db),'old schema detected');migrateCurrent($db);
checkM(schemaReady($db),'schema upgraded to nine');checkM(snapshot($db)===$before,'all identities and historical message fields preserved byte for byte');
checkM((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn()===2,'all accounts preserved');
checkM((int)$db->query('SELECT COUNT(*) FROM dialogs')->fetchColumn()===2,'historical conversation appears for both participants');
checkM((int)$db->query('SELECT SUM(unread_count) FROM dialogs')->fetchColumn()===0,'legacy history initially marked read');
checkM((int)$db->query('SELECT COUNT(*) FROM invites WHERE revoked_at IS NOT NULL')->fetchColumn()===1,'old long invitations retired once');
checkM((int)$db->query('SELECT COUNT(*) FROM friendships')->fetchColumn()===0,'migration does not invent friendship consent');
query($db,'INSERT INTO invites(code_hash,created_by,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY))',[hash('sha256','ABC234')]);migrateCurrent($db);
checkM((int)$db->query('SELECT COUNT(*) FROM invites WHERE revoked_at IS NULL')->fetchColumn()===1,'rerun does not revoke new invitations');
checkM((int)$db->query('SELECT COUNT(*) FROM dialogs')->fetchColumn()===2&&snapshot($db)===$before,'rerun creates no duplicate history and changes no keys');
