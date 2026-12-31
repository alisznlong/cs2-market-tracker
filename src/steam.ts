import { fetchLivePremier } from "./rank.js";
import { badge, liquipediaUrl, socialLinks, type Verification } from "./steam-badges.js";
import { formatPremierRating } from "./premier.js";
import { currentSession } from "./steam-renew.js";
import { decodeFriendCode, encodeFriendCode } from "./friendcode.js";
import type { Env } from "./types.js";

const STEAM_API_BASE = "https://api.steampowered.com";
const LEETIFY_API_BASE = "https://api-public.cs-prod.leetify.com";
const FACEIT_API_BASE = "https://open.faceit.com/data/v4";
const CSSTAT_API_BASE = "https://api.csst.at";

interface SteamPlayerSummary {
  steamid: string;
  personaname: string;
  profileurl: string;
  avatarfull?: string;
  timecreated?: number;
  communityvisibilitystate?: number;
}

interface SteamPlayerBans {
  CommunityBanned: boolean;
  VACBanned: boolean;
  NumberOfVACBans: number;
  DaysSinceLastBan: number;
  NumberOfGameBans: number;
  EconomyBan: string;
}

interface LeetifyProfile {
  name?: string;
  winrate?: number;
  total_matches?: number;
  ranks?: {
    leetify?: number | null;
    premier?: number | null;
    faceit?: number | null;
    faceit_elo?: number | null;
  };
  rating?: {
    aim?: number;
    positioning?: number;
    utility?: number;
  };
  stats?: {
    accuracy_head?: number;
    reaction_time_ms?: number;
    preaim?: number;
  };
}

interface FaceitPlayer {
  player_id: string;
  nickname: string;
  country?: string;
  faceit_url?: string;
  games?: {
    cs2?: {
      region?: string;
      skill_level?: number;
      faceit_elo?: number;
    };
  };
}

interface FaceitStats {
  lifetime?: {
    Matches?: string;
    "Win Rate %"?: string;
    "Average K/D Ratio"?: string;
    "Average Headshots %"?: string;
  };
}

interface CsstGameCoordinator {
  player_level?: number;
  player_cur_xp?: number;
  commendations?: {
    friendly?: number;
    leader?: number;
    teaching?: number;
  };
}

interface CstrackerStatMetric {
  value: number;
  sus_factor?: string;
}

interface CsstCstracker {
  trust_rating?: {
    score?: number;
  };
  telemetry?: {
    match_count?: number;
    stats?: {
      spotting_to_damage_ms?: CstrackerStatMetric;
      crosshair_placement_degrees?: CstrackerStatMetric;
      kd_ratio?: CstrackerStatMetric;
      average_hltv_rating_2?: CstrackerStatMetric;
      adr?: CstrackerStatMetric;
      kast_percent?: CstrackerStatMetric;
      accuracy_within_vision_cone_percent?: CstrackerStatMetric;
      average_afk_duration_seconds_per_match?: CstrackerStatMetric;
      average_team_damage_per_match?: CstrackerStatMetric;
      vaclive_count?: CstrackerStatMetric;
    };
  };
}

export interface PlayerLookupResult {
  inventory?: string;
  pro?: import("./pro-index.js").ProInfo;
  livePremier: number | null;
  gcFriend: boolean;
  steam64Id: string;
  summary: SteamPlayerSummary | null;
  bans: SteamPlayerBans | null;
  cs2Hours: number | null;
  leetify: LeetifyProfile | null;
  faceit: {
    player: FaceitPlayer;
    stats: FaceitStats | null;
  } | null;
  gc: CsstGameCoordinator | null;
  cstracker: CsstCstracker | null;
  cstrackerStatus?: number;
}

