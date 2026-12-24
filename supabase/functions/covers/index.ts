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
  const r = await fetch(url + "/rest/v1/rpc/" + name, {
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
    const { side, article, action, style, facts, variant } = await req.json();
    const uuid = (s: unknown) =>
      typeof s === "string" &&
      /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
    if (!id || !uuid(article) || ![0, 1].includes(side))
      return reply({ message: "Проверьте статью" }, 400);
    const task = (op: string, job_id?: string, payload?: string) =>
      rpc("cover_task", {
        who: id,
        side_id: side,
        post_id: article,
        op,
        job_id,
        payload,
      });
    if (action === "status") return reply(await task("status"));
    if (
      action === "generate" &&
      typeof facts === "string" &&
      facts.trim() &&
      facts.length <= 1000 &&
      [0, 1, 2, 3, 4].includes(style)
    ) {
      const { ticket } = await task("generate");
      try {
        const res = await fetch("https://tfc-holonet.pages.dev/api/cover", {
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket, side, facts, style }),
          signal: AbortSignal.timeout(80000),
        });
        if (!res.ok) throw Error();
        const { image } = await res.json();
        if (typeof image !== "string" || !mime(image) || image.length > 4000000)
          throw Error();
        return reply(await task("finish", ticket, image));
      } catch {
        await task("fail", ticket);
        return reply(
          {
            message:
              "Обложку создать не удалось. Попробуйте позже. Проверьте остаток лимита.",
          },
          503,
        );
      }
    }
    if (action === "accept" && uuid(variant)) {
      const data = await task("fetch", variant);
      if (data?.url) return reply({ url: data.url });
      if (!data?.image) throw Error("Вариант недоступен");
      const type = mime(data.image);
      if (!type) throw Error();
      const base = url + "/storage/v1",
        bucket = "news-covers",
        admin = { apikey: key, Authorization: "Bearer " + key };
      const check = await fetch(base + "/bucket/" + bucket, { headers: admin });
      if (!check.ok) {
        const create = await fetch(base + "/bucket", {
          method: "POST",
          headers: { ...admin, "Content-Type": "application/json" },
          body: JSON.stringify({
            id: bucket,
            name: bucket,
            public: true,
            file_size_limit: 3145728,
            allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
          }),
        });
        if (
          !create.ok &&
          !(await fetch(base + "/bucket/" + bucket, { headers: admin })).ok
        )
          throw Error();
      }
      const path = bucket + "/" + variant + "." + type.split("/")[1];
      const upload = await fetch(base + "/object/" + path, {
        method: "POST",
        headers: { ...admin, "Content-Type": type, "x-upsert": "true" },
        body: Uint8Array.from(atob(data.image), (c) => c.charCodeAt(0)),
      });
      if (!upload.ok) throw Error();
      const link = base + "/object/public/" + path;
      await task("store", variant, link);
      return reply({ url: link });
    }
    return reply({ message: "Проверьте параметры обложки" }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    return reply(
      {
        message:
          /^(Нет доступа|Личный лимит|У статьи уже|Лимит сайта|Генерация обложек|Дождитесь предыдущей|Вариант недоступен)/.test(
            msg,
          )
            ? msg
            : "Не удалось обработать обложку. Повторите позже.",
      },
      400,
    );
  }
});
function mime(data: string) {
  return data.startsWith("/9j/")
    ? "image/jpeg"
    : data.startsWith("iVBOR")
      ? "image/png"
      : data.startsWith("UklGR")
        ? "image/webp"
        : "";
}
