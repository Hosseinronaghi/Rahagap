CREATE TABLE IF NOT EXISTS account_sessions (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 label VARCHAR(80) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 ready_at DATETIME NULL,
 peer_id BIGINT UNSIGNED NULL,
 INDEX session_user(user_id), INDEX session_ready(user_id,ready_at),
 FOREIGN KEY(user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS message_reactions (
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
CREATE TABLE IF NOT EXISTS message_deletions (
 message_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 sender_id BIGINT UNSIGNED NOT NULL,
 recipient_id BIGINT UNSIGNED NOT NULL,
 chat_epoch INT UNSIGNED NOT NULL,
 proof VARCHAR(88) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 expires_at DATETIME NOT NULL,
 INDEX deletion_expiry(expires_at), INDEX deletion_pair(sender_id,recipient_id),
 FOREIGN KEY(sender_id) REFERENCES users(id), FOREIGN KEY(recipient_id) REFERENCES users(id)
) ENGINE=InnoDB;
