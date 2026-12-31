import { createToken, publish } from "@floot/realtime";
import { schema, type OutputType } from "./relay_POST.schema";

export const flootPreflight = true;
const game = "https://clredfield.github.io";
const allowed = new Set([game, "https://avalon-clredfield.floot.app",
  "https://546e4f56-579b-4717-9578-da66b4fafe26.sandbox.floot.app", "http://localhost:8000", "http://127.0.0.1:8000"]);
const encoder = new TextEncoder();

// A code grants access to one public lobby. Clients still verify every signed
// game message and decrypt their own cards. No persistence or message logging.
function valid(route:string, payload:string, room:string) {
  if (!payload) return route.startsWith("private/");
  let m;
  try { m = JSON.parse(payload); } catch { return false; }
  if (route === "presence" && (m?.type === "relay-test" || m?.type === "relay-reply")) {
    return payload.length < 110 && typeof m.token === "string" && /^\d{1,10}(-\d{1,10}){3}$/.test(m.token);
  }
  if (m?.protocol !== 3) return false;
  if (route === "state") return typeof m.stateSignature === "string" && (m.room === null || m.room?.code === room);
  if (route === "presence" && m.type === "discover") return m.roomCode === room && payload.length < 130;
  if (typeof m.signature !== "string" || m.signature.length > 256) return false;
  if (route === "commands" || route === "presence") return m.roomCode === room;
  if (route.startsWith("private/")) return !!m.sealed && route === "private/" + m.playerId;
  return !!m.requestId && (!m.envelope?.room || m.envelope.room.code === room);
}

export async function handle(request: Request) {
  const origin = request.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": origin && allowed.has(origin) ? origin : game,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control":"no-store", "Content-Type":"application/json", "Vary":"Origin"
  };
  const json = (data: OutputType, status = 200) => new Response(JSON.stringify(data), {status, headers});
  if (origin && !allowed.has(origin)) {
    return json({ error:"origin" }, 403);
  }
  if (request.method === "OPTIONS") return new Response(null, {status:204,headers});
  if (Number(request.headers.get("content-length")) > 470000) return json({error:"size"}, 413);
  const body = await request.text();
  if (body.length > 470000) return json({error:"size"}, 413);
  let input;
  try { input = JSON.parse(body); } catch { return json({error:"format"}, 400); }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return json({error:"format"}, 400);
  const data = parsed.data;
  const channel = "avalon:" + data.room;
  if (data.op === "open") {
    const grant = await createToken({userId: crypto.randomUUID(), channels:[channel],ttlSeconds:3600});
    if (!grant.ok) return json({error:"channel"}, 503);
    return json({token:grant.token,wssEndpoint:grant.wssEndpoint,channel});
  }
  if (!data.packets.every(p => valid(p.route,p.payload,data.room))) return json({error:"protocol"}, 400);
  // Preserve the sender's order and exact signed payload bytes. Split large
  // ten-player snapshots below the realtime provider's single-frame limit.
  const content = JSON.stringify(data.packets);
  const frames = [content];
  for (let i=0; i<frames.length; i++) {
    while (encoder.encode(JSON.stringify(frames[i])).length > 72000) {
      const part = frames[i], mid = Math.floor(part.length/2);
      frames.splice(i, 1, part.slice(0,mid), part.slice(mid));
    }
  }
  const id = crypto.randomUUID();
  let delivered = 0;
  for (let part=0; part<frames.length; part++) {
    const sent = await publish(channel, {id, part, count: frames.length, body:frames[part]});
    if (!sent.ok) return json({error:"send"},503);
    delivered += sent.delivered;
  }
  return json({ok:true,delivered});
}
