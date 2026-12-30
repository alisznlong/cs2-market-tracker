import { writeFileSync } from "node:fs";
import { buildProIndex } from "./pro-index.js";
import type { CatalogItem, CatalogMeta, ItemTypeValue } from "../src/types.js";

const BYMYKEL_BASE =
  "https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en";

interface RawSkin {
  id: string;
  name: string;
  weapon?: { id?: string; name?: string };
  category?: { id?: string; name?: string };
  pattern?: { id?: string; name?: string } | null;
  phase?: string | null;
  paint_index?: string | null;
  legacy_model?: boolean;
  min_float?: number;
  max_float?: number;
  rarity?: { name?: string; color?: string };
  stattrak?: boolean;
  souvenir?: boolean;
  wears?: Array<{ id?: string; name: string }>;
  image?: string;
}

interface RawGenericItem {
  id: string;
  name: string;
  market_hash_name?: string | null;
  type?: string | null;
  rarity?: { name?: string; color?: string } | null;
  image?: string | null;
}

export function typeToKvKey(typeValue: string): string {
  return `catalog:type:${typeValue.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

async function fetchJson<T>(file: string): Promise<T> {
  const url = `${BYMYKEL_BASE}/${file}`;
  console.log(`Fetching ${url}...`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

function addToBucket(
  buckets: Record<string, CatalogItem[]>,
  type: ItemTypeValue,
  item: CatalogItem,
) {
  if (!buckets[type]) {
    buckets[type] = [];
  }
  buckets[type].push(item);
}

async function buildCatalog(): Promise<{
  meta: CatalogMeta;
  buckets: Record<string, CatalogItem[]>;
}> {
  const buckets: Record<string, CatalogItem[]> = {};

  // 1. Skins (Rifles, Pistols, SMGs, Heavy, Knives, Gloves, Equipment)
  const skins = await fetchJson<RawSkin[]>("skins.json");
  const seenSkinKeys = new Map<string, { bucket: ItemTypeValue; index: number; legacy: boolean }>();

  for (const s of skins) {
    const categoryName = s.category?.name as ItemTypeValue | undefined;
    const weaponName = s.weapon?.name;
    if (!categoryName || !weaponName) continue;

    const patternName =
      s.pattern?.name ??
      (categoryName === "Knives" ? "Vanilla (Default)" : s.name);
    const phaseName = s.phase?.trim() || undefined;
    const label = phaseName ? `${patternName} - ${phaseName}` : patternName;

    const item: CatalogItem = {
      id: s.id,
      label,
      phase: phaseName,
      paintIndex: s.paint_index ?? undefined,
      baseName: s.name,
      weapon: weaponName,
      wears: (s.wears ?? []).map((w) => w.name),
      minFloat: s.min_float,
      maxFloat: s.max_float,
      stattrak: Boolean(s.stattrak),
      souvenir: Boolean(s.souvenir),
      rarityName: s.rarity?.name,
      rarityColor: s.rarity?.color,
      image: s.image,
      isFlatItem: false,
    };

    const dedupKey = `${categoryName}|${weaponName}|${label}`;
    const existing = seenSkinKeys.get(dedupKey);
    const isLegacy = Boolean(s.legacy_model);

    if (existing) {
      // Ưu tiên bản CS2 (legacy_model: false) thay vì bản legacy trùng tên
      if (existing.legacy && !isLegacy) {
        buckets[existing.bucket][existing.index] = item;
        seenSkinKeys.set(dedupKey, {
          bucket: existing.bucket,
          index: existing.index,
          legacy: false,
        });
      }
      continue;
    }

    addToBucket(buckets, categoryName, item);
    seenSkinKeys.set(dedupKey, {
      bucket: categoryName,
      index: buckets[categoryName].length - 1,
      legacy: isLegacy,
    });
  }

  // 2. Non-skin item files
  const flatSources: Array<{
    file: string;
    type: ItemTypeValue;
    defaultWeapon: string;
  }> = [
    { file: "crates.json", type: "Cases", defaultWeapon: "Other" },
    { file: "stickers.json", type: "Stickers", defaultWeapon: "All Stickers" },
    { file: "agents.json", type: "Agents", defaultWeapon: "All Agents" },
    { file: "keychains.json", type: "Charms", defaultWeapon: "All Charms" },
    {
      file: "music_kits.json",
      type: "Music Kits",
      defaultWeapon: "All Music Kits",
    },
    { file: "patches.json", type: "Patches", defaultWeapon: "All Patches" },
    { file: "graffiti.json", type: "Graffiti", defaultWeapon: "All Graffiti" },
    { file: "keys.json", type: "Keys", defaultWeapon: "All Keys" },
    { file: "tools.json", type: "Tools", defaultWeapon: "All Tools" },
  ];

  for (const src of flatSources) {
    const items = await fetchJson<RawGenericItem[]>(src.file);
    for (const item of items) {
      const marketHashName = item.market_hash_name || item.name;
      if (!marketHashName) continue;

      addToBucket(buckets, src.type, {
        id: item.id,
        label: item.name,
        baseName: marketHashName,
        weapon: item.type?.trim() || src.defaultWeapon,
        wears: [],
        stattrak: false,
        souvenir: false,
        rarityName: item.rarity?.name,
        rarityColor: item.rarity?.color,
        image: item.image ?? undefined,
        isFlatItem: true,
      });
    }
  }

  // 3. Build metadata index (weaponsByType & countsByType)
  const weaponsByType: Record<string, string[]> = {};
  const countsByType: Record<string, number> = {};

  for (const [type, list] of Object.entries(buckets)) {
    const weaponSet = new Set<string>();
    for (const item of list) {
      weaponSet.add(item.weapon);
    }
    weaponsByType[type] = Array.from(weaponSet).sort((a, b) =>
      a.localeCompare(b),
    );
    countsByType[type] = list.length;
  }

  const meta: CatalogMeta = {
    updatedAt: new Date().toISOString(),
    weaponsByType,
    countsByType,
  };

  return { meta, buckets };
}

async function uploadToCloudflareKV(
  meta: CatalogMeta,
  buckets: Record<string, CatalogItem[]>,
) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const namespaceId = process.env.CLOUDFLARE_KV_NAMESPACE_ID;

  if (!accountId || !apiToken || !namespaceId) {
    console.warn(
      "Missing CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, or CLOUDFLARE_KV_NAMESPACE_ID. Skipping KV upload and writing catalog.generated.json instead.",
    );
    writeFileSync(
      "catalog.generated.json",
      JSON.stringify({ meta, buckets }, null, 2),
      "utf-8",
    );
    console.log("Wrote catalog.generated.json");
    return;
  }

  const kvPairs: Array<{ key: string; value: string }> = [
    { key: "catalog:meta", value: JSON.stringify(meta) },
  ];
  try {
    kvPairs.push(...await buildProIndex());
  } catch (error) {
    console.warn("Keeping previous Steam pro index", error);
  }

  for (const [type, items] of Object.entries(buckets)) {
    kvPairs.push({
      key: typeToKvKey(type),
      value: JSON.stringify(items),
    });
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/bulk`;
  console.log(`Uploading ${kvPairs.length} KV keys to Cloudflare...`);

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(kvPairs),
  });

  const data = (await res.json()) as { success: boolean; errors?: unknown[] };
  if (!res.ok || !data.success) {
    throw new Error(
      `Cloudflare KV bulk upload failed: ${JSON.stringify(data.errors ?? data)}`,
    );
  }

  console.log("Successfully synced catalog to Cloudflare KV!");
}

async function main() {
  const { meta, buckets } = await buildCatalog();
  console.log("Catalog summary:", meta.countsByType);
  await uploadToCloudflareKV(meta, buckets);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
