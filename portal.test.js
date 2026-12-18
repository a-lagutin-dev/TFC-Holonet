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
    "create role anon;create role authenticated; create schema auth;create table auth.users(id uuid,email text);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;insert into auth.users values ('" +
      id(1) +
      "','boss@login.tfc-holonet.invalid'),('" +
      id(2) +
      "','writer@login.tfc-holonet.invalid');",
  );
  await db.exec(read("schema.sql"));
  await db.exec(read("schema.sql"));
  await db.exec("update desk set owner_id='" + id(1) + "'; set role anon");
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
  await t.test("Владелец", async () => {
    await user(1);
    assert.equal((await call()).role, "owner");
    await call("role", { login: "writer", rank: "editor" });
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
  await db.close();
});
