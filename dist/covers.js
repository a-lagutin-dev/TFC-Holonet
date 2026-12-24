function coverControls() {
  return (
    '<details id="covers"><summary>✦ Создать обложку с ИИ</summary>' +
    '<p class="hint">Формат 16:9. В Cloudflare отправятся заголовок, лид и начало статьи. Каждый новый вариант расходует одну генерацию. Невыбранные варианты хранятся до 7 дней. Сброс суточных лимитов в 03:00 МСК.</p>' +
    '<label>Стиль<select id="art-style">' +
    [
      "Кинематографический",
      "Военный репортаж",
      "Голографическая сводка",
      "Пропаганда Республики",
      "Пропаганда КНС",
    ]
      .map((t) => "<option>" + t + "</option>")
      .join("") +
    "</select></label>" +
    '<p id="art-quota" role="status"></p><button id="generate" type="button" disabled>Создать обложку</button><div id="variants"></div><p id="art-status" role="status"></p></details>'
  );
}
function bindCovers(article, faction) {
  const root = $("#covers"),
    f = root.closest("form"),
    fields = f.elements,
    button = $("#generate"),
    quota = $("#art-quota"),
    status = $("#art-status"),
    box = $("#variants"),
    style = $("#art-style"),
    submit = f.querySelector("[type=submit]");
  let busy = false,
    loaded = false,
    remaining = 0;
  async function request(action, extra = {}) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    const lock = action !== "status";
    if (lock) submit.disabled = true;
    box.querySelectorAll("button").forEach((b) => (b.disabled = true));
    status.textContent =
      action === "generate"
        ? "Создаю обложку… Не закрывайте редактор."
        : action === "accept"
          ? "Сохраняю выбранное изображение…"
          : "Проверяю лимиты…";
    try {
      await rpc("read");
      const result = await api("/functions/v1/covers", {
        action,
        side: faction,
        article,
        ...extra,
      });
      if (!root.isConnected || !dialog.open || faction !== side) return;
      if (action === "accept") {
        fields.img.value = result.url;
        fields.img.dispatchEvent(new Event("change"));
        status.textContent =
          "Обложка выбрана. Сохраните статью, чтобы применить её.";
        box
          .querySelectorAll("button")
          .forEach(
            (b) =>
              (b.textContent =
                b.dataset.variant === extra.variant
                  ? "✓ Выбрано"
                  : "Использовать"),
          );
        return;
      }
      loaded = true;
      remaining = result.active
        ? Math.min(result.mine, result.site, result.article)
        : 0;
      quota.textContent =
        "Лично " +
        result.mine +
        " из " +
        result.cap +
        " · Сайт " +
        result.site +
        " из " +
        result.daily +
        " · На статью осталось " +
        result.article +
        " из 2";
      status.textContent =
        !result.active || !result.daily
          ? "Создание выключено супер администратором."
          : !result.article
            ? "Лимит этой статьи исчерпан. Можно выбрать готовую обложку или указать ссылку."
            : !remaining
              ? "Суточный лимит исчерпан."
              : result.variants.length
                ? "Выберите вариант. При выборе изображение получит общедоступную ссылку."
                : "";
      button.textContent = result.variants.length
        ? "Создать ещё один вариант"
        : "Создать обложку";
      box.replaceChildren();
      result.variants.forEach((v, i) => {
        const img = document.createElement("img"),
          b = document.createElement("button");
        img.src =
          v.url ||
          "data:image/" +
            (v.image.startsWith("/9j/")
              ? "jpeg"
              : v.image.startsWith("UklGR")
                ? "webp"
                : "png") +
            ";base64," +
            v.image;
        img.alt = "Обложка " + (i + 1);
        b.type = "button";
        b.dataset.variant = v.id;
        b.textContent =
          v.url === fields.img.value ? "✓ Выбрано" : "Использовать";
        b.onclick = () => request("accept", { variant: v.id });
        box.append(img, b);
      });
    } catch (err) {
      status.textContent = err.message;
      if (action !== "accept") loaded = false;
    } finally {
      busy = false;
      button.disabled = remaining <= 0;
      if (lock) submit.disabled = false;
      box.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  }
  root.ontoggle = () => {
    if (root.open && !loaded) request("status");
  };
  button.onclick = () => {
    const parts = [
      fields.title.value,
      fields.lead.value,
      fields.body.value,
    ].map((v) => v.trim());
    if (!parts[0] || (!parts[1] && !parts[2])) {
      status.textContent = "Укажите заголовок и добавьте лид или текст статьи.";
      return;
    }
    request("generate", {
      facts: parts.join("\n").slice(0, 1000),
      style: style.selectedIndex,
    });
  };
}
