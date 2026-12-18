-- Comments from donors who paid (and the rescuer), and photo/video uploads.
ALTER TABLE gifts ADD COLUMN secret_hash TEXT;
ALTER TABLE news ADD COLUMN media TEXT;
CREATE TABLE comments (seq INTEGER PRIMARY KEY AUTOINCREMENT, appeal TEXT NOT NULL, id TEXT NOT NULL, parent TEXT NOT NULL, author TEXT NOT NULL, name TEXT, gift TEXT, line TEXT, text TEXT NOT NULL, photo TEXT, media TEXT, at INTEGER NOT NULL);
CREATE INDEX comments_by_appeal ON comments (appeal, seq);
CREATE TABLE media (key TEXT PRIMARY KEY, appeal TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL);
