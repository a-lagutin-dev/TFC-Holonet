export default {
  async fetch(req, env) {
    if (
      !env.SECRET ||
      req.headers.get("authorization") !== "Bearer " + env.SECRET ||
      req.method !== "POST"
    )
      return new Response(null, { status: 403 });
    const { facts, side } = await req.json();
    const result = await env.AI.run(env.MODEL, {
      messages: [
        {
          role: "system",
          content:
            "Черновик ГолоНета на русском. Конец Войны клонов. Только переданные факты. Не придумывай смерти, Приказ 66, падение Ордена, Империю. Без Земли и реальной политики. Верни только JSON со строками title, lead, body. Тон — " +
            (side ? "сопротивление КНС" : "официальное сообщение Республики"),
        },
        { role: "user", content: String(facts).slice(0, 4000) },
      ],
    });
    try {
      return Response.json(JSON.parse(result.response));
    } catch {
      return new Response(null, { status: 502 });
    }
  },
};
