// Cloudflare Pages _worker.js: same-origin edge cache proxy for public Appwrite media.
// Paired with _routes.json (include: ["/media/*"]) so static HTML/JS/CSS never invoke the Worker.

const APPWRITE_ENDPOINT = 'https://sgp.cloud.appwrite.io/v1';
const APPWRITE_PROJECT_ID = '6ab3d40c003ac8f9c61e';
const APPWRITE_BUCKET_ID = 'm1_media';
const SAFE_FILE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const ONE_YEAR_IMMUTABLE = 'public, max-age=31536000, immutable';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/media/')) {
      return env.ASSETS.fetch(request);
    }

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
  },
};
