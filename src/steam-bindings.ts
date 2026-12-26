import type { Env } from "./types.js";
import { fetchSteamSummary, resolveSteam64Id } from "./steam.js";

// Mirror migration 0003 for databases provisioned through the D1 Console.
export const steamSchema = `CREATE TABLE IF NOT EXISTS steam_bindings (
  discord_id TEXT PRIMARY KEY NOT NULL,
  steam64_id TEXT NOT NULL,
  bound_by TEXT NOT NULL
);`;
const initialized = new WeakSet<D1Database>();
async function bindings(db: D1Database) {
  if (!initialized.has(db)) {
    await db.prepare(steamSchema).run();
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
  const notice =
    command === "steam" &&
    !player &&
    user !== actor &&
    /^\d+$/.test(actor) &&
    /^\d+$/.test(user)
      ? {
          content: `<@${user}>, <@${actor}> vừa tra hồ sơ Steam của bạn.`,
          allowed_mentions: { parse: [], users: [user] },
        }
      : undefined;
  return { actor, player, user, notice };
}

type SteamResult = { content: string } | { steam64Id: string };
export async function steamRequest(
  env: Env,
  command: string,
  actor: string,
  player: string,
  user: string,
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
    const removal = user
      ? db.prepare("DELETE FROM steam_bindings WHERE discord_id=?").bind(target)
      : db
          .prepare(
            "DELETE FROM steam_bindings WHERE discord_id=? AND bound_by=?",
          )
          .bind(actor, actor);
    const result = await removal.run();
    if (result.meta.changes)
      return { content: `Đã gỡ liên kết Steam của <@${target}>.` };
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
            ? "Bạn chưa liên kết Steam. Dùng `/steam-bind` trước nhé."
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
      "INSERT INTO steam_bindings(discord_id,steam64_id,bound_by) VALUES (?,?,?) ON CONFLICT(discord_id) DO NOTHING",
    )
    .bind(target, steam64Id, actor)
    .run();
  if (!result.meta.changes)
    return {
      content:
        "Đã có liên kết Steam. Hãy gỡ liên kết cũ bằng `/steam-unbind` trước khi đổi.",
    };
  return {
    content: `Đã liên kết <@${target}> với https://steamcommunity.com/profiles/${steam64Id}. Mọi người có thể xem bằng \`/steam user member:@user\`.`,
  };
}