export async function resolveSteam64Id(
  input: string,
  steamApiKey: string,
): Promise<string | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Direct Steam64 ID
  if (/^7656119\d{10}$/.test(trimmed)) {
    return trimmed;
  }

  // 2. CS2 Friend Code (XXXXX-XXXX)
  const fromFriendCode = decodeFriendCode(trimmed);
  if (fromFriendCode) {
    return fromFriendCode;
  }

  // 3. Profile URL with Steam64 ID
  const profileMatch = trimmed.match(
    /steamcommunity\.com\/profiles\/(7656119\d{10})/i,
  );
  if (profileMatch) {
    return profileMatch[1];
  }

  // 3. Vanity URL or raw custom ID
  const idMatch = trimmed.match(/steamcommunity\.com\/id\/([^/?#\s]+)/i);
  const vanity = idMatch ? idMatch[1] : trimmed.replace(/^@/, "");

  const url = `${STEAM_API_BASE}/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(steamApiKey)}&vanityurl=${encodeURIComponent(vanity)}`;
  const res = await fetch(url);
  if (!res.ok) return null;

  const data = (await res.json()) as {
    response?: { success?: number; steamid?: string };
  };
  if (data.response?.success === 1 && data.response.steamid) {
    return data.response.steamid;
  }

  return null;
}

export async function fetchSteamSummary(
  steam64Id: string,
  apiKey: string,
): Promise<SteamPlayerSummary | null> {
  const url = `${STEAM_API_BASE}/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(apiKey)}&steamids=${steam64Id}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    response?: { players?: SteamPlayerSummary[] };
  };
  return data.response?.players?.[0] ?? null;
}

async function fetchSteamBans(
  steam64Id: string,
  apiKey: string,
): Promise<SteamPlayerBans | null> {
  const url = `${STEAM_API_BASE}/ISteamUser/GetPlayerBans/v1/?key=${encodeURIComponent(apiKey)}&steamids=${steam64Id}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as { players?: SteamPlayerBans[] };
  return data.players?.[0] ?? null;
}

async function fetchCs2Hours(
  steam64Id: string,
  apiKey: string,
): Promise<number | null> {
  const url = `${STEAM_API_BASE}/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}&steamid=${steam64Id}&include_appinfo=0&appids_filter[0]=730`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    response?: { games?: Array<{ appid: number; playtime_forever?: number }> };
  };
  const cs2 = data.response?.games?.find((g) => g.appid === 730);
  if (!cs2 || typeof cs2.playtime_forever !== "number" || cs2.playtime_forever <= 0) return null;
  if (cs2.playtime_forever < 60) return cs2.playtime_forever / 60;
  return Math.round(cs2.playtime_forever / 60);
}

async function fetchLeetifyProfile(
  steam64Id: string,
  apiKey: string,
): Promise<LeetifyProfile | null> {
  const url = `${LEETIFY_API_BASE}/v3/profile?steam64_id=${steam64Id}`;
  const res = await fetch(url, {
    headers: {
      _leetify_key: apiKey,
      Accept: "application/json",
    },
  });
  if (!res.ok) return null;
  return (await res.json()) as LeetifyProfile;
}

async function fetchFaceitProfile(
  steam64Id: string,
  apiKey: string,
): Promise<{ player: FaceitPlayer; stats: FaceitStats | null } | null> {
  const playerUrl = `${FACEIT_API_BASE}/players?game=cs2&game_player_id=${steam64Id}`;
  const playerRes = await fetch(playerUrl, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });
  if (!playerRes.ok) return null;

  const player = (await playerRes.json()) as FaceitPlayer;
  if (!player?.player_id) return null;

  let stats: FaceitStats | null = null;
  try {
    const statsRes = await fetch(
      `${FACEIT_API_BASE}/players/${player.player_id}/stats/cs2`,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      },
    );
    if (statsRes.ok) {
      stats = (await statsRes.json()) as FaceitStats;
    }
  } catch {
    // Stats optional
  }

  return { player, stats };
}

async function fetchCsstGameCoordinator(
  steam64Id: string,
  apiKey: string,
): Promise<CsstGameCoordinator | null> {
  const res = await fetch(`${CSSTAT_API_BASE}/${steam64Id}/game-coordinator`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "User-Agent": "cs2-market-discord-bot/1.0",
    },
  });
  if (!res.ok) {
    console.warn(`csst.at game-coordinator ${steam64Id}: ${res.status}`);
    return null;
  }
  return (await res.json()) as CsstGameCoordinator;
}

