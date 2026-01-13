import { getEnv } from '@/config/env';

export type ApiClient = {
  baseUrl: string;
  get: <T>(path: string) => Promise<T>;
  post: <T>(path: string, body: unknown) => Promise<T>;
};

export function createApiClient(): ApiClient {
  const { apiBaseUrl } = getEnv();

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`API ${res.status} ${res.statusText}${text ? `: ${text}` : ''}`);
    }

    return (await res.json()) as T;
  }

  return {
    baseUrl: apiBaseUrl,
    get: (path) => request(path),
    post: (path, body) =>
      request(path, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  };
}

