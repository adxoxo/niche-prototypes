CREATE TABLE IF NOT EXISTS maintenance_triage_daily (
  day TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  lease_until INTEGER NOT NULL,
  draft TEXT
);
