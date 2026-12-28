const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  main = $("main");
const paths = {
  star: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  hall: "M2 9l10-6 10 6zM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20",
  shield: "M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM9 11l2 2 4-4",
  blade: "M3 21l5-5m-2-2 4 4M8 13L19 2l3 3-11 11M4 3l6 6m5 6 6 6m-2-7-5 5",
  people:
    "M2 20v-1a6 5 0 0 1 12 0v1M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4q6 3 0 7m1 4q5 0 5 5",
  plus: "M12 4v16M4 12h16",
  mail: "M2 5h20v14H2zM2 6l10 7L22 6",
  link: "M10 14l4-4m-5 0 5-5a4 4 0 0 1 6 6l-3 3M7 10l-3 3a4 4 0 0 0 6 6l5-5",
  share: "M4 12l16-9-6 18-3-7zM11 14l9-11",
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
document.addEventListener("error", (e) => {
  const image = e.target;
  if (!image.dataset?.fallback || image.closest("#proof")) return;
  const fallback = image.dataset.fallback;
  delete image.dataset.fallback;
  if (image.getAttribute("src") !== fallback) image.src = fallback;
}, true);
function picture(p) {
  const fallback = "img/" + (p.side ? 5 : 0) + ".webp?v=13";
  const local = /^img\/[0-5]\.webp(?:\?v=\d+)?$/.test(p.img);
  const src = local ? p.img.split("?")[0]+"?v=13" :
    p.img?.startsWith("https://") ? p.img : fallback;
  return '<img alt="" data-fallback="' + fallback + '" src="' + esc(src) + '">';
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
    '<b class="urgent">Главное</b><div>' +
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
function headlines(current) {
  const list = items.filter((x) => x !== current).slice(0, 5);
  if (!list.length) return "";
  return (
    "<aside><h2>" +
    ic("bolt") +
    "Главные заголовки</h2>" +
    list
      .map(
        (p) =>
          '<a href="' +
          url("post/" + p.id) +
          '">' +
          picture(p) +
          "<div><time>" +
          esc(p.stamp.slice(-5)) +
          " CRS</time><h3>" +
          esc(p.title) +
          "</h3></div></a>",
      )
      .join("") +
    "</aside>"
  );
}
function menu(page, id, p) {
  const icons = ["all", "star", "hall", "shield", "blade", "radio", "people"];
  return (
    '<nav aria-label="Рубрики"><h2>Рубрики</h2><div>' +
    ["Главная", ...cats, "Сохранённые"]
      .map((c, i) => {
        const path =
          i === 0 ? "" : i > cats.length ? "saved" : "cat/" + (i - 1);
        const selected =
          path ===
          (p ? "cat/" + p.cat : page === "cat" ? page + "/" + id : page);
        return (
          "<a " +
          (selected ? 'class="selected" aria-current="page"' : "") +
          ' href="' +
          url(path) +
          '">' +
          ic(i > cats.length ? "save" : icons[i] || "radio") +
          esc(c) +
          "</a>"
        );
      })
      .join("") +
    '</div><div class="actions">' +
    btn("suggest", ic("plus") + "Предложить пост", "Предложить пост") +
    btn("contact", ic("mail") + "В редакцию", "Обращение в редакцию") +
    "</div></nav>"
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
  let logo = '<img width="21" alt="" src="logo.svg?v=13">';
  $("header").innerHTML =
    '<div class="bar"><div class="switch"><a href="#rep/">' +
    logo +
    ' Республика</a><a href="#cis/">' +
    ic("cis") +
    " КНС</a></div>" +
    '<a class="brand" href="' +
    url() +
    '"><span>' +
    (side ? ic("cis") : logo) +
    "TFC HOLONET</span><sub>" +
    name +
    "</sub></a>" +
    '<div class="tools">' +
    btn("search", ic("search"), "Поиск") +
    btn(
      "user",
      ic("user") + (session ? "Кабинет" : "Войти"),
      session ? "Кабинет" : "Войти",
    ) +
    "</div></div>" +
    (items.length
      ? '<div class="ticker"><b>' +
        ic("radio") +
        " В эфире</b><div><span>" +
        items
          .slice(0, 6)
          .map(
            (x) =>
              '<a href="' + url("post/" + x.id) + '">' + esc(x.title) + "</a>",
          )
          .join("") +
        "</span></div></div>"
      : "");
  $("footer").innerHTML =
    '<a href="' +
    url() +
    '">' +
    name +
    " • The Force Conflict</a>" +
    btn("suggest", "Предложить пост") +
    btn("contact", "Обращение в редакцию");
  let p = items.find((x) => x.id === id);
  main.innerHTML =
    menu(page, id, p) +
    "<section></section>" +
    headlines(page === "post" ? p : items[0]);
  const center = $("main section");
  const active = $("nav .selected");
  if (active)
    $("nav").scrollLeft =
      active.offsetLeft - ($("nav").clientWidth - active.offsetWidth) / 2;
  if (page === "post" && p) {
    document.title = p.title + " | " + name;
    center.innerHTML =
      '<div class="story"><div class="utilities"><a href="' +
      url("cat/" + p.cat) +
      '">' +
      ic("prev") +
      esc(cats[p.cat]) +
      "</a>" +
      mark(p) +
      btn("copy", ic("link"), "Скопировать ссылку") +
      btn("share", ic("share") + "<span>Поделиться</span>", "Поделиться") +
      "</div>" +
      '<div class="poster">' +
      picture(p) +
      "<div>" +
      meta(p) +
      "<h1>" +
      esc(p.title) +
      "</h1><p>" +
      esc(p.lead) +
      "</p></div></div>" +
      '<div class="text">' +
      articleText(p.body) +
      (/^https:\/\//.test(p.link)
        ? '<a rel="noopener noreferrer" target="_blank" href="' +
          esc(p.link) +
          '">Видео или документ ↗</a>'
        : "") +
      '<a class="back" href="' +
      url() +
      '">' +
      ic("prev") +
      "На главную</a></div></div>";
  } else {
    let home = !page;
    center.innerHTML =
      (home && items.length ? '<div id="hero">' + hero() + "</div>" : "") +
      '<div class="line"><h2>' +
      (home
        ? "Лента новостей"
        : page === "saved"
          ? "Сохранённые"
          : esc(cats[id]) || "Публикации") +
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
