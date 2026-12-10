import { handleMockRequest, MockApiError } from './mockRouter';

export type ConnectionState = 'online' | 'starting_up' | 'retrying' | 'offline';

type ConnectionListener = (state: ConnectionState) => void;

const listeners = new Set<ConnectionListener>();
let currentConnectionState: ConnectionState = 'online';

export function subscribeConnectionState(fn: ConnectionListener): () => void {
  listeners.add(fn);
  fn(currentConnectionState);
  return () => listeners.delete(fn);
}

function setConnectionState(state: ConnectionState) {
  if (currentConnectionState !== state) {
    currentConnectionState = state;
    listeners.forEach((fn) => fn(state));
  }
}

// Access token kept strictly in memory (never localStorage/sessionStorage)
let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  skipRefresh?: boolean;
}

async function attemptRefresh(): Promise<boolean> {
  try {
    const res = await apiFetch<{ accessToken: string }>('/api/auth/refresh', {
      method: 'POST',
      skipRefresh: true,
      maxRetries: 0,
    });
    setAccessToken(res.accessToken);
    return true;
  } catch {
    setAccessToken(null);
    return false;
  }
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    headers = {},
    timeoutMs = 15_000,
    maxRetries = 2,
    skipRefresh = false,
  } = options;

  let attempt = 0;

  while (attempt <= maxRetries) {
    const coldStartTimer = setTimeout(() => {
      setConnectionState('starting_up');
    }, 2500);

    try {
      let result: T;

      if (USE_MOCKS) {
        result = await Promise.race([
          handleMockRequest<T>(method, path, body, headers),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new ApiError(504, 'Request timed out')), timeoutMs)
          ),
        ]);
      } else {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const reqHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          ...headers,
        };
        if (inMemoryAccessToken) {
          reqHeaders.Authorization = `Bearer ${inMemoryAccessToken}`;
        }

        const response = await fetch(path, {
          method,
          credentials: 'include',
          headers: reqHeaders,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (response.status === 401 && !skipRefresh) {
          const refreshed = await attemptRefresh();
          if (refreshed) {
            clearTimeout(coldStartTimer);
            return apiFetch<T>(path, { ...options, skipRefresh: true });
          }
          throw new ApiError(401, 'Session expired');
        }

        if (!response.ok) {
          let errMsg = `HTTP ${response.status}`;
          try {
            const errBody = (await response.json()) as { detail?: string; message?: string };
            errMsg = errBody.detail ?? errBody.message ?? errMsg;
          } catch {
            // ignore parse error
          }
          throw new ApiError(response.status, errMsg);
        }

        result = (await response.json()) as T;
      }

      clearTimeout(coldStartTimer);
      setConnectionState('online');
      return result;
    } catch (err) {
      clearTimeout(coldStartTimer);

      const status =
        err instanceof ApiError || err instanceof MockApiError ? err.status : 0;
      const isRetryable = status === 0 || status === 502 || status === 503 || status === 504;

      if (isRetryable && attempt < maxRetries) {
        attempt += 1;
        setConnectionState('retrying');
        await new Promise((r) => setTimeout(r, 600 * attempt));
        continue;
      }

      if (status === 0 || status >= 502) {
        setConnectionState('offline');
      } else {
        setConnectionState('online');
      }

      if (err instanceof MockApiError) {
        throw new ApiError(err.status, err.message);
      }
      if (err instanceof ApiError) {
        throw err;
      }
      throw new ApiError(0, err instanceof Error ? err.message : 'Network error');
    }
  }

  throw new ApiError(0, 'Request failed after retries');
}

export async function apiUploadFile<T>(
  path: string,
  file: Blob,
  filename = 'product.webp',
  skipRefresh = false
): Promise<T> {
  if (USE_MOCKS) {
    return handleMockRequest<T>('POST', path, { file, filename });
  }

  const formData = new FormData();
  formData.append('file', file, filename);

  const headers: Record<string, string> = {};
  if (inMemoryAccessToken) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const response = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });

  if (response.status === 401 && !skipRefresh) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      return apiUploadFile<T>(path, file, filename, true);
    }
    throw new ApiError(401, 'Session expired');
  }

  if (!response.ok) {
    let errMsg = `Upload failed (HTTP ${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: string; message?: string };
      errMsg = errBody.detail ?? errBody.message ?? errMsg;
    } catch {
      // ignore
    }
    throw new ApiError(response.status, errMsg);
  }

  return (await response.json()) as T;
}
