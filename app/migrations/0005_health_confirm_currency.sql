-- Pet health card entries, clinic confirmation of a bill, and the appeal's currency.
CREATE TABLE health (seq INTEGER PRIMARY KEY AUTOINCREMENT, appeal TEXT NOT NULL, id TEXT NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, what TEXT NOT NULL, clinic TEXT, weight_g INTEGER, media TEXT, at INTEGER NOT NULL);
CREATE INDEX health_by_appeal ON health (appeal, date);
CREATE TABLE confirmations (appeal TEXT PRIMARY KEY, token_hash TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', name TEXT, at INTEGER NOT NULL);
ALTER TABLE appeals ADD COLUMN currency TEXT NOT NULL DEFAULT 'MYR';
