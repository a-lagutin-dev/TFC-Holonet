const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { JSDOM } = require("jsdom"),
  { PGlite } = require("@electric-sql/pglite"),
  fs = require("fs");
let read = (p) => fs.readFileSync(p, "utf8");
function page(hash = "") {
  let { window: w } = new JSDOM(read("dist/index.html"), {
    url: "https://example.org/" + hash,
    runScripts: "dangerously",
  });
  w.HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  for (let s of Array.from(w.document.scripts)) {
    let el = w.document.createElement("script");
    el.textContent = read("dist/" + s.getAttribute("src").split("?")[0]);
    w.document.body.append(el);
  }
  return w.document;
}
test("Главная", () =>
  assert.equal(page().querySelectorAll("article").length, 6));
test("КНС", () =>
  assert.match(page("#cis/").querySelector("h1").textContent, /Мигито/));
test("Рубрика", () =>
  assert.equal(page("#rep/cat/2").querySelectorAll("article").length, 1));
test("Статья", () =>
  assert.match(
    page("#rep/post/s0").querySelector(".story").textContent,
    /Пау/,
  ));
test("Слайды", () => {
  let d = page();
  d.querySelector("[data-a=next]").click();
  assert.match(d.querySelector("h1").textContent, /501/);
});
test("Закладки", () => {
  let d = page();
  d.querySelector(".mark").click();
  assert.ok(d.querySelector(".mark.on"));
});
test("Поиск", () => {
  let d = page();
  d.querySelector("[data-a=search]").click();
  let q = d.querySelector("input");
  q.value = "утечку";
  q.oninput();
  assert.equal(d.querySelectorAll("#hits a").length, 1);
});
test("Версии ресурсов", () => {
  for (let el of page().querySelectorAll("link,script[src],img")) {
    let src = el.getAttribute("src") || el.getAttribute("href");
    assert.ok(
      src.endsWith("?v=" + JSON.parse(read("dist/build.json")).version),
    );
    assert.ok(fs.existsSync("dist/" + src.split("?")[0]));
  }
});
test("SQL", async (t) => {
  let db = new PGlite(),
    id = (i) => "00000000-0000-0000-0000-00000000000" + i;
  await db.exec(
    "create role anon;create role authenticated; create schema auth;create table auth.identities(user_id uuid,provider text,identity_data jsonb);create table auth.users(id uuid,email text);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;insert into auth.users values ('" +
      id(1) +
      "','boss@login.tfc-holonet.invalid'),('" +
      id(2) +
      "','writer@login.tfc-holonet.invalid');",
  );
  await db.exec(
    `create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id',current_setting('app.sid',true),'amr', jsonb_build_array(jsonb_build_object('method',current_setting('app.method',true))))$$;set app.method='oauth';insert into auth.identities values ('${id(1)}','discord'),('${id(2)}','discord');`,
  );
  await db.exec(read("schema.sql"));
  await db.exec(read("schema.sql"));
  await db.exec(
    "create role service_role;create table auth.sessions(id uuid primary key,user_id uuid)",
  );
  await db.exec(read("login-v12.sql"));
  await db.exec("update desk set owner_id='" + id(1) + "'; set role anon");
  await db.exec(
    `reset role;insert into staff(uid,login) values ('${id(1)}','boss'),('${id(2)}','writer');set role anon`,
  );
  let call = async (action = "read", data = {}) =>
    (
      await db.query("select holo($1,$2) result", [
        action,
        JSON.stringify({ side: 0, ...data }),
      ])
    ).rows[0].result;
  let user = async (i) =>
    db.exec(
      "reset role; set role " +
        (i ? "authenticated" : "anon") +
        "; set app.uid='" +
        (i ? id(i) : "") +
        "'",
    );
  let post = {
    id: id(3),
    side: 0,
    cat: 1,
    title: "T",
    lead: "L",
    body: "B",
    stamp: "CRS",
    link: "",
    img: "",
    status: "draft",
  };
  await t.test("Гость", async () => {
    assert.equal((await call()).role, "guest");
    await assert.rejects(call("save", { post, rev: 0 }), /Нет доступа/);
  });
  await t.test(
    "Прямой вход без проверки лимита отклонён даже для администратора",
    async () => {
      await user(1);
      await db.exec("set app.method='password'");
      await assert.rejects(call(), /Войдите через Discord/);
      await assert.rejects(call("people"), /Войдите через Discord/);
      await db.exec("set app.method='oauth'");
    },
  );
  await t.test(
    "Лимиты входа, окно, права и разрешение одной сессии",
    async () => {
      await assert.rejects(
        db.exec("select login_reserve('writer','ip')"),
        /permission/,
      );
      await assert.rejects(
        db.exec("select login_approve('writer',null,null)"),
        /permission/,
      );
      await db.exec("reset role");
      const reserve = async (name, ip) =>
        (await db.query("select login_reserve($1,$2) delay", [name, ip]))
          .rows[0].delay;
      for (let i = 0; i < 5; i++)
        assert.equal(await reserve("writer", "ip" + i), 0);
      assert.ok((await reserve("writer", "another")) > 0);
      for (let i = 0; i < 25; i++)
        assert.equal(await reserve("other" + i, "same"), 0);
      assert.ok((await reserve("more", "same")) > 0);
      await db.exec(
        "update login_windows set touched=now()-interval '16 minutes'",
      );
      assert.equal(await reserve("writer", "same"), 0);
      await db.query("insert into auth.sessions values ($1,$2)", [
        id(8),
        id(2),
      ]);
      const approve = async (name) =>
        (
          await db.query("select login_approve($1,$2,$3) ok", [
            name,
            id(2),
            id(8),
          ])
        ).rows[0].ok;
      assert.equal(await approve("boss"), false);
      assert.equal(await approve("writer"), true);
      await user(2);
      await db.exec("set app.method='password'; set app.sid='" + id(8) + "'");
      assert.equal((await call()).role, "member");
      await db.exec("set app.sid='" + id(7) + "'");
      await assert.rejects(call(), /Войдите через Discord/);
      await db.exec("set app.method='oauth'");
    },
  );
  await t.test("Участник", async () => {
    await user(2);
    assert.equal((await call()).role, "member");
    await assert.rejects(call("save", { post, rev: 0 }), /Нет доступа/);
    await assert.rejects(db.exec("update desk set rev=3"), /permission/);
  });
  await t.test("Лимит", async () => {
    let send = () => call("mail", { kind: "suggest", msg: "ok" });
    for (let i = 0; i < 3; i++) await send();
    await assert.rejects(send(), /10 минут/);
  });
  await t.test("Супер Администратор", async () => {
    await user(1);
    assert.equal((await call()).role, "owner");
    for (const rank of ["editor", "cis_editor"])
      await assert.rejects(
        call("role", { login: "writer", rank }),
        /Нет доступа/,
      );
    await call("role", { login: "writer", rank: "full_editor" });
  });
  await t.test("Редактор", async () => {
    await user(2);
    await call("save", { post, rev: 0 });
    assert.equal((await call()).posts.length, 1);
    await assert.rejects(
      call("save", { side: 1, post: { ...post, side: 1 }, rev: 1 }),
      /Нет доступа/,
    );
  });
  await t.test("Черновик скрыт", async () => {
    await user(0);
    assert.equal((await call()).posts.length, 0);
  });
  await t.test("Конфликт", async () => {
    await user(2);
    await assert.rejects(call("save", { post, rev: 0 }), /Конфликт/);
  });
  await t.test("История", async () => {
    await call("save", { post: { ...post, status: "live" }, rev: 1 });
    assert.equal((await call("history", { id: post.id }))[0].status, "draft");
    await user(0);
    assert.equal((await call()).posts.length, 1);
  });
  await t.test(
    "Редактор работает с обеими сторонами без администрирования",
    async () => {
      await user(1);
      await call("role", { login: "writer", rank: "full_editor" });
      await user(2);
      await call("save", { post, rev: 2 });
      await call("save", {
        side: 1,
        post: { ...post, id: id(4), side: 1 },
        rev: 3,
      });
      assert.equal((await call()).posts.length, 2);
      await call("inbox", { side: 1 });
      await assert.rejects(call("people"), /Нет доступа/);
      await assert.rejects(
        call("role", { login: "writer", rank: "deputy" }),
        /Нет доступа/,
      );
      await assert.rejects(
        db.exec("select public.holo_discord(auth.uid())"),
        /permission/,
      );
    },
  );
  await t.test("Бан", async () => {
    await user(1);
    await call("role", { login: "writer", rank: "member", ban: "spam" });
    await user(2);
    await assert.rejects(call(), /spam/);
  });
  await t.test("Начальные статьи", async () => {
    await db.exec("reset role; update desk set rev=0,posts=default");
    await db.exec(read("seed.sql"));
    await db.exec(read("seed.sql"));
    await user(0);
    assert.equal((await call()).posts.length, 13);
  });
  await t.test("Discord не выдаёт права по имени или почте", async () => {
    await db.exec(
      "reset role; insert into auth.users values ('" +
        id(3) +
        "','boss@example.org');",
    );
    await user(3);
    await assert.rejects(call(), /Войдите через Discord/);
    await db.exec(
      "reset role;insert into auth.identities values ('" +
        id(3) +
        "','discord'),('" +
        id(1) +
        "','discord')",
    );
    await db.exec(
      `update auth.identities set identity_data='{"full_name":"pilot","custom_claims":{"global_name":"Пилот"},"avatar_url":"https://cdn.discordapp.com/avatars/1/name.png","email":"private@example.org"}' where user_id='${id(3)}'`,
    );
    await user(3);
    const newbie = await call();
    assert.equal(newbie.profile.username, "pilot");
    assert.equal(newbie.profile.display, "Пилот");
    assert.equal(newbie.role, "member");
    assert.equal(newbie.discord, true);
    assert.match(newbie.login, /^discord:/);
    await assert.rejects(call("people"), /Нет доступа/);
  });
  await t.test("Привязка сохраняет супер администратора", async () => {
    await user(1);
    const owner = await call();
    assert.equal(owner.login, "boss");
    assert.equal(owner.role, "owner");
    assert.equal(owner.discord, true);
    const people = await call("people");
    assert.ok(
      people.some(
        (x) =>
          x.profile?.avatar === "https://cdn.discordapp.com/avatars/1/name.png",
      ),
    );
    assert.ok(!JSON.stringify(people).includes("private@example.org"));
    await user(0);
    assert.equal((await call()).profile, null);
  });
  await db.close();
});
test("Вход по логину и Discord без регистрации", () => {
  const d = page();
  d.querySelector("[data-a=user]").click();
  assert.match(
    d.querySelector("button.discord").textContent,
    /Войти через Discord/,
  );
  assert.equal(d.querySelector("[data-a=register]"), null);
  assert.ok(d.querySelector("button.discord"));
});
test("Парольный вход доступен независимо от Discord", async () => {
  const d = page();
  d.defaultView.fetch = async () => ({
    ok: true,
    json: async () => ({ external: { discord: false } }),
  });
  d.querySelector("[data-a=user]").click();
  await d.defaultView.startDiscord(d.querySelector(".discord"));
  assert.match(
    d.querySelector("[role=alert]").textContent,
    /временно недоступен/,
  );
  assert.ok(d.querySelector("input[type=password]"));
});
function callback(uid = null) {
  const w = page().defaultView;
  w.history.replaceState(null, "", "/?code=one");
  w.sessionStorage.setItem(
    "tfc.discord.pkce",
    JSON.stringify({
      created: Date.now(),
      hash: "#cis/",
      uid,
      verifier: "verifier",
    }),
  );
  if (uid) w.remember({ user: { id: uid } });
  w.fetch = async (url, o) => {
    assert.match(url, /grant_type=pkce/);
    assert.deepEqual(JSON.parse(o.body), {
      auth_code: "one",
      code_verifier: "verifier",
    });
    return {
      ok: true,
      json: async () => ({
        access_token: "test",
        refresh_token: "test",
        provider_token: "discard",
        expires_in: 3600,
        user: { id: "new", identities: [{ provider: "discord" }] },
      }),
    };
  };
  return w;
}
test("PKCE возвращает в КНС и удаляет код и токен Discord", async () => {
  const w = callback();
  await w.finishDiscord();
  assert.equal(w.location.hash, "#cis/");
  assert.equal(w.location.search, "");
  assert.equal(w.sessionStorage.length, 0);
  assert.equal(JSON.parse(w.localStorage.session).provider_token, undefined);
  assert.equal(JSON.parse(w.localStorage.session).user.id, "new");
});
test("Нельзя подменить аккаунт при привязке", async () => {
  const w = callback("owner");
  await assert.rejects(w.finishDiscord(), /Текущий аккаунт сохранён/);
  assert.equal(JSON.parse(w.localStorage.session).user.id, "owner");
});
test("Вход без PKCE-запроса отклонён", async () => {
  const w = callback();
  w.sessionStorage.clear();
  await assert.rejects(w.finishDiscord(), /устарел/);
});
test("ИИ готовит черновик без автоматической публикации", async () => {
  const d = page(),
    w = d.defaultView;
  w.eval(
    'session={};state={role:"owner",rev:1,posts:[]};rpc=async()=>({});api=async()=>({title:"Патруль",lead:"Лид",body:"Текст"});newsroom()',
  );
  const f = d.querySelector("dialog form");
  assert.equal(f.elements.mode.options.length, 4);
  f.elements.facts.value = "Патруль вернулся";
  await f.onsubmit({
    preventDefault() {},
    target: f,
    submitter: f.querySelector("button"),
  });
  const result = d.querySelector("dialog form").elements;
  assert.equal(result.title.value, "Патруль");
  assert.equal(result.status.value, "draft");
  w.close();
});
test("ИИ проверяет фракцию, одноразовый билет и лимиты", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role service_role;create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as $$select null::uuid$$;create function public.discord_session() returns uuid language sql as $$select null::uuid$$;create table desk(owner_id uuid,posts jsonb);create table staff(uid uuid,rank text,ban text);insert into staff values('00000000-0000-0000-0000-000000000001','member',null)",
    );
    await db.exec(read("ai.sql"));
    const start =
      "select ai_start('00000000-0000-0000-0000-000000000001',0,null) as job";
    await db.exec("update staff set rank='full_editor'");
    await assert.rejects(db.exec(start), /выключен/);
    await db.exec(
      "update ai_config set active=true,daily=1;set role authenticated",
    );
    await assert.rejects(db.exec(start), /permission/);
    await assert.rejects(db.exec("select ai_limit(2)"), /супер администратора/);
    await db.exec("reset role");
    await db.exec("update staff set rank='cis_editor'");
    await assert.rejects(db.exec(start.replace(",0,", ",1,")), /Нет доступа/);
    await db.exec("update staff set rank='full_editor'");
    const { ticket } = (await db.query(start.replace(",0,", ",1,"))).rows[0]
      .job;
    const claim = async () =>
      (await db.query("select ai_claim($1) as ok", [ticket])).rows[0].ok;
    assert.equal(await claim(), true);
    assert.equal(await claim(), false);
    await db.query("select ai_finish($1,true)", [ticket]);
    await assert.rejects(db.exec(start), /20 секунд/);
    await db.exec("update ai_usage set created=now()-interval '30 seconds'");
    await assert.rejects(db.exec(start), /лимит/);
  } finally {
    await db.close();
  }
});
test("Поиск по Discord и назначение редактора", async () => {
  const d = page(),
    w = d.defaultView;
  await new Promise((resolve) => setTimeout(resolve, 0));
  w.eval(
    'session={};state={role:"owner",login:"boss"};rpc=async(a,v)=>a==="people"?[{login:"writer",rank:"member",profile:{display:"Пилот",username:"pilot",avatar:"https://cdn.discordapp.com/avatars/1/name.png"}},{login:"guest",rank:"member"}]:window.changed=v',
  );
  await w.account("access");
  const q = d.querySelector("#staff-search");
  q.value = "@pilot";
  q.oninput();
  assert.equal(d.querySelectorAll(".staff-row").length, 1);
  assert.ok(d.querySelector(".portrait img"));
  d.querySelector(".staff-row").click();
  const f = d.querySelector("dialog form");
  assert.deepEqual(
    Array.from(f.elements.rank.options, (o) => o.textContent),
    ["Участник", "Администратор", "Редактор", "Модератор"],
  );
  assert.equal(w.eval("ranks.owner"), "Супер Администратор");
  f.elements.rank.value = "full_editor";
  await f.onsubmit({
    preventDefault() {},
    target: f,
    submitter: f.querySelector("button"),
  });
  assert.equal(w.changed.login, "writer");
  assert.equal(w.changed.rank, "full_editor");
  w.close();
});
test("Обе редакции доступны редактору без панели доступа", async () => {
  for (const route of ["#rep/", "#cis/"]) {
    const d = page(route),
      w = d.defaultView;
    w.eval(
      'session={};state={role:"full_editor",login:"writer",posts:[],discord:true,profile:{display:"<pilot>",avatar:"https://example.com/1.png"}}',
    );
    await w.account("user");
    assert.ok(d.querySelector("[data-a=desk]"));
    assert.ok(!d.querySelector("[data-a=access]"));
    assert.ok(!d.querySelector(".portrait img"));
    assert.equal(d.querySelector("bdi").textContent, "<pilot>");
    await w.account("desk");
    assert.ok(d.querySelector("[data-a=newsroom]"));
    w.close();
  }
});
test("Обложки • роли, две стороны, личный и общий бюджеты", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role service_role; create role authenticated; create role anon;create schema auth;create function auth.uid() returns uuid language sql as $$select null::uuid$$;create function public.discord_session() returns uuid language sql as $$select null::uuid$$;create table desk(owner_id uuid,posts jsonb);create table staff(uid uuid,rank text,ban text)",
    );
    await db.exec(read("ai.sql"));
    await db.exec(read("covers.sql"));
    const uid = (i) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
    await db.exec("update ai_config set active=true");
    for (const [i, r] of [
      "editor",
      "full_editor",
      "deputy",
      "member",
      "cis_editor",
      "moderator",
    ].entries())
      await db.query("insert into staff values($1,$2,null)", [uid(i), r]);
    const job = async (
      i,
      side,
      article,
      op = "generate",
      ticket = null,
      data = null,
    ) =>
      (
        await db.query("select cover_task($1,$2,$3,$4,$5,$6) as j", [
          uid(i),
          side,
          uid(article),
          op,
          ticket,
          data,
        ])
      ).rows[0].j;
    const make = async (i, s, a) => {
      let { ticket } = await job(i, s, a);
      assert.equal(
        (await db.query("select cover_claim($1) ok", [ticket])).rows[0].ok,
        true,
      );
      assert.equal(
        (await db.query("select cover_claim($1) ok", [ticket])).rows[0].ok,
        false,
      );
      return job(i, s, a, "finish", ticket, "a".repeat(145));
    };
    await assert.rejects(job(3, 0, 9), /Нет доступа/);
    await assert.rejects(job(5, 0, 9), /Нет доступа/);
    await assert.rejects(job(4, 0, 9), /Нет доступа/);
    await assert.rejects(job(0, 1, 9), /Нет доступа/);
    await assert.rejects(job(0, 0, 9), /Нет доступа/);
    await assert.rejects(job(4, 1, 9), /Нет доступа/);
    await db.query("update staff set rank='full_editor' where uid=$1", [
      uid(0),
    ]);
    let tmp = await job(0, 0, 11);
    await assert.rejects(job(0, 0, 12), /Дождитесь/);
    await job(0, 0, 11, "fail", tmp.ticket);
    assert.equal((await make(0, 0, 11)).mine, 1);
    assert.equal((await make(0, 0, 11)).mine, 0);
    await assert.rejects(job(0, 0, 12), /Личный лимит/);
    await assert.rejects(job(1, 0, 11), /два варианта/);
    assert.equal((await job(1, 0, 11, "status")).variants.length, 0);
    await make(1, 0, 12);
    await make(1, 1, 13);
    await assert.rejects(job(1, 1, 14), /Личный лимит/);
    for (let n = 0; n < 4; n++)
      assert.equal((await make(2, n % 2, 20 + n)).mine, 3 - n);
    await assert.rejects(job(2, 0, 25), /Личный лимит/);
    await db.exec("update ai_config set cover_daily=8");
    await db.query("update staff set rank='full_editor' where uid=$1", [
      uid(4),
    ]);
    await assert.rejects(job(4, 1, 27), /Лимит сайта/);
    await db.exec("update cover_jobs set created=now()-interval '1 day'");
    assert.equal((await job(2, 0, 29, "status")).mine, 4);
    await assert.rejects(job(0, 0, 11), /два варианта/);
    await db.exec("set role authenticated");
    await assert.rejects(job(1, 0, 22), /permission/);
    await assert.rejects(db.exec("select * from cover_jobs"), /permission/);
  } finally {
    await db.close();
  }
});
test("Выбор обложки не публикует статью и сохраняет ID", async () => {
  const d = page(),
    w = d.defaultView;
  await new Promise((resolve) => setTimeout(resolve, 0));
  w.eval(
    'session={};state={role:"full_editor",login:"writer",posts:[],rev:0};rpc=async()=>({});api=async(path,v)=>{window.req=v;return v.action==="accept"?{url:"https://example.org/news.jpg"}:{active:true,mine:1,site:8,cap:2,article:1,daily:10,variants:[{id:"sample",image:"/9j/test"}]}}',
  );
  await w.account("edit");
  const c = d.querySelector("#covers");
  c.open = true;
  c.ontoggle();
  await new Promise((resolve) => setTimeout(resolve, 5));
  const article = w.req.article;
  assert.match(d.querySelector("#art-quota").textContent, /1 из 2/);
  d.querySelector("#variants button").click();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(w.req.article, article);
  assert.equal(
    d.querySelector("dialog form").elements.img.value,
    "https://example.org/news.jpg",
  );
  assert.equal(d.querySelector("dialog form").elements.status.value, "draft");
  w.close();
});

