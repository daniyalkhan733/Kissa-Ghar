import type { AppErrorInfo } from "./errors";

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  model?: string;
  source?: "header" | "env" | "none";
  hasEnvKey?: boolean;
  message?: string;
  error?: AppErrorInfo;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    apiKey?: string;
    signal?: AbortSignal;
  } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.apiKey?.trim()) {
    headers["x-gemini-api-key"] = options.apiKey.trim();
  }

  try {
    const res = await fetch(path, {
      method: options.method ?? "POST",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });

    const json = (await res.json().catch(() => ({}))) as ApiResult<T>;
    if (!res.ok || json.ok === false) {
      return {
        ok: false,
        hasEnvKey: json.hasEnvKey,
        error: json.error ?? {
          code: "UNKNOWN",
          title: `Request failed (${res.status})`,
          message: "Please check your connection and API key.",
          httpStatus: res.status,
          retryable: res.status >= 500 || res.status === 429,
        },
      };
    }
    return json;
  } catch (err) {
    return {
      ok: false,
      error: {
        code: "NETWORK",
        title: "Network error",
        message: err instanceof Error ? err.message : "Failed to reach the server.",
        httpStatus: 0,
        retryable: true,
      },
    };
  }
}
