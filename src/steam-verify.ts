import type { Env } from "./types.js";
import { fetchSteamSummary, resolveSteam64Id } from "./steam.js";
import { roles, platforms, badge, type Verification } from "./steam-badges.js";

type Fields = Record<string, string>;
const creator = "Content creator";
const stale = "Hồ sơ đã thay đổi. Hãy mở lại /steam verify-list.";
const invalid = "Thao tác không hợp lệ.";
const button = (custom_id: string, label: string, style = 2) => ({ type: 2, custom_id, label, style });
const row = (...components: ReturnType<typeof button>[]) => ({ type: 1, components });
const reply = (content: string, components: ReturnType<typeof row>[] = []) =>
  ({ type: 4, data: { content, components, flags: 64, allowed_mentions: { parse: [] } } });

// Mirror migration 0005 for Workers provisioned through the D1 binding.
export const verificationSchema = `CREATE TABLE IF NOT EXISTS steam_verifications (
  steam_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('Pro','Semi-pro','Content creator','VIP')),
  platforms TEXT NOT NULL DEFAULT '{}' CHECK(role='Content creator' OR platforms='{}'),
  revision TEXT NOT NULL DEFAULT (lower(hex(randomblob(8))))
);`;
const initialized = new WeakSet<D1Database>();
async function ensureTable(db: D1Database) {
  if (!initialized.has(db)) {
    await db.prepare(verificationSchema).run();
    const columns = await db.prepare("PRAGMA table_info(steam_verifications)").all<{name: string}>();
    if (!columns.results.some(column => column.name === "liquipedia")) {
      try {
        await db.prepare("ALTER TABLE steam_verifications ADD COLUMN liquipedia TEXT;").run();
      } catch (error) {
        if (!/duplicate column name: liquipedia/i.test(String(error))) throw error;
      }
    }
    initialized.add(db);
  }
}

export async function verification(env: Env, id: string) {
  await ensureTable(env.DB);
  return env.DB.prepare("SELECT * FROM steam_verifications WHERE steam_id=?").bind(id).first<Verification>();
}

function modal(custom_id: string, name: string, role: string, keys: string[], handles: Fields = {}) {
  const field = (key: string, label: string, value: string, required: boolean) => ({
    type: 18, label, component: { type: 4, style: 1, custom_id: key, required, max_length: key === "liquipedia" ? 100 : 48,
      ...(value ? { value } : {}), placeholder: key === "name" ? "Tên hiển thị" : "Username, không nhập đường dẫn" },
  });
  const components = [field("name", "Tên hiển thị", name, true)];
  if (role === "Pro" || role === "Semi-pro")
    components.push(field("liquipedia", "Liquipedia • Để trống để tự nhận diện", handles.liquipedia, false));
  if (role === creator) {
    for (const [key, label] of platforms) {
      if (!keys.length || keys.includes(key))
        components.push(field(key, label, handles[key], !!keys.length));
    }
  }
  return { type: 9, data: { title: "Xác minh • " + role, custom_id, components } };
}

function handlesFor(fields: Fields, keys: string[]) {
  const result: Fields = {};
  for (const [key] of platforms) {
    const value = fields[key]?.trim().replace(/^@/, "");
    if (!value && !keys.includes(key)) continue;
    if (!value || !/^[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_.-]{0,47}$/u.test(value)) return null;
    result[key] = value;
  }
  return result;
}

