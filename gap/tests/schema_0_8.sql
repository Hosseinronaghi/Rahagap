CREATE TABLE users (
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
 read_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
 unread_count INT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,peer_id), INDEX recent_dialogs(user_id,last_message_id),
 FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(peer_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE conversations (
 low_id BIGINT UNSIGNED NOT NULL, high_id BIGINT UNSIGNED NOT NULL,
 generation INT UNSIGNED NOT NULL DEFAULT 1,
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

CREATE TABLE app_settings (setting_key VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,setting_value VARCHAR(80) NOT NULL) ENGINE=InnoDB;
INSERT INTO app_settings(setting_key,setting_value) VALUES ('schema_version','8');
