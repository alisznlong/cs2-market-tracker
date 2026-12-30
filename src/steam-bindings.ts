import type { Env } from "./types.js";
import { currentSession } from "./steam-renew.js";
import { fetchLivePremier } from "./rank.js";
import { fetchSteamSummary, resolveSteam64Id, premierHint } from "./steam.js";

// Mirror migration 0003 for databases provisioned through the D1 Console.
export const steamSchema = `CREATE TABLE IF NOT EXISTS steam_bindings (
  discord_id TEXT PRIMARY KEY NOT NULL,
  steam64_id TEXT NOT NULL,
  bound_by TEXT NOT NULL
);`;
export const steamUnique = "CREATE UNIQUE INDEX IF NOT EXISTS steam_bindings_unique_steam64 ON steam_bindings(steam64_id);";
const initialized = new WeakSet<D1Database>();
async function bindings(db: D1Database) {
  if (!initialized.has(db)) {
    await db.prepare(steamSchema).run();
    try {
      await db.prepare(steamUnique).run();
    } catch (error) {
      // Pre-existing duplicates must remain accessible for manual unlinking.
      if (!/UNIQUE constraint failed: steam_bindings\.steam64_id/i.test(String(error))) throw error;
      console.warn("Duplicate Steam bindings need review. Guarded inserts remain active.");
    }
    initialized.add(db);
  }
  return db;
}

type Option = { name: string; value?: unknown; options?: Option[] };
export function steamInputs(command: string, actor: string, options: Option[]) {
  const branch = command === "steam" ? options[0] : undefined;
  const args = branch?.options ?? options;
  const get = (name: string) =>
    String(args.find((o) => o.name === name)?.value ?? "").trim();
  // Retain flat payloads while Discord clients refresh their command cache.
  const player = branch?.options
    ? branch.name === "player"
      ? get("id")
      : ""
    : get("player");
  const user = branch?.options
    ? branch.name === "user"
      ? get("member")
      : ""
    : get("user");
  const notice = command === "steam" && !player ? steamNotice(actor, user) : undefined;
  return { actor, player, user, notice };
}

function steamNotice(actor: string, user: string) {
  if (actor === user || !/^\d+$/.test(actor) || !/^\d+$/.test(user)) return;
  return {
    content: `<@${actor}> vừa đi stalk <@${user}> 👀`,
    allowed_mentions: { parse: [], users: [user] },
  };
}

export async function playerNotice(env: Env, actor: string, steam64: string) {
  // Multiple Discord accounts can bind the same Steam ID. Never guess a recipient.
  const db = await bindings(env.DB);
  const match = await db.prepare(
    "SELECT MIN(discord_id) AS recipient FROM steam_bindings WHERE steam64_id=? HAVING COUNT(*)=1",
  ).bind(steam64).first<{recipient: string}>();
  return match ? steamNotice(actor, match.recipient) : undefined;
}

function canManage(env: Env, actor: string, target: string) {
  return (
    /^\d+$/.test(actor) &&
    /^\d+$/.test(target) &&
    (actor === target ||
      env.LOADOUT_ADMIN_IDS?.split(",").some((id) => id.trim() === actor))
  );
}

export function linkAction(env: Env, actor: string, id: string) {
  const match = /^steam:(open|save|remove):(\d+):(\d+)(?::(\d{17}))?$/.exec(id);
  if (
    !match ||
    match[2] !== actor ||
    !canManage(env, actor, match[3]) ||
    (match[1] === "remove") !== !!match[4]
  )
    return;
  return { action: match[1], target: match[3], expected: match[4] };
}

export function steamModal(actor: string, target: string) {
  return {
    custom_id: `steam:save:${actor}:${target}`,
    title: "Liên kết Steam",
    components: [
      {
        type: 18,
        label: "Steam64, vanity, link Steam hoặc Friend Code",
        component: {
          type: 4,
          style: 1,
          custom_id: "player",
          required: true,
          max_length: 200,
          placeholder: "7656119… hoặc XXXXX-XXXX",
        },
      },
    ],
  };
}

export async function steamPanel(
  env: Env,
  actor: string,
  target: string,
  action = "view",
  player = "",
  expected?: string,
) {
  const message = (content: string) => ({
    content,
    components: [],
    allowed_mentions: { parse: [] },
  });
  if (!canManage(env, actor, target))
    return message("Chỉ admin mới được quản lý liên kết của người khác.");
  const db = await bindings(env.DB);
  let note = "";
  if (action === "save" || action === "remove") {
    if (action === "remove" && !expected)
      return message("Thao tác không hợp lệ.");
    const result = await steamRequest(
      env,
      action === "save" ? "steam-bind" : "steam-unbind",
      actor,
      player,
      target === actor ? "" : target,
      expected,
    );
    if ("content" in result) note = result.content + "\n";
  }
  const row = await db
    .prepare(
      "SELECT steam64_id,bound_by FROM steam_bindings WHERE discord_id=?",
    )
    .bind(target)
    .first<{ steam64_id: string; bound_by: string }>();
  let status = row
    ? `<@${target}> đã liên kết Steam \`${row.steam64_id}\`.`
    : `<@${target}> chưa liên kết Steam. Mọi người có thể xem hồ sơ sau khi liên kết.`;
  if (env.GC_STEAM_ID) {
    const live = row ? await currentSession(env)
      .then(token => fetchLivePremier(row.steam64_id, env, token))
      .catch(() => null) : null;
    const hint = premierHint(env.GC_STEAM_ID, !!live?.isFriend && live.rating > 0);
    if (hint) status += "\n" + hint;
  }
  if (row && actor === target && row.bound_by !== actor)
    return message(
      note + status + "\nLiên kết do admin tạo. Hãy nhờ admin gỡ.",
    );
  const button = row
    ? {
        style: 4,
        label: "Gỡ liên kết Steam",
        custom_id: `steam:remove:${actor}:${target}:${row.steam64_id}`,
      }
    : {
        style: 3,
        label: "Liên kết Steam",
        custom_id: `steam:open:${actor}:${target}`,
      };
  return {
    ...message(note + status),
    components: [{ type: 1, components: [{ type: 2, ...button }] }],
  };
}

