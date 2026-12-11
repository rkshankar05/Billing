import { afterEach, describe, expect, it, vi } from 'vitest';
import proxyHandler from '../[...path]';

declare const process: { env: Record<string, string | undefined> };

describe('Vercel same-site /api/* reverse proxy', () => {
  const origEnv = process.env.BACKEND_ORIGIN;

  afterEach(() => {
    if (origEnv === undefined) {
      delete process.env.BACKEND_ORIGIN;
    } else {
      process.env.BACKEND_ORIGIN = origEnv;
    }
    vi.unstubAllGlobals();
  });

  it('returns 500 JSON when BACKEND_ORIGIN is not configured', async () => {
    delete process.env.BACKEND_ORIGIN;
    const req = new Request('https://vyaparbill.vercel.app/api/health');
    const res = await proxyHandler.fetch(req);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toContain('BACKEND_ORIGIN');
  });

  it('forwards method, query, body, X-Forwarded-* headers, and Set-Cookie while stripping encoding headers', async () => {
    process.env.BACKEND_ORIGIN = 'https://vyaparbill-api.onrender.com/';

    const upstreamHeaders = new Headers({
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      'Content-Length': '999',
    });
    upstreamHeaders.append('Set-Cookie', 'vyapar_refresh_token=abc; HttpOnly; SameSite=Lax; Path=/api');

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: upstreamHeaders,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const req = new Request('https://vyaparbill.vercel.app/api/auth/login?from=vercel', {
      method: 'POST',
      headers: {
        Host: 'vyaparbill.vercel.app',
        'Content-Type': 'application/json',
        Cookie: 'vyapar_refresh_token=old',
      },
      body: JSON.stringify({ identifier: 'admin', password: 'password' }),
    });

    const res = await proxyHandler.fetch(req);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe('https://vyaparbill-api.onrender.com/api/auth/login?from=vercel');
    expect(call[1].method).toBe('POST');
    expect(call[1].redirect).toBe('manual');

    const fwdHeaders = call[1].headers as Headers;
    expect(fwdHeaders.get('host')).toBeNull();
    expect(fwdHeaders.get('x-forwarded-host')).toBe('vyaparbill.vercel.app');
    expect(fwdHeaders.get('x-forwarded-proto')).toBe('https');
    expect(fwdHeaders.get('cookie')).toBe('vyapar_refresh_token=old');

    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('content-length')).toBeNull();
    expect(res.headers.get('set-cookie')).toContain('vyapar_refresh_token=abc');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns 502 JSON when upstream backend is unreachable', async () => {
    process.env.BACKEND_ORIGIN = 'https://vyaparbill-api.onrender.com';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      })
    );

    const req = new Request('https://vyaparbill.vercel.app/api/health');
    const res = await proxyHandler.fetch(req);
    expect(res.status).toBe(502);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toContain('unreachable');
  });
});
