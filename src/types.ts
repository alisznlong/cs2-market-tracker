export interface Env {
  CATALOG_KV: KVNamespace;
  DB: D1Database;
  LOADOUT_ADMIN_IDS?: string;
  DISCORD_PUBLIC_KEY: string;
  DISCORD_APPLICATION_ID: string;
  TRADER_SHEET_ID?: string;
  STEAM_API_KEY?: string;
  STEAM_PROFILE_OWNER_ID?: string;
  STEAM_REFRESH_TOKEN?: string;
  GC_STEAM_ID?: string;
  GC_DISCORD_OWNER_ID?: string;
  STEAM_SESSION_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  LEETIFY_API_KEY?: string;
  FACEIT_API_KEY?: string;
  CSSTAT_API_KEY?: string;
}

/**
 * Các nhóm item được hỗ trợ trong lệnh /market.
 * Giá trị này khớp với option `type` (Kiểu vũ khí / Item).
 */
export const ITEM_TYPES = [
  { label: "Rifles", value: "Rifles" },
  { label: "Pistols", value: "Pistols" },
  { label: "SMGs", value: "SMGs" },
  { label: "Heavy", value: "Heavy" },
  { label: "Knives", value: "Knives" },
  { label: "Gloves", value: "Gloves" },
  { label: "Equipment", value: "Equipment" },
  { label: "Cases & Capsules", value: "Cases" },
  { label: "Stickers", value: "Stickers" },
  { label: "Agents", value: "Agents" },
  { label: "Charms", value: "Charms" },
  { label: "Music Kits", value: "Music Kits" },
  { label: "Patches", value: "Patches" },
  { label: "Graffiti", value: "Graffiti" },
  { label: "Keys", value: "Keys" },
  { label: "Tools", value: "Tools" },
] as const;

export type ItemTypeValue = (typeof ITEM_TYPES)[number]["value"];

export interface CatalogItem {
  /** ID duy nhất từ ByMykel CSGO-API */
  id: string;
  /** Tên hiển thị ngắn cho autocomplete (ví dụ: "Redline", "Doppler - Phase 2", hoặc "Chroma 3 Case") */
  label: string;
  /** Biến thể phase nếu có (ví dụ: "Phase 2", "Ruby", "Emerald") */
  phase?: string;
  /** Paint index trong game (dùng để tạo link CSFloat chính xác theo phase/skin) */
  paintIndex?: string;
  /** Tên đầy đủ gốc trước khi gắn wear/variant (ví dụ: "AK-47 | Redline" hoặc "★ Karambit | Doppler") */
  baseName: string;
  /** Tên nhóm/vũ khí dùng để lọc ở bước `weapon` (ví dụ: "AK-47", "Weapon Case", "All") */
  weapon: string;
  /** Danh sách độ mòn hợp lệ (rỗng nếu item không có float/wear) */
  wears: string[];
  minFloat?: number;
  maxFloat?: number;
  stattrak: boolean;
  souvenir: boolean;
  rarityName?: string;
  rarityColor?: string;
  image?: string;
  /** true nếu là item không phải skin súng/dao/găng tay (dùng baseName làm market_hash_name) */
  isFlatItem?: boolean;
}

export interface CatalogMeta {
  updatedAt: string;
  /** Map từ ItemTypeValue -> danh sách tên vũ khí / nhóm con */
  weaponsByType: Record<string, string[]>;
  /** Tổng số item theo từng type */
  countsByType: Record<string, number>;
}

export const WEAR_FLOAT_RANGES: Record<string, string> = {
  "Factory New": "0.00 - 0.07",
  "Minimal Wear": "0.07 - 0.15",
  "Field-Tested": "0.15 - 0.38",
  "Well-Worn": "0.38 - 0.45",
  "Battle-Scarred": "0.45 - 1.00",
};
