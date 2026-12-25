import type { CatalogItem } from "./types.js";
import { patternLink } from "./patterns.js";

const OPENSKIN_API_BASE = "https://api.openskin.dev";

interface MarketplaceEntry {
  ask?: number | null;
  bid?: number | null;
  median?: number | null;
  highest_bid?: number | null;
  suggested_price?: number | null;
  volume_24h?: number | null;
  ask_volume?: number | null;
  sell_order_count?: number | null;
  native_currency?: {
    code?: string;
    ask?: number | null;
    bid?: number | null;
  };
  updated_at?: string;
}

export interface OpenSkinPricesResponse {
  item: string;
  icon_url?: string;
  prices?: {
    steam?: MarketplaceEntry;
    csfloat?: MarketplaceEntry;
    buff?: MarketplaceEntry;
    skinport?: MarketplaceEntry;
    youpin?: MarketplaceEntry;
  };
  links?: {
    steam?: string;
    csfloat?: string;
    buff?: string;
    skinport?: string;
    youpin?: string;
  };
  lowest_ask?: {
    marketplace?: string;
    price?: number;
  };
  updated_at?: string;
}

export interface HistoryPoint {
  timestamp: string;
  price: number;
  volume?: number;
}

export interface OpenSkinHistoryResponse {
  item: string;
  marketplace: string;
  interval: string;
  data?: HistoryPoint[];
}

export interface ExchangeRates {
  usdToVnd: number;
  usdToCny: number;
  cnyToVnd: number;
}

const DEFAULT_RATES: ExchangeRates = {
  usdToVnd: 26000,
  usdToCny: 6.7,
  cnyToVnd: 26000 / 6.7,
};

let fxCache: { rates: ExchangeRates; expiresAt: number } | null = null;
const FX_CACHE_TTL_MS = 60 * 60 * 1000;

export async function fetchExchangeRates(): Promise<ExchangeRates> {
  const now = Date.now();
  if (fxCache && fxCache.expiresAt > now) {
    return fxCache.rates;
  }

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return DEFAULT_RATES;

    const json = (await res.json()) as {
      rates?: { VND?: number; CNY?: number };
    };
    const usdToVnd = json.rates?.VND;
    const usdToCny = json.rates?.CNY;
    if (
      typeof usdToVnd === "number" &&
      typeof usdToCny === "number" &&
      usdToCny > 0
    ) {
      const rates: ExchangeRates = {
        usdToVnd,
        usdToCny,
        cnyToVnd: usdToVnd / usdToCny,
      };
      fxCache = { rates, expiresAt: now + FX_CACHE_TTL_MS };
      return rates;
    }
  } catch {
    // Fallback to default rates
  }

  return DEFAULT_RATES;
}

export interface PhasePricePattern extends MarketplaceEntry {
  pattern: string;
}

export interface OpenSkinPhasesResponse {
  item: string;
  patterns?: PhasePricePattern[];
}

export interface MarketSummary {
  prices: OpenSkinPricesResponse | null;
  csfloatAvg7d: number | null;
  buffAvg7d: number | null;
  csfloatPhase?: PhasePricePattern | null;
  buffPhase?: PhasePricePattern | null;
  rates: ExchangeRates;
}

