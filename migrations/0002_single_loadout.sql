CREATE TABLE player_loadouts (
  owner_id TEXT PRIMARY KEY NOT NULL
);
CREATE TABLE player_loadout_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL REFERENCES player_loadouts(owner_id) ON DELETE CASCADE,
  market_name TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT '',
  image TEXT,
  UNIQUE(owner_id,market_name,phase)
);
INSERT INTO player_loadouts(owner_id) SELECT DISTINCT owner_id FROM loadouts;
INSERT INTO player_loadout_items(id,owner_id,market_name,phase)
SELECT MIN(i.id),l.owner_id,i.market_name,i.phase
FROM loadout_items i JOIN loadouts l ON l.id=i.loadout_id
GROUP BY l.owner_id,i.market_name,i.phase;
