import { createHmac, timingSafeEqual } from "node:crypto";
import { createServerClient } from "@/lib/supabase/server";
import { parseWhatsAppEvents } from "@/lib/whatsapp/webhook";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 3 * 1024 * 1024;
const EVENT_KEY = "waba_id,phone_number_id,message_id,kind,event_type,event_timestamp";

function reply(status: number, body: string | null = null): Response {
  return new Response(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function GET(request: Request): Response {
  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!verifyToken) return reply(503);

  const params = new URL(request.url).searchParams;
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (params.get("hub.mode") !== "subscribe" || !token || !challenge) return reply(403);

  const provided = Buffer.from(token);
  const expected = Buffer.from(verifyToken);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return reply(403);
  }
  return reply(200, challenge);
}

async function readBody(body: ReadableStream<Uint8Array>): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, length);
}

export async function POST(request: Request): Promise<Response> {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  const wabaId = process.env.WHATSAPP_WEBHOOK_WABA_ID;
  if (!appSecret || !wabaId) return reply(503);

  const signature = /^sha256=([a-f0-9]{64})$/i.exec(request.headers.get("x-hub-signature-256") ?? "");
  if (!signature) return reply(403);
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return reply(413);
  if (!request.body) return reply(400);

  let rawBody: Uint8Array | null;
  try {
    rawBody = await readBody(request.body);
  } catch {
    return reply(400);
  }
  if (!rawBody) return reply(413);
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  if (!timingSafeEqual(Buffer.from(signature[1], "hex"), expected)) return reply(403);

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody));
  } catch {
    return reply(400);
  }
  const events = parseWhatsAppEvents(payload, wabaId);
  if (!events) return reply(400);
  if (!events.length) return reply(200);

  try {
    const { error } = await createServerClient()
      .from("whatsapp_webhook_events")
      .upsert(events, { onConflict: EVENT_KEY, ignoreDuplicates: true });
    if (!error) return reply(200);
  } catch {
    // Keep credentials and event data out of logs. A non-200 asks Meta to retry.
  }
  console.error("[whatsapp-webhook] Unable to persist delivery receipts");
  return reply(503);
}
