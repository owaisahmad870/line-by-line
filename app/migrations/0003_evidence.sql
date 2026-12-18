-- Evidence on an appeal: the bill photo (personal details hidden) and the clinic's paid receipt.
CREATE TABLE evidence (seq INTEGER PRIMARY KEY AUTOINCREMENT, appeal TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, media TEXT NOT NULL, read_total INTEGER, at INTEGER NOT NULL);
CREATE INDEX evidence_by_appeal ON evidence (appeal, seq);
