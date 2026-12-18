-- Review team: named reviewers, a log of decisions, more reportable items, fairer counting.
ALTER TABLE health ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE evidence ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reports ADD COLUMN ip TEXT;
CREATE TABLE reviewers (id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE review_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, reviewer TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT, target_id TEXT, appeal TEXT, detail TEXT);
