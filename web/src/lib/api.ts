let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(
  path: string,
  options: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.json !== undefined) {
    headers.set("content-type", "application/json");
  }

  if (
    csrfToken &&
    options.method &&
    !["GET", "HEAD", "OPTIONS"].includes(options.method.toUpperCase())
  ) {
    headers.set("x-csrf-token", csrfToken);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    body:
      options.json !== undefined ? JSON.stringify(options.json) : options.body,
    credentials: "same-origin",
  });

  if (!res.ok) {
    let message = res.statusText || `Request failed (${res.status})`;
    const text = await res.text();
    if (text.trim()) {
      try {
        const data = JSON.parse(text) as {
          error?: string | { message?: string };
          message?: string;
        };

        if (typeof data.error === "string" && data.error.trim()) {
          message = data.error;
        } else if (
          data.error &&
          typeof data.error === "object" &&
          typeof data.error.message === "string"
        ) {
          message = data.error.message;
        } else if (typeof data.message === "string" && data.message.trim()) {
          message = data.message;
        } else {
          message = text.slice(0, 800);
        }
      } catch {
        message = text.slice(0, 800);
      }
    }

    throw new ApiError(res.status, message);
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  if (!text) return undefined as T;

  return JSON.parse(text) as T;
}
