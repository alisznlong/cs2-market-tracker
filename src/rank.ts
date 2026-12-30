import type { Env } from "./types.js";
import { resolveSteam64Id } from "./steam.js";

// Minimal protobuf wire types used by Steam CM and CS2 GC.
type Bytes = Uint8Array;
const join = (...parts: Bytes[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
};
function uint(n: number) {
  const bytes = [];
  for (n >>>= 0; n >= 128; n >>>= 7) bytes.push((n & 127) | 128);
  return Uint8Array.of(...bytes, n);
}
export const num = (k: number, n: number) => join(uint(k * 8), uint(n));
export const bin = (k: number, b: Bytes) => join(uint(k * 8 + 2), uint(b.length), b);
const fixed = (k: number, n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return join(uint(k * 8 + 1), b);
};
const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.length);
function fields(b: Bytes) {
  let i = 0;
  const read = () => {
    let n = 0;
    for (let shift = 0; shift < 70 && i < b.length; shift += 7) {
      const v = b[i++];
      if (shift < 32) n |= (v & 127) << shift;
      if (v < 128) return n >>> 0;
    }
    throw Error("varint");
  };
  const numbers: Record<number, number> = {};
  const blobs: Record<number, Bytes[]> = {};
  while (i < b.length) {
    const tag = read(), key = tag >>> 3;
    switch (tag & 7) {
      case 0: numbers[key] = read(); break;
      case 1: i += 8; break;
      case 2: {
        const len = read();
        (blobs[key] ??= []).push(b.subarray(i, i + len));
        i += len;
        break;
      }
      case 5: i += 4; break;
      default: throw Error("wire");
    }
    if (i > b.length) throw Error("length");
  }
  return { numbers, blobs };
}
const mask = 0x80000000;
export function packet(type: number, head: Bytes, body: Bytes) {
  const prefix = new Uint8Array(8);
  view(prefix).setUint32(0, type | mask, true);
  view(prefix).setUint32(4, head.length, true);
  return join(prefix, head, body);
}
function unpack(b: Bytes) {
  const end = 8 + view(b).getUint32(4, true);
  if (end > b.length) throw Error("header");
  return { type: view(b).getUint32(0, true) & ~mask, head: b.subarray(8, end), body: b.subarray(end) };
}

// 9128 PlayersProfile -> MatchmakingGC2ClientHello -> PlayerRankingInfo.
export function premier(body: Bytes, account: number) {
  for (const entry of fields(body).blobs[2] ?? []) {
    const { numbers, blobs } = fields(entry);
    if (numbers[1] !== account) continue;
    for (const raw of [...(blobs[20] ?? []), ...(blobs[7] ?? [])]) {
      const rank = fields(raw).numbers;
      if (rank[6] === 11 && (!rank[1] || rank[1] === account) && rank[2] > 0) return rank[2];
    }
    return null;
  }
  return undefined;
}

async function connect() {
  const res = await fetch("https://api.steampowered.com/ISteamDirectory/GetCMListForConnect/v1/?cmtype=websockets&cellid=0", {
    signal: AbortSignal.timeout(3500),
  });
  const list = (await res.json<{response:{serverlist:{endpoint:string}[]}}>()).response.serverlist;
  // Only send a Steam credential to a TLS Steam CM. Never follow redirects.
  const hosts = list.filter(s => /^[a-z0-9-]+\.steamserver\.net:443$/i.test(s.endpoint));
  for (const { endpoint } of hosts.slice(0, 2)) {
    const reply = await fetch("https://" + endpoint + "/cmsocket/", {
      headers: { Upgrade: "websocket" }, redirect: "manual", signal: AbortSignal.timeout(3500),
    }).catch(() => null);
    if (reply?.webSocket) return reply.webSocket;
  }
  throw Error("CM");
}

const missing = "Chưa có phiên Steam cho /rank. Quản trị viên cần cấp phiên bằng QR.";
const base = 76561197960265728n;
export async function rankReply(input: string, env: Env) {
  const token = env.STEAM_REFRESH_TOKEN;
  if (!token) return { content: missing };
  const id = await resolveSteam64Id(input, env.STEAM_API_KEY ?? "").catch(() => null);
  if (!id || !/^7656119\d{10}$/.test(id) || BigInt(id) <= base || BigInt(id) > base + 4294967295n)
    return { content: "Không tìm thấy Steam64, vanity hoặc friend code này." };
  try {
    const claims = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (!/^7656119\d{10}$/.test(claims.sub) || !claims.aud?.includes("client") || claims.exp <= Date.now()/1000)
      return { content: missing };
    // Best-effort cooldown across invocations. No cached ratings.
    const key = "rank:cooldown";
    if (Number(await env.CATALOG_KV.get(key)) > Date.now())
      return { content: "Đang tra Premier. Vui lòng thử lại sau 30 giây." };
    await env.CATALOG_KV.put(key, String(Date.now()+30000), { expirationTtl: 60 });
    const socket = await connect();
    return { content: await query(socket, token, BigInt(claims.sub), id) };
  } catch {
    return { content: "Không mở được phiên Steam CM. Vui lòng kiểm tra kết nối và phiên Steam." };
  }
}

