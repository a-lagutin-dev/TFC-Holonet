async function api(path, body, auth = true) {
  const headers = { apikey: config.key, "Content-Type": "application/json" };
  if (session && auth) headers.Authorization = "Bearer " + session.access_token;
  let res = await fetch(config.url + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  let json = res.status === 204 ? {} : await res.json();
  if (
    !res.ok &&
    session &&
    (res.status === 401 ||
      json.message === "Войдите через Discord" ||
      (path.includes("grant_type=refresh_token") && res.status === 400))
  ) {
    remember(null);
    state = { role: "guest", posts: [], rev: 0 };
    render();
    throw Error("Войдите повторно");
  }
  if (!res.ok)
    throw Error(
      json.msg ||
        json.message ||
        json.error_description ||
        "Не удалось выполнить запрос",
    );
  return json;
}
function remember(v) {
  session = v;
  localStorage.session = JSON.stringify(v);
}
async function rpc(action, data = {}) {
  if (session && session.expires_at < Date.now() / 1000 + 60)
    remember(
      await api(
        "/auth/v1/token?grant_type=refresh_token",
        { refresh_token: session.refresh_token },
        false,
      ),
    );
  return api("/rest/v1/rpc/holo", { action, data: { side, ...data } });
}
async function sync() {
  state = await rpc("read");
  render();
}
function input(n, t, type = "text", v = "", attr = "required") {
  return (
    "<label>" +
    t +
    (type === "area"
      ? '<textarea name="' + n + '" ' + attr + ">" + esc(v) + "</textarea>"
      : '<input name="' +
        n +
        '" type="' +
        type +
        '" value="' +
        esc(v) +
        '" ' +
        attr +
        ">") +
    "</label>"
  );
}
function options(name, arr, v) {
  return (
    '<select aria-label="' +
    name +
    '" name="' +
    name +
    '">' +
    arr
      .map(
        ([k, t]) =>
          '<option value="' +
          esc(k) +
          '" ' +
          (k === v ? "selected" : "") +
          ">" +
          esc(t) +
          "</option>",
      )
      .join("") +
    "</select>"
  );
}
function form(title, fields, submit, fn, extra = "") {
  modal(
    title,
    "<form>" +
      fields +
      '<button type="submit">' +
      submit +
      "</button></form>" +
      extra,
  );
  $("dialog form").onsubmit = async (e) => {
    e.preventDefault();
    let b = e.submitter;
    b.disabled = true;
    try {
      await fn(Object.fromEntries(new FormData(e.target)), e.target);
    } catch (err) {
      $("dialog [role=alert]").textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
}
const ranks = {
  member: "Участник",
  owner: "Супер Администратор",
  deputy: "Администратор",
  full_editor: "Редактор",
  moderator: "Модератор",
};
let versions = [];
async function account(a, id, draft) {
  try {
    if (!ready) {
      modal(
        "Облачные функции",
        "<p>Редакция ещё не подключила Supabase. Вход и отправка обращений временно недоступны.</p>",
      );
      return;
    }
    if (a === "logout") {
      api("/auth/v1/logout", {}).catch(() => {});
      remember(null);
      state = { role: "guest", posts: [] };
      dialog.close();
      render();
      await sync();
      return;
    }
    if (!session) {
      form(
        "Вход в TFC HoloNet",
        discordButton("Войти через Discord") +
          '<p class="hint">Новый профиль создаётся только через Discord.</p><div class="login-rule">Вход по логину</div>' +
          input(
            "login",
            "Логин",
            "text",
            "",
            "required autocomplete=username autocapitalize=none minlength=3 maxlength=24",
          ) +
          input(
            "password",
            "Пароль",
            "password",
            "",
            "required autocomplete=current-password maxlength=1024",
          ),
        "Войти",
        async (v) => {
          const tokens = await api(
            "/functions/v1/legacy-login",
            { login: v.login.trim().toLowerCase(), password: v.password },
            false,
          );
          if (!tokens?.access_token || !tokens.refresh_token)
            throw Error("Не удалось войти.");
          remember(tokens);
          await sync();
          account("user");
        },
      );
      return;
    }
    let manage = ["owner", "deputy"].includes(state.role),
      edit = manage || state.role === "full_editor";
    if (a === "user") {
      modal(
        "Личный кабинет",
        '<div class="self-profile">' +
          profileCard({ ...state, rank: state.role }) +
          "</div>" +
          (state.role === "full_editor"
            ? '<p class="hint">Доступны обе редакции. Для смены издания переключитесь между Республикой и КНС.</p>'
            : "") +
          (edit ? btn("desk", "Кабинет редакции") : "") +
          (edit || state.role === "moderator" ? btn("inbox", "Входящие") : "") +
          (manage ? btn("access", "Доступ") : "") +
          btn("logout", "Выйти"),
      );
      return;
    }
    if (a === "access" && manage) return await accessPanel();
    if (["contact", "suggest"].includes(a))
      return form(
        a === "contact" ? "Обращение в редакцию" : "Предложить пост",
        input("msg", "Текст", "area", "", 'maxlength="3000" required'),
        "Отправить",
        async (v) => {
          await rpc("mail", { ...v, kind: a });
          dialog.close();
          toast("Отправлено в редакцию");
        },
      );
    if (a === "inbox")
      return modal(
        "Входящие",
        ((await rpc(a)) || [])
          .map(
            (x) =>
              "<p><b>" +
              esc(x.login) +
              (x.kind === "suggest" ? " • Предложение" : " • Обращение") +
              "</b><br>" +
              esc(x.msg) +
              "</p>",
          )
          .join("") || "Пока пусто",
      );
    if (edit && a === "newsroom") return newsroom();
    if (a === "aiLimit" && state.role === "owner")
      return form(
        "Дневной лимит ИИ",
        input(
          "amount",
          "Успешных генераций в сутки от 0 до 40. Ноль отключает генерацию текста.",
          "number",
          "",
          "required min=0 max=40",
        ),
        "Сохранить",
        async (v) => {
          await api("/rest/v1/rpc/ai_limit", { amount: +v.amount });
          newsroom();
          toast("Лимит сохранён");
        },
      );
    if (a === "coverLimit" && state.role === "owner")
      return form(
        "Обложки на сутки",
        input(
          "amount",
          "Общий лимит от 0 до 10. Ноль отключает создание обложек.",
          "number",
          "",
          "required min=0 max=10",
        ),
        "Сохранить",
        async (v) => {
          await rpc("read");
          await api("/rest/v1/rpc/cover_limit", { amount: +v.amount });
          account("desk");
          toast("Лимит обложек сохранён");
        },
      );
    if (a === "desk")
      return modal(
        "Кабинет редакции",
        btn("edit", "Новая статья") +
          btn("inbox", "Входящие") +
          (edit ? btn("newsroom", "ИИ-редактор") : "") +
          (state.role === "owner" ? btn("coverLimit", "Лимит обложек") : "") +
          state.posts
            .filter((x) => x.side === side)
            .map((x) =>
              btn(
                "edit:" + x.id,
                { draft: "Черновик", live: "В эфире", scheduled: "В очереди" }[
                  x.status
                ] +
                  " · " +
                  esc(x.title),
              ),
            )
            .join(""),
      );
    if (a === "history") {
      versions = (await rpc(a, { id })) || [];
      return modal(
        "Восстановить в редакторе",
        versions
          .map((x, i) => btn("version:" + i, esc(x.stamp + " • " + x.title)))
          .join("") || "Нет прошлых версий",
      );
    }
    if (a === "edit" || a === "version") {
      let p =
          draft ||
          (a === "version"
            ? versions[id]
            : state.posts.find((x) => x.id === id)) ||
          {},
        rev = state.rev;
      const articleId = p.id || crypto.randomUUID();
      form(
        "Редактор статьи",
        '<div class="editor-fields">' +
          options(
            "cat",
            cats.map((x, i) => [i, x]),
            p.cat,
          ) +
          input(
            "title",
            "Заголовок",
            "text",
            p.title,
            "required maxlength=125",
          ) +
          input("lead", "Лид", "area", p.lead, "required maxlength=280") +
          editorText(p.body) +
          (edit ? coverControls() : "") +
          fileControls() +
          input(
            "img",
            "Обложка HTTPS",
            "url",
            p.img?.startsWith("img/") ? "" : p.img,
            'pattern="https://.+"',
          ) +
          "</div>" +
          previewPanel() +
          '<div class="publish-fields">' +
          input(
            "link",
            "Видео или документ HTTPS",
            "url",
            p.link,
            'pattern="https://.+"',
          ) +
          input(
            "stamp",
            "Дата и время CRS",
            "text",
            p.stamp || "16.05.19 • 19:00",
          ) +
          options(
            "status",
            [
              ["draft", "Черновик"],
              ["live", "Опубликовать"],
              ["scheduled", "По расписанию"],
            ],
            a === "version" ? "draft" : p.status,
          ) +
          input(
            "due",
            "Время отправки по часам устройства",
            "datetime-local",
            p.due
              ? new Date(
                  Date.parse(p.due) -
                    new Date(p.due).getTimezoneOffset() * 60000,
                )
                  .toISOString()
                  .slice(0, 16)
              : "",
            "",
          ) +
          "</div>",
        "Сохранить",
        async (v, articleForm) => {
          if (v.status === "scheduled" && !v.due)
            throw Error("Выберите время отправки");
          v.img = await articleForm.prepareCover(v.img, p.img);
          await rpc("save", {
            post: {
              ...v,
              img: v.img,
              cat: +v.cat,
              side,
              id: articleId,
              due:
                v.status === "scheduled" ? new Date(v.due).toISOString() : null,
            },
            rev,
          });
          await sync();
          account("desk");
        },
        p.id ? btn("history:" + p.id, "История версий") : "",
      );
      bindEditor(p);
      if (edit) bindCovers(articleId, side);
    }
  } catch (err) {
    modal("Ошибка", "<p>" + esc(err.message) + "</p>" + btn("logout", "Выйти"));
  }
}

function profileCard(user) {
  const p = user.profile || {},
    name = p.display || p.username || user.login;
  const photo =
    /^https:\/\/cdn\.discordapp\.com\/(embed\/)?avatars\/[a-zA-Z0-9_./?=&-]+$/.test(
      p.avatar,
    );
  const info = [
    p.username ? "@" + p.username : "",
    user.login !== name ? user.login : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    '<span class="portrait" aria-hidden="true">' +
    esc(Array.from(name || "?")[0].toUpperCase()) +
    (photo
      ? '<img alt="" loading="lazy" referrerpolicy="no-referrer" src="' +
        esc(p.avatar) +
        '">'
      : "") +
    "</span>" +
    '<span class="profile-copy"><bdi>' +
    esc(name) +
    "</bdi>" +
    (info ? '<span dir="auto">' + esc(info) + "</span>" : "") +
    '<span class="profile-rank">' +
    esc(ranks[user.rank] || user.rank) +
    (user.ban ? " · Блокировка" : "") +
    "</span></span>"
  );
}
document.addEventListener(
  "error",
  (event) => {
    if (event.target.matches?.(".portrait img")) event.target.remove();
  },
  true,
);
async function accessPanel() {
  const users = (await rpc("people")) || [];
  let query = "";
  function list() {
    modal(
      "Доступ",
      '<input type="search" id="staff-search" aria-label="Поиск по нику или логину" placeholder="Ник Discord или логин сайта"><div id="staff-list"></div>',
    );
    const search = $("#staff-search"),
      panel = $("#staff-list");
    search.value = query;
    search.oninput = () => {
      query = search.value;
      panel.replaceChildren();
      for (const u of users) {
        if (
          ![u.login, u.profile?.display, u.profile?.username]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().replace(/^@/, "").toLowerCase())
        )
          continue;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "staff-row";
        b.innerHTML = profileCard(u);
        b.onclick = () => details(u);
        panel.append(b);
      }
      if (!panel.childElementCount)
        panel.textContent = users.length
          ? "Совпадений нет"
          : "Нет других участников.";
    };
    search.oninput();
  }
  function details(u) {
    const locked =
      u.login === state.login ||
      (state.role === "deputy" && u.rank === "deputy");
    const heading = '<div class="self-profile">' + profileCard(u) + "</div>";
    const back =
      '<button type="button" id="staff-back">← Все участники</button>';
    if (locked)
      modal(
        "Доступ",
        heading +
          "<p>Эту роль может изменить только Супер Администратор.</p>" +
          back,
      );
    else
      form(
        "Права участника",
        heading +
          "<label>Роль" +
          options(
            "rank",
            Object.entries(ranks).filter(
              ([k]) =>
                k !== "owner" && (k !== "deputy" || state.role === "owner"),
            ),
            u.rank,
          ) +
          '</label><p class="hint">Редактор может публиковать новости и работать с ИИ в обоих изданиях. Доступом управляют Супер Администратор и Администраторы.</p>' +
          input(
            "ban",
            "Причина блокировки • оставьте пустым для разблокировки",
            "text",
            u.ban || "",
            "maxlength=250",
          ),
        "Сохранить",
        async (v) => {
          await rpc("role", { ...v, login: u.login });
          Object.assign(u, v);
          list();
          toast("Доступ обновлён");
        },
        back,
      );
    $("#staff-back").onclick = list;
  }
  list();
}
