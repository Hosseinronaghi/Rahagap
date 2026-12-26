-- Run once, only for databases created by Raha Messenger 0.1.
ALTER TABLE users ADD COLUMN disabled_at DATETIME NULL;
CREATE TABLE registration_lock (id TINYINT UNSIGNED PRIMARY KEY) ENGINE=InnoDB;
INSERT INTO registration_lock(id) VALUES (1);
