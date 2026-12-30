import { proBucket } from "../src/pro-index.js";

const data = "https://raw.githubusercontent.com/unicbm/CS2-pro-steamid-lib/main/src/cs2_pro_steamid_lib/data/players";
const valve = "ValveSoftware/counter-strike_regional_standings";

async function read(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error("Pro data unavailable: " + res.status);
  return res.text();
}

export async function buildProIndex() {
  const year = new Date().getUTCFullYear();
  const listings = await Promise.all([year, year-1].map(async y => {
    const res = await fetch(`https://api.github.com/repos/${valve}/contents/live/${y}`);
    if (res.status === 404) return [];
    if (!res.ok) throw Error("Valve listing unavailable");
    return await res.json() as {path:string}[];
  }));
  const path = listings.flat().map(f => f.path).filter(p =>
    /^live\/\d{4}\/standings_global_\d{4}_\d{2}_\d{2}\.md$/.test(p)).sort().at(-1);
  if (!path) throw Error("Missing Valve standings");
  const [table, records, extra] = await Promise.all([
    read(`https://raw.githubusercontent.com/${valve}/main/${path}`),
    read(data+"/liquipedia.jsonl"), read(data+"/donk-2007.json"),
  ]);
  const teams = new Map<string,string[]>();
  for (const line of table.split("\n")) {
    const [,rank,,team,roster] = line.split("|").map(s=>s.trim());
    if (!/^\d+$/.test(rank) || !team || !roster) continue;
    for (const name of roster.split(",")) {
      const key = name.trim().toLowerCase();
      teams.set(key,[...(teams.get(key) ?? []),team]);
    }
  }
  const players = [...records.trim().split("\n").map(s=>JSON.parse(s)),JSON.parse(extra)];
  const counts = new Map<string,number>();
  for (const p of players) {
    const key = p.identity.handle.toLowerCase();
    counts.set(key,(counts.get(key) ?? 0)+1);
  }
  const buckets = Array.from({length:10},()=>({} as Record<string,unknown>));
  for (const p of players) {
    const nickname = p.identity.handle;
    const key = nickname.toLowerCase();
    const roster = teams.get(key);
    const faceit = p.external_ids?.faceitdb || p.external_ids?.faceit;
    if (!/^7656119\d{10}$/.test(p.steamid64) || !faceit || counts.get(key)!==1 || roster?.length!==1) continue;
    const source = p.sources.find((s:{kind:string}) => s.kind==="liquipedia-mediawiki-revision");
    if (source && !/^https:\/\/liquipedia\.net\/counterstrike\/index\.php\?title=[^\s()]+&oldid=\d+$/.test(source.url)) continue;
    buckets[Number(p.steamid64.slice(-1))][p.steamid64] = {
      nickname, team:roster[0], faceit, path, source:source?.url, notes:source?.notes,
      wikiTitle: p.external_ids.liquipedia_title || p.external_ids.liquipedia,
    };
  }
  const count = buckets.reduce((n,b)=>n+Object.keys(b).length,0);
  if (count < 50) throw Error("Incomplete pro index");
  console.log("Valve roster",path,"matched profiles",count);
  return buckets.map((bucket,i)=>({key:proBucket(String(i)),value:JSON.stringify(bucket),expiration_ttl:2592000}));
}
