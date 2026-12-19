const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  main = $("main");
const paths = {
  search: "M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0",
  user: "M5 21v-2a7 5 0 0 1 14 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  save: "M5 3h14v18l-7-5-7 5z",
  right: "M5 12h14m-6-6 6 6-6 6",
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  bolt: "M14 2L4 14h7l-1 8 10-13h-7z",
  all: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  close: "M5 5l14 14M19 5L5 19",
  cis: "M2 12l5-9h10l5 9-5 9H7zM6 12l3-5h6l3 5-3 5H9z",
  radio: "M9 8q-4 4 0 8M15 8q4 4 0 8M6 5q-7 7 0 14M18 5q7 7 0 14M12 12h.1",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
};
const ic = (k) =>
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[k] +
    '"/></svg>',
  esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
let side = 0,
  slide = 0,
  items = [],
  cats = [],
  saved = JSON.parse(localStorage.saved || "[]"),
  state = { posts: [], role: "guest", rev: 0 },
  session = JSON.parse(localStorage.session || "null"),
  ready = config.url && config.key,
  timer;
const url = (page = "", s = side) => "#" + (s ? "cis" : "rep") + "/" + page;
const btn = (a, t, label = t) =>
  '<button data-a="' +
  a +
  '" aria-label="' +
  esc(label) +
  '">' +
  t +
  "</button>";
