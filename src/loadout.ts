import {
  buildMarketHashName,
  getAllCatalogItems,
  getItemsByType,
} from "./catalog.js";
import {
  checkPattern,
  quickPatterns,
  patternChoices,
  patternData,
  describeSeed,
  patternLink,
} from "./patterns.js";
import {
  buildCsfloatLink,
  fetchExchangeRates,
  formatItemMeta,
  getSkincraftUrl,
  hexToDiscordColor,
} from "./openskin.js";
import type { IndexedCatalogEntry } from "./catalog.js";
import { buildBuffLink, prepareBuffTags } from "./buff.js";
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
  seed?: number;
  patternName?: string;
  image: string | null;
}
const LIMIT = 100;
const PAGE = 10;

// Each Discord message holds up to ten item embeds. Totals belong to the first.
export function loadoutMessages(payload: {
  content: string;
  embeds?: unknown[];
}) {
  const { embeds, ...first } = payload;
  if (!embeds?.length) return [first];
  const messages: {
    content: string;
    embeds?: unknown[];
    allowed_mentions?: { parse: never[] };
  }[] = [];
  for (let offset = 0; offset < embeds.length; offset += PAGE) {
    messages.push({
      ...(offset === 0
        ? first
        : msg(
            `Vật phẩm ${offset + 1}–${Math.min(offset + PAGE, embeds.length)}/${embeds.length}`,
          )),
      embeds: embeds.slice(offset, offset + PAGE),
    });
  }
  return messages;
}
const label = (r: Pick<Row, "market_name" | "phase" | "seed">) =>
  r.market_name +
  (r.phase ? " — " + r.phase : "") +
  (r.seed === undefined ? "" : ` • #${r.seed}`);