async function fetchCsstCstracker(
  steam64Id: string,
  apiKey: string,
): Promise<{ data: CsstCstracker | null; status: number }> {
  const res = await fetch(`${CSSTAT_API_BASE}/${steam64Id}/cstracker`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "User-Agent": "cs2-market-discord-bot/1.0",
    },
  });
  if (!res.ok) {
    console.warn(`csst.at cstracker ${steam64Id}: ${res.status}`);
    return { data: null, status: res.status };
  }
  return { data: (await res.json()) as CsstCstracker, status: res.status };
}

export async function lookupSteamPlayer(
  steam64Id: string,
  env: Env,
): Promise<PlayerLookupResult> {
  // Start GC first. Leetify also supplies independent profile stats.
  const token = await currentSession(env).catch(() => env.STEAM_REFRESH_TOKEN);
  const [liveRes, summaryRes, bansRes, hoursRes, leetifyRes, faceitRes, gcRes, cstrackerRes] =
    await Promise.allSettled([
      fetchLivePremier(steam64Id, env, token),
      env.STEAM_API_KEY
        ? fetchSteamSummary(steam64Id, env.STEAM_API_KEY)
        : Promise.resolve(null),
      env.STEAM_API_KEY
        ? fetchSteamBans(steam64Id, env.STEAM_API_KEY)
        : Promise.resolve(null),
      env.STEAM_API_KEY
        ? fetchCs2Hours(steam64Id, env.STEAM_API_KEY)
        : Promise.resolve(null),
      env.LEETIFY_API_KEY
        ? fetchLeetifyProfile(steam64Id, env.LEETIFY_API_KEY)
        : Promise.resolve(null),
      env.FACEIT_API_KEY
        ? fetchFaceitProfile(steam64Id, env.FACEIT_API_KEY)
        : Promise.resolve(null),
      env.CSSTAT_API_KEY
        ? fetchCsstGameCoordinator(steam64Id, env.CSSTAT_API_KEY)
        : Promise.resolve(null),
      env.CSSTAT_API_KEY
        ? fetchCsstCstracker(steam64Id, env.CSSTAT_API_KEY)
        : Promise.resolve({ data: null, status: 0 }),
    ]);

  const ctResult =
    cstrackerRes.status === "fulfilled"
      ? cstrackerRes.value
      : { data: null, status: 500 };

  return {
    steam64Id,
    livePremier: liveRes.status === "fulfilled" ? liveRes.value?.rating ?? null : null,
    gcFriend: liveRes.status === "fulfilled" && !!liveRes.value?.isFriend,
    summary: summaryRes.status === "fulfilled" ? summaryRes.value : null,
    bans: bansRes.status === "fulfilled" ? bansRes.value : null,
    cs2Hours: hoursRes.status === "fulfilled" ? hoursRes.value : null,
    leetify: leetifyRes.status === "fulfilled" ? leetifyRes.value : null,
    faceit: faceitRes.status === "fulfilled" ? faceitRes.value : null,
    gc: gcRes.status === "fulfilled" ? gcRes.value : null,
    cstracker: ctResult.data,
    cstrackerStatus: ctResult.status,
  };
}

function formatBanStatus(bans: SteamPlayerBans | null): string {
  if (!bans) return "Không rõ";
  const flags: string[] = [];
  if (bans.VACBanned || bans.NumberOfVACBans > 0) {
    flags.push(`VAC (${bans.NumberOfVACBans})`);
  }
  if (bans.NumberOfGameBans > 0) {
    flags.push(`Game Ban (${bans.NumberOfGameBans})`);
  }
  if (bans.CommunityBanned) {
    flags.push("Community Ban");
  }
  if (bans.EconomyBan && bans.EconomyBan !== "none") {
    flags.push(`Trade Ban (${bans.EconomyBan})`);
  }
  if (flags.length === 0) return "✅Không có ban";
  const days =
    bans.DaysSinceLastBan > 0 ? ` — ${bans.DaysSinceLastBan} ngày trước` : "";
  return `❌Có ban — **${flags.join(", ")}**${days}`;
}

