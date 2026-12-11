declare const process: { env: Record<string, string | undefined> };

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
]);

/**
 * Vercel Serverless Function: Same-site reverse proxy for /api/* -> FastAPI origin.
 * Keeps httpOnly refresh cookies first-party same-site.
 *
 * Configure BACKEND_ORIGIN in Vercel Project Settings -> Environment Variables.
 */
export default {
  async fetch(request: Request): Promise<Response> {
    const rawOrigin = process.env.BACKEND_ORIGIN?.trim();
    if (!rawOrigin) {
      return new Response(
        JSON.stringify({ detail: 'BACKEND_ORIGIN is not configured on Vercel' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const origin = rawOrigin.replace(/\/+$/, '');
    const reqUrl = new URL(request.url);
    const targetUrl = new URL(`${reqUrl.pathname}${reqUrl.search}`, origin);

    const headers = new Headers();
    request.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
        headers.set(key, value);
      }
    });
    headers.set('X-Forwarded-Host', reqUrl.host);
    headers.set('X-Forwarded-Proto', reqUrl.protocol.replace(':', ''));

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: 'manual',
    };

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const bodyBuffer = await request.arrayBuffer();
      if (bodyBuffer.byteLength > 0) {
        init.body = bodyBuffer;
      }
    }

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(targetUrl.toString(), init);
    } catch {
      return new Response(
        JSON.stringify({ detail: 'Backend server unreachable from Vercel proxy' }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const resHeaders = new Headers();
    upstreamRes.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (lower === 'set-cookie' || STRIPPED_RESPONSE_HEADERS.has(lower)) {
        return;
      }
      resHeaders.append(key, value);
    });

    const getSetCookie = (
      upstreamRes.headers as Headers & { getSetCookie?: () => string[] }
    ).getSetCookie;
    if (typeof getSetCookie === 'function') {
      for (const cookie of getSetCookie.call(upstreamRes.headers)) {
        resHeaders.append('Set-Cookie', cookie);
      }
    } else {
      const singleCookie = upstreamRes.headers.get('set-cookie');
      if (singleCookie) {
        resHeaders.append('Set-Cookie', singleCookie);
      }
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: resHeaders,
    });
  },
};