// Preserve existing unique keys. Decode the seed before any catalog or pricing call.
function variantKey(phase: string, seed?: number) {
  return seed === undefined ? phase : phase + "|seed:" + seed;
}
const clean = (s: string) =>
  s.replace(/[\r\n\t]/g, " ").replace(/([*_~`|<>\\[\]])/g, "\\$1");
const msg = (content: string) => ({ content, allowed_mentions: { parse: [] } });

const CUSTOM_PREFIX = "custom:";
function input(i: Interaction, env: Env) {
  const actor = i.member?.user?.id ?? i.user?.id;
  const command = i.data?.name;
  const manage = command === "loadout-custom-set";
  const custom = manage || command === "loadout-custom";
  const publicView = command === "loadout-view" || command === "loadout-custom";
  const denied =
    manage &&
    (!actor ||
      !env.LOADOUT_ADMIN_IDS?.split(",").some((id) => id.trim() === actor));
  const top = i.data?.options ?? [];
  const opts = custom || publicView ? top : (top[0]?.options ?? []);
  const val = (key: string) => opts.find((o) => o.name === key)?.value;
  const name = String(val("name") ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  // Personal keys are numeric Discord IDs. Custom keys never contain an owner ID.
  const owner = custom
    ? CUSTOM_PREFIX + name
    : publicView
      ? String(val("user") ?? "")
      : actor;
  return {
    owner,
    custom,
    name,
    denied,
    manage,
    action: publicView
      ? "view"
      : manage
        ? String(val("action") ?? (val("query") ? "add" : "open"))
        : top[0]?.name,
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
  ).results.map((row) => {
    const [phase, seed] = row.phase.split("|seed:");
    return {
      ...row,
      phase,
      seed: seed === undefined ? undefined : Number(seed),
    };
  });
}

export async function loadoutChoices(i: Interaction, env: Env) {
  const { owner, focus, custom, denied, val } = input(i, env);
  if (denied || !owner || !focus) return [];
  const q = String(focus.value ?? "")
    .trim()
    .toLowerCase();
  if (custom && focus.name === "name") {
    const found = await env.DB.prepare(
      "SELECT substr(owner_id,8) AS name FROM player_loadouts WHERE owner_id GLOB 'custom:*' AND instr(substr(owner_id,8),?)>0 ORDER BY owner_id LIMIT 25",
    )
      .bind(q.normalize("NFC"))
      .all<{ name: string }>();
    return found.results.map(({ name }) => ({ name, value: name }));
  }
  if (focus.name === "pattern") {
    const resolved = await resolveItem(env, val("query"));
    return patternChoices(resolved?.item, q);
  }
  if (focus.name === "query") {
    if (!q) return [];
    const matches = await quickPatterns(await getAllCatalogItems(env), q, 25);
    // Offer one concrete market name, never the all-wears aggregate.
    return matches
      .flatMap(({ item, type, wear, variant, pattern }) => {
        const v = variant === "ALL" ? "Normal" : variant;
        const t = ITEM_TYPES.findIndex((x) => x.value === type);
        const wears = wear ? [wear] : item.wears.length ? item.wears : [""];
        return wears.map((w) => ({
          name: (
            buildMarketHashName(item, w, v) +
            (item.phase ? " — " + item.phase : "") +
            (pattern ? " • " + pattern : "")
          ).slice(0, 100),
          value: JSON.stringify(
            pattern ? [t, item.id, w, v, pattern] : [t, item.id, w, v],
          ),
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
      name: c.name.slice(0, 100),
      value: String(c.id),
    }));
}

async function resolveItem(env: Env, value: unknown) {
  if (typeof value !== "string") return;
  if (!value.trim().startsWith("[")) {
    const best = (
      await quickPatterns(await getAllCatalogItems(env), value, 1)
    )[0];
    if (!best) return;
    const { item, wear, variant } = best;
    return {
      item,
      type: best.type,
      pattern: best.pattern,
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
  if (!Array.isArray(pick) || ![4, 5].includes(pick.length)) return;
  const [index, id, wear, variant, pattern = ""] = pick;
  if (typeof pattern !== "string") return;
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
    item,
    type: ITEM_TYPES[index].value,
    pattern,
    market_name: buildMarketHashName(item, wear, variant),
    phase: item.phase ?? "",
    image: item.image ?? null,
  };
}

type Ask = { ask?: number; native_currency?: { ask?: number; code?: string } };
type Market = Ask & { patterns?: (Ask & { pattern: string })[] };
type Price = {
  links?: { csfloat?: string; buff?: string };
  item?: string;
  pattern?: string;
  icon_url?: string;
  csfloat?: Market;
  buff?: Market;
};

async function prices(
  items: Pick<Row, "market_name" | "phase">[],
): Promise<(Price | undefined)[]> {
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
    const quotes = items.map((r, n) => {
      const p = body.results?.[n] ?? body.data?.[r.market_name];
      if (
        !p ||
        (p.item && p.item !== r.market_name) ||
        (p.pattern ?? "").toLowerCase() !== r.phase.toLowerCase()
      )
        return;
      return p;
    });
    await prepareBuffTags(
      items.map((r, n) => ({ link: quotes[n]?.links?.buff, phase: r.phase })),
    );
    return quotes;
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

type Details = Pick<IndexedCatalogEntry, "item" | "type">;
async function catalogDetails(env: Env, items: Row[]) {
  // Match stored names, including items saved before metadata was displayed.
  const wanted = new Map<string, Row[]>();
  for (const row of items) {
    const base = row.market_name
      .replace(/^(★ )?StatTrak™ /, "$1")
      .replace(/^Souvenir /, "")
      .replace(
        / \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/,
        "",
      );
    for (const key of new Set([row.market_name, base])) {
      const group = wanted.get(key) ?? [];
      group.push(row);
      wanted.set(key, group);
    }
  }
  const matches = new Map<number, Details>();
  for (const entry of await getAllCatalogItems(env)) {
    const { item } = entry;
    const group = wanted.get(item.baseName);
    if (!group) continue;
    for (const row of group) {
      if ((item.phase ?? "") !== row.phase) continue;
      const variant = /^(★ )?StatTrak™ /.test(row.market_name)
        ? "StatTrak™"
        : row.market_name.startsWith("Souvenir ")
          ? "Souvenir"
          : "Normal";
      const wear = item.wears.find((w) =>
        row.market_name.endsWith(" (" + w + ")"),
      );
      if (buildMarketHashName(item, wear, variant) === row.market_name)
        matches.set(row.id, entry);
    }
  }
  return matches;
}

function itemEmbed(
  row: Omit<Row, "id">,
  details?: Details,
  quote?: Price,
  priceLine?: string,
) {
  const item = details?.item;
  const inspect =
    item &&
    getSkincraftUrl(item.baseName, details?.type, item.isFlatItem, item.phase);
  const link =
    quote?.links?.csfloat ??
    "https://csfloat.com/search?sort_by=lowest_price&market_hash_name=" +
      encodeURIComponent(row.market_name);
  const cs = patternLink(
    buildCsfloatLink(link, item?.paintIndex, row.market_name),
    row.seed,
  );
  const buff = buildBuffLink(quote?.links?.buff, row.phase, row.seed);
  if (row.seed !== undefined || row.phase) {
    const suffix = priceLine && row.seed !== undefined ? " - Giá base" : "";
    priceLine ??= buff ? "**CSFloat**   •   **Buff163**" : "**CSFloat**";
    if (cs)
      priceLine = priceLine.replace(
        "**CSFloat**",
        () => `[**CSFloat**](${cs})${suffix}`,
      );
    if (buff)
      priceLine = priceLine.replace(
        "**Buff163**",
        () => `[**Buff163**](${buff})${suffix}`,
      );
    else if (suffix)
      priceLine = priceLine.replace("**Buff163**", "**Buff163**" + suffix);
  }
  const description = [
    inspect && `### [**Inspect trực tiếp trên skincraft.gg**](${inspect})`,
    item && formatItemMeta(item),
    row.patternName,
    priceLine,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    title: label(row).slice(0, 256),
    url: cs,
    description: description || undefined,
    thumbnail: thumbnail(row.image || quote?.icon_url),
    color: item?.rarityColor ? hexToDiscordColor(item.rarityColor) : 0x5865f2,
  };
}

async function view(env: Env, owner: string, page: number, full: boolean) {
  const items = await rows(env, owner);
  const title = owner.startsWith(CUSTOM_PREFIX)
    ? "Loadout • " + clean(owner.slice(CUSTOM_PREFIX.length))
    : "Loadout của <@" + owner + ">";
  const itemCount = `${items.length} vật phẩm`;
  const heading = full ? `# ${title}\n## 🍕 ${itemCount}` : title;
  if (!items.length) return msg(full ? heading : title + " chưa có vật phẩm.");
  const { count } = paginate(items, page);
  if (page > count) return msg("Loadout chỉ có " + count + " trang.");
  // A merged legacy inventory may exceed the per-loadout limit.
  // Seeds share the same base quote, even when the batch API deduplicates names.
  const priceKey = (r: Row) => JSON.stringify([r.market_name, r.phase]);
  const unique = [...new Map(items.map((r) => [priceKey(r), r])).values()];
  const byKey = new Map<string, Price | undefined>();
  const rates = fetchExchangeRates();
  const patterns = items.some((r) => r.seed !== undefined)
    ? patternData()
    : undefined;
  const catalog = catalogDetails(env, items).catch(
    () => new Map<number, Details>(),
  );
  for (let offset = 0; offset < unique.length; offset += LIMIT) {
    const batch = unique.slice(offset, offset + LIMIT);
    const result = await prices(batch);
    batch.forEach((r, n) => byKey.set(priceKey(r), result[n]));
  }
  const quotes = items.map((r) => byKey.get(priceKey(r)));
  const fx = await rates;
  const details = await catalog;
  const data = await patterns;
  let usd = 0,
    cny = 0,
    missingCs = 0,
    missingBuff = 0;
  const money = (v: number | null, symbol: string) =>
    v === null ? "N/A" : symbol + v.toFixed(2);
  const embeds = items.map((r, n) => {
    if (r.seed !== undefined)
      r.patternName = describeSeed(data, details.get(r.id)?.item, r.seed);
    const cs = ask(quotes[n]?.csfloat, r.phase);
    const buff = ask(quotes[n]?.buff, r.phase, fx.usdToCny);
    if (cs === null) missingCs++;
    else usd += cs;
    if (buff === null) missingBuff++;
    else cny += buff;
    return itemEmbed(
      r,
      details.get(r.id),
      quotes[n],
      "**CSFloat** " +
        money(cs, "$") +
        "   •   **Buff163** " +
        money(buff, "¥"),
    );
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
        full ? heading : `${title} • ${itemCount} • Trang ${page}/${count}`,
        "**Tổng CSFloat** " + sum(usd, "$", fx.usdToVnd, missingCs),
        "**Tổng Buff163** " + sum(cny, "¥", fx.cnyToVnd, missingBuff),
      ].join("\n"),
    ),
    embeds: full ? embeds : paginate(embeds, page).slice,
  };
}

