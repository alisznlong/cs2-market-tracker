CREATE TABLE IF NOT EXISTS loadouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  UNIQUE (owner_id, name)
);

CREATE TABLE IF NOT EXISTS loadout_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loadout_id INTEGER NOT NULL REFERENCES loadouts(id) ON DELETE CASCADE,
  market_name TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9999)
);

CREATE INDEX IF NOT EXISTS loadout_items_parent ON loadout_items(loadout_id, id);
