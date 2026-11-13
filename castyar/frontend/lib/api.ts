import type { Media } from "./types";
import { trackUpload } from "./upload-progress";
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
export async function upload(
  file: File,
  kind: string,
  currentAvatar = "",
): Promise<Media> {
  const body = new FormData();
  body.append("file", file, file.name || "avatar.jpg");
  const revision = currentAvatar.startsWith("/api/v1/avatar/")
    ? currentAvatar.slice("/api/v1/avatar/".length)
    : "";
  const path = kind === "avatar"
      ? "/avatar?expected=" + encodeURIComponent(revision)
      : "/media?kind=" + encodeURIComponent(kind);
  const progress = trackUpload(file, kind);
  try {
    await ensureCSRF();
    return await new Promise<Media>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/v1" + path);
      xhr.timeout = 90000;
      xhr.withCredentials = true;
      xhr.setRequestHeader("X-Requested-With", "Castyar");
      if (csrfToken) xhr.setRequestHeader("X-Castyar-CSRF", csrfToken);
      xhr.upload.onprogress = (event) => progress.progress(event.loaded, event.lengthComputable ? event.total : 0);
      xhr.onload = () => {
        let result;
        try { result = JSON.parse(xhr.responseText); } catch { result = {}; }
        if (xhr.status === 403) csrfToken = "";
        if (xhr.status < 200 || xhr.status >= 300)
          reject(new APIError(result.error || "بارگذاری فایل انجام نشد؛ دوباره تلاش کنید.", xhr.status));
        else if (!result.url || (kind !== "avatar" && !result.id))
          reject(new APIError("پاسخ بارگذاری فایل معتبر نیست.", xhr.status));
        else resolve(result as Media);
      };
      const failed = () => reject(new APIError("بارگذاری فایل انجام نشد؛ اتصال را بررسی و دوباره تلاش کنید.", 0));
      xhr.onerror = failed;
      xhr.ontimeout = failed;
      xhr.onabort = failed;
      xhr.send(body);
    });
  } finally {
    progress.finish();
  }
}
