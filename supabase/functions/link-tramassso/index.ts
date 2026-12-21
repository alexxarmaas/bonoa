const headers = {
  "Access-Control-Allow-Origin": "https://bonoa.tramassso.com",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "OPTIONS, POST",
  "Cache-Control": "no-store",
};
const reply = (status: number, data: object = { error: "link_failed" }) => Response.json(data, { headers, status });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply(405);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401);
  try {
    const base = Deno.env.get("SUPABASE_URL")!;
    const auth = await fetch(base + "/auth/v1/user", {
      headers: { authorization, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
    });
    if (!auth.ok) return reply(401);
    const user = await auth.json();
    if (!user.id || user.is_anonymous) return reply(401);
    const { code } = await req.json();
    if (typeof code !== "string" || !/^[A-Za-z0-9_-]{40,64}$/.test(code)) return reply(400);
    const exchange = await fetch("https://www.tramassso.com/api/bonoa/sso/exchange", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
    });
    if (!exchange.ok) return reply(400);
    const { id, username } = await exchange.json();
    if (typeof id !== "string" || typeof username !== "string" || !id || !username) return reply(400);
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const staged = await fetch(base + "/rest/v1/rpc/stage_tramassso_link", {
      method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ account: user.id, identity_id: id, handle: username }),
    });
    if (!staged.ok) return reply(502);
    return reply(200, { nonce: await staged.json(), username });
  } catch {
    return reply(502);
  }
});
