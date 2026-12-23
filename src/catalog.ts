import { ITEM_TYPES, type CatalogItem, type CatalogMeta, type Env } from "./types.js";

const CACHE_TTL_MS = 5 * 60 * 1000;

let metaCache: { data: CatalogMeta; expiresAt: number } | null = null;
const typeCache = new Map<
  string,
  { data: CatalogItem[]; expiresAt: number }
>();

export function typeToKvKey(typeValue: string): string {
  return `catalog:type:${typeValue.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export async function getCatalogMeta(env: Env): Promise<CatalogMeta | null> {
  const now = Date.now();
  if (metaCache && metaCache.expiresAt > now) {
    return metaCache.data;
  }

  const meta = await env.CATALOG_KV.get<CatalogMeta>("catalog:meta", "json");
  if (!meta) return null;

  metaCache = { data: meta, expiresAt: now + CACHE_TTL_MS };
  return meta;
}

export async function getItemsByType(
  env: Env,
  typeValue: string,
): Promise<CatalogItem[]> {
  const now = Date.now();
  const cached = typeCache.get(typeValue);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const items = await env.CATALOG_KV.get<CatalogItem[]>(
    typeToKvKey(typeValue),
    "json",
  );
  if (!items) return [];

  typeCache.set(typeValue, { data: items, expiresAt: now + CACHE_TTL_MS });
  return items;
}

/**
 * Lọc danh sách gợi ý cho Discord Autocomplete (tối đa 25 mục).
 * Ưu tiên các mục bắt đầu bằng từ khóa trước, sau đó đến các mục chứa từ khóa.
 */
export function filterAutocompleteChoices<T>(
  items: T[],
  query: string,
  getLabel: (item: T) => string,
  getValue: (item: T) => string,
  limit = 25,
): Array<{ name: string; value: string }> {
  const q = query.trim().toLowerCase();
  const startsWith: T[] = [];
  const contains: T[] = [];

  for (const item of items) {
    const label = getLabel(item).toLowerCase();
    if (!q) {
      startsWith.push(item);
    } else if (label.startsWith(q)) {
      startsWith.push(item);
    } else if (label.includes(q)) {
      contains.push(item);
    }
    if (startsWith.length >= limit && !q) break;
  }

  return [...startsWith, ...contains].slice(0, limit).map((item) => ({
    name: getLabel(item).slice(0, 100),
    value: getValue(item).slice(0, 100),
  }));
}

/**
 * Tìm item khớp chính xác theo `id` hoặc `label`/`baseName` trong nhóm `weapon`.
 */
export function findCatalogItem(
  items: CatalogItem[],
  weapon: string,
  skinInput: string,
): CatalogItem | undefined {
  const normalizedWeapon = weapon.trim().toLowerCase();
  const normalizedSkin = skinInput.trim().toLowerCase();

  const byWeapon = items.filter(
    (item) => item.weapon.toLowerCase() === normalizedWeapon,
  );
  const pool = byWeapon.length > 0 ? byWeapon : items;

  return (
    pool.find((item) => item.id === skinInput) ??
    pool.find((item) => item.label.toLowerCase() === normalizedSkin) ??
    pool.find((item) => item.baseName.toLowerCase() === normalizedSkin) ??
    pool.find((item) => item.label.toLowerCase().includes(normalizedSkin))
  );
}

/**
 * Tạo Market Hash Name chuẩn Steam / OpenSkin từ thông tin item, wear và variant.
 */
export function buildMarketHashName(
  item: CatalogItem,
  wear?: string,
  variant?: string,
): string {
  if (item.isFlatItem) {
    return item.baseName;
  }

  let name = item.baseName;

  if (variant === "StatTrak™" && item.stattrak) {
    name = name.startsWith("★ ")
      ? `★ StatTrak™ ${name.slice(2)}`
      : `StatTrak™ ${name}`;
  } else if (variant === "Souvenir" && item.souvenir) {
    name = `Souvenir ${name}`;
  }

  if (item.wears.length > 0) {
    const selectedWear =
      wear && wear !== "none" && item.wears.includes(wear)
        ? wear
        : item.wears[0];
    name = `${name} (${selectedWear})`;
  }

  return name;
}

export interface IndexedCatalogEntry {
  type: string;
  item: CatalogItem;
  searchText: string;
  isWeaponOrGear: boolean;
}

const WEAPON_GEAR_TYPES = new Set([
  "Rifles",
  "Pistols",
  "SMGs",
  "Heavy",
  "Knives",
  "Gloves",
  "Equipment",
]);

let allItemsCache: {
  data: IndexedCatalogEntry[];
  expiresAt: number;
} | null = null;

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[★™|()\-_/.,:'’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function getAllCatalogItems(
  env: Env,
): Promise<IndexedCatalogEntry[]> {
  const now = Date.now();
  if (allItemsCache && allItemsCache.expiresAt > now) {
    return allItemsCache.data;
  }

  const buckets = await Promise.all(
    ITEM_TYPES.map(async (t) => ({
      type: t.value,
      items: await getItemsByType(env, t.value),
    })),
  );

  const indexed: IndexedCatalogEntry[] = [];
  for (const bucket of buckets) {
    const isWeaponOrGear = WEAPON_GEAR_TYPES.has(bucket.type);
    for (const item of bucket.items) {
      const raw = item.phase
        ? `${item.baseName} ${item.phase}`
        : item.baseName;
      indexed.push({
        type: bucket.type,
        item,
        searchText: normalizeSearchText(raw),
        isWeaponOrGear,
      });
    }
  }

  allItemsCache = { data: indexed, expiresAt: now + CACHE_TTL_MS };
  return indexed;
}

export interface ParsedQuickQuery {
  tokens: string[];
  wear?: string;
  variant: "Normal" | "StatTrak™" | "Souvenir";
  hasExplicitVariant: boolean;
}

const WEAR_ALIASES: Record<string, string> = {
  fn: "Factory New",
  mw: "Minimal Wear",
  ft: "Field-Tested",
  ww: "Well-Worn",
  bs: "Battle-Scarred",
};

const TOKEN_ALIASES: Record<string, string[]> = {
  // Rifles
  ak: ["ak", "47"],
  ak47: ["ak", "47"],
  m4a1: ["m4a1", "s"],
  m4a1s: ["m4a1", "s"],
  m4s: ["m4a1", "s"],
  a1: ["m4a1", "s"],
  a4: ["m4a4"],
  galil: ["galil", "ar"],
  scar: ["scar", "20"],
  sg: ["sg", "553"],
  scout: ["ssg", "08"],

  // Pistols
  deagle: ["desert", "eagle"],
  de: ["desert", "eagle"],
  dual: ["dual", "berettas"],
  elites: ["dual", "berettas"],
  usp: ["usp", "s"],
  usps: ["usp", "s"],
  glock: ["glock", "18"],
  cz: ["cz75", "auto"],
  fiveseven: ["five", "seven"],
  "57": ["five", "seven"],
  tec: ["tec", "9"],
  tec9: ["tec", "9"],
  p2k: ["p2000"],
  r8: ["r8", "revolver"],

  // SMGs & Heavy & Equipment
  mac: ["mac", "10"],
  mac10: ["mac", "10"],
  mp5: ["mp5", "sd"],
  ump: ["ump", "45"],
  bizon: ["pp", "bizon"],
  ppbizon: ["pp", "bizon"],
  mag: ["mag", "7"],
  shotty: ["sawed", "off"],
  xm: ["xm1014"],
  zeus: ["zeus", "x27"],

  // Knives (có thể bỏ chữ "Knife" ở sau)
  bfk: ["butterfly", "knife"],
  btf: ["butterfly", "knife"],
  butterfly: ["butterfly", "knife"],
  kara: ["karambit"],
  karam: ["karambit"],
  m9: ["m9", "bayonet"],
  daggers: ["shadow", "daggers"],
  skelly: ["skeleton", "knife"],
  skeleton: ["skeleton", "knife"],
  hunt: ["huntsman", "knife"],
  huntsman: ["huntsman", "knife"],
  bowie: ["bowie", "knife"],
  classic: ["classic", "knife"],
  falchion: ["falchion", "knife"],
  flip: ["flip", "knife"],
  gut: ["gut", "knife"],
  kukri: ["kukri", "knife"],
  navaja: ["navaja", "knife"],
  nomad: ["nomad", "knife"],
  paracord: ["paracord", "knife"],
  stiletto: ["stiletto", "knife"],
  survival: ["survival", "knife"],
  talon: ["talon", "knife"],
  ursus: ["ursus", "knife"],

  // Phases
  p1: ["phase", "1"],
  p2: ["phase", "2"],
  p3: ["phase", "3"],
  p4: ["phase", "4"],
  bp: ["black", "pearl"],
};

export function parseQuickQuery(rawQuery: string): ParsedQuickQuery {
  let normalized = normalizeSearchText(rawQuery);
  let wear: string | undefined;
  let variant: "Normal" | "StatTrak™" | "Souvenir" = "Normal";
  let hasExplicitVariant = false;

  const multiWordWears: Array<[string, string]> = [
    ["factory new", "Factory New"],
    ["minimal wear", "Minimal Wear"],
    ["field tested", "Field-Tested"],
    ["well worn", "Well-Worn"],
    ["battle scarred", "Battle-Scarred"],
  ];

  for (const [phrase, fullWear] of multiWordWears) {
    if (normalized.includes(phrase)) {
      wear = fullWear;
      normalized = normalized.replace(phrase, " ").replace(/\s+/g, " ").trim();
      break;
    }
  }

  const rawTokens = normalized ? normalized.split(" ") : [];
  const tokens: string[] = [];

  for (const tok of rawTokens) {
    if (!tok) continue;
    if (!wear && WEAR_ALIASES[tok]) {
      wear = WEAR_ALIASES[tok];
      continue;
    }
    if (tok === "st" || tok === "stattrak") {
      variant = "StatTrak™";
      hasExplicitVariant = true;
      continue;
    }
    if (tok === "sv" || tok === "souvenir") {
      variant = "Souvenir";
      hasExplicitVariant = true;
      continue;
    }
    if (TOKEN_ALIASES[tok]) {
      tokens.push(...TOKEN_ALIASES[tok]);
    } else {
      tokens.push(tok);
    }
  }

  return { tokens, wear, variant, hasExplicitVariant };
}

export interface QuickSearchMatch {
  type: string;
  item: CatalogItem;
  wear?: string;
  variant: "Normal" | "StatTrak™" | "Souvenir" | "ALL";
  score: number;
}

export function searchCatalogQuick(
  entries: IndexedCatalogEntry[],
  rawQuery: string,
  limit = 25,
): QuickSearchMatch[] {
  const parsed = parseQuickQuery(rawQuery);
  if (parsed.tokens.length === 0) {
    return [];
  }

  const matches: QuickSearchMatch[] = [];

  for (const entry of entries) {
    const { item, searchText } = entry;

    let allMatch = true;
    let orderScore = 0;
    let lastIdx = -1;

    for (const tok of parsed.tokens) {
      const idx = searchText.indexOf(tok);
      if (idx === -1) {
        allMatch = false;
        break;
      }
      if (idx >= lastIdx) {
        orderScore += 2;
      }
      lastIdx = idx;
    }

    if (!allMatch) continue;

    if (parsed.wear && item.wears.length > 0 && !item.wears.includes(parsed.wear)) {
      continue;
    }
    if (parsed.variant === "StatTrak™" && !item.stattrak) {
      continue;
    }
    if (parsed.variant === "Souvenir" && !item.souvenir) {
      continue;
    }

    let score = orderScore * 10;
    if (entry.isWeaponOrGear) score += 25;
    if (parsed.wear && item.wears.length === 0) score -= 50;
    // Ưu tiên tên ngắn/khớp sát nhất
    score -= Math.max(0, searchText.length - parsed.tokens.join(" ").length);

    const resolvedWear =
      item.wears.length > 0 && parsed.wear && item.wears.includes(parsed.wear)
        ? parsed.wear
        : undefined;

    const resolvedVariant: "Normal" | "StatTrak™" | "Souvenir" | "ALL" =
      !resolvedWear && item.wears.length > 0 && !parsed.hasExplicitVariant
        ? "ALL"
        : parsed.variant;

    matches.push({
      type: entry.type,
      item,
      wear: resolvedWear,
      variant: resolvedVariant,
      score,
    });
  }

  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, limit);
}
