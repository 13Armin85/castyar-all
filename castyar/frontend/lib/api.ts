import type { Media } from "./types";
export class APIError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "APIError";
  }
}
interface Options {
  method?: string;
  body?: unknown;
  timeout?: number;
}
let csrfToken = "";
let csrfRequest: Promise<void> | null = null;
async function ensureCSRF() {
  if (csrfToken) return;
  if (!csrfRequest)
    csrfRequest = fetch("/api/v1/auth/config", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    })
      .then(async (response) => {
        if (!response.ok)
          throw new APIError("دریافت تنظیمات ورود ممکن نشد", response.status);
        const config = await response.json();
        csrfToken = config.csrfToken || "";
      })
      .finally(() => {
        csrfRequest = null;
      });
  await csrfRequest;
}
export async function request<T = unknown>(
  path: string,
  { method = "GET", body, timeout = 90000 }: Options = {},
): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "Castyar" };
  if (method !== "GET" && method !== "HEAD") {
    await ensureCSRF();
    if (csrfToken) headers["X-Castyar-CSRF"] = csrfToken;
  }
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart)
    headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
      body:
        body === undefined
          ? undefined
          : multipart
            ? body
            : JSON.stringify(body),
    });
  } catch {
    throw new APIError("ارتباط با سرور برقرار نشد؛ دوباره تلاش کنید.", 0);
  }
  const result = await response.json().catch(() => ({}));
  if (path === "/auth/config" && result.csrfToken) csrfToken = result.csrfToken;
  if (response.status === 403) csrfToken = "";
  if (!response.ok)
    throw new APIError(
      result.error || "انجام درخواست ممکن نشد.",
      response.status,
    );
  return result as T;
}
export function upload(
  file: File,
  kind: string,
  currentAvatar = "",
): Promise<Media> {
  const body = new FormData();
  body.append("file", file, file.name || "avatar.jpg");
  const revision = currentAvatar.startsWith("/api/v1/avatar/")
    ? currentAvatar.slice("/api/v1/avatar/".length)
    : "";
  return request<Media>(
    kind === "avatar"
      ? "/avatar?expected=" + encodeURIComponent(revision)
      : "/media?kind=" + encodeURIComponent(kind),
    { method: "POST", body },
  );
}
