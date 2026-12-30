import type { Env } from "./types.js";

import { bin, connect, fields, fixed, join, mask, num, packet, unpack, view, visitMulti } from "./steam-cm.js";
import { notifyOwner, requiresLogin, sessionClaims } from "./steam-renew.js";
export { bin, num, packet } from "./steam-cm.js";
type Bytes = Uint8Array;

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

const base = 76561197960265728n;
export async function fetchLivePremier(id: string, env: Env, token = env.STEAM_REFRESH_TOKEN): Promise<number | null> {
  if (!id || !/^7656119\d{10}$/.test(id) || BigInt(id) <= base || BigInt(id) > base + 4294967295n)
    return null;
  try {
    const claims = sessionClaims(token);
    if (!claims) {
      await notifyOwner(env, "invalid");
      return null;
    }
    const socket = await connect();
    let invalid = false;
    const rating = await query(socket, token!, BigInt(claims.sub), id, () => { invalid = true; });
    if (invalid) await notifyOwner(env, "invalid");
    return rating;
  } catch {
    return null;
  }
}

export function query(ws: WebSocket, token: string, owner: bigint, id: string, rejected?: () => void): Promise<number | null> {
  const account = Number(BigInt(id) - base);
  return new Promise(resolve => {
    let done = false, session = 0, ready = false;
    let retry: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => finish(null), 15000);
    function finish(rating: number | null) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      clearInterval(retry);
      resolve(rating);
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
        await visitMulti(body, b => receive(b, depth + 1));
      } else if (type === 751) {
        const code = fields(body).numbers[1];
        if (requiresLogin(code)) rejected?.();
        if (code !== 1) return finish(null);
        session = fields(head).numbers[2];
        send(742, bin(1, fixed(2, 730n)));
        retry = setInterval(() => {
          try { gc(4006, join(num(1, 2000244), num(3, 0), num(4, 0), num(9, 0))); }
          catch { finish(null); }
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
          gc(9127, join(num(3, account), num(4, 32)));
        } else if (msg.type === 9128 && ready) {
          const rating = premier(msg.body, account);
          if (rating === undefined) return;
          finish(rating);
        }
      } else if (type === 757) {
        if (requiresLogin(fields(body).numbers[1])) rejected?.();
        finish(null);
      }
    }
    let queue = Promise.resolve();
    ws.addEventListener("message", e => {
      queue = queue.then(() => receive(new Uint8Array(e.data as ArrayBuffer))).catch(() => finish(null));
    });
    ws.addEventListener("error", () => finish(null));
    ws.addEventListener("close", () => finish(null));
    try {
      ws.accept();
      send(9805, num(1, 65580));
      send(5514, join(num(1, 65580), bin(6, new TextEncoder().encode("english")), num(7, 20), num(8, 1), num(102, 1), bin(108, new TextEncoder().encode(token))));
    } catch { finish(null); }
  });
}
