import type { Env } from "./types.js";

import { bin, connect, fields, fixed, join, mask, num, packet, unpack, view, visitMulti } from "./steam-cm.js";
import { notifyOwner, requiresLogin, sessionClaims } from "./steam-renew.js";
export { bin, num, packet } from "./steam-cm.js";
type Bytes = Uint8Array;

// 9128 PlayersProfile -> MatchmakingGC2ClientHello -> PlayerRankingInfo.
export function premier(body: Bytes, account: number) {
  let matched = false;
  for (const entry of fields(body).blobs[2] ?? []) {
    const { numbers, blobs } = fields(entry);
    if (numbers[1] != null && numbers[1] !== account) continue;
    if (numbers[1] === account) matched = true;
    for (const raw of [...(blobs[20] ?? []), ...(blobs[7] ?? [])]) {
      const rank = fields(raw).numbers;
      if ((rank[1] || numbers[1]) !== account) continue;
      matched = true;
      if (rank[6] === 11 && rank[2] > 0) return rank[2];
    }
  }
  return matched ? null : undefined;
}

type LivePremier = { rating: number; isFriend: boolean };
const base = 76561197960265728n;
export async function fetchLivePremier(id: string, env: Env, token = env.STEAM_REFRESH_TOKEN): Promise<LivePremier | null> {
  if (!id || !/^7656119\d{10}$/.test(id) || BigInt(id) <= base || BigInt(id) > base + 4294967295n)
    return null;
  try {
    const claims = sessionClaims(token);
    if (!claims) {
      await notifyOwner(env, "invalid");
      return null;
    }
    const started = Date.now();
    for (let attempt = 0; attempt < 2; attempt++) {
      let invalid = false, disconnected = false;
      const rating = await query(await connect(), token!, BigInt(claims.sub), id,
        () => { invalid = true; }, env.GC_STEAM_ID, () => { disconnected = true; });
      if (invalid) await notifyOwner(env, "invalid");
      if (rating || invalid || !disconnected || attempt || Date.now() - started >= 7000) return rating;
    }
    return null;
  } catch {
    return null;
  }
}

export async function acceptSteamInvites(env: Env, token: string) {
  const steamAccount = env.GC_STEAM_ID;
  if (!steamAccount || sessionClaims(token)?.sub !== steamAccount) return;
  let invalid = false;
  await query(await connect(), token, BigInt(steamAccount), null, () => { invalid = true; }, env.GC_STEAM_ID);
  if (invalid) await notifyOwner(env, "invalid");
}

