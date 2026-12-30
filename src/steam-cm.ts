// Minimal protobuf wire types used by Steam CM and CS2 GC.
type Bytes = Uint8Array;
export const join = (...parts: Bytes[]) => {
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
export const fixed = (k: number, n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return join(uint(k * 8 + 1), b);
};
export const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.length);
export function fields(b: Bytes) {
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
  const raw: Record<number, Bytes> = {};
  const numbers: Record<number, number> = {};
  const blobs: Record<number, Bytes[]> = {};
  while (i < b.length) {
    const tag = read(), key = tag >>> 3;
    switch (tag & 7) {
      case 0: { const start = i; numbers[key] = read(); raw[key] = b.subarray(start, i); break; }
      case 1: raw[key] = b.subarray(i, i+8); i += 8; break;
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
  return { numbers, blobs, raw };
}
export const mask = 0x80000000;
export function packet(type: number, head: Bytes, body: Bytes) {
  const prefix = new Uint8Array(8);
  view(prefix).setUint32(0, type | mask, true);
  view(prefix).setUint32(4, head.length, true);
  return join(prefix, head, body);
}
export function unpack(b: Bytes) {
  const end = 8 + view(b).getUint32(4, true);
  if (end > b.length) throw Error("header");
  return { type: view(b).getUint32(0, true) & ~mask, head: b.subarray(8, end), body: b.subarray(end) };
}

export async function connect() {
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

export async function visitMulti(body: Bytes, visit: (frame:Bytes)=>Promise<void>) {
    const multi = fields(body);
    let data = multi.blobs[2][0];
    if (multi.numbers[1]) {
      if (multi.numbers[1] > 4000000) throw Error("multi");
      const stream = new Response(data.slice().buffer).body!.pipeThrough(new DecompressionStream("gzip"));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    for (let i = 0; i < data.length;) {
      const len = view(data).getUint32(i, true);
      i += 4;
      if (!len || len > data.length-i) throw Error('frame');
      await visit(data.subarray(i, i+len));
      i += len;
    }
}

