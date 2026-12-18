-- Reports from visitors, review status, and hidden content.
ALTER TABLE appeals ADD COLUMN status TEXT NOT NULL DEFAULT 'ok';
ALTER TABLE comments ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE news ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
CREATE TABLE reports (seq INTEGER PRIMARY KEY AUTOINCREMENT, appeal TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL, note TEXT, who TEXT NOT NULL, at INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0, UNIQUE (target_type, target_id, who));
CREATE INDEX reports_open ON reports (closed, target_type, target_id);
