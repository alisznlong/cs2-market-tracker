CREATE TABLE IF NOT EXISTS steam_bindings (
  discord_id TEXT PRIMARY KEY NOT NULL,
  steam64_id TEXT NOT NULL,
  bound_by TEXT NOT NULL
);