const STEAM_EMOJI = "<:steam:1588010620425605312>";
const OWNER_BADGE = "<:steam_owner_gold:1587942401744441508>";
const CSSTAT_EMOJI = "<:csst_at:1588012980547887275>";
const CSREP_EMOJI = "<:csrep:1588020541305004093>";
const CSSTATS_EMOJI = "<:csstats_gg:1588012983542612131>";
const CSTRACKER_EMOJI = "<:cstracker:1588011289500717086>";
const FACEIT_EMOJI = "<:faceit:1584448779099312170>";
const LEETIFY_EMOJI = "<:leetify:1584448781867548763>";
const CS2_EMOJI = "<:cs2:1584451644085637241>";
const FRIENDLY_EMOJI = "<:friendly:1584451262542389299>";
const LEADER_EMOJI = "<:leader:1584451295711072438>";
const TEACHER_EMOJI = "<:teacher:1584451298030522501>";

const FACEIT_LEVEL_EMOJIS: Record<number, string> = {
  1: "<:faceit1:1584447063549157507>",
  2: "<:faceit2:1584447065843306557>",
  3: "<:faceit3:1584447068020408460>",
  4: "<:faceit4:1584447070339858573>",
  5: "<:faceit5:1584447072579620914>",
  6: "<:faceit6:1584447074957529169>",
  7: "<:faceit7:1584447077314990191>",
  8: "<:faceit8:1584447079432986654>",
  9: "<:faceit9:1584447081844834364>",
  10: "<:faceit10:1584447083874623528>",
};

function formatSusTag(sus?: string): string {
  if (sus === "red") return " 🔴";
  if (sus === "orange") return " 🟠";
  return "";
}

export function premierHint(gcSteamId: string | undefined, friendWithLiveRating: boolean) {
  if (!gcSteamId || !/^7656119\d{10}$/.test(gcSteamId) || friendWithLiveRating) return "";
  return `-# Để tra rank Premier theo thời gian thực, vui lòng kết bạn Steam với tài khoản [này](https://steamcommunity.com/profiles/${gcSteamId}). Với tài khoản chưa kết bạn, bot sẽ lấy dữ liệu từ Leetify.`;
}

