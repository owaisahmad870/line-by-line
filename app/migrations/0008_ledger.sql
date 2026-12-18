-- Money log: one hash chain per appeal (ledger.js). Entries are only ever added, never changed.
CREATE TABLE ledger (appeal TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (appeal, seq));
