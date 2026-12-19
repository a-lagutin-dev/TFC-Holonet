function newsroom() {
  const faction = side;
  const modes = [
    ["draft", "Новость по фактам"],
    ["rewrite", "Правка текста"],
    ["headline", "Заголовок и лид"],
    ["plan", "План на 14 дней"],
  ];
  const sources = state.posts.filter(
    (p) => p.side === 0 && p.status === "live",
  );
  if (faction === 1 && sources.length)
    modes.push(["intercept", "Перехват Республики"]);
  form(
    "ИИ-редактор",
    "<p>" +
      (faction ? "Вестник КНС" : "Голос Корусанта") +
      " · Сначала черновик</p><label>Задача" +
      options("mode", modes) +
      "</label>" +
      '<div id="origin" hidden><label>Новость Республики' +
      options(
        "source",
        sources.map((p) => [p.id, p.title]),
      ) +
      '</label><label><input type="checkbox" name="confirm"> Использовать для перехвата КНС</label></div>' +
      input(
        "facts",
        "Факты, исходный текст или тема",
        "area",
        "",
        "maxlength=4500 required",
      ) +
      '<p class="hint">Текст получит Cloudflare Workers AI. Не указывайте личные данные. Проверьте имена и события перед публикацией.</p>',
    "Подготовить",
    async (v) => {
      const button = $("dialog form button[type=submit]");
      button.textContent = "Готовлю текст…";
      try {
        await rpc("read");
        const result = await api("/functions/v1/newsroom", {
          side: faction,
          mode: v.mode,
          facts: v.facts,
          source: v.confirm ? v.source : null,
        });
        if (!button.isConnected || !dialog.open || side !== faction) return;
        if (v.mode === "plan")
          return modal(
            "План на 14 дней",
            "<ol>" +
              result.days.map((day) => "<li>" + esc(day) + "</li>").join("") +
              "</ol>" +
              btn("newsroom", "К задачам"),
          );
        return account("edit", null, {
          title: result.title,
          lead: result.lead,
          body: v.mode === "headline" ? v.facts : result.body,
          status: "draft",
        });
      } finally {
        button.textContent = "Подготовить";
      }
    },
    btn("desk", "В редакцию") +
      (state.role === "owner" ? btn("aiLimit", "Лимит ИИ") : ""),
  );
  const fields = $("dialog form").elements;
  fields.mode.onchange = () => {
    const enabled = fields.mode.value === "intercept";
    $("#origin").hidden = !enabled;
    fields.confirm.required = enabled;
    fields.confirm.checked = false;
    fields.facts.required = !enabled;
  };
}
