// Private Render-to-Worker endpoint. The payload is sealed on Render before it
// reaches Cloudflare. No browser, account DB or Neon credentials here.
const maxEventBytes = 8192;
const maxBatchBytes = 80 * 1024;
const batchSize = 80;
const batchesPerRun = 8;

function authorized(request, token) {
  if (!token || token.length < 32) return false;
  const encoder = new TextEncoder();
  const actual = encoder.encode(request.headers.get("authorization") ?? "");
  const expected = encoder.encode("Bearer " + token);
  return actual.length === expected.length && crypto.subtle.timingSafeEqual(actual, expected);
}

async function enqueue(request, env) {
  if (new URL(request.url).pathname !== "/events" || request.method !== "POST") return new Response(null, { status: 404 });
  if (!authorized(request, env.KA_ANALYTICS_QUEUE_TOKEN)) return new Response(null, { status: 401 });
  const length = Number(request.headers.get("content-length"));
  if (!length || length > maxEventBytes) return new Response(null, { status: 413 });
  const sealed = await request.text();
  if (!/^[\w-]{40,8192}$/.test(sealed)) return new Response(null, { status: 400 });
  // An ID is never reused, even if a concurrent drain emptied the queue.
  const key = Date.now().toString().padStart(15, "0") + "-" + crypto.randomUUID();
  await env.BUFFER.prepare("INSERT INTO pending (id, sealed) VALUES (?, ?)").bind(key, sealed).run();
  return Response.json({ queued: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
}

async function flush(env) {
  const token = env.KA_ANALYTICS_QUEUE_TOKEN;
  if (!token || token.length < 32) throw Error("Queue token missing");
  if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(env.KA_API_ORIGIN)) throw Error("Invalid API origin");
  let committed = 0;
  for (let i = 0; i < batchesPerRun; i++) {
    const { results } = await env.BUFFER.prepare("SELECT id, sealed FROM pending ORDER BY id LIMIT ?").bind(batchSize).all();
    if (!results.length) break;
    const ids = [], batch = [];
    let bytes = 0;
    for (const { id, sealed } of results) {
      if (bytes + sealed.length + 3 > maxBatchBytes) break;
      ids.push(id);
      batch.push(sealed);
      bytes += sealed.length + 3;
    }
    const response = await fetch(env.KA_API_ORIGIN + "/ka-api/ka/analytics/batch", {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(90000),
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ batch }),
    });
    if (!response.ok || (await response.json()).committed !== batch.length) {
      throw Error("Analytics delivery unconfirmed. Keep pending events.");
    }
    const params = ids.map(() => "?").join(",");
    await env.BUFFER.prepare("DELETE FROM pending WHERE id IN (" + params + ")").bind(...ids).run();
    committed += batch.length;
    if (batch.length === results.length && results.length < batchSize) break;
  }
  return committed;
}

export default {
  fetch: enqueue,
  async scheduled(_controller, env) {
    // All events in a window share the same wake-up. A failed drain is retried
    // at the next window, with the original event IDs and server timestamps.
    const committed = await flush(env);
    console.log(JSON.stringify({ committed }));
  },
};