export function query(ws: WebSocket, token: string, owner: bigint, id: string): Promise<string> {
  const account = Number(BigInt(id) - base);
  return new Promise(resolve => {
    let done = false, session = 0, ready = false;
    let retry: ReturnType<typeof setInterval> | undefined;
    let reason = "Steam chưa phản hồi đăng nhập.";
    const timeout = setTimeout(() => finish(reason), 15000);
    function finish(message: string) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      clearInterval(retry);
      resolve(message);
      try { ws.close(1000); } catch {}
    }
    function send(type: number, body: Bytes) {
      const head = join(fixed(1, owner), num(2, session), type === 5452 ? num(3, 730) : new Uint8Array());
      ws.send(packet(type, head, body));
    }
    function gc(type: number, body: Bytes) {
      send(5452, join(num(1, 730), num(2, type | mask), bin(3, packet(type, new Uint8Array(), body))));
    }
    async function receive(bytes: Bytes, depth = 0): Promise<void> {
      if (done || depth > 2) return;
      // Steam Multi mixes protobuf and legacy messages (e.g. EMsg 798).
      // Legacy frames have no protobuf header length at offset 4.
      const wireType = view(bytes).getUint32(0, true);
      if (!(wireType & mask) || ![1, 751, 5453, 757].includes(wireType & ~mask)) return;
      const {type, head, body} = unpack(bytes);
      if (type === 1) {
        const multi = fields(body);
        let data = multi.blobs[2][0];
        if (multi.numbers[1]) {
          if (multi.numbers[1] > 4000000) throw Error("multi");
          const stream = new Response(data.slice().buffer).body!.pipeThrough(new DecompressionStream("gzip"));
          data = new Uint8Array(await new Response(stream).arrayBuffer());
        }
        for (let i = 0; i < data.length && !done;) {
          const len = view(data).getUint32(i, true);
          i += 4;
          await receive(data.subarray(i, i+len), depth+1);
          i += len;
        }
      } else if (type === 751) {
        const code = fields(body).numbers[1];
        if (code !== 1) return finish("Steam từ chối phiên đăng nhập (EResult " + code + ").");
        session = fields(head).numbers[2];
        reason = "Đã đăng nhập Steam nhưng CS2 GC chưa sẵn sàng.";
        send(742, bin(1, fixed(2, 730n)));
        retry = setInterval(() => {
          try { gc(4006, join(num(1, 2000244), num(3, 0), num(4, 0), num(9, 0))); }
          catch { finish(reason); }
        }, 1800);
      } else if (type === 5453) {
        const envelope = fields(body);
        if (envelope.numbers[1] !== 730) return;
        const gcType = envelope.numbers[2];
        if (!(gcType & mask) || ![4004, 9128].includes(gcType & ~mask)) return;
        const msg = unpack(envelope.blobs[3][0]);
        if (msg.type === 4004 && !ready) {
          ready = true;
          clearInterval(retry);
          reason = "GC chưa trả hồ sơ. Kiểm tra người chơi đã kết bạn với tài khoản tra cứu và đang mở CS2.";
          gc(9127, join(num(3, account), num(4, 32)));
        } else if (msg.type === 9128 && ready) {
          const rating = premier(msg.body, account);
          if (rating === undefined) return;
          const label = rating ? "**" + rating.toLocaleString("en-US") + "**" : "GC không cung cấp điểm Premier";
          finish("### Premier • " + label + "\n[" + id + "](https://steamcommunity.com/profiles/" + id + ") • CS2 GC • <t:" + Math.floor(Date.now()/1000) + ":T>");
        }
      } else if (type === 757) finish("Steam đã ngắt phiên tra cứu.");
    }
    let queue = Promise.resolve();
    ws.addEventListener("message", e => {
      queue = queue.then(() => receive(new Uint8Array(e.data as ArrayBuffer))).catch(() => finish("Không đọc được phản hồi Steam GC."));
    });
    ws.addEventListener("error", () => finish(reason));
    ws.addEventListener("close", () => finish(reason));
    try {
      ws.accept();
      send(9805, num(1, 65580));
      send(5514, join(num(1, 65580), bin(6, new TextEncoder().encode("english")), num(7, 20), num(8, 1), num(102, 1), bin(108, new TextEncoder().encode(token))));
    } catch { finish(reason); }
  });
}