type SteamResult = { content: string } | { steam64Id: string };
export async function steamRequest(
  env: Env,
  command: string,
  actor: string,
  player: string,
  user: string,
  expected?: string,
): Promise<SteamResult> {
  if (!/^\d+$/.test(actor) || (user && !/^\d+$/.test(user)))
    return { content: "Không xác định được tài khoản Discord." };
  const admin = env.LOADOUT_ADMIN_IDS?.split(",").some(
    (id) => id.trim() === actor,
  );
  const target = user || actor;
  const manage = command === "steam-bind" || command === "steam-unbind";
  if (manage && user && !admin)
    return {
      content: "Chỉ admin mới được dùng ô `user` để quản lý liên kết Steam.",
    };

  if (command === "steam-unbind") {
    const db = await bindings(env.DB);
    const removal = db
      .prepare(
        "DELETE FROM steam_bindings WHERE discord_id=? AND (?=1 OR bound_by=?) AND (? IS NULL OR steam64_id=?)",
      )
      .bind(target, user ? 1 : 0, actor, expected ?? null, expected ?? null);
    const result = await removal.run();
    if (result.meta.changes)
      return { content: `Đã gỡ liên kết Steam của <@${target}>.` };
    if (expected)
      return { content: "Liên kết đã thay đổi. Không gỡ tài khoản mới." };
    return {
      content: user
        ? "Người này chưa liên kết Steam."
        : "Bạn chưa tự liên kết Steam. Nếu admin đã liên kết giúp, hãy nhờ admin gỡ.",
    };
  }
  if (!env.STEAM_API_KEY)
    return { content: "Worker chưa được cấu hình `STEAM_API_KEY`." };
  if (command === "steam" && Boolean(player) === Boolean(user))
    return {
      content:
        "Chọn một trong hai lệnh `/steam player` hoặc `/steam user`. Dùng `/steam-me` để xem hồ sơ của mình.",
    };

  if (command === "steam-me" || (command === "steam" && user)) {
    const db = await bindings(env.DB);
    const id = command === "steam-me" ? actor : user;
    const row = await db
      .prepare("SELECT steam64_id FROM steam_bindings WHERE discord_id=?")
      .bind(id)
      .first<{ steam64_id: string }>();
    if (!row)
      return {
        content:
          id === actor
            ? "Bạn chưa liên kết Steam. Dùng `/steam link` trước nhé."
            : "Người này chưa liên kết Steam.",
      };
    return { steam64Id: row.steam64_id };
  }
  const steam64Id = await resolveSteam64Id(player, env.STEAM_API_KEY);
  if (!steam64Id || !/^7656119\d{10}$/.test(steam64Id))
    return {
      content:
        "Không tìm thấy hồ sơ. Kiểm tra Steam64, vanity, link Steam hoặc Friend Code.",
    };
  if (command === "steam") return { steam64Id };
  if (command !== "steam-bind") return { content: "Lệnh không hợp lệ." };
  const profile = await fetchSteamSummary(steam64Id, env.STEAM_API_KEY);
  if (profile?.steamid !== steam64Id)
    return {
      content:
        "Chưa xác nhận được hồ sơ từ Steam. Kiểm tra lại thông tin hoặc thử lại sau.",
    };
  const db = await bindings(env.DB);
  const result = await db
    .prepare(
      `INSERT INTO steam_bindings(discord_id,steam64_id,bound_by)
       SELECT ?, ?, ? WHERE NOT EXISTS
         (SELECT 1 FROM steam_bindings WHERE steam64_id=?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(target, steam64Id, actor, steam64Id)
    .run();
  if (!result.meta.changes) {
    const claimed = await db.prepare(
      "SELECT 1 FROM steam_bindings WHERE steam64_id=? AND discord_id<>? LIMIT 1",
    ).bind(steam64Id, target).first();
    if (claimed) return { content: "Tài khoản Steam này đã được liên kết với một tài khoản Discord khác." };
    return {
      content:
        "Đã có liên kết Steam. Hãy gỡ liên kết cũ bằng `/steam link` trước khi đổi.",
    };
  }
  return {
    content: `Đã liên kết <@${target}> với https://steamcommunity.com/profiles/${steam64Id}. Mọi người có thể xem bằng \`/steam user member:@user\`.`,
  };
}
