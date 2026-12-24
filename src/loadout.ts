import {
  buildMarketHashName,
  getAllCatalogItems,
  getItemsByType,
  searchCatalogQuick,
} from "./catalog.js";
import { fetchExchangeRates } from "./openskin.js";
import { ITEM_TYPES, type Env } from "./types.js";

type Option = {
  name: string;
  value?: unknown;
  focused?: boolean;
  options?: Option[];
};
interface Interaction {
  member?: { user?: { id: string } };
  user?: { id: string };
  data?: { name?: string; options?: Option[] };
}
interface Row {
  id: number;
  market_name: string;
  phase: string;
  image: string | null;
}
const LIMIT = 100;
const PAGE = 10;
const label = (r: Pick<Row, "market_name" | "phase">) =>
  r.market_name + (r.phase ? " — " + r.phase : "");
const clean = (s: string) =>
  s.replace(/[\r\n\t]/g, " ").replace(/([*_~`|<>\\[\]])/g, "\\$1");
const msg = (content: string) => ({ content, allowed_mentions: { parse: [] } });

function input(i: Interaction) {
  const actor = i.member?.user?.id ?? i.user?.id;
  const publicView = i.data?.name === "loadout-view";
  const top = i.data?.options ?? [];
  const opts = publicView ? top : (top[0]?.options ?? []);
  const val = (key: string) => opts.find((o) => o.name === key)?.value;
  const owner = publicView ? String(val("user") ?? "") : actor;
  return {
    owner,
    action: publicView ? "view" : top[0]?.name,
    publicView,
    item: String(val("item") ?? ""),
    focus: opts.find((o) => o.focused),
    val,
  };
}

async function rows(env: Env, owner: string) {
  return (
    await env.DB.prepare(
      "SELECT id,market_name,phase,image FROM player_loadout_items WHERE owner_id=? ORDER BY id",
    )
      .bind(owner)
      .all<Row>()
  ).results;
}

export async function loadoutChoices(i: Interaction, env: Env) {
  const { owner, focus } = input(i);
  if (!owner || !focus) return [];
  const q = String(focus.value ?? "")
    .trim()
    .toLowerCase();
  if (focus.name === "query") {
    if (!q) return [];
    const matches = searchCatalogQuick(await getAllCatalogItems(env), q, 25);
    // Offer one concrete market name, never the all-wears aggregate.
    return matches
      .flatMap(({ item, type, wear, variant }) => {
        const v = variant === "ALL" ? "Normal" : variant;
        const t = ITEM_TYPES.findIndex((x) => x.value === type);
        const wears = wear ? [wear] : item.wears.length ? item.wears : [""];
        return wears.map((w) => ({
          name: (
            buildMarketHashName(item, w, v) +
            (item.phase ? " — " + item.phase : "")
          ).slice(0, 100),
          value: JSON.stringify([t, item.id, w, v]),
        }));
      })
      .filter((c) => c.value.length <= 100)
      .slice(0, 25);
  }
  if (focus.name !== "item") return [];
  const choices = (await rows(env, owner)).map((r) => ({
    id: r.id,
    name: label(r),
  }));
  return choices
    .filter((c) => c.name.toLowerCase().includes(q) || String(c.id).includes(q))
    .slice(0, 25)
    .map((c) => ({
      name: ("#" + c.id + " " + c.name).slice(0, 100),
      value: String(c.id),
    }));
}

async function resolveItem(env: Env, value: unknown) {
  if (typeof value !== "string") return;
  if (!value.trim().startsWith("[")) {
    const best = searchCatalogQuick(await getAllCatalogItems(env), value, 1)[0];
    if (!best) return;
    const { item, wear, variant } = best;
    return {
      market_name: buildMarketHashName(
        item,
        wear,
        variant === "ALL" ? "Normal" : variant,
      ),
      phase: item.phase ?? "",
      image: item.image ?? null,
    };
  }
  let pick: unknown;
  try {
    pick = JSON.parse(value);
  } catch {
    return;
  }
  if (!Array.isArray(pick) || pick.length !== 4) return;
  const [index, id, wear, variant] = pick;
  if (!Number.isInteger(index) || !ITEM_TYPES[index]) return;
  const item = (await getItemsByType(env, ITEM_TYPES[index].value)).find(
    (c) => c.id === id,
  );
  if (!item || (item.wears.length ? !item.wears.includes(wear) : wear !== ""))
    return;
  if (
    !(
      variant === "Normal" ||
      (variant === "StatTrak™" && item.stattrak) ||
      (variant === "Souvenir" && item.souvenir)
    )
  )
    return;
  return {
    market_name: buildMarketHashName(item, wear, variant),
    phase: item.phase ?? "",
    image: item.image ?? null,
  };
}

type Ask = { ask?: number; native_currency?: { ask?: number; code?: string } };
type Market = Ask & { patterns?: (Ask & { pattern: string })[] };
type Price = {
  item?: string;
  pattern?: string;
  icon_url?: string;
  csfloat?: Market;
  buff?: Market;
};

async function prices(items: Row[]): Promise<(Price | undefined)[]> {
  try {
    const res = await fetch("https://api.openskin.dev/v1/prices/batch", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "cs2-market-discord-bot/1.0",
      },
      body: JSON.stringify({
        items: items.map((r) =>
          r.phase ? { item: r.market_name, pattern: r.phase } : r.market_name,
        ),
      }),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as {
      results?: Price[];
      data?: Record<string, Price>;
    };
    return items.map((r, n) => {
      const p = body.results?.[n] ?? body.data?.[r.market_name];
      if (
        !p ||
        (p.item && p.item !== r.market_name) ||
        (p.pattern ?? "").toLowerCase() !== r.phase.toLowerCase()
      )
        return;
      return p;
    });
  } catch {
    return [];
  }
}

function ask(m: Market | undefined, phase: string, cnyRate?: number) {
  // Buff can return the generic Doppler ask even when the batch echoes Ruby.
  const quote = phase
    ? m?.patterns?.find((p) => p.pattern.toLowerCase() === phase.toLowerCase())
    : m;
  const native = quote?.native_currency;
  const value =
    cnyRate && native?.code === "CNY" && native.ask != null
      ? native.ask
      : (quote?.ask ?? NaN) * (cnyRate ?? 1);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function paginate<T>(items: T[], page: number) {
  const count = Math.max(1, Math.ceil(items.length / PAGE));
  return { count, slice: items.slice((page - 1) * PAGE, page * PAGE) };
}

function thumbnail(url?: string | null) {
  return url?.startsWith("https://") ? { url } : undefined;
}

async function view(env: Env, owner: string, page: number) {
  const items = await rows(env, owner);
  const title = "Loadout của <@" + owner + ">";
  if (!items.length) return msg(title + " chưa có vật phẩm.");
  const { count } = paginate(items, page);
  if (page > count) return msg("Loadout chỉ có " + count + " trang.");
  // A merged legacy inventory may exceed the per-loadout limit.
  const quotes: (Price | undefined)[] = [];
  const rates = fetchExchangeRates();
  for (let offset = 0; offset < items.length; offset += LIMIT) {
    const batch = items.slice(offset, offset + LIMIT);
    const result = await prices(batch);
    for (let n = 0; n < batch.length; n++) quotes.push(result[n]);
  }
  const fx = await rates;
  let usd = 0,
    cny = 0,
    missingCs = 0,
    missingBuff = 0;
  const money = (v: number | null, symbol: string) =>
    v === null ? "N/A" : symbol + v.toFixed(2);
  const embeds = items.map((r, n) => {
    const cs = ask(quotes[n]?.csfloat, r.phase);
    const buff = ask(quotes[n]?.buff, r.phase, fx.usdToCny);
    if (cs === null) missingCs++;
    else usd += cs;
    if (buff === null) missingBuff++;
    else cny += buff;
    return {
      title: ("#" + r.id + " • " + label(r)).slice(0, 256),
      description:
        "**CSFloat** " +
        money(cs, "$") +
        "   •   **Buff163** " +
        money(buff, "¥"),
      thumbnail: thumbnail(r.image || quotes[n]?.icon_url),
      color: 0x5865f2,
    };
  });
  const sum = (v: number, symbol: string, rate: number, missing: number) =>
    missing === items.length
      ? "N/A (thiếu giá toàn bộ)"
      : money(v, symbol) +
        " ≈ " +
        Math.round(v * rate).toLocaleString("vi-VN") +
        " ₫" +
        (missing ? " • thiếu giá " + missing + " món" : "");
  return {
    ...msg(
      [
        title +
          " • " +
          items.length +
          " vật phẩm • Trang " +
          page +
          "/" +
          count,
        "**Tổng CSFloat** " + sum(usd, "$", fx.usdToVnd, missingCs),
        "**Tổng Buff163** " + sum(cny, "¥", fx.cnyToVnd, missingBuff),
        "Giá OpenSkin • Tổng các món có giá trên mọi trang",
      ].join("\n"),
    ),
    embeds: paginate(embeds, page).slice,
  };
}

export async function runLoadout(i: Interaction, env: Env) {
  const { action, owner, val, item, publicView } = input(i);
  if (!owner || !/^\d+$/.test(owner))
    return msg("Không xác định được người dùng Discord.");
  const page = Number(val("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1)
    return msg("Trang không hợp lệ.");
  const db = env.DB;
  if (action === "create") {
    const result = await db
      .prepare("INSERT OR IGNORE INTO player_loadouts(owner_id) VALUES (?)")
      .bind(owner)
      .run();
    return msg(
      result.meta.changes
        ? "Đã tạo loadout công khai. Dùng `/loadout add` để thêm vật phẩm."
        : "Bạn đã có một loadout. Dùng `/loadout view` để xem.",
    );
  }
  const found = await db
    .prepare("SELECT owner_id FROM player_loadouts WHERE owner_id=?")
    .bind(owner)
    .all();
  if (!found.results.length)
    return msg(
      publicView
        ? "Người dùng này chưa tạo loadout."
        : "Bạn chưa có loadout. Dùng `/loadout create`.",
    );
  if (action === "view") return view(env, owner, page);
  if (action === "delete") {
    if (val("confirm") !== true)
      return msg("Chưa xác nhận, không xóa loadout.");
    // Reject old named commands while Discord propagates the new schema.
    if (val("loadout") !== undefined)
      return msg("Hãy tải lại Discord rồi dùng lệnh xóa mới.");
    const result = await db
      .prepare("DELETE FROM player_loadouts WHERE owner_id=?")
      .bind(owner)
      .run();
    return msg(
      result.meta.changes
        ? "Đã xóa loadout và các vật phẩm."
        : "Không tìm thấy loadout.",
    );
  }
  if (action === "remove") {
    const result = await db
      .prepare("DELETE FROM player_loadout_items WHERE id=? AND owner_id=?")
      .bind(item, owner)
      .run();
    return msg(
      result.meta.changes ? "Đã xóa vật phẩm." : "Không tìm thấy vật phẩm.",
    );
  }
  if (action !== "add" && action !== "edit") return msg("Lệnh không hợp lệ.");
  const replacement = await resolveItem(env, val("query"));
  if (!replacement)
    return msg("Không tìm thấy vật phẩm. Thử `m9 emerald fn` hoặc chọn gợi ý.");
  const { market_name, phase, image } = replacement;
  const add = action === "add";
  const result = add
    ? await db
        .prepare(
          `INSERT OR IGNORE INTO player_loadout_items(owner_id,market_name,phase,image)
      SELECT owner_id,?,?,? FROM player_loadouts WHERE owner_id=?
      AND (SELECT COUNT(*) FROM player_loadout_items WHERE owner_id=?) < ?`,
        )
        .bind(market_name, phase, image, owner, owner, LIMIT)
        .run()
    : await db
        .prepare(
          `UPDATE OR IGNORE player_loadout_items SET market_name=?,phase=?,image=?
      WHERE id=? AND owner_id=?`,
        )
        .bind(market_name, phase, image, item, owner)
        .run();
  if (!result.meta.changes) {
    const current = await rows(env, owner);
    if (!add && !current.some((r) => String(r.id) === item))
      return msg("Không tìm thấy vật phẩm.");
    if (current.some((r) => r.market_name === market_name && r.phase === phase))
      return msg("Vật phẩm đã có trong loadout: " + clean(label(replacement)));
    return msg("Loadout không tồn tại hoặc đã đủ " + LIMIT + " vật phẩm.");
  }
  return {
    ...msg(add ? "Đã thêm vật phẩm." : "Đã cập nhật vật phẩm."),
    embeds: [
      {
        title: label(replacement).slice(0, 256),
        thumbnail: thumbnail(image),
        color: 0x5865f2,
      },
    ],
  };
}
