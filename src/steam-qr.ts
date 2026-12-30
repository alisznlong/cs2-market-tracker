import qrcode from "qrcode-generator";
import { bin, connect, fields, fixed, join, mask, num, packet, unpack, view, visitMulti } from "./steam-cm.js";

const encode = (s: string) => new TextEncoder().encode(s);
const decode = (data: Uint8Array) => new TextDecoder().decode(data);

// One unauthenticated Steam CM RPC per socket. Keep uint64 IDs in wire format.
async function rpc(method: "BeginAuthSessionViaQR" | "PollAuthSessionStatus", request: Uint8Array) {
  const ws = await connect();
  const job = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  try {
    return await new Promise<ReturnType<typeof fields>>((resolve, reject) => {
      const fail = () => { clearTimeout(timer); reject(Error("Steam authentication unavailable")); };
      const timer = setTimeout(fail, 5500);
      async function receive(data: Uint8Array, depth = 0): Promise<void> {
        if (depth > 2 || !(view(data).getUint32(0, true) & mask)) return;
        const { type, head, body } = unpack(data);
        if (type === 1) return visitMulti(body, child => receive(child, depth + 1));
        const header = fields(head);
        if (!header.raw[11] || view(header.raw[11]).getBigUint64(0, true) !== BigInt(job)) return;
        if (header.numbers[13] !== 1) return fail();
        clearTimeout(timer);
        resolve(fields(body));
      }
      ws.addEventListener("message", e => receive(new Uint8Array(e.data as ArrayBuffer)).catch(fail));
      ws.addEventListener("close", fail);
      ws.addEventListener("error", fail);
      ws.accept();
      const head = join(fixed(1, 0n), num(2, 0));
      ws.send(packet(9805, head, num(1, 65580)));
      const target = bin(12, encode("Authentication." + method + "#1"));
      ws.send(packet(9804, join(head, fixed(10, BigInt(job)), target, num(32, 1)), request));
    });
  } finally {
    try { ws.close(1000); } catch {}
  }
}

export async function beginQR() {
  const device = join(bin(1, encode("Berry CS2 Tracker")), num(2, 1), num(3, 20), num(4, 1));
  const reply = await rpc("BeginAuthSessionViaQR", bin(3, device));
  const challenge = decode(reply.blobs[2][0]);
  if (!challenge.startsWith("https://s.team/q/")) throw Error("Unexpected Steam challenge");
  const qr = qrcode(0, "M");
  qr.addData(challenge);
  qr.make();
  const gif = atob(qr.createDataURL(6, 24).split(",")[1]);
  const image = new Blob([Uint8Array.from(gif, c => c.charCodeAt(0))], { type: "image/gif" });
  const poll = join(Uint8Array.of(8), reply.raw[1], bin(2, reply.blobs[3][0]));
  return { image, poll: btoa(String.fromCharCode(...poll)) };
}

export async function pollQR(poll: string) {
  const request = Uint8Array.from(atob(poll), c => c.charCodeAt(0));
  const reply = await rpc("PollAuthSessionStatus", request);
  return reply.blobs[3] ? decode(reply.blobs[3][0]) : null;
}
