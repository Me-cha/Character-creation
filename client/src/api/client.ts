/**
 * Typed fetch client for the Python backend. All calls hit `/api/*`
 * which Vite proxies to `http://localhost:8000` in dev.
 */

export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(detail);
    this.name = "ApiError";
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let payload: BodyInit | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: payload,
    signal,
  });

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") detail = data.detail;
      else if (data?.detail) detail = JSON.stringify(data.detail);
    } catch {
      // ignore parse errors
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(p: string, signal?: AbortSignal) =>
    request<T>("GET", p, undefined, signal),
  post: <T>(p: string, body?: unknown, signal?: AbortSignal) =>
    request<T>("POST", p, body, signal),
  patch: <T>(p: string, body?: unknown, signal?: AbortSignal) =>
    request<T>("PATCH", p, body, signal),
  del: <T>(p: string, signal?: AbortSignal) =>
    request<T>("DELETE", p, undefined, signal),
};
