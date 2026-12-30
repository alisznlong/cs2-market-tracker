CREATE TABLE IF NOT EXISTS steam_verifications (
  steam_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('Pro','Semi-pro','Content creator','VIP')),
  platforms TEXT NOT NULL DEFAULT '{}' CHECK(role='Content creator' OR platforms='{}'),
  revision TEXT NOT NULL DEFAULT (lower(hex(randomblob(8))))
);
