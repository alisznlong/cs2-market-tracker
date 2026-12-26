import {
  parseQuickQuery,
  searchCatalogQuick,
  type IndexedCatalogEntry,
} from "./catalog.js";
import type { CatalogItem } from "./types.js";

// External reference data from Helyux/cs2pattern (GPL-3.0). Pin the data
// revision so ranks stay consistent across requests. No player data is sent.
export const patternSource =
  "https://raw.githubusercontent.com/Helyux/cs2pattern/b7a757a3b7314a15e4dc9f6d14b7f4fa65eacb9f/cs2pattern/pattern.json";
type Group = { name: string; ordered: boolean; pattern: number[] };
type Dataset = Record<string, Record<string, Group[]>>;
let cached: Dataset | undefined;
export async function patternData() {
  if (cached) return cached;
  try {
    const r = await fetch(patternSource, {
      signal: AbortSignal.timeout(1600),
      cf: { cacheEverything: true, cacheTtl: 86400 },
    });
    if (!r.ok) return;
    const data = (await r.json()) as Dataset;
    if (Array.isArray(data?.["case hardened"]?.["ak-47"]))
      return (cached = data);
  } catch {
    /* A missing dataset must not break normal market or loadout views. */
  }
}

export const unavailable =
  "Tạm thời không tải được dữ liệu pattern. Thử lại sau nhé.";
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function groups(data: Dataset, item: CatalogItem) {
  const [weapon, skin] = item.baseName
    .toLowerCase()
    .replace(/^★ /, "")
    .split(" | ");
  const list = data[skin]?.[weapon];
  return Array.isArray(list) ? list : [];
}
function title(g: Group) {
  return g.name
    .replace(/^gem_(.+)$/, "$1_gem")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
type Hit = { seed: number; name: string; rank: string };
function hits(
  data: Dataset,
  item: CatalogItem,
  filter: string,
  partial = false,
): Hit[] {
  const q = normalize(filter);
  return groups(data, item).flatMap((g) =>
    g.pattern.flatMap((seed, i) => {
      const name = title(g);
      const keys = [String(seed), normalize(name), normalize(g.name)];
      if (!keys.some((k) => (partial ? k.includes(q) : k === q))) return [];
      return [
        {
          seed,
          name,
          rank: g.ordered ? ` • Hạng ${i + 1}/${g.pattern.length}` : "",
        },
      ];
    }),
  );
}
export function describeSeed(
  data: Dataset | undefined,
  item: CatalogItem | undefined,
  seed: number,
) {
  if (!data || !item) return "";
  return hits(data, item, String(seed))
    .map((h) => h.name + h.rank)
    .join(" / ");
}
export async function patternChoices(item: CatalogItem | undefined, q: string) {
  if (!item) return [];
  const data = await patternData();
  if (!data) return [];
  const seen = new Set<number>();
  return hits(data, item, q, true)
    .filter((h) => !seen.has(h.seed) && seen.add(h.seed))
    .sort((a, b) => Number(String(b.seed) === q) - Number(String(a.seed) === q))
    .slice(0, 25)
    .map((h) => ({
      name: `#${h.seed} • ${describeSeed(data, item, h.seed)}`.slice(0, 100),
      value: String(h.seed),
    }));
}

export type Pattern = { seed?: number; text?: string; error?: string };
export async function checkPattern(
  item: CatalogItem,
  raw: string,
  loadout = false,
): Promise<Pattern> {
  if (!raw) return {};
  const q = raw.trim().replace(/^#/, "").replace("&", "and");
  if (!/^(?:\d{1,4}|[a-zA-Z][a-zA-Z _&-]*)$/.test(q) || Number(q) > 1000)
    return { error: "Nhập tên pattern hoặc seed từ 0 đến 1000." };
  const data = await patternData();
  if (!data) return { error: unavailable };
  if (!groups(data, item).length)
    return { error: "cs2pattern chưa có dữ liệu cho skin này." };
  const matches = hits(data, item, /^\d+$/.test(q) ? String(Number(q)) : q);
  if (!matches.length)
    return {
      error:
        "Pattern này chưa có trong danh sách đặc biệt của skin. Chọn gợi ý trong ô `pattern` nhé.",
    };
  const seeds = [...new Set(matches.map((h) => h.seed))];
  if (seeds.length > 1) {
    const text = matches[0].name + " • " + seeds.map((s) => "#" + s).join(", ");
    return loadout
      ? { error: text + "\nChọn 1 seed cụ thể để lưu vào loadout." }
      : { text };
  }
  return {
    seed: seeds[0],
    text: `#${seeds[0]} • ${describeSeed(data, item, seeds[0])}`,
  };
}

export function patternLink(link: string | undefined, seed?: number) {
  if (seed === undefined || !link) return link;
  if (link.startsWith("https://buff.163.com/goods/")) {
    const url = new URL(link);
    const filters = new URLSearchParams(url.hash.slice(1));
    filters.set("tab", "selling");
    filters.set("page_num", "1");
    filters.set("paintseed", String(seed));
    url.hash = filters.toString();
    return url.toString();
  }
  if (!link.startsWith("https://csfloat.com/")) return link;
  const url = new URL(link);
  url.searchParams.set("paint_seed", String(seed));
  return url.toString();
}
export function withPattern<T extends { description?: string; url?: string }>(
  embed: T,
  p: Pattern,
) {
  if (!p.text) return embed;
  return {
    ...embed,
    url: patternLink(embed.url, p.seed),
    description: `**${p.text}**\n\n${embed.description ?? ""}`.trim(),
  };
}

// A bare seed belongs after the wear, before an optional variant. Never
// strip numbers from weapon names, finishes or "phase 2".
export async function marketMatches(
  entries: IndexedCatalogEntry[],
  input: string,
  limit: number,
) {
  const inline = input
    .trim()
    .match(
      /^(.+?\s(?:fn|mw|ft|ww|bs|factory\s+new|minimal\s+wear|field[- ]tested|well[- ]worn|battle[- ]scarred))\s+(\d+)(\s+(?:st|sv|stattrak™?|souvenir))?$/i,
    );
  if (!inline) return quickPatterns(entries, input, limit);
  const [, base, digits, variant = ""] = inline;
  if (digits.length > 4 || Number(digits) > 1000) return [];
  const pattern = String(Number(digits));
  const query = base + variant;
  const ordinary = searchCatalogQuick(
    entries,
    query.replace(/\bch\b/gi, "case hardened"),
    limit,
  ).filter((m) => m.wear && !m.item.isFlatItem);
  if (!ordinary.length)
    return quickPatterns(entries, query + " #" + pattern, limit);
  return ordinary.map((m) => ({ ...m, pattern }));
}

export async function marketPattern(
  item: CatalogItem,
  raw: string,
): Promise<Pattern> {
  if (
    !/^\d{1,4}$/.test(raw) ||
    Number(raw) > 1000 ||
    item.isFlatItem ||
    !item.wears.length
  )
    return checkPattern(item, raw);
  const seed = Number(raw);
  const name = describeSeed(await patternData(), item, seed);
  return { seed, text: name ? `#${seed} • ${name}` : `#${seed}` };
}

// Explicit seed markers keep weapon numbers (e.g. Five-SeveN, MP7) intact.
export async function quickPatterns(
  entries: IndexedCatalogEntry[],
  input: string,
  limit: number,
) {
  let query = input.replace(/\bch\b/gi, "case hardened");
  const seed =
    query.match(
      /(?:^|\s)(?:#|(?:seed|pattern)\s*[:=]?\s*#?)(-?\d+)(?=\s|$)/i,
    ) ??
    (/\bcase hardened\b/i.test(query)
      ? query.match(/\s(\d{3,4})(?=\s|$)/)
      : null);
  if (seed) {
    if (Number(seed[1]) < 0 || Number(seed[1]) > 1000) return [];
    query = query.replace(seed[0], " ");
  }
  const group = query.match(
    /\b(?:(?:blue|gold|green|white|red|black|diamond|purple|pink|orange)\s*gem|fire\s*(?:and|&)\s*ice|blaze|white scope|(?:blue|orange) hive|golden cat|stoner cat)\b/i,
  );
  if (group && !seed) {
    const ordinary = searchCatalogQuick(entries, query, limit);
    if (ordinary.length) return ordinary.map((m) => ({ ...m, pattern: "" }));
  }
  if (group) query = query.replace(group[0], " ");
  const filter = group?.[0].replace("&", "and") || seed?.[1] || "";
  if (!filter)
    return searchCatalogQuick(entries, query, limit).map((m) => ({
      ...m,
      pattern: "",
    }));
  const data = await patternData();
  if (!data) return [];
  const eligible = entries.filter(
    (e) =>
      e.isWeaponOrGear &&
      !e.item.isFlatItem &&
      hits(data, e.item, filter).some(
        (h) => !seed || h.seed === Number(seed[1]),
      ),
  );
  const list = parseQuickQuery(query).tokens.length
    ? searchCatalogQuick(eligible, query, limit)
    : eligible
        .flatMap((entry) =>
          searchCatalogQuick([entry], entry.item.baseName + " " + query, 1),
        )
        .slice(0, limit);
  return list.map((m) => ({
    ...m,
    pattern: seed ? String(Number(seed[1])) : filter,
  }));
}
