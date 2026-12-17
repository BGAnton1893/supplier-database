// STEP 3. Supabase > Edge Functions > new function named exactly: claude
// Secret needed: ANTHROPIC_API_KEY. Optional: MODEL_SEARCH, MODEL_IMPORT.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // The site asks this to know whether the key is in place. It reveals nothing else.
  if (req.method === "GET") return reply(200, { ready: Boolean(Deno.env.get("ANTHROPIC_API_KEY")) });
  if (req.method !== "POST") return reply(405, { code: "invalid_request" });
  try {
    // Who is asking? The database itself checks the login and the member list.
    const check = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/is_member", {
      method: "POST",
      headers: {
        Authorization: req.headers.get("Authorization") ?? "",
        apikey: req.headers.get("apikey") ?? "",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (check.status === 401) return reply(401, { code: "session_expired" });
    if (!check.ok || (await check.json()) !== true) return reply(403, { code: "not_granted" });

    const { prompt, image, tier } = await req.json();
    if (typeof prompt !== "string" || !prompt || prompt.length > 260000) return reply(400, { code: "prompt_too_large" });
    if (image && (typeof image !== "string" || image.length > 6000000)) return reply(400, { code: "image_rejected" });

    const quick = tier === "quick";
    const content: unknown[] = [];
    if (image) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } });
    content.push({ type: "text", text: prompt });
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "",
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: quick
          ? Deno.env.get("MODEL_SEARCH") || "claude-haiku-5-5"
          : Deno.env.get("MODEL_IMPORT") || "claude-sonnet-5-5",
        max_tokens: quick ? 4000 : 16000,
        messages: [{ role: "user", content }],
      }),
    });
    const out = await r.json();
    if (!r.ok) {
      console.error("Claude API", r.status, out?.error?.type, out?.error?.message);
      return reply(502, { code: r.status === 429 || r.status === 529 ? "rate_limited" : r.status === 401 || r.status === 403 ? "bad_key" : "upstream_error" });
    }
    if (out.stop_reason === "refusal") return reply(502, { code: "refused" });
    if (out.stop_reason === "max_tokens") return reply(502, { code: "invalid_json" });
    const text = (out.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
    return reply(200, { text });
  } catch (e) {
    console.error(e);
    return reply(500, { code: "upstream_error" });
  }
});
