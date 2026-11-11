import "server-only";
import type { NextRequest } from "next/server";
import { isIP } from "node:net";
export const backendURL = () =>
  process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:18080";
const hopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];
export async function proxy(request: NextRequest, path: string) {
  const origin = request.headers.get("origin"),
    host = request.headers.get("host") || new URL(request.url).host;
  if (origin) {
    try {
      const expected = process.env.PUBLIC_ORIGIN || new URL(request.url).origin;
      if (
        new URL(origin).host !== host ||
        origin !== new URL(origin).origin ||
        new URL(origin).origin !== expected
      )
        return Response.json(
          { error: "مبدأ درخواست مجاز نیست" },
          { status: 403 },
        );
    } catch {
      return Response.json(
        { error: "مبدأ درخواست مجاز نیست" },
        { status: 403 },
      );
    }
  }
  const headers = new Headers(request.headers);
  // Remove headers named by Connection as well as the standard hop-by-hop set.
  for (const name of (headers.get("connection") || "").split(","))
    if (name.trim()) headers.delete(name.trim());
  for (const name of hopHeaders) headers.delete(name);
  headers.delete("x-castyar-proxy-token");
  headers.delete("x-castyar-client-ip");
  const clientIP = request.headers.get("x-real-ip") || "";
  if (process.env.INTERNAL_PROXY_TOKEN && isIP(clientIP)) {
    headers.set("X-Castyar-Proxy-Token", process.env.INTERNAL_PROXY_TOKEN);
    headers.set("X-Castyar-Client-IP", clientIP);
  }
  for (const name of [
    "forwarded",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-real-ip",
  ])
    headers.delete(name);
  headers.delete("host");
  headers.delete("content-length");
  headers.delete("accept-encoding");
  const url = new URL(path, backendURL());
  url.search = new URL(request.url).search;
  // Node fetch derives Host from the upstream URL. Validate the browser origin
  // above, then translate its origin for the Go API's same-origin check.
  if (origin) headers.set("origin", url.origin);
  try {
    const options: RequestInit & { duplex?: "half" } = {
      method: request.method,
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(90000)]),
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      options.body = request.body;
      options.duplex = "half";
    }
    const upstream = await fetch(url, options);
    const output = new Headers(upstream.headers);
    for (const name of [
      ...hopHeaders,
      "content-encoding",
      "content-length",
      "set-cookie",
    ])
      output.delete(name);
    for (const cookie of upstream.headers.getSetCookie())
      output.append("set-cookie", cookie);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: output,
    });
  } catch {
    return Response.json(
      { error: "سرویس در دسترس نیست؛ دوباره تلاش کنید" },
      { status: 503 },
    );
  }
}
