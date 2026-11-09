import { backendURL } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const response = await fetch(new URL("/readyz", backendURL()), {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