async function list(env: Env, prefix: string, page: number) {
  await ensureTable(env.DB);
  const { results } = await env.DB.prepare(
    "SELECT * FROM steam_verifications ORDER BY display_name COLLATE NOCASE, steam_id LIMIT 5 OFFSET ?",
  ).bind(page * 4).all<Verification>();
  if (!results.length) return reply(page ? stale : "Chưa có hồ sơ Steam được xác minh.");
  const lines = [`**Hồ sơ đã xác minh • Trang ${page + 1}**`];
  const controls = results.slice(0, 4).map((item, i) => {
    const suffix = item.steam_id + ":" + item.revision;
    const name = item.display_name.replace(/[\\[\]*_`~|<>]/g, "\\$&");
    lines.push(`${i+1}. [${name}](https://steamcommunity.com/profiles/${item.steam_id}) • ${item.role} ${badge(item.role)} • ${item.steam_id}`);
    return row(button(prefix+"edit:"+suffix, "Sửa "+(i+1)), button(prefix+"delete:"+suffix, "Xóa "+(i+1), 4));
  });
  const nav = [];
  if (page) nav.push(button(prefix+"page:"+(page-1), "Trước"));
  if (results.length > 4) nav.push(button(prefix+"page:"+(page+1), "Sau"));
  if (nav.length) controls.push(row(...nav));
  return reply(lines.join("\n"), controls);
}

export async function verifyAction(env: Env, actor: string, type: number, action: string, fields: Fields) {
  if (!actor || !env.LOADOUT_ADMIN_IDS?.split(",").some(id => id.trim() === actor))
    return reply("Chỉ admin mới được quản lý xác minh Steam.");
  const prefix = "sv:" + actor + ":";
  if (type === 2 && action === "verify-list") return list(env, prefix, 0);
  if (type !== 2 && !action.startsWith(prefix)) return reply(invalid);
  const [op, target, revision, choice] = action.slice(prefix.length).split(":");
  if (type === 3 && op === "page" && /^\d{1,7}$/.test(target)) return list(env, prefix, Number(target));

  let role = roles.find(r => r === fields.role);
  let id: string;
  let keys: string[] = [];
  const editing = type === 5 && op === "save";
  if ((type === 2 && action === "verify") || (type === 5 && op === "create")) {
    let player = fields.id?.trim();
    if (type === 2) {
      if (!role) return reply(invalid);
      if (fields.liquipedia && role !== "Pro" && role !== "Semi-pro")
        return reply("Chỉ Pro và Semi-pro được thêm Liquipedia.");
      for (const token of (fields.platform || "").toLowerCase().split(/[\s,]+/).filter(Boolean)) {
        const entry = platforms.find(([k, label]) => token === k || token === label.toLowerCase());
        if (!entry || role !== creator) return reply("Chỉ Content creator được dùng platform. Chọn tt, yt, fb hoặc tw.");
        if (!keys.includes(entry[0])) keys.push(entry[0]);
      }
      if (role === creator) {
        player = player?.replace(/^(?:https?:\/\/)?steamcommunity\.com\/(?:id|profiles)\/([^/?#]+).*$/i, "$1");
        if (!player || !/^[^:\s]{1,60}$/.test(player)) return reply("Hãy nhập Steam64, vanity hoặc Friend Code.");
        const customId = prefix+"create:"+player+":"+keys.join(",");
        if (customId.length > 100) return reply("Hãy dùng Steam64 hoặc Friend Code ngắn hơn.");
        return modal(customId, fields.name, role, keys);
      }
    } else {
      role = creator;
      player = target;
      keys = revision ? revision.split(",") : [];
    }
    if (!env.STEAM_API_KEY || !player) return reply("Không thể tra Steam lúc này.");
    const resolved = await resolveSteam64Id(player, env.STEAM_API_KEY);
    if (!resolved || !/^7656119\d{10}$/.test(resolved) ||
        (await fetchSteamSummary(resolved, env.STEAM_API_KEY))?.steamid !== resolved)
      return reply("Không tìm thấy hồ sơ Steam. Kiểm tra lại ID nhé.");
    id = resolved;
  } else {
    if (!/^7656119\d{10}$/.test(target) || !/^[a-f0-9]{16}$/.test(revision)) return reply(invalid);
    id = target;
    const current = await verification(env, id);
    if (!current || revision !== current.revision) return reply(stale);
    const suffix = id + ":" + revision;
    if (type === 3 && op === "delete")
      return reply(`Xóa xác minh Steam ${id}?`, [row(button(prefix+"confirm:"+suffix, "Xác nhận xóa", 4))]);
    if (type === 3 && op === "confirm") {
      const result = await env.DB.prepare("DELETE FROM steam_verifications WHERE steam_id=? AND revision=?").bind(id, revision).run();
      return reply(result.meta.changes ? "Đã xóa xác minh Steam "+id+"." : stale);
    }
    if (type === 3 && op === "edit")
      return reply(`Steam ${id} • ${current.role}. Chọn vai trò để sửa tên và liên kết. Đổi khỏi Content creator sẽ bỏ liên kết.`,
        [row(...roles.map((r,i) => button(prefix+"role:"+suffix+":"+i, r, r === current.role ? 1 : 2)))]);
    role = roles[Number(choice)];
    if (!role) return reply(invalid);
    if (type === 3 && op === "role")
      return modal(prefix+"save:"+suffix+":"+choice, current.display_name, role, [],
        { ...JSON.parse(current.platforms), liquipedia: current.liquipedia || "" });
    if (!editing) return reply(invalid);
  }
  if (id === env.STEAM_PROFILE_OWNER_ID) return reply("Hồ sơ Bot owner đã có tích vàng riêng.");
  const name = fields.name?.trim().replace(/\s+/g, " ");
  if (!name || name.length > 48) return reply("Tên cần có từ 1 đến 48 ký tự.");
  const handles = role === creator ? handlesFor(fields, keys) : {};
  if (!handles) return reply("Hãy nhập username cho các nền tảng đã chọn, không nhập URL.");
  const wiki = role === "Pro" || role === "Semi-pro" ? fields.liquipedia?.trim() || null : null;
  if (wiki && (!/^[\p{L}\p{M}\p{N} _.'()!-]{1,100}$/u.test(wiki) || !/[\p{L}\p{N}]/u.test(wiki)))
    return reply("Chỉ nhập tên trang Liquipedia, ví dụ Donk. Không nhập URL.");
  const args = [name, role, JSON.stringify(handles), wiki, id];
  await ensureTable(env.DB);
  const result = editing
    ? await env.DB.prepare("UPDATE steam_verifications SET display_name=?,role=?,platforms=?,liquipedia=?,revision=lower(hex(randomblob(8))) WHERE steam_id=? AND revision=?").bind(...args, revision).run()
    : await env.DB.prepare("INSERT INTO steam_verifications(display_name,role,platforms,liquipedia,steam_id) VALUES(?,?,?,?,?) ON CONFLICT(steam_id) DO NOTHING").bind(...args).run();
  if (!result.meta.changes) return reply(editing ? stale : "Hồ sơ đã có tích. Dùng /steam verify-list để sửa.");
  return reply(`Đã ${editing ? "cập nhật" : "xác minh"} Steam ${id} • ${role} ${badge(role)}.`);
}

