export const roles = ["Pro", "Semi-pro", "Content creator", "VIP"] as const;
export const platforms = [
  ["tt", "TikTok", "https://www.tiktok.com/@", "<:social_tiktok:1587948047424294974>"],
  ["yt", "YouTube", "https://www.youtube.com/@", "<:social_youtube:1587948044580561118>"],
  ["fb", "Facebook", "https://www.facebook.com/", "<:social_facebook:1587948050381545682>"],
  ["tw", "Twitch", "https://www.twitch.tv/", "<:social_twitch:1587948053107581050>"],
] as const;

export interface Verification {
  steam_id: string;
  display_name: string;
  role: typeof roles[number];
  platforms: string;
  revision: string;
  liquipedia?: string | null;
}

export function liquipediaUrl(title?: string | null) {
  if (!title?.trim() || /[:#?]|^\.{1,2}$/.test(title.trim())) return;
  const slug = encodeURIComponent(title.trim().replace(/ /g, "_")).replaceAll("(", "%28").replaceAll(")", "%29");
  return "https://liquipedia.net/counterstrike/" + slug;
}

export function badge(role: Verification["role"]) {
  return role === "VIP" ? "<:steam_orange:1587948042168959137>" : "<:steam_blue:1587948039153258558>";
}

export function socialLinks(row: Verification) {
  if (row.role !== "Content creator") return [];
  const handles = JSON.parse(row.platforms);
  return platforms.flatMap(([key,, base, icon]) => {
    const handle = handles[key];
    if (!handle) return [];
    const url = key === "fb" && /^\d+$/.test(handle)
      ? `https://www.facebook.com/profile.php?id=${handle}` : base + encodeURIComponent(handle);
    return [`${icon} [${handle.replaceAll("_", "\\_")}](${url})`];
  });
}
