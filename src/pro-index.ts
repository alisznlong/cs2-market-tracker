export type ProInfo = {
  nickname: string;
  team: string;
  liquipedia: string;
  tier?: "Pro" | "Semi-pro";
};

export function parseProDirectory(markdown: string) {
  const players = new Map<string, ProInfo>();
  for (const [index, raw] of markdown.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line.includes("|") || line.startsWith("Format:") || line.startsWith("Tổng số")) continue;
    const fields = line.split("|").map(s => s.trim());
    if (fields.length !== 4 && fields.length !== 5) {
      throw Error(`Invalid or duplicate PRO.md entry on line ${index + 1}`);
    }
    const [nickname, team, profile, wiki, tierRaw] = fields;
    const id = /^https:\/\/steamcommunity\.com\/profiles\/(7656119\d{10})\/?$/.exec(profile)?.[1];
    const tier = tierRaw === "Pro" || tierRaw === "Semi-pro" ? tierRaw : undefined;
    if (!nickname || !team || !id || players.has(id) ||
        !/^https:\/\/liquipedia\.net\/counterstrike\/[^\s?#\\]+$/.test(wiki) ||
        (fields.length === 5 && !tier)) {
      throw Error(`Invalid or duplicate PRO.md entry on line ${index + 1}`);
    }
    const liquipedia = wiki.replaceAll("(", "%28").replaceAll(")", "%29");
    players.set(id, { nickname, team, liquipedia, tier });
  }
  if (!players.size) throw Error("Empty PRO.md");
  return players;
}