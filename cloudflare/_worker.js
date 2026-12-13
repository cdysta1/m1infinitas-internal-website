// Cloudflare Pages _worker.js:
// 1. /media/:fileId -> same-origin 1-year edge cache proxy for public Appwrite media (200-only via caches.default).
// 2. /v1/*          -> same-origin first-party API & WebSocket proxy to Appwrite Singapore, rewriting
//                      Set-Cookie into host-only SameSite=Lax HttpOnly first-party cookies so Safari ITP
//                      never blocks or 7-day-evicts user sessions.
// Paired with _routes.json (include: ["/media/*", "/v1/*"]) so static HTML/JS/CSS/icons never invoke the Worker.

const APPWRITE_ORIGIN = 'https://sgp.cloud.appwrite.io';
const APPWRITE_ENDPOINT = `${APPWRITE_ORIGIN}/v1`;
const APPWRITE_PROJECT_ID = '6ab3d40c003ac8f9c61e';
const APPWRITE_BUCKET_ID = 'm1_media';
const SAFE_FILE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const ONE_YEAR_IMMUTABLE = 'public, max-age=31536000, immutable';

const ALLOWED_APPWRITE_ORIGINS = new Set([
  'https://hub.m1infinitas.com',
  'https://m1infinitas.pages.dev',
]);

const STRIP_REQ_HEADERS = new Set([
  'host',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-ew-via',
  'cdn-loop',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'referer',
]);

function rewriteSetCookie(rawCookie) {
  let rewritten = rawCookie
    .replace(/;\s*domain=[^;]*/gi, '')
    .replace(/;\s*samesite=none/gi, '; SameSite=Lax');
  if (!/;\s*samesite=/i.test(rewritten)) {
    rewritten += '; SameSite=Lax';
  }
  if (!/;\s*path=/i.test(rewritten)) {
    rewritten += '; Path=/';
  }
  if (!/;\s*secure\b/i.test(rewritten)) {
    rewritten += '; Secure';
  }
  return rewritten;
}

async function handleApiProxy(request, url) {
  const effectiveOrigin = ALLOWED_APPWRITE_ORIGINS.has(url.origin)
    ? url.origin
    : 'https://hub.m1infinitas.com';

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': url.origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers':
          request.headers.get('access-control-request-headers') ||
          'Content-Type, X-Appwrite-Project, X-Appwrite-Response-Format, X-SDK-Name, X-SDK-Platform, X-SDK-Language, X-SDK-Version, X-Fallback-Cookies',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  const upstreamUrl = `${APPWRITE_ORIGIN}${url.pathname}${url.search}`;
  const upstreamHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    if (!STRIP_REQ_HEADERS.has(key.toLowerCase())) {
      upstreamHeaders.set(key, value);
    }
  }
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) {
    upstreamHeaders.set('x-forwarded-for', clientIp);
  }
  upstreamHeaders.set('origin', effectiveOrigin);

  // Pass WebSocket upgrades (Appwrite Realtime) straight through.
  if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
    return fetch(upstreamUrl, {
      method: 'GET',
      headers: upstreamHeaders,
    });
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstream = await fetch(upstreamUrl, {
    method: request.method,
    headers: upstreamHeaders,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
    cf: { cacheTtlByStatus: { '100-599': -1 } },
  });

  const outHeaders = new Headers();
  for (const [key, value] of upstream.headers.entries()) {
    const lower = key.toLowerCase();
    if (
      lower === 'set-cookie' ||
      lower === 'access-control-allow-origin' ||
      lower === 'access-control-allow-credentials' ||
      lower === 'strict-transport-security'
    ) {
      continue;
    }
    outHeaders.append(key, value);
  }

  outHeaders.set('Access-Control-Allow-Origin', url.origin);
  outHeaders.set('Access-Control-Allow-Credentials', 'true');
  outHeaders.set('Cache-Control', upstream.headers.get('cache-control') || 'no-store');

  const cookies = typeof upstream.headers.getSetCookie === 'function'
    ? upstream.headers.getSetCookie()
    : [];
  for (const cookie of cookies) {
    outHeaders.append('Set-Cookie', rewriteSetCookie(cookie));
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
  });
}

async function handleMediaProxy(request, url, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const rawId = decodeURIComponent(url.pathname.slice('/media/'.length));
  if (!SAFE_FILE_ID.test(rawId)) {
    return new Response('Invalid media ID', { status: 400 });
  }

  const hasRange = request.headers.has('range');
  const cache = caches.default;
  const cacheKey = new Request(`https://hub.m1infinitas.com/media/${rawId}`, { method: 'GET' });

  if (!hasRange && request.method === 'GET') {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-M1-Media-Cache', 'HIT');
      return res;
    }
  }

  const upstreamUrl =
    `${APPWRITE_ENDPOINT}/storage/buckets/${APPWRITE_BUCKET_ID}/files/${encodeURIComponent(rawId)}/view?project=${APPWRITE_PROJECT_ID}`;
  const upstreamHeaders = new Headers();
  if (hasRange) upstreamHeaders.set('Range', request.headers.get('range'));

  const upstream = await fetch(upstreamUrl, {
    method: request.method,
    headers: upstreamHeaders,
    // Do not use cf.cacheEverything on upstream Appwrite fetches (it can cache 4xx/5xx).
    // Successful 200 responses are explicitly cached in caches.default below.
    cf: { cacheTtlByStatus: { '100-599': -1 } },
  });

  if (!upstream.ok && upstream.status !== 206) {
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  const outHeaders = new Headers();
  for (const key of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
    const val = upstream.headers.get(key);
    if (val) outHeaders.set(key, val);
  }
  outHeaders.set('Cache-Control', ONE_YEAR_IMMUTABLE);
  outHeaders.set('Access-Control-Allow-Origin', '*');
  outHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');
  outHeaders.set('X-M1-Media-Cache', 'MISS');

  const response = new Response(upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });

  if (!hasRange && request.method === 'GET' && upstream.status === 200) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/v1/')) {
      return handleApiProxy(request, url);
    }
    if (url.pathname.startsWith('/media/')) {
      return handleMediaProxy(request, url, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