export function buildSteamEmbed(result: PlayerLookupResult, gcSteamId?: string, ownerSteamId?: string, verification?: Verification | null) {
  const { steam64Id, summary, bans, cs2Hours, leetify, faceit, gc, cstracker } =
    result;
  const hasBan = Boolean(
    bans &&
      (bans.VACBanned ||
        bans.NumberOfVACBans > 0 ||
        bans.NumberOfGameBans > 0 ||
        bans.CommunityBanned ||
        (bans.EconomyBan && bans.EconomyBan !== "none")),
  );

  const color = hasBan ? 0xef4444 : 0x22c55e;
  const verified = verification?.steam_id === steam64Id && steam64Id !== ownerSteamId ? verification : null;
  const pro = steam64Id !== ownerSteamId && (!verified || verified.role === "Pro" || verified.role === "Semi-pro")
    ? result.pro
    : undefined;
  const playerName =
    pro?.nickname || verified?.display_name || summary?.personaname || leetify?.name || faceit?.player.nickname || steam64Id;
  const profileUrl =
    summary?.profileurl || `https://steamcommunity.com/profiles/${steam64Id}`;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];

  // 1. Steam info
  const friendCode = encodeFriendCode(steam64Id);
  const linkName = playerName.replace(/\s+/g, " ").trim().toUpperCase()
    .replace(/[\\[\]*_`~|<>]/g, "\\$&") || steam64Id;
  const team = pro?.team?.replace(/\s+/g, " ").trim().replace(/[\\[\]*_`~|<>]/g, "\\$&");
  const wiki = liquipediaUrl(verified?.liquipedia) || pro?.liquipedia;
  const proTier = pro?.tier ?? "Pro";
  const roleLabel = steam64Id === ownerSteamId ? ` • Bot owner ${OWNER_BADGE}`
    : verified ? ` • ${verified.role} ${badge(verified.role)}` : pro ? ` • ${proTier} ${badge(proTier)}` : "";
  const faceitUrl = faceit?.player.faceit_url?.replace("{lang}", "en") ||
    (faceit?.player.nickname ? `https://www.faceit.com/en/players/${encodeURIComponent(faceit.player.nickname)}` : null);
  const links = [
    `${CSSTATS_EMOJI} [CSStats.gg](https://csstats.gg/player/${steam64Id})`,
    `${LEETIFY_EMOJI} [Leetify](https://leetify.com/app/profile/${steam64Id})`,
    `${CSREP_EMOJI} [CSRep (csteam)](https://csrep.gg/player/${steam64Id})`,
    `${CSSTAT_EMOJI} [csst.at (.rip)](https://csst.at/profile/${steam64Id})`,
    `${CSTRACKER_EMOJI} [cstracker](https://cstracker.gg/players/${steam64Id})`,
  ];
  if (faceitUrl) links.unshift(`${FACEIT_EMOJI} [FACEIT](${faceitUrl})`);
  const isProOrSemi = steam64Id !== ownerSteamId && (verified?.role === "Pro" || verified?.role === "Semi-pro" || Boolean(pro));
  const teamSuffix = isProOrSemi && team ? ` (${team})` : "";
  const steamLines: string[] = [
    `### ${STEAM_EMOJI} **[${linkName}](${profileUrl})**${teamSuffix}${roleLabel}${wiki ? " • [Liquipedia](" + wiki + ")" : ""}`,
    ...(verified ? socialLinks(verified) : []),
    links.join(" • "),
    "",
    `• Steam64: \`${steam64Id}\``,
  ];
  if (summary?.timecreated) {
    const createdDate = new Date(summary.timecreated * 1000)
      .toISOString()
      .slice(0, 10).split("-").reverse().join("/");
    steamLines.push(`• Ngày tạo: **${createdDate}**`);
  }
  const playtime = cs2Hours === null || cs2Hours <= 0 ? "đã ẩn"
    : cs2Hours < 1 ? "dưới 1 giờ" : `${cs2Hours.toLocaleString("en-US")} giờ`;
  steamLines.push(`• Giờ chơi CS2: **${playtime}**`);
  steamLines.push(`• Trạng thái: ${formatBanStatus(bans)}`, "\u200b");

  // 2. CS2 + CSTracker (2 cột ngang hàng)
  const cs2Lines: string[] = [`${CS2_EMOJI} **CS2**`];
  const rating = result.livePremier ?? leetify?.ranks?.premier;
  if (rating != null && Number.isFinite(rating) && rating > 0) {
    const source = result.livePremier != null ? "live" : "Leetify";
    cs2Lines.push(`• Premier: **${formatPremierRating(rating)}** (${source})`);
  } else {
    cs2Lines.push("• Premier: Unknown (chưa đăng kí hoặc private Leetify)");
  }
  cs2Lines.push(`• Friend code: \`${friendCode}\``);
  if (gc?.player_level != null) {
    const levelText =
      gc.player_level === 0
        ? "**Non-prime/Không chơi CS2**"
        : `**${gc.player_level}**`;
    cs2Lines.push(`• XP Level: ${levelText}`);
  }
  if (result.inventory) cs2Lines.push(`• Inventory value: ${result.inventory}`);
  if (gc?.commendations) {
    const f = gc.commendations.friendly ?? 0;
    const l = gc.commendations.leader ?? 0;
    const t = gc.commendations.teaching ?? 0;
    cs2Lines.push(
      `• Commendations\n**${f}** ${FRIENDLY_EMOJI}  **${l}** ${LEADER_EMOJI}  **${t}** ${TEACHER_EMOJI}`,
    );
  }

  const hint = premierHint(gcSteamId, result.gcFriend && (result.livePremier ?? 0) > 0);
  if (hint) cs2Lines.push(hint);

  fields.push({
    name: "\u200b",
    value: cs2Lines.join("\n"),
    inline: true,
  });

  const trackerHeading = `${CSTRACKER_EMOJI} [**CSTracker**](https://cstracker.gg/players/${steam64Id})`;
  const ctStats = cstracker?.telemetry?.stats;
  if (cstracker && (cstracker.trust_rating || ctStats)) {
    const ctLines: string[] = [
      `${trackerHeading}${cstracker.telemetry?.match_count ? ` (${cstracker.telemetry.match_count} trận)` : ""}`,
    ];

    const line1Parts: string[] = [];
    if (cstracker.trust_rating?.score != null) {
      line1Parts.push(
        `Trust Score: **${Math.round(cstracker.trust_rating.score)}%**`,
      );
    }
    if (ctStats?.vaclive_count != null) {
      line1Parts.push(
        `VAC Live: **${Math.round(ctStats.vaclive_count.value)}**${formatSusTag(ctStats.vaclive_count.sus_factor)}`,
      );
    }
    if (line1Parts.length > 0) {
      ctLines.push(`• ${line1Parts.join(" | ")}`);
    }
    if (cstracker.trust_rating?.score != null) {
      ctLines.push("-# Đây là điểm tin cậy do website tự đánh giá, không phải chỉ số Trust Factor trong game. Trust Factor không thể tra cứu chỉ số cụ thể.");
    }

    const line2Parts: string[] = [];
    if (ctStats?.kd_ratio) {
      line2Parts.push(
        `K/D: **${ctStats.kd_ratio.value.toFixed(2)}**${formatSusTag(ctStats.kd_ratio.sus_factor)}`,
      );
    }
    if (ctStats?.adr) {
      line2Parts.push(
        `ADR: **${Math.round(ctStats.adr.value)}**${formatSusTag(ctStats.adr.sus_factor)}`,
      );
    }
    if (line2Parts.length > 0) {
      ctLines.push(`• ${line2Parts.join(" | ")}`);
    }

    const line3Parts: string[] = [];
    if (ctStats?.crosshair_placement_degrees) {
      line3Parts.push(
        `Preaim: **${ctStats.crosshair_placement_degrees.value.toFixed(2)}°**${formatSusTag(ctStats.crosshair_placement_degrees.sus_factor)}`,
      );
    }
    if (ctStats?.spotting_to_damage_ms) {
      line3Parts.push(
        `TTD: **${Math.round(ctStats.spotting_to_damage_ms.value)}ms**${formatSusTag(ctStats.spotting_to_damage_ms.sus_factor)}`,
      );
    }
    if (ctStats?.accuracy_within_vision_cone_percent) {
      line3Parts.push(
        `Accuracy: **${ctStats.accuracy_within_vision_cone_percent.value.toFixed(1)}%**${formatSusTag(ctStats.accuracy_within_vision_cone_percent.sus_factor)}`,
      );
    }
    if (line3Parts.length > 0) {
      ctLines.push(`• ${line3Parts.join(" | ")}`);
    }

    const line4Parts: string[] = [];
    if (ctStats?.average_afk_duration_seconds_per_match) {
      line4Parts.push(
        `AFK: **${Math.round(ctStats.average_afk_duration_seconds_per_match.value)}s**${formatSusTag(ctStats.average_afk_duration_seconds_per_match.sus_factor)}`,
      );
    }
    if (ctStats?.average_team_damage_per_match) {
      line4Parts.push(
        `Team damage: **${Math.round(ctStats.average_team_damage_per_match.value)}**${formatSusTag(ctStats.average_team_damage_per_match.sus_factor)}`,
      );
    }
    if (line4Parts.length > 0) {
      ctLines.push(`• ${line4Parts.join(" | ")}`);
    }

    fields.push({
      name: "\u200b",
      value: ctLines.join("\n"),
      inline: true,
    });
  } else {
    const reason =
      result.cstrackerStatus === 404
        ? "Chưa có trận nào được phân tích trên CSTracker."
        : result.cstrackerStatus === 403
          ? "Profile ẩn hoặc bị giới hạn trên CSTracker."
          : result.cstrackerStatus && result.cstrackerStatus >= 400
            ? `Không lấy được dữ liệu (HTTP ${result.cstrackerStatus}).`
            : "Chưa có dữ liệu trên CSTracker.";
    fields.push({
      name: "\u200b",
      value: `${trackerHeading}\n${reason}`,
      inline: true,
    });
  }

  // Ngắt dòng giữ đúng 2 cột trên (CS2 | CSTracker) và 2 cột dưới (Faceit | Leetify)
  fields.push({
    name: "\u200b",
    value: "\u200b",
    inline: false,
  });

  // 3. Faceit info
  if (faceit?.player && faceitUrl) {
    const cs2 = faceit.player.games?.cs2;
    const lt = faceit.stats?.lifetime;

    const faceitLines: string[] = [
      `${FACEIT_EMOJI} **FACEIT:** [${faceit.player.nickname}](${faceitUrl})`,
    ];
    if (cs2?.skill_level != null) {
      const levelDisplay =
        FACEIT_LEVEL_EMOJIS[cs2.skill_level] ?? `**${cs2.skill_level}**`;
      const eloStr = cs2.faceit_elo != null ? ` (${cs2.faceit_elo} Elo)` : "";
      const regionStr = cs2.region ? ` • ${cs2.region}` : "";
      faceitLines.push(`• Level: ${levelDisplay}${eloStr}${regionStr}`);
    }
    if (lt) {
      if (lt.Matches) faceitLines.push(`• Matches: **${lt.Matches}**`);
      if (lt["Win Rate %"]) faceitLines.push(`• Winrate: **${lt["Win Rate %"]}%**`);
      if (lt["Average K/D Ratio"]) {
        const hs = lt["Average Headshots %"] ? ` • HS: **${lt["Average Headshots %"]}%**` : "";
        faceitLines.push(`• K/D: **${lt["Average K/D Ratio"]}**${hs}`);
      }
    }

    fields.push({
      name: "\u200b",
      value: faceitLines.join("\n"),
      inline: true,
    });
  } else {
    fields.push({
      name: "\u200b",
      value: `${FACEIT_EMOJI} **FACEIT**\nChưa liên kết hoặc không có dữ liệu.`,
      inline: true,
    });
  }

  // 4. Leetify info
  if (leetify && (leetify.ranks || leetify.rating)) {
    const lLines: string[] = [
      `${LEETIFY_EMOJI} [**Leetify**](https://leetify.com/app/profile/${steam64Id})`,
    ];
    if (leetify.ranks?.leetify != null) {
      const lr = leetify.ranks.leetify;
      lLines.push(`• Leetify Rating: **${lr > 0 ? `+${lr.toFixed(2)}` : lr.toFixed(2)}**`);
    }
    if (typeof leetify.winrate === "number") {
      const matchesStr = leetify.total_matches ? ` (${leetify.total_matches} trận)` : "";
      lLines.push(`• Winrate: **${(leetify.winrate * 100).toFixed(1)}%**${matchesStr}`);
    }
    if (leetify.rating?.aim != null) {
      lLines.push(
        `• Aim / Pos / Util: **${Math.round(leetify.rating.aim)}** / **${Math.round(leetify.rating.positioning ?? 0)}** / **${Math.round(leetify.rating.utility ?? 0)}**`,
      );
    }
    if (leetify.stats?.accuracy_head != null || leetify.stats?.reaction_time_ms != null) {
      const parts: string[] = [];
      if (leetify.stats.accuracy_head != null) {
        parts.push(`HS: **${leetify.stats.accuracy_head.toFixed(1)}%**`);
      }
      if (leetify.stats.reaction_time_ms != null) {
        parts.push(`TTD: **${Math.round(leetify.stats.reaction_time_ms)}ms**`);
      }
      if (parts.length > 0) lLines.push(`• ${parts.join(" • ")}`);
    }

    fields.push({
      name: "\u200b",
      value: lLines.join("\n"),
      inline: true,
    });
  } else {
    fields.push({
      name: "\u200b",
      value: `${LEETIFY_EMOJI} **Leetify**\nProfile ẩn hoặc chưa có dữ liệu Leetify.`,
      inline: true,
    });
  }

  return {
    description: steamLines.join("\n"),
    color,
    thumbnail: summary?.avatarfull ? { url: summary.avatarfull } : undefined,
    fields,
    timestamp: new Date().toISOString(),
  };
}
