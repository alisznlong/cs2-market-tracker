import type { Env } from "./types.js";

// Sheets quotes cells containing commas, double quotes or embedded line breaks.
function csv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], value = "", quoted = false;
  const input = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(value.trim());
      value = "";
      if (c === "\n") { rows.push(row); row = []; }
    } else value += c;
  }
  if (quoted) throw Error("Incomplete CSV");
  return rows;
}

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/@/g,"@\u200b")
  .replace(/[\\*_`~|<>[\]()]/g, "\\$&");

function safeUrl(raw: string, domain: string) {
  if (!raw || raw.length > 380 || /[\s\\()<>\[\]]/.test(raw)) return;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    if (url.username || url.password || url.port || !["https:", "http:"].includes(url.protocol)) return;
    if (url.hostname !== domain && url.hostname !== "www." + domain && !(domain === "facebook.com" && url.hostname === "m.facebook.com")) return;
    if (domain === "steamcommunity.com" && !/^\/(?:profiles\/\d{17}|id\/[\w-]+)\/?$/.test(url.pathname)) return;
    url.protocol = "https:";
    return url.href.length <= 380 ? url.href : undefined;
  } catch { return; }
}

export function traderRows(text: string) {
  const [header, ...rows] = csv(text);
  const columns = header.map(h => h.toLowerCase());
  if (!columns.includes("tên") || !columns.includes("fb uid")) throw Error("Invalid trader sheet");
  const entries: string[] = [];
  for (const row of rows) {
    const get = (key: string) => row[columns.indexOf(key)] || "";
    const name = get("tên"), uid = get("fb uid");
    if (!name || !/^\d{5,25}$/.test(uid)) continue;
    const note = get("note");
    const fb = safeUrl(note, "facebook.com");
    const label = fb ? `[${fb.replace(/^https?:\/\/(www\.)?/, "")}](${fb})` : clean(note.slice(0,250));
    const heading = `### ${clean(name.slice(0,100))} • [facebook.com/${uid}](https://facebook.com/${uid})` +
      (label ? " • " + label : "");
    const links: string[] = [];
    const legit = safeUrl(get("link check legit cd"), "facebook.com");
    if (legit) links.push(`[Check legit](${legit})`);
    for (let n = 1; n <= 5; n++) {
      const label = n === 1 ? "Steam" : "Steam " + n;
      const steam = safeUrl(get(label.toLowerCase()), "steamcommunity.com");
      if (steam) links.push(`[${label}](${steam})`);
    }
    const entry = heading + (links.length ? "\n" + links.join(" • ") : "");
    if (entry.length <= 3900) entries.push(entry);
  }
  return entries;
}

type Snapshot = { entries: string[]; at: number };
const ttl = 300000;

async function list(env: Env) {
  const id = env.TRADER_SHEET_ID;
  if (!id || !/^[\w-]+$/.test(id)) throw Error("Missing sheet");
  const key = "trader:list:v2";
  const saved = await env.CATALOG_KV.get<Snapshot>(key, "json").catch(() => null);
  if (saved && Date.now() - saved.at < ttl) return { ...saved, stale: false };
  try {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/csv")) throw Error("Sheet unavailable");
    const snapshot = { entries: traderRows(await response.text()), at: Date.now() };
    await env.CATALOG_KV.put(key, JSON.stringify(snapshot), { expirationTtl: 86400 }).catch(() => {});
    return { ...snapshot, stale: false };
  } catch {
    if (saved && Date.now() - saved.at < 86400000) return { ...saved, stale: true };
    throw Error("No trader data");
  }
}

export async function traderMessages(env: Env) {
  const allowed_mentions = { parse: [] };
  try {
    const { entries, at, stale } = await list(env);
    if (!entries.length) return [{content: "Danh sách trader hiện đang trống.", allowed_mentions}];
    const contact = env.GC_DISCORD_OWNER_ID ? `<@${env.GC_DISCORD_OWNER_ID}>` : "@hilngberry";
    const heading = `# Danh sách trader\n-# Trường hợp có nhu cầu bổ sung, đóng góp vui lòng liên hệ ${contact}.\n` +
      (stale ? "⚠️ Chưa thể cập nhật, đang dùng bản lưu.\n" : "");
    // Keep the footer in the Markdown body for bold text and local Discord timestamps.
    const footer = `\n\n**Trader Chợ dời CS • đồng bộ lần cuối <t:${Math.floor(at / 1000)}:R> • <t:${Math.floor(Date.now() / 1000)}:f>**`;
    const budget = 4096 - heading.length - footer.length;
    const pages: string[] = [];
    let page = "";
    for (const entry of entries) {
      if (page && page.length + entry.length + 1 > budget) { pages.push(page); page = ""; }
      page += (page ? "\n" : "") + entry;
    }
    pages.push(page);
    return pages.map(body => ({
      allowed_mentions,
      embeds: [{
        description: heading + body + footer,
        color: 0xf59e0b,
      }],
    }));
  } catch {
    return [{content: "Chưa tải được danh sách trader. Bạn thử lại sau nhé.", allowed_mentions}];
  }
}
