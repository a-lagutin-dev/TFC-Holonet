export async function onRequestPost({ request, env }) {
  const { ticket, side, style, facts } = await request.json();
  if (!ticket || typeof ticket !== "string" || !env.AI)
    return new Response(null, { status: 403 });
  const claim = await fetch(
    "https://brhzpbrkaruyykxecibu.supabase.co/rest/v1/rpc/cover_claim",
    {
      method: "POST",
      headers: {
        apikey: "sb_publishable_vxnqdig-1hFd1kyziNHt7A_-x9jEY6J",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: ticket }),
    },
  );
  if (!claim.ok || (await claim.json()) !== true)
    return new Response(null, { status: 403 });
  const styles = [
    "Dramatic cinematic still, detailed sets, atmospheric rim light",
    "Documentary war photo, embedded frontline news photographer",
    "Holographic news reconstruction, cyan volumetric light, precise geometry",
    "Republic recruitment poster, heroic low angle, cream and red graphic shapes",
    "Separatist propaganda poster, blue steel geometry, dramatic droid silhouettes",
  ];
  const form = new FormData();
  form.set(
    "prompt",
    [
      "Wide 16:9 professional sci-fi news cover set during the Star Wars Clone Wars. One clear visual subject, strong composition, no captions, no typography, no watermark, no gore.",
      styles[style] || styles[0],
      side ? "Confederacy news" : "Galactic Republic news",
      String(facts).slice(0, 1000),
    ].join(" "),
  );
  form.set("width", "1024");
  form.set("height", "576");
  const data = new Response(form);
  const out = await env.AI.run("@cf/black-forest-labs/flux-2-klein-4b", {
    multipart: {
      body: data.body,
      contentType: data.headers.get("content-type"),
    },
  });
  return Response.json(
    { image: out.image },
    { headers: { "Cache-Control": "no-store" } },
  );
}