function toast(s) {
  $("#toast").textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 4000);
}
function modal(title, html) {
  dialog.innerHTML =
    btn("close", ic("close"), "Закрыть") +
    "<h2>" +
    esc(title) +
    "</h2>" +
    html +
    '<p role="alert"></p>';
  dialog.showModal();
}
function picture(p) {
  return (
    '<img alt="" src="' +
    esc(
      p.img?.startsWith("https://") || /^img\/[0-5]\.webp\?v=[23456]$/.test(p.img)
        ? p.img.replace(/^((?:img\/)[0-5]\.webp\?v=)[2345]$/, "$1" + "6")
        : "img/" + (p.side ? 5 : 0) + ".webp?v=6",
    ) +
    '">'
  );
}
function meta(p) {
  return (
    "<small>" +
    esc(cats[p.cat]) +
    "</small> <time>" +
    esc(p.stamp) +
    " CRS</time>"
  );
}
function mark(p) {
  return (
    '<button class="mark ' +
    (saved.includes(p.id) ? "on" : "") +
    '" data-a="save:' +
    p.id +
    '" aria-label="' +
    (saved.includes(p.id) ? "Убрать из сохранённых" : "Сохранить") +
    '">' +
    ic("save") +
    "</button>"
  );
}
function cards(list) {
  return (
    list
      .map(
        (p) =>
          '<article><a href="' +
          url("post/" + p.id) +
          '">' +
          picture(p) +
          "<div>" +
          meta(p) +
          "<h3>" +
          esc(p.title) +
          "</h3><p>" +
          esc(p.lead) +
          "</p></div></a>" +
          mark(p) +
          "</article>",
      )
      .join("") || "<p>Здесь пока нет публикаций.</p>"
  );
}
function hero() {
  let a = items.slice(0, 4),
    p = a[slide % a.length];
  if (!p) return "";
  return (
    '<a class="cover" href="' +
    url("post/" + p.id) +
    '">' +
    picture(p) +
    '<b class="urgent"><i></i> Срочно</b><div>' +
    meta(p) +
    "<h1>" +
    esc(p.title) +
    "</h1><p>" +
    esc(p.lead) +
    "</p><strong>Читать полностью " +
    ic("right") +
    '</strong></div></a><div class="ctrl">' +
    a
      .map((_, i) =>
        btn("go:" + i, "", "Слайд " + (i + 1)).replace(
          "<button",
          '<button class="' + (slide === i ? "current" : "dot") + '"',
        ),
      )
      .join("") +
    btn("prev", ic("prev"), "Назад") +
    btn("next", ic("next"), "Далее") +
    "</div>"
  );
}
function feature() {
  return (
    '<section><div id="hero">' +
    hero() +
    "</div><aside><h2>" +
    ic("bolt") +
    "Главные заголовки</h2>" +
    items
      .slice(1, 6)
      .map(
        (p, i) =>
          '<a href="' +
          url("post/" + p.id) +
          '"><em>0' +
          (i + 1) +
          "</em><div><time>" +
          esc(p.stamp.slice(-5)) +
          "</time> <small>" +
          esc(cats[p.cat]) +
          "</small><h3>" +
          esc(p.title) +
          "</h3></div></a>",
      )
      .join("") +
    '</aside></section><div class="ticker"><b>' +
    ic("radio") +
    " Экстренные новости</b><div><span>" +
    [...items, ...items]
      .map(
        (p) => '<a href="' + url("post/" + p.id) + '">' + esc(p.title) + "</a>",
      )
      .join("") +
    "</span></div></div>"
  );
}
function render() {
  let [f, page = "", id] = location.hash.slice(1).split("/"),
    old = side;
  side = +(f === "cis");
  if (state.settings) {
    const migrate = (key) =>
      /^s([0-9]|1[0-2])$/.test(key)
        ? "00000000-0000-4000-8000-" +
          String(Number(key.slice(1)) + 1).padStart(12, "0")
        : key;
    id = migrate(id);
    saved = [...new Set(saved.map(migrate))];
  }
  slide = 0;
  cats = (state.settings?.sections || sections)[side];
  items = (state.settings ? state.posts : seed).filter(
    (p) => p.side === side && p.status === "live",
  );
  document.body.className = side ? "red" : "";
  let name = side ? "Вестник Независимых Систем" : "Голос Корусанта";
  document.title = name + " • TFC";
  let logo = '<img width="21" alt="" src="logo.svg?v=6">';
  $("header").innerHTML =
    '<div class="bar"><a class="brand" href="' +
    url() +
    '">' +
    (side ? ic("cis") : logo) +
    "<div>" +
    name +
    '<sub>The Force Conflict</sub></div></a><div class="switch"><a href="#rep/">' +
    logo +
    ' Республика</a><a href="#cis/">' +
    ic("cis") +
    ' КНС</a></div><div class="tools">' +
    btn("search", ic("search"), "Поиск") +
    '<a aria-label="Сохранённые" href="' +
    url("saved") +
    '">' +
    ic("save") +
    "</a>" +
    btn(
      "user",
      ic("user") + (session ? "Кабинет" : "Войти"),
      session ? "Кабинет" : "Войти",
    ) +
    "</div></div><nav><div>" +
    ["Главная", ...cats]
      .map(
        (c, i) =>
          "<a " +
          ((!i && !page) || (page === "cat" && +id === i - 1)
            ? 'class="selected"'
            : "") +
          ' href="' +
          url(i ? "cat/" + (i - 1) : "") +
          '">' +
          (!i ? ic("all") : "") +
          c +
          "</a>",
      )
      .join("") +
    "<span><i></i> В эфире</span></div></nav>";
  $("footer").innerHTML =
    '<a href="' +
    url() +
    '">' +
    name +
    " • The Force Conflict</a>" +
    btn("suggest", "Предложить пост") +
    btn("contact", "Обращение в редакцию");
  let p = items.find((x) => x.id === id);
  if (page === "post" && p) {
    document.title = p.title + " | " + name;
    main.innerHTML =
      '<div class="story"><a href="' +
      url() +
      '">‹ На главную</a><div>' +
      meta(p) +
      "</div><h1>" +
      esc(p.title) +
      "</h1><p><b>" +
      esc(p.lead) +
      "</b></p>" +
      picture(p) +
      "<p>" +
      esc(p.body) +
      "</p>" +
      (/^https:\/\//.test(p.link)
        ? '<a rel="noopener noreferrer" target="_blank" href="' +
          esc(p.link) +
          '">Видео или документ ↗</a>'
        : "") +
      "<div>" +
      mark(p) +
      btn("copy", "Скопировать ссылку") +
      btn("share", "Поделиться") +
      "</div></div>";
  } else {
    let home = !page;
    main.innerHTML =
      (home ? feature() : '<a href="' + url() + '">‹ На главную</a>') +
      '<div class="line"><h2>' +
      (home
        ? "Лента новостей"
        : page === "saved"
          ? "Сохранённые"
          : cats[id] || "Публикации") +
      '</h2><select aria-label="Порядок"><option>Сначала новые</option><option>Сначала старые</option></select></div><div class="grid"></div>';
    let list = home
      ? items.slice(1)
      : items.filter((x) =>
          page === "saved" ? saved.includes(x.id) : x.cat === +id,
        );
    $(".grid").innerHTML = cards(list);
    $("select").onchange = () => ($(".grid").innerHTML = cards(list.reverse()));
  }
  if (side !== old && side) {
    let el = document.createElement("button");
    el.className = "signal";
    el.textContent = "СИГНАЛ ПЕРЕХВАЧЕН // КНС";
    document.body.append(el);
    el.onclick = () => el.remove();
    setTimeout(() => el.remove(), 850);
  }
}
function search() {
  modal(
    "Поиск по изданию",
    '<input type="search" placeholder="Название, планета, рубрика" autofocus><div id="hits"></div>',
  );
  let input = $("dialog input");
  input.oninput = () => {
    $("#hits").innerHTML =
      items
        .filter((p) =>
          [p.title, p.lead, p.body, cats[p.cat]]
            .join(" ")
            .toLowerCase()
            .includes(input.value.toLowerCase().trim()),
        )
        .map(
          (p) =>
            '<a href="' + url("post/" + p.id) + '">' + esc(p.title) + "</a>",
        )
        .join("") || "Ничего не найдено";
  };
  input.oninput();
}
document.addEventListener("click", async (e) => {
  if (e.target.closest("dialog a")) dialog.close();
  let [a, id] = (e.target.closest("[data-a]")?.dataset.a || "").split(":");
  if (!a) return;
  if (a === "close") dialog.close();
  else if (a === "discord") await startDiscord(e.target.closest("button"));
  else if (["go", "prev", "next"].includes(a)) {
    let n = Math.min(items.length, 4);
    slide = a === "go" ? +id : (slide + n + (a === "next" ? 1 : -1)) % n;
    $("#hero").innerHTML = hero();
  } else if (a === "search") search();
  else if (a === "save") {
    saved = saved.includes(id) ? saved.filter((x) => x !== id) : [...saved, id];
    localStorage.saved = JSON.stringify(saved);
    render();
    toast(
      saved.includes(id)
        ? "Сохранено в этом браузере"
        : "Удалено из сохранённых",
    );
  } else if (["copy", "share"].includes(a)) {
    try {
      if (a === "share" && navigator.share)
        await navigator.share({ title: document.title, url: location.href });
      else {
        await navigator.clipboard.writeText(location.href);
        toast("Ссылка скопирована");
      }
    } catch (e) {
      if (e.name !== "AbortError")
        modal("Ссылка", '<input readonly value="' + esc(location.href) + '">');
    }
  } else account(a, id);
});
onhashchange = () => {
  dialog.close();
  render();
  scrollTo(0, 0);
};
render();
if (ready) bootAuth();