// A null target is the scheduled friends-only login. Never launch game 730 there.
export function query(ws: WebSocket, token: string, owner: bigint, id: string | null, rejected?: () => void, steamAccount?: string, disconnected?: () => void): Promise<LivePremier | null> {
  const target = id === null ? null : BigInt(id);
  const manageFriends = owner.toString() === steamAccount;
  return new Promise(resolve => {
    let isFriend = false;
    let done = false, session = 0, ready = false;
    let loggedIn = false, listed = false, requests = 0;
    let retryDue = false;
    let profileTimer: ReturnType<typeof setTimeout> | undefined;
    let grace: ReturnType<typeof setTimeout> | undefined;
    const incoming = new Set<bigint>();
    const sent = new Set<bigint>();
    const waiting = new Set<bigint>();
    let retry: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => finish(null), 15000);
    function finish(rating: number | null) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      clearTimeout(grace);
      clearTimeout(profileTimer);
      clearInterval(retry);
      resolve(rating === null ? null : { rating, isFriend });
      try { ws.close(1000); } catch {}
    }
    function send(type: number, body: Bytes, job?: bigint) {
      const head = join(fixed(1, owner), num(2, session), type === 5452 ? num(3, 730) : new Uint8Array(),
        job ? fixed(10, job) : new Uint8Array());
      ws.send(packet(type, head, body));
    }
    function gc(type: number, body: Bytes) {
      send(5452, join(num(1, 730), num(2, type | mask), bin(3, packet(type, new Uint8Array(), body))));
    }
    function requestProfile() {
      if (done || requests >= 2 || !ready || target === null) return;
      clearTimeout(grace);
      requests++;
      gc(9127, join(num(3, Number(target - base)), num(4, 32)));
      // A fresh login may see an incomplete profile before friendship sync.
      if (requests === 1) {
        profileTimer = setTimeout(() => {
          retryDue = true;
          if (!isFriend) return;
          try { requestProfile(); } catch { finish(null); }
        }, 2200);
      }
    }
    // Apply all incremental updates in a Multi before acting on its snapshot.
    function afterFrame() {
      if (!loggedIn || done) return;
      if (retryDue && isFriend && requests === 1) requestProfile();
      if (manageFriends && listed) {
        for (const peer of incoming) {
          if (sent.has(peer)) continue;
          sent.add(peer);
          waiting.add(peer);
          send(791, fixed(1, peer), peer);
        }
        if (target === null && !waiting.size) return finish(null);
      }
      if (ready && !requests) {
        if (!manageFriends || (listed && !waiting.size)) requestProfile();
        else grace ??= setTimeout(() => {
          try { requestProfile(); } catch { finish(null); }
        }, 3000);
      }
    }
    async function receive(bytes: Bytes, depth = 0): Promise<void> {
      if (done || depth > 2) return;
      // Steam Multi mixes protobuf and legacy messages (e.g. EMsg 798).
      // Legacy frames have no protobuf header length at offset 4.
      const wireType = view(bytes).getUint32(0, true);
      if (!(wireType & mask) || ![1, 751, 5453, 757, 767, 792].includes(wireType & ~mask)) return;
      const {type, head, body} = unpack(bytes);
      if (type === 1) {
        await visitMulti(body, b => receive(b, depth + 1));
      } else if (type === 751) {
        const code = fields(body).numbers[1];
        if (requiresLogin(code)) rejected?.();
        if (code !== 1) return finish(null);
        session = fields(head).numbers[2];
        loggedIn = true;
        if (target === null) return;
        send(742, bin(1, fixed(2, 730n)));
        retry = setInterval(() => {
          try { gc(4006, join(num(1, 2000244), num(3, 0), num(4, 0), num(9, 0))); }
          catch { finish(null); }
        }, 1800);
      } else if (type === 767 && manageFriends) {
        const list = fields(body);
        if (!list.numbers[1]) {
          listed = true;
          incoming.clear();
          isFriend = false;
        }
        for (const entry of list.blobs[2] ?? []) {
          const friend = fields(entry);
          if (friend.raw[1]?.length !== 8) continue;
          const peer = view(friend.raw[1]).getBigUint64(0, true);
          if (peer <= base || peer > base + 4294967295n || peer === owner ||
              (target !== null && peer !== target)) continue;
          if (peer === target) isFriend = friend.numbers[2] === 3;
          // Only RequestRecipient (2), never RequestInitiator (4) or suggested users.
          if (friend.numbers[2] === 2) incoming.add(peer);
          else {
            incoming.delete(peer);
            waiting.delete(peer);
          }
        }
      } else if (type === 792 && manageFriends) {
        const response = fields(body);
        const raw = fields(head).raw[11] ?? response.raw[2];
        if (raw?.length !== 8) return;
        const peer = view(raw).getBigUint64(0, true);
        if (!waiting.delete(peer)) return;
        if (response.numbers[1] !== 1) console.warn("Steam invite response", response.numbers[1]);
        else if (peer === target) isFriend = true;
      } else if (type === 5453 && target !== null) {
        const envelope = fields(body);
        if (envelope.numbers[1] !== 730) return;
        const gcType = envelope.numbers[2];
        if (!(gcType & mask) || ![4004, 9128].includes(gcType & ~mask)) return;
        const msg = unpack(envelope.blobs[3][0]);
        if (msg.type === 4004 && !ready) {
          ready = true;
          clearInterval(retry);
        } else if (msg.type === 9128 && requests > 0) {
          const rating = premier(msg.body, Number(target - base));
          if (rating === undefined) return;
          if (rating !== null) return finish(rating);
          if (requests === 1 && (isFriend || (manageFriends && (!listed || waiting.size)))) return;
          // Drain later entries in this Multi before falling back.
          clearTimeout(profileTimer);
          profileTimer = setTimeout(() => finish(null), 500);
        }
      } else if (type === 757) {
        if (requiresLogin(fields(body).numbers[1])) rejected?.();
        finish(null);
      }
    }
    let queue = Promise.resolve();
    ws.addEventListener("message", e => {
      queue = queue.then(() => receive(new Uint8Array(e.data as ArrayBuffer))).then(afterFrame).catch(() => finish(null));
    });
    function onDisconnect() {
      void queue.then(() => {
        if (done) return;
        disconnected?.();
        finish(null);
      });
    }
    ws.addEventListener("error", onDisconnect);
    ws.addEventListener("close", onDisconnect);
    try {
      ws.accept();
      send(9805, num(1, 65580));
      send(5514, join(num(1, 65580), bin(6, new TextEncoder().encode("english")), num(7, 20), num(8, 1), num(102, 1), bin(108, new TextEncoder().encode(token))));
    } catch { finish(null); }
  });
}
