const url = Deno.env.get("SUPABASE_URL")!,
  key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Cache-Control": "no-store",
};
const reply = (data: unknown, status = 200) =>
  Response.json(data, { headers, status });
async function rpc(name: string, args: unknown) {
  const r = await fetch(url + "/rest/v1/rpc/ai_" + name, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.message);
  return data;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({}, 405);
  let ticket: string | undefined;
  try {
    const auth = req.headers.get("authorization") || "";
    if (!auth.startsWith("Bearer "))
      return reply({ message: "Войдите в кабинет" }, 401);
    const who = await fetch(url + "/auth/v1/user", {
      headers: { apikey: key, Authorization: auth },
    });
    if (!who.ok) return reply({ message: "Войдите повторно" }, 401);
    const { id } = await who.json();
    const check = await fetch(url + "/rest/v1/rpc/discord_session", {
      method: "POST",
      headers: { apikey: key, Authorization: auth, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!check.ok || (await check.json()) !== id)
      return reply({ message: "Войдите через Discord" }, 403);
    const { side, mode, facts, source } = await req.json();
    if (
      !id ||
      ![0, 1].includes(side) ||
      !["draft", "rewrite", "headline", "plan", "intercept"].includes(mode) ||
      typeof facts !== "string" ||
      facts.length > 4500 ||
      (mode === "intercept"
        ? !source || typeof source !== "string" || side !== 1
        : !facts.trim())
    )
      return reply({ message: "Проверьте факты и источник" }, 400);
    const job = await rpc("start", {
      actor: id,
      faction: side,
      source_id: mode === "intercept" ? source : null,
    });
    ticket = job.ticket;
    const r = await fetch("https://tfc-holonet.pages.dev/api/ai", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket, mode, side, facts, source: job.source }),
      signal: AbortSignal.timeout(70000),
    });
    if (!r.ok) throw Error();
    const out = await r.json();
    const valid = (s: unknown, n: number) =>
      typeof s === "string" &&
      s.trim() &&
      s.length <= n &&
      !/(?:https?:|www\.|<|>|приказ\s*66|галактическ\S*\s+импери|истреблени\S*\s+джеда)/iu.test(
        s,
      );
    if (
      mode === "plan"
        ? !(
            Array.isArray(out.days) &&
            out.days.length === 14 &&
            out.days.every((s: unknown) => valid(s, 180)) &&
            Object.keys(out).length === 1
          )
        : !(
            Object.keys(out).sort().join() === "body,lead,title" &&
            valid(out.title, 125) &&
            valid(out.lead, 280) &&
            valid(out.body, 5000)
          )
    )
      throw Error();
    if (!(await rpc("finish", { token: ticket, ok: true }))) throw Error();
    return reply(out);
  } catch (e) {
    if (ticket)
      await rpc("finish", { token: ticket, ok: false }).catch(() => {});
    const msg = e instanceof Error ? e.message : "";
    return reply(
      {
        message: [
          "Нет доступа",
          "Дневной лимит исчерпан",
          "Недоступный источник",
          "ИИ пока выключен",
          "Подождите 20 секунд",
        ].includes(msg)
          ? msg
          : "Не удалось подготовить текст. Проверьте факты и повторите позже.",
      },
      400,
    );
  }
});
