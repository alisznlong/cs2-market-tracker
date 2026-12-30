import type { Env } from "./types.js";
import { beginQR, pollQR } from "./steam-qr.js";

const api = "https://discord.com/api/v10";
const day = 86400000;

export function requiresLogin(code: number) {
  return [5, 26, 27, 63, 85, 121].includes(code);
}

export function sessionClaims(token?: string) {
  if (!token) return null;
  try {
    const claims = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (!/^7656119\d{10}$/.test(claims.sub) || !Array.isArray(claims.aud) ||
        !claims.aud.includes("client") || !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now()) return null;
    return { sub: String(claims.sub), expires: claims.exp * 1000 };
  } catch { return null; }
}

export function validRenewal(token: string, account: string) {
  return !!account && sessionClaims(token)?.sub === account;
}

async function storage(env: Env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS steam_renewal (
    name TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL
  )`).run();
  return env.DB;
}

// Separate authenticated ciphertexts for the pending request and active session.
async function seal(env: Env, name: string, value: string, decrypt = false) {
  const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes(env.STEAM_SESSION_KEY!), "AES-GCM", false, ["encrypt", "decrypt"]);
  const data = decrypt ? bytes(value) : enc.encode(value);
  const iv = decrypt ? data.slice(0, 12) : crypto.getRandomValues(new Uint8Array(12));
  const algorithm = { name: "AES-GCM", iv, additionalData: enc.encode(name) };
  if (decrypt) return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, data.slice(12)));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(algorithm, key, data));
  return btoa(String.fromCharCode(...iv, ...encrypted));
}

export async function currentSession(env: Env) {
  const original = env.STEAM_REFRESH_TOKEN;
  if (!env.STEAM_SESSION_KEY) return original;
  const db = await storage(env);
  const row = await db.prepare("SELECT value FROM steam_renewal WHERE name='active'").first<{value:string}>();
  if (!row) return original;
  const saved = await seal(env, "active", row.value, true);
  return (sessionClaims(original)?.expires ?? 0) > (sessionClaims(saved)?.expires ?? 0) ? original : saved;
}

const button = (id: string, label: string) => ({ type: 2, style: 1, custom_id: "gcqr:" + id, label });
const open = button("open", "Mở QR Steam");
const row = (...buttons: ReturnType<typeof button>[]) => [{ type: 1, components: buttons }];

export async function notifyOwner(env: Env, reason: "invalid" | "soon") {
  const owner = env.GC_DISCORD_OWNER_ID;
  if (!owner || !/^\d+$/.test(owner) || !env.DISCORD_BOT_TOKEN || !env.STEAM_SESSION_KEY) return;
  const db = await storage(env);
  const now = Date.now();
  const lock = await db.prepare(`INSERT INTO steam_renewal VALUES ('notice', ?, ?)
    ON CONFLICT(name) DO UPDATE SET value=excluded.value, expires=excluded.expires
    WHERE steam_renewal.expires<=? OR (steam_renewal.value='soon' AND excluded.value='invalid')`)
    .bind(reason, now + day, now).run();
  if (!lock.meta.changes) return;
  const post = async (path: string, body: unknown) => {
    const response = await fetch(api + path, {
      method: "POST", headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw Error("Discord DM failed");
    return response.json<{id:string}>();
  };
  try {
    const dm = await post("/users/@me/channels", { recipient_id: owner });
    const state = reason === "soon" ? "sẽ hết hạn trong vòng 24 giờ" : "không còn hợp lệ";
    await post("/channels/" + dm.id + "/messages", {
      content: "Phiên Steam tra Premier " + state + ". Mở QR khi bạn sẵn sàng đăng nhập lại bằng Steam Guard.",
      components: row(open), allowed_mentions: { parse: [] },
    });
  } catch {
    await db.prepare("UPDATE steam_renewal SET expires=? WHERE name='notice' AND expires=?")
      .bind(now + 900000, now + day).run();
    console.warn("Steam renewal DM unavailable");
  }
}

export async function checkExpiry(env: Env) {
  if (!env.STEAM_SESSION_KEY) return;
  const token = await currentSession(env);
  const claims = sessionClaims(token);
  await env.DB.prepare("DELETE FROM steam_renewal WHERE name='pending' AND expires<=?").bind(Date.now()).run();
  if (!claims) await notifyOwner(env, "invalid");
  else if (claims.expires - Date.now() <= day) await notifyOwner(env, "soon");
  return claims ? token : undefined;
}

export function renewalAction(actor: string, customId: string, owner?: string) {
  if (!owner || actor !== owner) return null;
  if (customId === "gcqr:open") return "open";
  return /^gcqr:check:[a-f0-9-]{36}$/.test(customId) ? customId.slice(11) : null;
}

export async function renew(env: Env, actor: string, customId: string, interactionToken: string,
  steam = { beginQR, pollQR }) {
  const action = renewalAction(actor, customId, env.GC_DISCORD_OWNER_ID);
  const steamAccount = env.GC_STEAM_ID;
  if (!action || !steamAccount || !env.STEAM_SESSION_KEY) return;
  const url = api + "/webhooks/" + env.DISCORD_APPLICATION_ID + "/" + interactionToken + "/messages/@original";
  async function edit(content: string, components = row(open), image?: Blob) {
    const form = new FormData();
    form.set("payload_json", JSON.stringify({
      content, components, allowed_mentions: {parse:[]},
      attachments: image ? [{ id: 0, filename: "steam.gif" }] : [],
    }));
    if (image) form.set("files[0]", image, "steam.gif");
    const response = await fetch(url, { method: "PATCH", body: form });
    if (!response.ok) throw Error("Discord update failed");
  }
  try {
    const db = await storage(env);
    if (action === "open") {
      const qr = await steam.beginQR();
      const id = crypto.randomUUID();
      const encrypted = await seal(env, "pending", JSON.stringify({ id, poll: qr.poll }));
      await db.prepare("INSERT OR REPLACE INTO steam_renewal VALUES ('pending', ?, ?)")
        .bind(encrypted, Date.now() + 120000).run();
      await edit("Quét bằng Steam Guard của tài khoản " + steamAccount +
        ". Kiểm tra thiết bị Berry CS2 Tracker trên Cloudflare trước khi duyệt, rồi bấm **Đã duyệt** trong 2 phút. Không chia sẻ mã.",
        row(button("check:" + id, "Đã duyệt"), open), qr.image);
      return;
    }
    const pending = await db.prepare("SELECT value FROM steam_renewal WHERE name='pending' AND expires>?")
      .bind(Date.now()).first<{value:string}>();
    if (!pending) return await edit("QR đã hết hạn. Hãy mở mã mới.");
    const request = JSON.parse(await seal(env, "pending", pending.value, true));
    if (request.id !== action) return await edit("Mã đã được thay thế. Hãy dùng QR mới nhất.");
    const token = await steam.pollQR(request.poll);
    if (!token) {
      await fetch(url, {method:"PATCH", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({content:"Steam chưa xác nhận. Hãy kiểm tra Steam Guard rồi bấm **Đã duyệt** lại."})});
      return;
    }
    if (!validRenewal(token, steamAccount)) return await edit("Sai tài khoản Steam hoặc phiên không hợp lệ. Phiên cũ được giữ nguyên.");
    const encrypted = await seal(env, "active", token);
    const result = await db.batch([
      db.prepare(`INSERT OR REPLACE INTO steam_renewal SELECT 'active', ?, ?
        FROM steam_renewal WHERE name='pending' AND value=? AND expires>?`)
        .bind(encrypted, sessionClaims(token)!.expires, pending.value, Date.now()),
      db.prepare("DELETE FROM steam_renewal WHERE name='notice' AND EXISTS (SELECT 1 FROM steam_renewal WHERE name='active' AND value=?)").bind(encrypted),
      db.prepare("DELETE FROM steam_renewal WHERE name='pending' AND value=?").bind(pending.value),
    ]);
    if (!result[0].meta.changes) return await edit("QR đã hết hạn hoặc được thay thế.");
    await edit("Đã gia hạn phiên Steam cho tra cứu Premier.", []);
  } catch {
    await edit("Không thể hoàn tất đăng nhập Steam. Hãy mở mã mới.").catch(() => {});
  }
}
