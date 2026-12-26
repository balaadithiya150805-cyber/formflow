export interface ApiErrorDetail {
  code?: string;
  path?: string;
  message: string;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: ApiErrorDetail[],
    public readonly traceId?: string,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let inflightRefresh: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

const NO_REFRESH_PATHS = ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout'];

export async function refreshAccessToken(): Promise<string | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        accessToken = null;
        return null;
      }
      const data = (await res.json()) as { accessToken?: string };
      accessToken = data.accessToken ?? null;
      return accessToken;
    } catch {
      accessToken = null;
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export async function apiFetch<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (
    init.body &&
    typeof init.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const skipRefresh = NO_REFRESH_PATHS.some((p) => url.startsWith(p));
  if (res.status === 401 && !skipRefresh) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      headers.set('Authorization', `Bearer ${nextToken}`);
      res = await fetch(url, {
        ...init,
        headers,
        credentials: 'include',
      });
    }
  }

  if (!res.ok) {
    let body: {
      code?: string;
      message?: string;
      details?: ApiErrorDetail[];
      traceId?: string;
    } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiClientError(
      res.status,
      body.code ?? 'E_HTTP',
      body.message ?? `Request failed with status ${res.status}`,
      body.details,
      body.traceId,
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}
