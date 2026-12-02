/** CORS for a bearer-token API (no cookies, so no credentialed requests). */
export function corsHeaders(req: Request, allowedOrigin: string | undefined): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowed = (allowedOrigin ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  // If ALLOWED_ORIGIN is set, only reflect a matching origin. If unset (first-time setup) allow any.
  const allow = allowed.length === 0 ? "*" : allowed.includes(origin) ? origin : allowed[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export function jsonResponse(body: unknown, status: number, cors: Record<string, string>, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}
