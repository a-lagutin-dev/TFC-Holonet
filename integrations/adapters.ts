// Серверные адаптеры. Вызываются только после проверки роли, очереди и лимита.
export async function announce(
  post: {
    title: string;
    lead: string;
    img: string;
    status: string;
    side: number;
    id: string;
    cat: number;
  },
  first: boolean,
) {
  if (!first || post.status !== "live" || (post.side === 1 && post.cat === 5))
    return;
  const token = Deno.env.get("DISCORD_TOKEN"),
    channel = Deno.env.get(post.side ? "CIS_CHANNEL" : "REP_CHANNEL"),
    origin = Deno.env.get("PUBLIC_SITE");
  if (!token || !channel || !origin) throw Error("Discord не подключён");
  const url = new URL(
    "#" + (post.side ? "cis" : "rep") + "/post/" + post.id,
    origin,
  );
  const res = await fetch(
    "https://discord.com/api/v10/channels/" + channel + "/messages",
    {
      method: "POST",
      headers: {
        Authorization: "Bot " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: post.title,
            description: post.lead,
            url: url.href,
            image: post.img.startsWith("https://")
              ? { url: post.img }
              : undefined,
          },
        ],
      }),
    },
  );
  if (!res.ok) throw Error("Discord " + res.status);
}
export async function draft(facts: string, side: number) {
  const url = Deno.env.get("CLOUDFLARE_AI_URL"),
    key = Deno.env.get("CLOUDFLARE_AI_SECRET");
  if (
    !url?.startsWith("https://") ||
    !key ||
    Deno.env.get("CLOUDFLARE_FREE_TIER_CONFIRMED") !== "true"
  )
    throw Error("ИИ не подключён");
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ facts: facts.slice(0, 4000), side }),
  });
  if (!res.ok) throw Error("Worker " + res.status);
  const { title, lead, body } = await res.json();
  if (
    ![title, lead, body].every(
      (v, i) =>
        typeof v === "string" && v.trim() && v.length <= [125, 280, 40000][i],
    )
  )
    throw Error("Ошибка формата");
  return { title, lead, body, status: "draft" };
}
