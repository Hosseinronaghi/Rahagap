CREATE TABLE users (
 show_read_receipts TINYINT UNSIGNED NOT NULL DEFAULT 1,
 vault_version TINYINT UNSIGNED NOT NULL DEFAULT 0,
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 username VARCHAR(40) COLLATE utf8mb4_bin NOT NULL UNIQUE,
 display_name VARCHAR(80) NOT NULL DEFAULT '',
 auth_version INT UNSIGNED NOT NULL DEFAULT 1,
 recovery_auth_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
 recovery_cipher TEXT NULL,
 recovery_salt VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
 recovery_iv VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
 password_hash VARCHAR(255) NOT NULL,
 role ENUM('admin','member') NOT NULL DEFAULT 'member',
 public_key TEXT NOT NULL,
 encrypted_private_key MEDIUMTEXT NOT NULL,
 key_salt VARCHAR(64) NOT NULL,
 key_iv VARCHAR(64) NOT NULL,
 signing_public_key VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin NULL,
 encrypted_signing_key TEXT NULL,
 signing_iv VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
 disabled_at DATETIME NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE registration_lock (
 id TINYINT UNSIGNED PRIMARY KEY
) ENGINE=InnoDB;
INSERT INTO registration_lock(id) VALUES (1);

CREATE TABLE invites (
 use_limit TINYINT UNSIGNED NOT NULL DEFAULT 1, use_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 created_by BIGINT UNSIGNED NOT NULL,
 used_by BIGINT UNSIGNED NULL,
 revoked_at DATETIME NULL,
 expires_at DATETIME NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (created_by) REFERENCES users(id),
 FOREIGN KEY (used_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE messages (
 purpose VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'message',
 expires_at DATETIME NULL,
 expiry_signed VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
 chat_epoch INT UNSIGNED NOT NULL DEFAULT 1,
 attachment_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 INDEX message_expiry(expires_at),
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 sender_id BIGINT UNSIGNED NOT NULL,
 recipient_id BIGINT UNSIGNED NOT NULL,
 protocol_version TINYINT UNSIGNED NOT NULL DEFAULT 1,
 message_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 client_sent_at VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
 signature VARCHAR(88) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ciphertext TEXT NOT NULL,
 iv VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 sender_key TEXT NOT NULL,
 recipient_key TEXT NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (sender_id) REFERENCES users(id),
 FOREIGN KEY (recipient_id) REFERENCES users(id),
 UNIQUE KEY sender_uuid (sender_id,message_uuid),
 INDEX inbox (recipient_id,id),
 INDEX sent (sender_id,id),
 INDEX conversation (recipient_id,sender_id,id),
 INDEX send_rate (sender_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;



CREATE TABLE login_attempts (
 account_id BIGINT UNSIGNED NULL, FOREIGN KEY(account_id) REFERENCES users(id) ON DELETE CASCADE,
 identity_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 failures SMALLINT UNSIGNED NOT NULL DEFAULT 0,
 locked_until DATETIME NULL,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX attempts_age (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE request_limits (
 bucket_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 window_started DATETIME NOT NULL,
 expires_at DATETIME NOT NULL,
 INDEX limits_age (expires_at)
) ENGINE=InnoDB;

CREATE TABLE friendships (
 low_id BIGINT UNSIGNED NOT NULL,
 high_id BIGINT UNSIGNED NOT NULL,
 requester_id BIGINT UNSIGNED NOT NULL,
 status ENUM('pending','accepted') NOT NULL DEFAULT 'pending',
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(low_id,high_id), INDEX friends_high(high_id,status),
 FOREIGN KEY(low_id) REFERENCES users(id), FOREIGN KEY(high_id) REFERENCES users(id),
 FOREIGN KEY(requester_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE blocks (
 blocker_id BIGINT UNSIGNED NOT NULL,
 blocked_id BIGINT UNSIGNED NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(blocker_id,blocked_id), INDEX blocked_reverse(blocked_id,blocker_id),
 FOREIGN KEY(blocker_id) REFERENCES users(id), FOREIGN KEY(blocked_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE dialogs (
 user_id BIGINT UNSIGNED NOT NULL,
 peer_id BIGINT UNSIGNED NOT NULL,
 last_message_id BIGINT UNSIGNED NOT NULL,
 last_at DATETIME NOT NULL,
 delivered_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
 read_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
 unread_count INT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,peer_id), INDEX recent_dialogs(user_id,last_message_id),
 FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(peer_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE conversations (
 low_id BIGINT UNSIGNED NOT NULL, high_id BIGINT UNSIGNED NOT NULL,
 generation INT UNSIGNED NOT NULL DEFAULT 1,
 settings_version INT UNSIGNED NOT NULL DEFAULT 0,
 clear_on_leave TINYINT UNSIGNED NOT NULL DEFAULT 1,
 low_seen DATETIME NULL, high_seen DATETIME NULL,
 PRIMARY KEY(low_id,high_id),
 FOREIGN KEY(low_id) REFERENCES users(id), FOREIGN KEY(high_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE attachments (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 owner_id BIGINT UNSIGNED NOT NULL,
 cipher MEDIUMBLOB NOT NULL, expires_at DATETIME NOT NULL,
 INDEX attachment_expiry(expires_at), INDEX attachment_owner(owner_id),
 FOREIGN KEY(owner_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE rtc_signals (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 sender_id BIGINT UNSIGNED NOT NULL, recipient_id BIGINT UNSIGNED NOT NULL,
 envelope TEXT NOT NULL, expires_at DATETIME NOT NULL,
 INDEX signal_recipient(recipient_id,id), INDEX signal_expiry(expires_at),
 FOREIGN KEY(sender_id) REFERENCES users(id), FOREIGN KEY(recipient_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE app_settings (setting_key VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,setting_value TEXT NOT NULL) ENGINE=InnoDB;
INSERT INTO app_settings(setting_key,setting_value) VALUES ('schema_version','13');
CREATE TABLE app_devices (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 label VARCHAR(80) NOT NULL,
 created_by BIGINT UNSIGNED NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 revoked_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE app_activation_codes (
 code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 created_by BIGINT UNSIGNED NOT NULL,
 expires_at DATETIME NOT NULL,
 used_at DATETIME NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX activation_expiry(expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT IGNORE INTO app_settings(setting_key,setting_value) VALUES ('android_enabled','0');


CREATE TABLE account_sessions (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 label VARCHAR(80) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 ready_at DATETIME NULL,
 peer_id BIGINT UNSIGNED NULL,
 typing_at DATETIME NULL, typing_peer BIGINT UNSIGNED NULL,
 INDEX session_user(user_id), INDEX session_ready(user_id,ready_at),
 FOREIGN KEY(user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE message_reactions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 target_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 sender_id BIGINT UNSIGNED NOT NULL,
 recipient_id BIGINT UNSIGNED NOT NULL,
 envelope TEXT NOT NULL,
 expires_at DATETIME NOT NULL,
 client_stamp VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 UNIQUE KEY reactor_target(sender_id,target_uuid), INDEX reaction_inbox(recipient_id,id), INDEX reaction_expiry(expires_at),
 FOREIGN KEY(sender_id) REFERENCES users(id), FOREIGN KEY(recipient_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE message_deletions (
 message_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 sender_id BIGINT UNSIGNED NOT NULL,
 recipient_id BIGINT UNSIGNED NOT NULL,
 chat_epoch INT UNSIGNED NOT NULL,
 proof VARCHAR(88) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 expires_at DATETIME NOT NULL,
 INDEX deletion_expiry(expires_at), INDEX deletion_pair(sender_id,recipient_id),
 FOREIGN KEY(sender_id) REFERENCES users(id), FOREIGN KEY(recipient_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE chat_preferences (
 user_id BIGINT UNSIGNED NOT NULL, peer_id BIGINT UNSIGNED NOT NULL,
 muted_until DATETIME NULL,
 PRIMARY KEY(user_id,peer_id),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(peer_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE push_subscriptions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL, session_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 endpoint TEXT NOT NULL, endpoint_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 sound TINYINT UNSIGNED NOT NULL DEFAULT 1,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(session_id) REFERENCES account_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE push_jobs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL, peer_id BIGINT UNSIGNED NOT NULL,
 message_id BIGINT UNSIGNED NOT NULL UNIQUE,
 available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 INDEX push_due(available_at),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(peer_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS file_uploads (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 recipient_id BIGINT UNSIGNED NOT NULL,
 chat_epoch INT UNSIGNED NOT NULL,
 cipher_size INT UNSIGNED NOT NULL,
 digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 complete TINYINT UNSIGNED NOT NULL DEFAULT 0,
 FOREIGN KEY(id) REFERENCES attachments(id) ON DELETE CASCADE,
 FOREIGN KEY(recipient_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS file_chunks (
 file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 part SMALLINT UNSIGNED NOT NULL,
 cipher MEDIUMBLOB NOT NULL,
 PRIMARY KEY(file_id,part),
 FOREIGN KEY(file_id) REFERENCES file_uploads(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS account_security (
 user_id BIGINT UNSIGNED PRIMARY KEY,
 totp_cipher VARCHAR(256) CHARACTER SET ascii COLLATE ascii_bin NULL,
 last_step BIGINT NOT NULL DEFAULT -1,
 recovery_hashes TEXT NULL,
 show_online TINYINT UNSIGNED NOT NULL DEFAULT 1,
 show_typing TINYINT UNSIGNED NOT NULL DEFAULT 1,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS security_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NULL,
 action VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 target_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX event_user(user_id,id), INDEX event_expiry(created_at),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS message_edits (
 target_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 sender_id BIGINT UNSIGNED NOT NULL, recipient_id BIGINT UNSIGNED NOT NULL,
 envelope TEXT NOT NULL, expires_at DATETIME NOT NULL,
 client_stamp VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(recipient_id) REFERENCES users(id) ON DELETE CASCADE,
 INDEX edit_pair(sender_id,recipient_id), INDEX edit_expiry(expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS chat_groups (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, owner_id BIGINT UNSIGNED NOT NULL,
 title VARCHAR(120) NOT NULL, generation INT UNSIGNED NOT NULL DEFAULT 1,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS group_members (
 group_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,accepted TINYINT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(group_id,user_id), FOREIGN KEY(group_id) REFERENCES chat_groups(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS group_posts (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, group_id BIGINT UNSIGNED NOT NULL,
 sender_id BIGINT UNSIGNED NOT NULL, message_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 generation INT UNSIGNED NOT NULL, expires_at DATETIME NOT NULL,
 FOREIGN KEY(group_id) REFERENCES chat_groups(id) ON DELETE CASCADE,
 FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE, INDEX group_history(group_id,id), INDEX group_expiry(expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS group_envelopes (
 post_id BIGINT UNSIGNED NOT NULL,recipient_id BIGINT UNSIGNED NOT NULL,envelope TEXT NOT NULL,
 PRIMARY KEY(post_id,recipient_id), FOREIGN KEY(post_id) REFERENCES group_posts(id) ON DELETE CASCADE,
 FOREIGN KEY(recipient_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS native_push_subscriptions (
 token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 token VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id BIGINT UNSIGNED NOT NULL,session_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 sound TINYINT UNSIGNED NOT NULL DEFAULT 1,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(session_id) REFERENCES account_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS native_push_jobs (
 message_id BIGINT UNSIGNED PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,peer_id BIGINT UNSIGNED NOT NULL,
 available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(peer_id) REFERENCES users(id) ON DELETE CASCADE,INDEX native_due(available_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS group_files (
 file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,group_id BIGINT UNSIGNED NOT NULL,post_id BIGINT UNSIGNED NULL,
 FOREIGN KEY(file_id) REFERENCES attachments(id) ON DELETE CASCADE,
 FOREIGN KEY(group_id) REFERENCES chat_groups(id) ON DELETE CASCADE,
 FOREIGN KEY(post_id) REFERENCES group_posts(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS group_reads (
 group_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,delivered_id BIGINT UNSIGNED NOT NULL DEFAULT 0,read_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(group_id,user_id), FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS wake_jobs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,group_id BIGINT UNSIGNED NULL,post_id BIGINT UNSIGNED NULL,
 available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,expires_at DATETIME NOT NULL,web_done TINYINT NOT NULL DEFAULT 0,native_done TINYINT NOT NULL DEFAULT 0,
 web_attempts TINYINT NOT NULL DEFAULT 0,native_attempts TINYINT NOT NULL DEFAULT 0,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(group_id) REFERENCES chat_groups(id) ON DELETE CASCADE,
 FOREIGN KEY(post_id) REFERENCES group_posts(id) ON DELETE CASCADE,INDEX wake_due(available_at)
) ENGINE=InnoDB;
