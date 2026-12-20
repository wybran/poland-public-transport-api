-- Unguessable key of a place's link (https://mzk.wybran.dev/wpis/<key>): shows it before it is published too.
ALTER TABLE places ADD COLUMN share_key TEXT;
UPDATE places SET share_key = lower(hex(randomblob(8)));
CREATE UNIQUE INDEX places_share_key ON places (share_key);

-- When its last notification went out (ISO 8601, UTC).
ALTER TABLE places ADD COLUMN pushed_at TEXT;
