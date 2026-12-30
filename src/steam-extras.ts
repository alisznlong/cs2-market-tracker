import { fetchExchangeRates } from "./openskin.js";
import type { Env } from "./types.js";
import type { Verification } from "./steam-badges.js";

const day = 86400;

async function cached<T>(env: Env, key: string, ttl: number, read: () => Promise<T>) {
  const hit = await env.CATALOG_KV.get<T>(key, "json").catch(() => null);
  if (hit !== null) return hit;
  const value = await read();
  await env.CATALOG_KV.put(key, JSON.stringify(value), { expirationTtl: ttl }).catch(() => {});
  return value;
}

type Asset = { classid: string; instanceid: string; assetid: string; amount: string };
type Description = Pick<Asset, "classid" | "instanceid"> & { market_hash_name?: string };
type Inventory = {
  success: number; total_inventory_count: number; assets?: Asset[]; descriptions?: Description[];
  more_items?: number; last_assetid?: string;
};
type Quote = { ask?: number; currency?: string };
type Prices = { data?: Record<string, { csfloat?: Quote; skinport?: Quote; steam?: Quote } | null> };

async function readInventory(steamId: string) {
  const signal = AbortSignal.timeout(9000);
  const counts = new Map<string, number>();
  const names = new Map<string, string>();
  const seen = new Set<string>();
  let cursor = "";
  let missing = 0;
  for (let page = 0; ; page++) {
    if (page >= 10) throw Error("Inventory page limit");
    const url = new URL(`https://steamcommunity.com/inventory/${steamId}/730/2?l=english&count=1000`);
    if (cursor) url.searchParams.set("start_assetid", cursor);
    const response = await fetch(url, { signal });
    if (response.status === 403) return "đã ẩn";
    if (!response.ok) throw Error("Steam inventory unavailable");
    const inv = await response.json<Inventory>();
    if (inv.success !== 1) throw Error("Incomplete inventory");
    if (inv.total_inventory_count === 0 && !page) return "0.00$ | 0₫";
    if (!inv.assets?.length) throw Error("Missing assets");
    for (const d of inv.descriptions ?? []) {
      if (d.market_hash_name) names.set(d.classid+":"+d.instanceid, d.market_hash_name);
    }
    for (const asset of inv.assets) {
      if (seen.has(asset.assetid)) continue;
      seen.add(asset.assetid);
      const name = names.get(asset.classid+":"+asset.instanceid);
      const amount = Number(asset.amount);
      if (!Number.isSafeInteger(amount) || amount < 1) throw Error("Invalid asset amount");
      if (name) counts.set(name, (counts.get(name) ?? 0) + amount);
      else missing += amount;
    }
    if (!inv.more_items) break;
    if (!inv.last_assetid || cursor === inv.last_assetid) throw Error("Missing cursor");
    cursor = inv.last_assetid;
  }

  const items = [...counts.keys()];
  let cents = 0;
  for (let i = 0; i < items.length; i += 500) {
    const batch = items.slice(i, i + 500);
    const response = await fetch("https://api.openskin.dev/v1/prices/batch", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: batch }), signal,
    });
    if (!response.ok) throw Error("OpenSkin unavailable");
    const { data } = await response.json<Prices>();
    if (!data) throw Error("Missing quotes");
    for (const name of batch) {
      const p = data[name];
      const price = [p?.csfloat, p?.skinport, p?.steam].find(q =>
        q?.currency === "USD" && Number.isFinite(q.ask) && Number(q.ask) > 0)?.ask;
      const amount = counts.get(name)!;
      if (price) cents += Math.round(price * 100) * amount;
      else missing += amount;
    }
  }
  if (!cents) return "chưa có giá";
  const { usdToVnd } = await fetchExchangeRates();
  const vnd = Math.round(cents * usdToVnd / 100).toLocaleString("vi-VN");
  return `${(cents / 100).toFixed(2)}$ | ${vnd}₫` + (missing ? ` (thiếu giá ${missing} món)` : "");
}

export function inventoryValue(env: Env, id: string) {
  return cached(env, "steam:inventory:v1:"+id, day, () => readInventory(id))
    .catch(() => "tạm không tra được");
}

type Team = { game: string; name?: string; nickname?: string; members?: { user_id: string }[] };
export type ProInfo = { nickname: string; team?: string };

export async function proInfo(env: Env, verified: Verification | null,
  player?: { player_id: string; nickname: string }): Promise<ProInfo | undefined> {
  if (!verified || !["Pro", "Semi-pro"].includes(verified.role) ||
      verified.steam_id === env.STEAM_PROFILE_OWNER_ID) return;
  const key = "steam:pro:v1:"+verified.steam_id;
  return cached<ProInfo>(env, key, day * 30, async () => {
    if (!player?.nickname || !env.FACEIT_API_KEY) throw Error("Missing FACEIT player");
    const response = await fetch(`https://open.faceit.com/data/v4/players/${player.player_id}/teams?limit=100`, {
      headers: { Authorization: "Bearer " + env.FACEIT_API_KEY }, signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw Error("Teams unavailable");
    const { items } = await response.json<{items: Team[]}>();
    const teams = items.filter(t => t.game === "cs2" &&
      (!t.members?.length || t.members.some(m => m.user_id === player.player_id)));
    const team = items.length < 100 && teams.length === 1 ? teams[0].name || teams[0].nickname : undefined;
    return { nickname: player.nickname, team };
  }).catch(() => player?.nickname ? { nickname: player.nickname } : undefined);
}
