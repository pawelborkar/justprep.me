-- Cloudflare D1 table for saved user code solutions (incremental delta sync + tombstones)

CREATE TABLE IF NOT EXISTS solutions (
	user_id TEXT NOT NULL,
	key TEXT NOT NULL,
	data_json TEXT,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER,
	server_seq INTEGER NOT NULL,
	PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_solutions_user_seq ON solutions (user_id, server_seq);