export async function runLoadout(i: Interaction, env: Env) {
  const { action, owner, val, item, publicView, custom, name, denied, manage } =
    input(i, env);
  if (denied) return msg("Bạn không có quyền quản lý loadout tùy chỉnh.");
  if (
    custom &&
    (!name || name.length > 50 || !/^[\p{L}\p{M}\p{N} _-]+$/u.test(name))
  )
    return msg(
      "Tên cần 1–50 ký tự gồm chữ, số, khoảng trắng, gạch ngang hoặc gạch dưới.",
    );
  if (!owner || (!custom && !/^\d+$/.test(owner)))
    return msg("Không xác định được người dùng Discord.");
  const page = publicView ? 1 : Number(val("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1)
    return msg("Trang không hợp lệ.");
  const db = env.DB;
  if (manage && action === "open") {
    const result = await db
      .prepare("INSERT OR IGNORE INTO player_loadouts(owner_id) VALUES (?)")
      .bind(owner)
      .run();
    return msg(
      (result.meta.changes ? "Đã tạo" : "Đang quản lý") +
        " loadout **" +
        clean(name) +
        "**. Dùng `query` để thêm món, `action` để sửa hoặc xóa. Xem bằng `/loadout-custom`.",
    );
  }
  if ((action === "edit" || action === "remove") && !item)
    return msg("Chọn vật phẩm trong ô `item`.");
  if (action !== "add") {
    const found = await db
      .prepare("SELECT owner_id FROM player_loadouts WHERE owner_id=?")
      .bind(owner)
      .all();
    if (!found.results.length)
      return msg(
        custom
          ? "Không tìm thấy loadout tùy chỉnh này."
          : publicView
            ? "Người dùng này chưa tạo loadout."
            : "Bạn chưa có loadout. Dùng `/loadout add` để thêm món đầu tiên.",
      );
  }
  if (action === "view") return view(env, owner, page, publicView);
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
  const resolved = await resolveItem(env, val("query"));
  if (!resolved)
    return msg("Không tìm thấy vật phẩm. Thử `m9 emerald fn` hoặc chọn gợi ý.");
  const pattern = await checkPattern(
    resolved.item,
    String(val("pattern") || resolved.pattern),
    true,
  );
  if (pattern.error) return msg(pattern.error);
  const replacement = {
    ...resolved,
    seed: pattern.seed,
    patternName:
      pattern.seed === undefined
        ? undefined
        : describeSeed(await patternData(), resolved.item, pattern.seed),
  };
  const { market_name, image } = replacement;
  const phase = variantKey(replacement.phase, replacement.seed);
  const add = action === "add";
  const result = add
    ? (
        await db.batch([
          db
            .prepare(
              "INSERT OR IGNORE INTO player_loadouts(owner_id) VALUES (?)",
            )
            .bind(owner),
          db
            .prepare(
              `INSERT OR IGNORE INTO player_loadout_items(owner_id,market_name,phase,image)
      SELECT owner_id,?,?,? FROM player_loadouts WHERE owner_id=?
      AND (SELECT COUNT(*) FROM player_loadout_items WHERE owner_id=?) < ?`,
            )
            .bind(market_name, phase, image, owner, owner, LIMIT),
        ])
      )[1]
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
    if (
      current.some(
        (r) =>
          r.market_name === market_name &&
          variantKey(r.phase, r.seed) === phase,
      )
    )
      return msg("Vật phẩm đã có trong loadout: " + clean(label(replacement)));
    return msg("Loadout không tồn tại hoặc đã đủ " + LIMIT + " vật phẩm.");
  }
  return {
    ...msg(add ? "Đã thêm vật phẩm." : "Đã cập nhật vật phẩm."),
    embeds: [
      itemEmbed(replacement, replacement, (await prices([replacement]))[0]),
    ],
  };
}
