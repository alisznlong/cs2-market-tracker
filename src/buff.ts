import known from "./buff-finishes.json";
import { patternLink } from "./patterns.js";

// BUFF's unlock_style IDs belong to a goods page, not to a paint index.
type Tags = Record<string, number>;
const catalog: Record<string, Tags> = known;
const cache = new Map<string, { tags: Tags; until: number }>();
const normalize = (s: string) => s.toLowerCase().replace(/\s/g, "");
const goodsId = (link?: string) =>
  link?.match(/^https:\/\/buff\.163\.com\/goods\/(\d+)(?:[/?#]|$)/)?.[1];
let retryAfter = 0;

export function parseBuffTags(html: string): Tags {
  const result: Tags = {};
  for (const m of html.matchAll(
    /"category"\s*:\s*"unlock_style"\s*,\s*"id"\s*:\s*(\d+)\s*,\s*"name"\s*:\s*"([^"]+)"/g,
  )) {
    const key = normalize(m[2]);
    if (/^(ruby|sapphire|blackpearl|emerald|phase[1-4])$/.test(key))
      result[key] = Number(m[1]);
  }
  return result;
}

function lookup(id: string, phase: string) {
  const key = normalize(phase);
  const entry = cache.get(id);
  if (entry && entry.until <= Date.now()) cache.delete(id);
  return catalog[id]?.[key] ?? cache.get(id)?.tags[key];
}

export async function prepareBuffTags(
  rows: { link?: string; phase?: string }[],
) {
  const ids = new Set<string>();
  for (const { link, phase } of rows) {
    const id = goodsId(link);
    if (
      !phase ||
      !id ||
      lookup(id, phase) ||
      (cache.get(id)?.until ?? 0) > Date.now()
    )
      continue;
    ids.add(id);
  }
  // Bound cold lookups for large loadouts and back off across requests on 429.
  const queue = [...ids].slice(0, 8);
  const deadline = Date.now() + 4500;
  async function worker() {
    while (queue.length && Date.now() >= retryAfter && Date.now() < deadline) {
      const id = queue.shift()!;
      try {
        const response = await fetch("https://buff.163.com/goods/" + id, {
          redirect: "error",
          headers: { "Accept-Language": "en-US,en;q=0.9" },
          signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
          cf: {
            cacheEverything: true,
            cacheTtlByStatus: { "200-299": 86400, "400-599": 0 },
          },
        });
        if (response.status === 429)
          retryAfter =
            Date.now() +
            Math.max(60, Number(response.headers.get("Retry-After")) || 0) *
              1000;
        if (!response.ok) throw Error("BUFF unavailable");
        const tags = parseBuffTags(await response.text());
        cache.set(id, {
          tags,
          until: Date.now() + (Object.keys(tags).length ? 86400000 : 60000),
        });
      } catch {
        cache.set(id, { tags: {}, until: Date.now() + 60000 });
      }
    }
  }
  if (queue.length) await Promise.all([worker(), worker()]);
}

export function buildBuffLink(link?: string, phase?: string, seed?: number) {
  if (!phase) return patternLink(link, seed);
  const id = goodsId(link);
  const tag = id && lookup(id, phase);
  if (!tag || !link) return undefined;
  const url = new URL(link);
  const filters = new URLSearchParams(url.hash.slice(1));
  filters.set("tab", "selling");
  filters.set("tag_ids", String(tag));
  filters.set("page_num", "1");
  url.hash = filters.toString();
  return patternLink(url.toString(), seed);
}
