// Cloudflare Worker: daily read-only keepalive for Appwrite Cloud project.
// Scheduled via Cloudflare Cron Trigger (e.g. "0 4 * * *") so the Appwrite Free
// project receives authenticated server-side API activity every day.
// Secrets (set via Cloudflare Worker Secrets, never committed):
//   - APPWRITE_API_KEY (read-only Database scopes only)
//   - MANUAL_PING_TOKEN (optional token for authenticated manual verification via GET /ping)

const DEFAULT_ENDPOINT = 'https://sgp.cloud.appwrite.io/v1';
const DEFAULT_PROJECT_ID = '6ab3d40c003ac8f9c61e';
const DEFAULT_DATABASE_ID = 'm1_internal';
const DEFAULT_COLLECTION_ID = 'profiles';

async function runKeepalive(env, source) {
  const startedAt = Date.now();
  const endpoint = (env.APPWRITE_ENDPOINT || DEFAULT_ENDPOINT).replace(/\/$/, '');
  const projectId = env.APPWRITE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const databaseId = env.APPWRITE_DATABASE_ID || DEFAULT_DATABASE_ID;
  const collectionId = env.APPWRITE_COLLECTION_ID || DEFAULT_COLLECTION_ID;
  const apiKey = env.APPWRITE_API_KEY;

  if (!apiKey) {
    const missing = {
      event: 'appwrite_keepalive',
      source,
      ok: false,
      error: 'missing_APPWRITE_API_KEY',
      durationMs: Date.now() - startedAt,
    };
    console.error(JSON.stringify(missing));
    return missing;
  }

  const headers = {
    'X-Appwrite-Project': projectId,
    'X-Appwrite-Key': apiKey,
    'Accept': 'application/json',
  };

  const limitQuery = encodeURIComponent(JSON.stringify({ method: 'limit', values: [1] }));
  const dbUrl = `${endpoint}/databases/${encodeURIComponent(databaseId)}`;
  const docsUrl = `${endpoint}/databases/${encodeURIComponent(databaseId)}/collections/${encodeURIComponent(collectionId)}/documents?queries[0]=${limitQuery}`;

  const [dbRes, docsRes] = await Promise.all([
    fetch(dbUrl, { method: 'GET', headers }),
    fetch(docsUrl, { method: 'GET', headers }),
  ]);

  let paused = false;
  let errorCode = null;
  if (!dbRes.ok || !docsRes.ok) {
    const sampleBody = await (!dbRes.ok ? dbRes : docsRes).text().catch(() => '');
    if (sampleBody.includes('project_paused')) {
      paused = true;
      errorCode = 'project_paused';
    } else {
      errorCode = `http_${!dbRes.ok ? dbRes.status : docsRes.status}`;
    }
  } else {
    // Drain lightweight response bodies cleanly.
    await Promise.all([dbRes.body?.cancel(), docsRes.body?.cancel()]);
  }

  const result = {
    event: 'appwrite_keepalive',
    source,
    ok: dbRes.ok && docsRes.ok,
    dbStatus: dbRes.status,
    docsStatus: docsRes.status,
    paused,
    errorCode,
    durationMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  };

  if (result.ok) {
    console.log(JSON.stringify(result));
  } else {
    console.error(JSON.stringify(result));
  }
  return result;
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runKeepalive(env, `cron:${controller.cron}`));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'm1infinitas-appwrite-keepalive' });
    }
    if (url.pathname === '/ping') {
      const expected = env.MANUAL_PING_TOKEN;
      const provided = request.headers.get('x-keepalive-token');
      if (!expected || !provided || provided !== expected) {
        return new Response('Unauthorized', { status: 401 });
      }
      const result = await runKeepalive(env, 'manual_ping');
      return Response.json(result, { status: result.ok ? 200 : 502 });
    }
    return new Response('Not Found', { status: 404 });
  },
};
