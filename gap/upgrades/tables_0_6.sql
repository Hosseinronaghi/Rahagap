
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

CREATE TABLE app_settings (setting_key VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,setting_value VARCHAR(80) NOT NULL) ENGINE=InnoDB;
