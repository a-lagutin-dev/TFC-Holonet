const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type, authorization",
  "Cache-Control": "no-store",
};
const reply = (status: number, message: string) =>
  Response.json({ message }, { status, headers });
async function rpc(name: string, args: Record<string, string>) {
  const r = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      apikey: service,
      Authorization: "Bearer " + service,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw Error("Unavailable");
  return await r.json();
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply(405, "POST");
  const denied = () => reply(401, "Неверный логин или пароль.");
  const busy = () => reply(503, "Вход временно недоступен. Попробуйте позже.");
  const slow = (s: number) =>
    reply(
      429,
      "Слишком много попыток. Повторите через " +
        Math.max(1, Math.ceil(s / 60)) +
        " мин. или войдите через Discord.",
    );
  try {
    if (Number(req.headers.get("content-length")) > 8192) return denied();
    const data = await req.json();
    const handle =
      typeof data?.login === "string" ? data.login.trim().toLowerCase() : "";
    if (
      !/^[a-z0-9_]{3,24}$/.test(handle) ||
      typeof data.password !== "string" ||
      !data.password ||
      data.password.length > 1024
    )
      return denied();
    const ip =
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-real-ip") ||
      req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
      "unknown";
    const network = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip)),
      ),
    )
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
    const wait = await rpc("login_reserve", { handle, network });
    if (wait !== 0) return typeof wait === "number" ? slow(wait) : busy();
    const r = await fetch(url + "/auth/v1/token?grant_type=password", {
      method: "POST",
      redirect: "error",
      headers: {
        apikey: Deno.env.get("SUPABASE_ANON_KEY")!,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: handle + "@login.tfc-holonet.invalid",
        password: data.password,
      }),
    });
    if (r.status === 429) return slow(5 * 60);
    if (!r.ok) return r.status >= 500 ? busy() : denied();
    const tokens = await r.json();
    const payload = tokens.access_token
      .split(".")[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const claims = JSON.parse(atob(payload));
    if (
      !claims.session_id ||
      claims.sub !== tokens.user.id ||
      !claims.amr?.some((x: { method: string }) => x.method === "password")
    )
      return denied();
    if (
      (await rpc("login_approve", {
        handle,
        account_id: tokens.user.id,
        session_key: claims.session_id,
      })) !== true
    )
      return denied();
    const { access_token, refresh_token, expires_at, expires_in } = tokens;
    return Response.json(
      {
        access_token,
        refresh_token,
        expires_at: expires_at || Math.floor(Date.now() / 1000) + expires_in,
        user: { id: tokens.user.id },
      },
      { headers },
    );
  } catch {
    return busy();
  }
});
