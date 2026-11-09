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
export async function request<T = unknown>(
  path: string,
  { method = "GET", body, timeout = 90000 }: Options = {},
): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "Castyar" };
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