export async function fetchOpenSkinPrices(
  marketHashName: string,
): Promise<OpenSkinPricesResponse | null> {
  const url = `${OPENSKIN_API_BASE}/v1/prices?item=${encodeURIComponent(marketHashName)}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "cs2-market-discord-bot/1.0",
    },
  });

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    throw new Error(`OpenSkin API error: ${res.status} ${res.statusText}`);
  }

  return (await res.json()) as OpenSkinPricesResponse;
}

export async function fetchOpenSkinHistoryAvg(
  marketHashName: string,
  marketplace: "csfloat" | "buff",
  days = 7,
): Promise<number | null> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const toStr = to.toISOString().slice(0, 10);
  const fromStr = from.toISOString().slice(0, 10);

  const res = await fetch(`${OPENSKIN_API_BASE}/v1/history`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "cs2-market-discord-bot/1.0",
    },
    body: JSON.stringify({
      item: marketHashName,
      marketplace,
      interval: "daily",
      from: fromStr,
      to: toStr,
    }),
  });

  if (!res.ok) {
    return null;
  }

  const json = (await res.json()) as OpenSkinHistoryResponse;
  const points = (json.data ?? []).filter(
    (p) => typeof p.price === "number" && !Number.isNaN(p.price),
  );
  if (points.length === 0) return null;

  const sum = points.reduce((acc, p) => acc + p.price, 0);
  return sum / points.length;
}

export async function fetchPhasePrice(
  marketHashName: string,
  marketplace: "csfloat" | "buff",
  phase: string,
): Promise<PhasePricePattern | null> {
  const url = `${OPENSKIN_API_BASE}/v1/prices/${marketplace}/phases?item=${encodeURIComponent(marketHashName)}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "cs2-market-discord-bot/1.0",
    },
  });

  if (!res.ok) {
    return null;
  }

  const json = (await res.json()) as OpenSkinPhasesResponse;
  const target = phase.trim().toLowerCase();
  return (
    json.patterns?.find((p) => p.pattern.trim().toLowerCase() === target) ??
    null
  );
}

export async function fetchMarketSummary(
  marketHashName: string,
  phase?: string,
): Promise<MarketSummary> {
  const [pricesRes, csfloatRes, buffRes, ratesRes, csfloatPhaseRes, buffPhaseRes] =
    await Promise.allSettled([
      fetchOpenSkinPrices(marketHashName),
      fetchOpenSkinHistoryAvg(marketHashName, "csfloat", 7),
      fetchOpenSkinHistoryAvg(marketHashName, "buff", 7),
      fetchExchangeRates(),
      phase ? fetchPhasePrice(marketHashName, "csfloat", phase) : Promise.resolve(null),
      phase ? fetchPhasePrice(marketHashName, "buff", phase) : Promise.resolve(null),
    ]);

  if (pricesRes.status === "rejected") {
    throw pricesRes.reason;
  }

  return {
    prices: pricesRes.value,
    csfloatAvg7d: csfloatRes.status === "fulfilled" ? csfloatRes.value : null,
    buffAvg7d: buffRes.status === "fulfilled" ? buffRes.value : null,
    csfloatPhase:
      csfloatPhaseRes.status === "fulfilled" ? csfloatPhaseRes.value : null,
    buffPhase: buffPhaseRes.status === "fulfilled" ? buffPhaseRes.value : null,
    rates:
      ratesRes.status === "fulfilled" ? ratesRes.value : DEFAULT_RATES,
  };
}

function fmtUsd(value?: number | null): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "N/A";
  return `$${value.toFixed(2)}`;
}

function fmtCny(value?: number | null): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "N/A";
  return `¥${value.toFixed(2)}`;
}

function fmtVnd(value?: number | null): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "N/A";
  return `${Math.round(value).toLocaleString("en-US")} ₫`;
}

function fmtUsdWithVnd(
  usd: number | null | undefined,
  rates: ExchangeRates,
): string {
  if (typeof usd !== "number" || Number.isNaN(usd)) return "N/A";
  return `**${fmtUsd(usd)}** (~${fmtVnd(usd * rates.usdToVnd)})`;
}

function fmtCnyWithVnd(
  cny: number | null | undefined,
  rates: ExchangeRates,
): string {
  if (typeof cny !== "number" || Number.isNaN(cny)) return "N/A";
  return `**${fmtCny(cny)}** (~${fmtVnd(cny * rates.cnyToVnd)})`;
}

