import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { analyticsDb, analyticsEventsTable } from "@workspace/db";
import type { Request, Response } from "express";
import { refreshSiteDays } from "./analytics-daily";

type EventRow = typeof analyticsEventsTable.$inferInsert & { timestamp: Date };
type Queue = { token: string; key: Buffer; endpoint?: string };

// Only Render holds the encryption key. The temporary queue never receives a
// session cookie, profile, connection string or readable visitor identifiers.
function configuration(): Queue | null {
  const token = process.env.KA_ANALYTICS_QUEUE_TOKEN?.trim();
  const hex = process.env.KA_ANALYTICS_QUEUE_KEY?.trim();
  const endpoint = process.env.KA_ANALYTICS_QUEUE_URL?.trim();
  if (!process.env.ANALYTICS_DATABASE_URL?.trim() || !token || !hex ||
      token.length < 32 || !/^[a-f0-9]{64}$/i.test(hex) || hex === token) return null;
  if (endpoint && !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(endpoint) &&
      !(process.env.NODE_ENV === "test" && /^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint))) return null;
  return { token, key: Buffer.from(hex, "hex"), endpoint };
}

export function batchingActive() {
  return !!configuration()?.endpoint;
}

function seal(event: EventRow, key: Buffer) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const content = Buffer.concat([cipher.update(JSON.stringify(event)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), content]).toString("base64url");
}

function open(value: string, key: Buffer): EventRow {
  const raw = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  cipher.setAuthTag(raw.subarray(12, 28));
  const content = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]);
  const event = JSON.parse(content.toString()) as EventRow;
  event.timestamp = new Date(event.timestamp);
  if (!Number.isFinite(event.timestamp.valueOf()) || !event.eventId) throw Error("Bad analytics record");
  return event;
}

async function commit(rows: EventRow[]) {
  // One statement is atomic. Replays, concurrent deliveries and a lost
  // acknowledgement are safe because event_id is the original primary key.
  await analyticsDb.insert(analyticsEventsTable).values(rows)
    .onConflictDoNothing({ target: analyticsEventsTable.eventId });
}

export async function collectEvent(event: EventRow) {
  const queue = configuration();
  if (process.env.KA_ANALYTICS_QUEUE_URL?.trim() && !process.env.ANALYTICS_DATABASE_URL?.trim()) {
    throw Error("The queue requires an isolated analytics database");
  }
  if (queue?.endpoint) {
    try {
      const sealed = seal(event, queue.key);
      if (sealed.length <= 8192) {
        const response = await fetch(queue.endpoint + "/events", {
          method: "POST",
          headers: { authorization: "Bearer " + queue.token, "content-type": "text/plain" },
          body: sealed, redirect: "error", signal: AbortSignal.timeout(2500),
        });
        if (response.status === 202 && (await response.json() as { queued?: boolean }).queued === true) return;
      }
    } catch { /* An ambiguous enqueue can safely be retried with the same event ID. */ }
    console.warn("Analytics queue unavailable. Writing to the dedicated analytics database.");
  }
  await commit([event]);
}

export async function receiveAnalyticsBatch(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  // Keep the receiver available while the URL is unset to drain before rollback.
  const queue = configuration();
  if (!queue) { res.sendStatus(503); return; }
  const supplied = Buffer.from(req.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + queue.token);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    res.sendStatus(401); return;
  }
  const batch: unknown = req.body?.batch;
  if (!Array.isArray(batch) || !batch.length || batch.length > 80 ||
      !batch.every(v => typeof v === "string" && v.length <= 8192)) {
    res.sendStatus(400); return;
  }
  let rows: EventRow[];
  try { rows = batch.map(value => open(value, queue.key)); }
  catch { res.sendStatus(400); return; }
  try {
    await commit(rows);
    // The usual dashboard refresh only revisits the last two calendar
    // dates. Allow for a short DST day when deciding to repair older dates.
    const delayed = rows.filter(r => r.eventType === "page_view" &&
      Date.now() - r.timestamp.getTime() >= 22 * 3600000);
    if (delayed.length) await refreshSiteDays(delayed.map(r => r.timestamp));
    res.json({ committed: rows.length });
  } catch {
    // The Worker retains the entire batch for the next window.
    res.sendStatus(503);
  }
}
