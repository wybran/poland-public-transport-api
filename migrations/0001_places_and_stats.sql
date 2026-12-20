-- Events, places and ads shown in the app (src/providers/zielona-gora/places-store.ts).
CREATE TABLE places (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	kind TEXT NOT NULL,
	sponsored INTEGER NOT NULL DEFAULT 0,
	enabled INTEGER NOT NULL DEFAULT 0,
	title TEXT NOT NULL,
	category TEXT,
	body TEXT NOT NULL,
	notice INTEGER NOT NULL DEFAULT 0,
	points TEXT NOT NULL DEFAULT '[]', -- JSON [{ x, y }]
	icon TEXT, -- image key in the IMAGES_KV namespace
	poster TEXT,
	poster_alt TEXT,
	action_label TEXT,
	action_url TEXT,
	visible_from TEXT NOT NULL, -- YYYY-MM-DD, Polish time, both days included
	visible_to TEXT NOT NULL,
	event_start TEXT, -- YYYY-MM-DDTHH:MM, Polish time
	event_end TEXT
);

-- Daily counters only: no ids, no IP addresses, nothing to tie to a person.
CREATE TABLE stats (
	day TEXT NOT NULL,
	metric TEXT NOT NULL, -- open | view | click
	place_id INTEGER NOT NULL DEFAULT 0, -- 0 for `open`
	platform TEXT NOT NULL,
	version TEXT NOT NULL,
	count INTEGER NOT NULL,
	PRIMARY KEY (day, metric, place_id, platform, version)
) WITHOUT ROWID;
