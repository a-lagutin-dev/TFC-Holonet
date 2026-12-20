// Article content stays plain text. Only paired delimiters produce fixed tags.
const inlineStyles = { "**": "b", _: "i", "++": "u", "~~": "s" };
function inlineArticle(line, plain = false) {
  const parts = line.split(/(\*\*|~~|\+\+|(?<![\p{L}\d])_|_(?![\p{L}\d]))/u);
  const open = [];
  for (let i = 1; i < parts.length; i += 2) {
    const key = parts[i],
      tag = inlineStyles[key],
      last = open.at(-1);
    if (last && parts[last] === key && /\S$/.test(parts[i - 1])) {
      parts[open.pop()] = plain ? "" : "<" + tag + ">";
      parts[i] = plain ? "" : "</" + tag + ">";
    } else if (/^\S/.test(parts[i + 1])) open.push(i);
  }
  return parts.map((p, i) => (plain || i % 2 ? p : esc(p))).join("");
}
const linePrefix = /^(##|>|-|\d+\.)[ \t]+/;
function articleText(value) {
  const blocks = [];
  let list = "",
    paragraph = [];
  function flush() {
    if (paragraph.length) blocks.push("<p>" + paragraph.join("<br>") + "</p>");
    paragraph = [];
    if (list) blocks.push("</" + list + ">");
    list = "";
  }
  for (const line of (value || "").split(/\r?\n/)) {
    const prefix = line.match(linePrefix)?.[1];
    if (!prefix && line.trim()) {
      if (list) flush();
      paragraph.push(inlineArticle(line));
      continue;
    }
    const group = prefix === "-" ? "ul" : prefix?.endsWith(".") ? "ol" : "";
    if (!group || group !== list) flush();
    if (!prefix) continue;
    if (group && !list) {
      list = group;
      blocks.push("<" + list + ">");
    }
    const tag = group ? "li" : prefix === "##" ? "h3" : "blockquote";
    blocks.push(
      "<" +
        tag +
        ">" +
        inlineArticle(line.replace(linePrefix, "")) +
        "</" +
        tag +
        ">",
    );
  }
  flush();
  return '<div class="prose">' + blocks.join("") + "</div>";
}
function editorText(value) {
  const tools = [
    ["**", "Полужирный", "<b>Ж</b>"],
    ["_", "Курсив", "<i>К</i>"],
    ["++", "Подчёркнутый", "<u>Ч</u>"],
    ["~~", "Зачёркнутый", "<s>З</s>"],
    ["##", "Подзаголовок", "H2"],
    [">", "Цитата", "❝"],
    ["-", "Маркированный список", "• ≡"],
    ["1.", "Нумерованный список", "1. ≡"],
    ["clear", "Снять форматирование", "T×"],
  ];
  return (
    '<div class="writing"><label for="copy-body">Текст статьи</label><div class="format" role="toolbar" aria-label="Форматирование">' +
    tools
      .map(
        ([key, title, icon]) =>
          '<button type="button" data-fmt="' +
          key +
          '" title="' +
          title +
          '" aria-label="' +
          title +
          '">' +
          icon +
          "</button>",
      )
      .join("") +
    '</div><textarea id="copy-body" name="body" required maxlength="40000">' +
    esc(value) +
    "</textarea><small>Выделите фрагмент или поставьте курсор в строку для оформления.</small></div>"
  );
}
function formatSelection(field, key) {
  const text = field.value,
    marker = inlineStyles[key];
  let a = field.selectionStart,
    b = field.selectionEnd;
  if (!marker && (key !== "clear" || a === b)) {
    a = text.slice(0, a).lastIndexOf("\n") + 1;
    if (b > a && text[b - 1] === "\n") b--;
    const end = text.indexOf("\n", b);
    b = end < 0 ? text.length : end;
  }
  if (
    marker &&
    text.slice(0, a).endsWith(key) &&
    text.slice(b).startsWith(key)
  ) {
    a -= key.length;
    b += key.length;
  }
  const lines = text.slice(a, b).split("\n");
  const undo = lines.every(
    (l) =>
      !l.trim() ||
      (marker
        ? l.trim().length > key.length * 2 &&
          l.trim().startsWith(key) &&
          l.trim().endsWith(key)
        : l.match(linePrefix)?.[1] === key ||
          (key === "1." && /^\d+\.\s/.test(l))),
  );
  let number = 0;
  const result = lines
    .map((line) => {
      if (!line.trim() && lines.length > 1) return line;
      if (key === "clear")
        return inlineArticle(line.replace(linePrefix, ""), true);
      if (marker) {
        if (!line.trim()) return key + "текст" + key;
        return line.replace(/\S.*\S|\S/, (s) =>
          undo ? s.slice(key.length, -key.length) : key + s + key,
        );
      }
      return (
        (undo && line.trim()
          ? ""
          : (key === "1." ? ++number + "." : key) + " ") +
        line.replace(linePrefix, "")
      );
    })
    .join("\n");
  if (text.length - b + a + result.length > field.maxLength)
    return toast("Превышен лимит текста");
  field.focus({ preventScroll: true });
  field.setRangeText(result, a, b, "select");
  if (marker && a === b)
    field.setSelectionRange(a + key.length, a + key.length + 5);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
function previewPanel() {
  return '<section id="proof"><div class="proof-bar"><b>Предпросмотр</b><button type="button" aria-pressed="true">Статья</button><button type="button" aria-pressed="false">Лента</button></div><div class="proof-note" role="status"></div><div class="poster"><div></div></div><div class="text"></div></section>';
}
function bindEditor(post) {
  const proof = $("#proof"),
    form = proof.closest("form"),
    f = form.elements,
    body = f.body;
  const poster = proof.querySelector(".poster"),
    note = proof.querySelector(".proof-note"),
    tabs = proof.querySelectorAll("button");
  let timer;
  function update() {
    const p = { cat: f.cat.value, stamp: f.stamp.value };
    poster.lastElementChild.innerHTML =
      meta(p) +
      "<h1>" +
      esc(f.title.value || "Заголовок статьи") +
      "</h1><p>" +
      esc(f.lead.value) +
      "</p>";
    proof.querySelector(".text").innerHTML = articleText(body.value);
  }
  function cover() {
    const img = f.img.value.trim();
    poster.querySelector("img")?.remove();
    if (img && (!img.startsWith("https://") || !f.img.validity.valid)) {
      note.textContent = "Укажите прямую HTTPS-ссылку на изображение.";
      return;
    }
    const src = img || (post.img?.startsWith("img/") ? post.img : "");
    const element = document.createElement("template");
    element.innerHTML = picture({ img: src, side });
    const photo = element.content.firstElementChild;
    note.textContent = "Загрузка обложки…";
    photo.onload = () => {
      if (photo.isConnected)
        note.textContent = src ? "" : "Стандартная обложка";
    };
    photo.onerror = () => {
      if (photo.isConnected) {
        photo.remove();
        note.textContent = "Обложку не удалось загрузить. Проверьте ссылку.";
      }
    };
    poster.prepend(photo);
  }
  for (const button of form.querySelectorAll("[data-fmt]")) {
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = () => formatSelection(body, button.dataset.fmt);
  }
  body.onkeydown = (e) => {
    const key = { b: "**", i: "_", u: "++" }[e.key.toLowerCase()];
    if ((e.ctrlKey || e.metaKey) && key) {
      e.preventDefault();
      formatSelection(body, key);
    }
  };
  tabs.forEach(
    (tab, i) =>
      (tab.onclick = () => {
        tabs.forEach((t) => t.setAttribute("aria-pressed", String(t === tab)));
        proof.classList.toggle("feed", !!i);
        poster.className = i ? "cover" : "poster";
      }),
  );
  form.addEventListener("input", (e) => {
    if (e.target === f.img) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (proof.isConnected) cover();
      }, 350);
    } else if ([body, f.title, f.lead, f.cat, f.stamp].includes(e.target))
      update();
  });
  f.img.addEventListener("change", () => {
    clearTimeout(timer);
    cover();
  });
  update();
  cover();
}
