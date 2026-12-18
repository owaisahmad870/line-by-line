-- Shared state for the demo. No personal data: no donor names, pet names or pet photos.
CREATE TABLE appeals (id TEXT PRIMARY KEY, type TEXT NOT NULL, base TEXT, data TEXT, key_hash TEXT, created INTEGER NOT NULL);
CREATE TABLE gifts (seq INTEGER PRIMARY KEY AUTOINCREMENT, appeal TEXT NOT NULL, id TEXT NOT NULL, line TEXT NOT NULL, sen INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE (appeal, id));
CREATE TABLE news (seq INTEGER PRIMARY KEY AUTOINCREMENT, appeal TEXT NOT NULL, id TEXT NOT NULL, stage TEXT NOT NULL, line TEXT NOT NULL, text TEXT NOT NULL, photo TEXT, at INTEGER NOT NULL);
CREATE TABLE bills (appeal TEXT PRIMARY KEY, prices TEXT NOT NULL, total INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE photos (appeal TEXT PRIMARY KEY, hash TEXT NOT NULL, emb TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE hits (k TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE INDEX gifts_by_appeal ON gifts (appeal, seq);
CREATE INDEX news_by_appeal ON news (appeal, seq);
