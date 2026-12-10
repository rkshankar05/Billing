/**
 * Cloudflare Pages Function: Same-site reverse proxy for /api/* -> FastAPI origin.
 * Keeps httpOnly refresh cookies first-party same-site.
 *
 * Free-tier limits (Cloudflare Workers / Pages Free):
 * - Static assets: unlimited requests & bandwidth
 * - Pages Functions: 100,000 requests/day, 10 ms CPU time per invocation
 *   (upstream fetch() I/O wait does not count against CPU time).
 *
 * Configure BACKEND_ORIGIN in Cloudflare Pages environment variables.
 */
interface Env {
  BACKEND_ORIGIN?: string;
}

export const onRequest = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  const origin = context.env.BACKEND_ORIGIN;
  if (!origin) {
    return new Response(
      JSON.stringify({ detail: 'BACKEND_ORIGIN is not configured on Cloudflare Pages' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const reqUrl = new URL(context.request.url);
  const targetUrl = new URL(`${reqUrl.pathname}${reqUrl.search}`, origin);

  const headers = new Headers(context.request.headers);
  headers.set('X-Forwarded-Host', reqUrl.host);
  headers.set('X-Forwarded-Proto', reqUrl.protocol.replace(':', ''));

  const init: RequestInit = {
    method: context.request.method,
    headers,
    redirect: 'manual',
  };

  if (context.request.method !== 'GET' && context.request.method !== 'HEAD') {
    init.body = context.request.body;
  }

  return fetch(targetUrl.toString(), init);
};