export function hexToDiscordColor(hex?: string): number {
  if (!hex) return 0x2b2d31;
  const cleaned = hex.replace(/^#/, "");
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isNaN(parsed) ? 0x2b2d31 : parsed;
}

function formatMarketLine(
  name: string,
  entry: MarketplaceEntry | undefined,
  link: string | undefined,
): string | null {
  if (!entry) return null;
  const ask = entry.ask ?? entry.median;
  const bid = entry.bid ?? entry.highest_bid;
  if (ask == null && bid == null) return null;

  const title = link ? `[${name}](${link})` : `**${name}**`;
  const parts = [`Ask: **${fmtUsd(ask)}**`];
  if (bid != null) {
    parts.push(`Bid: ${fmtUsd(bid)}`);
  }
  if (entry.native_currency?.code && entry.native_currency.ask != null) {
    parts.push(`(${entry.native_currency.ask} ${entry.native_currency.code})`);
  }

  return `${title} — ${parts.join(" | ")}`;
}

function formatCsfloatSection(
  entry: MarketplaceEntry | undefined,
  avg7d: number | null,
  rates: ExchangeRates,
  link: string | undefined,
  phase?: string,
  basePrice = false,
): string {
  const ask = entry?.ask ?? entry?.median;
  const header = link ? `[**CSFloat**](${link})` : "**CSFloat**";
  const sub = phase ? ` (${phase} • USD / VND)` : " (USD / VND)";

  return [
    `${header}${sub}${basePrice ? " - Giá base" : ""}`,
    `• Thấp nhất: ${fmtUsdWithVnd(ask, rates)}`,
    `• Trung bình 7 ngày: ${fmtUsdWithVnd(avg7d, rates)}`,
  ].join("\n");
}

function formatBuffSection(
  entry: MarketplaceEntry | undefined,
  avg7dUsd: number | null,
  rates: ExchangeRates,
  link: string | undefined,
  phase?: string,
  basePrice = false,
): string {
  const nativeAsk = entry?.native_currency?.ask;
  const askUsd = entry?.ask ?? entry?.median;
  const askCny =
    nativeAsk ?? (typeof askUsd === "number" ? askUsd * rates.usdToCny : null);
  const avg7dCny =
    typeof avg7dUsd === "number" ? avg7dUsd * rates.usdToCny : null;

  const header = link ? `[**Buff163**](${link})` : "**Buff163**";
  const sub = phase ? ` (${phase} • CNY / VND)` : " (CNY / VND)";

  return [
    `${header}${sub}${basePrice ? " - Giá base" : ""}`,
    `• Thấp nhất: ${fmtCnyWithVnd(askCny, rates)}`,
    `• Trung bình 7 ngày: ${fmtCnyWithVnd(avg7dCny, rates)}`,
  ].join("\n");
}

export function buildCsfloatLink(
  baseLink: string | undefined,
  paintIndex?: string,
  marketName?: string,
  phase?: string,
): string | undefined {
  const knifeFinish = marketName?.startsWith("★ ") && marketName.includes(" | ");
  if (knifeFinish && !baseLink) baseLink = "https://csfloat.com/search?sort_by=lowest_price";
  if (!baseLink) return undefined;
  // OpenSkin can return the Souvenir filter even for Normal and StatTrak.
  if (marketName && baseLink.startsWith("https://csfloat.com/")) {
    const url = new URL(baseLink);
    if (url.searchParams.has("category") || /\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/.test(marketName)) {
      const name = marketName.replace(/^★ /, "");
      const category = name.startsWith("StatTrak™ ") ? "2" : name.startsWith("Souvenir ") ? "3" : "1";
      url.searchParams.set("category", category);
    }
    // The catalog may use a newer paint kit than CSFloat (Case Hardened:
    // 1482 vs 44). A Doppler phase, however, needs its specific paint index.
    if (knifeFinish) {
      url.searchParams.set("market_hash_name", marketName);
      if (!phase) {
        const supplied = url.searchParams.get("paint_index");
        if (marketName.includes(" | Case Hardened (")) paintIndex = "44";
        else if (supplied && /^[1-9]\d*$/.test(supplied)) paintIndex = supplied;
      }
    }
    if (paintIndex) url.searchParams.set("paint_index", paintIndex);
    return url.toString();
  }
  if (!paintIndex) return baseLink;
  if (/paint_index=\d+/.test(baseLink)) {
    return baseLink.replace(/paint_index=\d+/, `paint_index=${paintIndex}`);
  }
  const sep = baseLink.includes("?") ? "&" : "?";
  return `${baseLink}${sep}paint_index=${paintIndex}`;
}

function slugifySkincraft(str: string): string {
  return str
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function mapCatalogTypeToSkincraft(
  itemType?: string,
  isFlatItem?: boolean,
): string {
  switch (itemType) {
    case "Agents":
      return "AGENT";
    case "Gloves":
      return "GLOVES";
    case "Knives":
      return "KNIFE";
    case "Rifles":
      return "RIFLE";
    case "Pistols":
      return "PISTOL";
    case "SMGs":
    case "Heavy":
    case "Equipment":
      return "SEMI";
    case "Cases":
    case "Stickers":
    case "Charms":
    case "Music Kits":
    case "Patches":
    case "Graffiti":
    case "Keys":
    case "Tools":
      return "DISPLAY";
    default:
      return isFlatItem ? "DISPLAY" : "RIFLE";
  }
}

export function getSkincraftUrl(
  baseName: string,
  itemType?: string,
  isFlatItem?: boolean,
  phase?: string,
): string | null {
  const type = mapCatalogTypeToSkincraft(itemType, isFlatItem);
  if (type === "DISPLAY") {
    return null;
  }

  let name = baseName.trim();
  if (!name) return null;

  name = name.replace(/^[★\u2605\s]+/, "").trim();
  name = name
    .replace(
      /\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/i,
      "",
    )
    .trim();

  if (type === "AGENT") {
    const agentSlug = slugifySkincraft(name);
    return agentSlug ? `https://skincraft.gg/agents/${agentSlug}` : null;
  }

  if (type === "GLOVES") {
    const parts = name.split("|");
    if (parts.length >= 2) {
      const gloveTypeSlug = slugifySkincraft(parts[0]);
      const skinSlug = slugifySkincraft(parts.slice(1).join("-"));
      return gloveTypeSlug && skinSlug
        ? `https://skincraft.gg/gloves/${gloveTypeSlug}/${skinSlug}`
        : null;
    }
    const gloveSlug = slugifySkincraft(name);
    return gloveSlug ? `https://skincraft.gg/gloves/${gloveSlug}` : null;
  }

  const parts = name.split("|");
  if (parts.length >= 2) {
    const weaponSlug = slugifySkincraft(parts[0]);
    const rawSkin = parts.slice(1).join("-");
    const skinWithPhase = phase ? `${rawSkin}-${phase}` : rawSkin;
    const skinSlug = slugifySkincraft(skinWithPhase);
    return weaponSlug && skinSlug
      ? `https://skincraft.gg/weapons/${weaponSlug}/${skinSlug}`
      : null;
  }

  const weaponSlug = slugifySkincraft(name);
  return weaponSlug ? `https://skincraft.gg/weapons/${weaponSlug}/vanilla` : null;
}

export function formatItemMeta(catalogItem: CatalogItem) {
  const metaParts: string[] = [];
  if (catalogItem.rarityName) {
    metaParts.push(`Độ hiếm: **${catalogItem.rarityName}**`);
  }
  if (
    catalogItem.minFloat !== undefined &&
    catalogItem.maxFloat !== undefined
  ) {
    metaParts.push(
      `Float: **${catalogItem.minFloat} – ${catalogItem.maxFloat}**`,
    );
  }
  return metaParts.join(" | ");
}

export function buildPriceEmbed(
  marketHashName: string,
  catalogItem: CatalogItem,
  summary: MarketSummary,
  itemType?: string,
  seed?: number,
  basePrice = seed !== undefined,
) {
  const data = summary.prices;
  const { rates } = summary;
  const color = hexToDiscordColor(catalogItem.rarityColor);
  const thumbnailUrl = catalogItem.image || data?.icon_url;
  const csfloatLink = patternLink(buildCsfloatLink(
    data?.links?.csfloat,
    catalogItem.paintIndex,
    marketHashName,
    catalogItem.phase,
  ), seed);
  const skincraftUrl = getSkincraftUrl(
    catalogItem.baseName,
    itemType,
    catalogItem.isFlatItem,
    catalogItem.phase,
  );

  if (!data || !data.prices) {
    const missingDesc = [
      skincraftUrl
        ? `### [**Inspect trực tiếp trên skincraft.gg**](${skincraftUrl})`
        : null,
      "Không tìm thấy dữ liệu giá trên OpenSkin cho item này (có thể item chưa có giao dịch hoặc tên biến thể không tồn tại).",
    ]
      .filter(Boolean)
      .join("\n\n");

    return {
      title: marketHashName,
      url: csfloatLink,
      description: missingDesc,
      color,
      thumbnail: thumbnailUrl ? { url: thumbnailUrl } : undefined,
      footer: { text: "Data: ByMykel CSGO-API & OpenSkin" },
    };
  }

  const csfloatEntry = catalogItem.phase
    ? (summary.csfloatPhase ?? undefined)
    : data.prices.csfloat;
  const buffEntry = catalogItem.phase
    ? (summary.buffPhase ?? undefined)
    : data.prices.buff;
  const displayTitle = catalogItem.phase
    ? `${data.item || marketHashName} — ${catalogItem.phase}`
    : data.item || marketHashName;

  const meta = formatItemMeta(catalogItem);

  const sections: string[] = [];
  if (skincraftUrl) {
    sections.push(
      `### [**Inspect trực tiếp trên skincraft.gg**](${skincraftUrl})`,
    );
  }
  if (meta) sections.push(meta);

  sections.push(
    formatCsfloatSection(
      csfloatEntry,
      summary.csfloatAvg7d,
      rates,
      csfloatLink,
      catalogItem.phase,
      basePrice,
    ),
  );
  sections.push(
    formatBuffSection(
      buffEntry,
      summary.buffAvg7d,
      rates,
      patternLink(data.links?.buff, seed),
      catalogItem.phase,
      basePrice,
    ),
  );

  return {
    title: displayTitle,
    url: csfloatLink ?? data.links?.steam,
    description: sections.join("\n\n"),
    color,
    thumbnail: thumbnailUrl ? { url: thumbnailUrl } : undefined,
    timestamp: data.updated_at ?? new Date().toISOString(),
    footer: {
      text: `Tỷ giá tham khảo: 1 USD ≈ ${fmtVnd(rates.usdToVnd)} / 1 CNY ≈ ${fmtVnd(rates.cnyToVnd)}`,
    },
  };
}

export interface VariantWearQuery {
  variant: string;
  wear: string;
  marketHashName: string;
}

export interface VariantWearPrice {
  variant: string;
  wear: string;
  marketHashName: string;
  prices: OpenSkinPricesResponse | null;
  csfloatPhase: PhasePricePattern | null;
  buffPhase: PhasePricePattern | null;
}

export interface AllVariantsSummary {
  rows: VariantWearPrice[];
  rates: ExchangeRates;
}

const WEAR_SHORT_LABELS: Record<string, string> = {
  "Factory New": "FN",
  "Minimal Wear": "MW",
  "Field-Tested": "FT",
  "Well-Worn": "WW",
  "Battle-Scarred": "BS",
};

export async function fetchAllVariantsSummary(
  queries: VariantWearQuery[],
  phase?: string,
): Promise<AllVariantsSummary> {
  const [rates, rows] = await Promise.all([
    fetchExchangeRates(),
    Promise.all(
      queries.map(async (q): Promise<VariantWearPrice> => {
        const [pricesRes, cfPhaseRes, buffPhaseRes] = await Promise.allSettled([
          fetchOpenSkinPrices(q.marketHashName),
          phase
            ? fetchPhasePrice(q.marketHashName, "csfloat", phase)
            : Promise.resolve(null),
          phase
            ? fetchPhasePrice(q.marketHashName, "buff", phase)
            : Promise.resolve(null),
        ]);

        return {
          variant: q.variant,
          wear: q.wear,
          marketHashName: q.marketHashName,
          prices: pricesRes.status === "fulfilled" ? pricesRes.value : null,
          csfloatPhase:
            cfPhaseRes.status === "fulfilled" ? cfPhaseRes.value : null,
          buffPhase:
            buffPhaseRes.status === "fulfilled" ? buffPhaseRes.value : null,
        };
      }),
    ),
  ]);

  return { rows, rates };
}

export function buildAllVariantsEmbed(
  catalogItem: CatalogItem,
  summary: AllVariantsSummary,
  itemType?: string,
  seed?: number,
  basePrice = seed !== undefined,
) {
  const { rows, rates } = summary;
  const color = hexToDiscordColor(catalogItem.rarityColor);
  const firstIcon = rows.find((r) => r.prices?.icon_url)?.prices?.icon_url;
  const thumbnailUrl = catalogItem.image || firstIcon;
  const skincraftUrl = getSkincraftUrl(
    catalogItem.baseName,
    itemType,
    catalogItem.isFlatItem,
    catalogItem.phase,
  );

  const displayTitle = catalogItem.phase
    ? `${catalogItem.baseName} — ${catalogItem.phase}`
    : catalogItem.baseName;

  const descParts: string[] = [];
  if (skincraftUrl) {
    descParts.push(
      `### [**Inspect trực tiếp trên skincraft.gg**](${skincraftUrl})`,
    );
  }

  const meta = formatItemMeta(catalogItem);
  if (meta) descParts.push(meta);

  const byVariant = new Map<string, VariantWearPrice[]>();
  for (const row of rows) {
    const list = byVariant.get(row.variant) ?? [];
    list.push(row);
    byVariant.set(row.variant, list);
  }

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  let firstLink: string | undefined;

  for (const [variant, list] of byVariant.entries()) {
    const lines = list.map((row) => {
      const wearShort = WEAR_SHORT_LABELS[row.wear] ?? row.wear;
      const p = row.prices;
      const csfloatEntry = catalogItem.phase
        ? (row.csfloatPhase ?? undefined)
        : p?.prices?.csfloat;
      const buffEntry = catalogItem.phase
        ? (row.buffPhase ?? undefined)
        : p?.prices?.buff;

      const csfloatLink = patternLink(buildCsfloatLink(
        p?.links?.csfloat,
        catalogItem.paintIndex,
        row.marketHashName,
        catalogItem.phase,
      ), seed);
      const buffLink = patternLink(p?.links?.buff, seed);
      if (!firstLink) {
        firstLink = csfloatLink ?? p?.links?.steam;
      }

      const csAsk = csfloatEntry?.ask ?? csfloatEntry?.median;
      const buffNative = buffEntry?.native_currency?.ask;
      const buffUsd = buffEntry?.ask ?? buffEntry?.median;
      const buffCny =
        buffNative ??
        (typeof buffUsd === "number" ? buffUsd * rates.usdToCny : null);

      const csLabel = csfloatLink ? `[CSFloat](${csfloatLink})` : "CSFloat";
      const buffLabel = buffLink ? `[Buff163](${buffLink})` : "Buff163";

      const suffix = basePrice ? " - Giá base" : "";
      return `**${wearShort}** • ${csLabel}${suffix}: ${fmtUsdWithVnd(csAsk, rates)} | ${buffLabel}${suffix}: ${fmtCnyWithVnd(buffCny, rates)}`;
    });

    // Keep Discord's 1024-character field limit from cutting through a link.
    let value = "";
    for (const line of lines) {
      if (value && value.length + 1 + line.length > 1024) {
        fields.push({name: variant, value, inline: false});
        value = "";
      }
      value = value ? value + "\n" + line : line;
    }
    if (value) fields.push({name: variant, value, inline: false});
  }

  return {
    title: displayTitle,
    url: firstLink,
    description: descParts.join("\n\n") || undefined,
    color,
    thumbnail: thumbnailUrl ? { url: thumbnailUrl } : undefined,
    fields,
    timestamp: new Date().toISOString(),
    footer: {
      text: `Tỷ giá tham khảo: 1 USD ≈ ${fmtVnd(rates.usdToVnd)} / 1 CNY ≈ ${fmtVnd(rates.cnyToVnd)}`,
    },
  };
}
