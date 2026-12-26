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
