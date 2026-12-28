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
const linePrefix = /^[ \t]*(##|>|-|\d+\.)[ \t]+/;
const maxDepth = 3;
function listItem(line) {
  const m = line.match(/^([ \t]*)(-|\d+\.)[ \t]+/);
  if (!m) return null;
  return {
    depth: Math.floor(m[1].replace(/\t/g, "  ").length / 2),
    marker: m[2],
    body: line.slice(m[0].length),
  };
}
function articleText(value) {
  const blocks = [],
    stack = [];
  let paragraph = [];
  function flush() {
    if (paragraph.length) blocks.push("<p>" + paragraph.join("<br>") + "</p>");
    paragraph = [];
  }
  function closeList() {
    blocks.push("</li></" + stack.pop() + ">");
  }
  for (const line of (value || "").split(/\r?\n/)) {
    const item = listItem(line);
    if (item) {
      flush();
      const depth = Math.min(item.depth, stack.length, maxDepth),
        group = item.marker === "-" ? "ul" : "ol";
      while (stack.length > depth + 1) closeList();
      if (stack[depth] && stack[depth] !== group) closeList();
      if (stack.length === depth) {
        stack.push(group);
        blocks.push("<" + group + ">");
      } else blocks.push("</li>");
      blocks.push("<li>" + inlineArticle(item.body));
      continue;
    }
    while (stack.length) closeList();
    const prefix = line.match(linePrefix)?.[1];
    if (!prefix && line.trim()) {
      paragraph.push(inlineArticle(line));
      continue;
    }
    flush();
    if (prefix) {
      const tag = prefix === "##" ? "h3" : "blockquote";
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
  }
  while (stack.length) closeList();
  flush();
  return '<div class="prose">' + blocks.join("") + "</div>";
}
function changeLevel(field, key) {
  const text = field.value,
    start = field.selectionStart,
    end = field.selectionEnd;
  const a = text.slice(0, start).lastIndexOf("\n") + 1;
  const newline = text.indexOf(
    "\n",
    end > start && text[end - 1] === "\n" ? end - 1 : end,
  );
  let b = newline < 0 ? text.length : newline;
  const lines = text.slice(a, b).split("\n"),
    first = listItem(lines[0]);
  const prev = listItem(
    text
      .slice(0, Math.max(0, a - 1))
      .split("\n")
      .at(-1),
  );
  const hint = (message) => {
    field.closest(".writing").querySelector("small").textContent = message;
  };
  let result;
  if (key === "child") {
    const last = lines.at(-1),
      parent = listItem(last);
    if (!last.trim() || (parent && !parent.body.trim()))
      return hint("Сначала введите текст основного пункта.");
    if (parent?.depth >= maxDepth)
      return hint("Достигнут четвёртый уровень списка.");
    if (!parent)
      lines[lines.length - 1] = "- " + last.replace(linePrefix, "").trimStart();
    lines.push(
      "  ".repeat((parent?.depth || 0) + 1) +
        (parent && parent.marker !== "-" ? "1. " : "- "),
    );
    result = lines.join("\n");
  } else {
    const up = key === "outdent";
    if (up && (!first || !first.depth))
      return hint("Этот пункт уже на верхнем уровне.");
    if (!up && (!prev || !prev.body.trim() || prev.depth < (first?.depth || 0)))
      return hint("Для вложения нужен предыдущий пункт списка.");
    const base = first?.depth || 0;
    // Keep children attached when moving their parent.
    while (b < text.length) {
      const stop = text.indexOf("\n", b + 1),
        next = stop < 0 ? text.length : stop;
      const line = text.slice(b + 1, next);
      if (!(listItem(line)?.depth > base)) break;
      lines.push(line);
      b = next;
    }
    if (lines.some((l) => !l.trim()))
      return hint("Выберите пункты без пустых строк.");
    if (!up && lines.some((l) => listItem(l)?.depth >= maxDepth))
      return hint("Достигнут четвёртый уровень списка.");
    result = lines
      .map((l) => {
        const item = listItem(l);
        const depth = Math.max(0, (item?.depth ?? base) + (up ? -1 : 1));
        return (
          "  ".repeat(depth) +
          (item?.marker || (prev?.marker === "-" ? "-" : "1.")) +
          " " +
          (item?.body ?? l.trimStart())
        );
      })
      .join("\n");
  }
  if (text.length - b + a + result.length > field.maxLength)
    return hint("Превышен лимит текста.");
  field.focus({ preventScroll: true });
  field.setRangeText(
    result,
    a,
    b,
    key === "child" || start === end ? "end" : "select",
  );
  field.dispatchEvent(new Event("input", { bubbles: true }));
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
    ["child", "Добавить подпункт", "+ Подпункт"],
    ["indent", "Сделать подпунктом", "→"],
    ["outdent", "На уровень выше", "←"],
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
    "</textarea><small>«+ Подпункт» добавляет строку под текущим пунктом. Стрелки меняют уровень выделенных строк.</small></div>"
  );
}
function formatSelection(field, key) {
  if (["child", "indent", "outdent"].includes(key))
    return changeLevel(field, key);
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
          (key === "1." && /^\s*\d+\.\s/.test(l))),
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
        (!undo && (key === "1." || key === "-")
          ? "  ".repeat(Math.min(maxDepth, listItem(line)?.depth || 0))
          : "") +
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
  function cover(local) {
    clearTimeout(timer);
    const img = f.img.value.trim();
    poster.querySelector("img")?.remove();
    if (img && (!img.startsWith("https://") || !f.img.validity.valid)) {
      note.textContent = "Укажите прямую HTTPS-ссылку на изображение.";
      return;
    }
    const src = local ?? (img || (post.img?.startsWith("img/") ? post.img : ""));
    const element = document.createElement("template");
    element.innerHTML = picture({ img: src, side });
    const photo = element.content.firstElementChild;
    if (local) photo.src = local;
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
  const hint = body.closest(".writing").querySelector("small"),
    defaultHint = hint.textContent;
  body.addEventListener("input", () => (hint.textContent = defaultHint));
  body.onkeydown = (e) => {
    if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      changeLevel(body, e.key === "ArrowRight" ? "indent" : "outdent");
      return;
    }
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
  bindMedia(form, cover);
  update();
  cover();
}
