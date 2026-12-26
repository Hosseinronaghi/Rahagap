CREATE TABLE users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 username VARCHAR(40) COLLATE utf8mb4_bin NOT NULL UNIQUE,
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
 expires_at DATETIME NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (created_by) REFERENCES users(id),
 FOREIGN KEY (used_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE messages (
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
