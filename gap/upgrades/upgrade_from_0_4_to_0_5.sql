-- One-time alternative for phpMyAdmin. Back up the database first.
-- Only for standalone 0.4; for re-runnable upgrades use tools/upgrade.php.
ALTER TABLE users
 ADD COLUMN signing_public_key VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD COLUMN encrypted_signing_key TEXT NULL,
 ADD COLUMN signing_iv VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL;
ALTER TABLE messages
 ADD COLUMN protocol_version TINYINT UNSIGNED NOT NULL DEFAULT 1,
 ADD COLUMN message_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD COLUMN client_sent_at VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD COLUMN signature VARCHAR(88) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD UNIQUE KEY sender_uuid (sender_id,message_uuid);
ALTER TABLE login_attempts ADD INDEX attempts_age (updated_at);
CREATE TABLE request_limits (
 bucket_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 window_started DATETIME NOT NULL,
 expires_at DATETIME NOT NULL,
 INDEX limits_age (expires_at)
) ENGINE=InnoDB;