test("Оформление статьи экранирует HTML и сохраняет структуру", () => {
  const d = page(),
    w = d.defaultView;
  const box = d.createElement("div");
  box.innerHTML = w.articleText(
    "## Новости\n**Жирный** _курсив_ ++линия++ ~~удалено~~\n> Цитата\n- Раз\n- Два\n1. Шаг\n\n<img onerror=alert(1)>\nabc_def_ghi",
  );
  assert.equal(box.querySelector("h3").textContent, "Новости");
  for (const tag of ["b", "i", "u", "s", "blockquote", "ol"])
    assert.equal(box.querySelectorAll(tag).length, 1);
  assert.equal(box.querySelectorAll("ul li").length, 2);
  assert.equal(box.querySelector("img"), null);
  assert.match(box.textContent, /abc_def_ghi/);
  w.close();
});
test("Редактор • выделение, отмена, предпросмотр и черновик", async () => {
  const d = page(),
    w = d.defaultView;
  await new Promise((resolve) => setTimeout(resolve, 0));
  w.eval('session={};state={role:"full_editor",posts:[],rev:0}');
  await w.account("edit", null, {
    body: "Первая\nВторая",
    img: "img/3.webp?v=2",
  });
  const form = d.querySelector("dialog form"),
    f = form.elements;
  const press = (k) => form.querySelector('[data-fmt="' + k + '"]').click();
  f.body.setSelectionRange(0, 6);
  press("**");
  assert.equal(form.querySelector("#proof .prose b").textContent, "Первая");
  press("**");
  assert.equal(f.body.value, "Первая\nВторая");
  f.body.select();
  press("1.");
  assert.equal(form.querySelectorAll("#proof ol li").length, 2);
  press("clear");
  assert.equal(f.body.value, "Первая\nВторая");
  assert.match(form.querySelector("#proof img").src, /3.webp/);
  f.img.value = "https://example.org/a.jpg";
  f.img.dispatchEvent(new w.Event("change"));
  assert.equal(form.querySelector("#proof img").src, f.img.value);
  form.querySelector("#proof button:last-child").click();
  assert.ok(form.querySelector("#proof.feed .cover"));
  assert.equal(f.status.value, "draft");
  w.close();
});
test("Подпункты • вложенные и смешанные списки, возврат к основному уровню", () => {
  const d = page(),
    w = d.defaultView,
    box = d.createElement("div");
  box.innerHTML = w.articleText(
    "1. План\n  1. **Разведка**\n    - Отчёт\n  2. Сводка\n2. Итоги\n\nТекст",
  );
  assert.equal(box.querySelectorAll(".prose>ol>li").length, 2);
  assert.equal(box.querySelectorAll("ol ol>li").length, 2);
  assert.equal(box.querySelector("ol ol b").textContent, "Разведка");
  assert.equal(box.querySelector("ol ol ul li").textContent, "Отчёт");
  assert.equal(box.querySelector(".prose>p").textContent, "Текст");
  w.close();
});
test("Подпункты • кнопки, предпросмотр и сохранение структуры в тексте", async () => {
  const d = page(),
    w = d.defaultView;
  await new Promise((r) => setTimeout(r, 0));
  w.eval('session={};state={role:"full_editor",posts:[],rev:0}');
  await w.account("edit", null, { body: "1. План" });
  const body = d.querySelector("#copy-body"),
    press = (k) => d.querySelector('[data-fmt="' + k + '"]').click();
  body.setSelectionRange(7, 7);
  press("child");
  assert.equal(body.value, "1. План\n  1. ");
  body.setRangeText("Шаг");
  press("outdent");
  assert.equal(d.querySelectorAll("#proof .prose>ol>li").length, 2);
  press("indent");
  assert.equal(d.querySelector("#proof ol ol li").textContent, "Шаг");
  assert.equal(new w.FormData(body.form).get("body"), "1. План\n  1. Шаг");
  body.value = "Тема";
  press("child");
  assert.equal(body.value, "- Тема\n  - ");
  w.close();
});
test("Обложка • резервная картинка для каждой стороны без цикла",()=>{
  const d=page(), w=d.defaultView;
  for(const side of [0,1]){
    const box=d.createElement("div");
    d.body.append(box);
    box.innerHTML=w.picture({img:"https://example.org/lost.webp",side});
    const img=box.firstElementChild;
    img.dispatchEvent(new w.Event("error"));
    assert.ok(img.src.endsWith("img/"+(side?5:0)+".webp?v=13"));
    assert.equal(img.dataset.fallback,undefined);
    box.remove();
  }
  w.close();
});
test("Обложка • сохранённые файлы используются повторно и выбор можно сбросить",async()=>{
  const d=page(), w=d.defaultView;
  await new Promise(resolve=>setTimeout(resolve,0));
  w.eval('session={};state={role:"full_editor",posts:[],rev:0}');
  await w.account("edit",null,{body:"Текст",img:"img/3.webp?v=2"});
  const form=d.querySelector("dialog form");
  const url=w.config.url+"/storage/v1/object/public/news-covers/editor/test.webp";
  assert.equal(await form.prepareCover(url),url);
  assert.match(form.querySelector("#cover-file").accept,/webp/);
  form.querySelector("#reset-cover").click();
  assert.equal(await form.prepareCover("","img/3.webp?v=2"),"");
  await assert.rejects(w.encodeCover({size:10485761,type:"image/png"}));
  await assert.rejects(w.encodeCover({size:1200,type:"image/svg+xml"}));
  w.close();
});
