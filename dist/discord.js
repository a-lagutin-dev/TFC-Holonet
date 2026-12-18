const oauthKey = "tfc.discord.pkce";
const discordButton = (label) =>
  '<button type="button" class="discord" data-a="discord">' +
  label +
  "</button>";
function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
async function startDiscord(button) {
  button.disabled = true;
  const label = button.textContent;
  button.textContent = "Подключаемся…";
  try {
    const headers = { apikey: config.key };
    const settings = await fetch(config.url + "/auth/v1/settings", { headers });
    if (!settings.ok)
      throw Error("Не удалось проверить доступность Discord. Повторите позже.");
    if (!(await settings.json()).external?.discord)
      throw Error(
        "Вход через Discord пока не включён в Supabase. Воспользуйтесь логином и паролем.",
      );
    const link = Boolean(session);
    if (link) await sync();
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = base64url(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    );
    const path = link ? "/user/identities/authorize" : "/authorize";
    let dest = new URL(config.url + "/auth/v1" + path);
    dest.search = new URLSearchParams({
      provider: "discord",
      redirect_to: location.origin + location.pathname,
      code_challenge: challenge,
      code_challenge_method: "s256",
      scopes: "identify email",
    });
    if (link) {
      dest.searchParams.set("skip_http_redirect", "true");
      headers.Authorization = "Bearer " + session.access_token;
      const response = await fetch(dest, { headers, redirect: "error" });
      if (!response.ok)
        throw Error(
          "Не удалось начать привязку. Проверьте вход и настройку Allow manual linking в Supabase.",
        );
      dest = new URL((await response.json()).url);
      if (
        !["https://discord.com", "https://discordapp.com"].includes(dest.origin)
      )
        throw Error("Неожиданный адрес входа Discord.");
    }
    sessionStorage.setItem(
      oauthKey,
      JSON.stringify({
        verifier,
        hash: location.hash,
        uid: session?.user?.id || null,
        created: Date.now(),
      }),
    );
    location.assign(dest.href);
  } catch (err) {
    button.disabled = false;
    button.textContent = label;
    $("dialog [role=alert]").textContent = err.message;
  }
}
async function finishDiscord() {
  const url = new URL(location.href);
  const query = url.searchParams;
  const fragment = new URLSearchParams(url.hash.slice(1));
  const code = query.get("code");
  const failed =
    query.has("error") || fragment.has("error") || fragment.has("access_token");
  if (!code && !failed) return;
  const pending = JSON.parse(sessionStorage.getItem(oauthKey) || "null");
  sessionStorage.removeItem(oauthKey);
  history.replaceState(
    null,
    "",
    location.pathname + (pending?.hash || "#rep/"),
  );
  render();
  if (failed)
    throw Error("Вход отменён или этот Discord уже связан с другим аккаунтом.");
  if (
    !pending ||
    Date.now() - pending.created > 600000 ||
    pending.uid !== (session?.user?.id || null)
  )
    throw Error("Запрос входа устарел. Повторите вход в этой вкладке.");
  const tokens = await api(
    "/auth/v1/token?grant_type=pkce",
    { auth_code: code, code_verifier: pending.verifier },
    false,
  );
  if (
    !tokens.access_token ||
    !tokens.refresh_token ||
    !tokens.user?.identities?.some((i) => i.provider === "discord") ||
    (pending.uid && pending.uid !== tokens.user.id)
  )
    throw Error(
      "Не удалось подтвердить связь с Discord. Текущий аккаунт сохранён.",
    );
  delete tokens.provider_token;
  delete tokens.provider_refresh_token;
  tokens.expires_at ??= Math.floor(Date.now() / 1000) + tokens.expires_in;
  remember(tokens);
  return pending.uid ? "Discord привязан" : "Вход через Discord выполнен";
}
async function bootAuth() {
  let message;
  try {
    message = await finishDiscord();
  } catch (err) {
    modal("Вход через Discord", "<p>" + esc(err.message) + "</p>");
  }
  try {
    await sync();
    if (message) toast(message);
  } catch (err) {
    toast(err.message);
  }
}
