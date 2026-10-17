/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — GitHub integration.
   All calls take an injectable fetch (`githubFetch`) so tests run
   without network. Errors are categorized, never logged raw.
   ══════════════════════════════════════════════════════════════ */
"use strict";

var sec = require("./security.js");

var DEFAULT_API_BASE = "https://api.github.com";
var DEFAULT_OAUTH_BASE = "https://github.com";

function makeFetchCtx(deps) {
  return {
    fetchFn: deps.githubFetch || global.fetch,
    apiBase: deps.githubApiBase || DEFAULT_API_BASE,
    oauthBase: deps.githubOauthBase || DEFAULT_OAUTH_BASE,
    timeoutMs: deps.githubTimeoutMs || 10000
  };
}

function withTimeout(ctx, signalLabel) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, ctx.timeoutMs);
  return function (url, opts) {
    var o = Object.assign({ signal: ctrl.signal }, opts || {});
    return ctx.fetchFn(url, o).finally(function () { clearTimeout(timer); });
  };
}

/* — user authorization code → user access token — */
function exchangeUserCode(ctx, cfg, code, redirectUri) {
  var f = withTimeout(ctx);
  return f(ctx.oauthBase + "/login/oauth/access_token", {
    method: "POST",
    headers: {
      "accept": "application/json",
      "content-type": "application/json",
      "user-agent": "abyssal-sanctum"
    },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code: code,
      redirect_uri: redirectUri
    })
  }).then(function (res) {
    if (!res.ok && res.status !== 200 && res.status !== 400) return { err: "oauth_endpoint_error" };
    return res.json().catch(function () { return { err: "oauth_endpoint_error" }; });
  }).then(function (data) {
    if (data.err) return { err: data.err };
    if (data.error === "bad_verification_code") return { err: "bad_code" };
    if (data.error) return { err: "oauth_error" };
    if (!data.access_token || typeof data.access_token !== "string") return { err: "no_token" };
    return { token: data.access_token };
  }).catch(function () {
    return { err: "oauth_endpoint_unreachable" };
  });
}

/* — GET /user with a user access token — */
function fetchAuthedUser(ctx, token) {
  var f = withTimeout(ctx);
  return f(ctx.apiBase + "/user", {
    headers: {
      "accept": "application/vnd.github+json",
      "authorization": "Bearer " + token,
      "user-agent": "abyssal-sanctum"
    }
  }).then(function (res) {
    if (res.status === 401) return { err: "invalid_token" };
    if (res.status === 403) return { err: "forbidden" };
    if (!res.ok) return { err: "user_lookup_failed" };
    return res.json().then(function (u) {
      if (!u || typeof u.login !== "string" || u.type !== "User") return { err: "user_lookup_failed" };
      return { login: u.login, id: u.id, avatarUrl: u.avatar_url }; /* raw; validated by caller */
    });
  }).catch(function () {
    return { err: "user_lookup_unreachable" };
  });
}

/* state cache — see below */
function appJWTValid(cfg, nowMs) {
  return sec.signAppJWT(cfg.appId, cfg.appPrivateKey, nowMs);
}

/* — GitHub App installation token (covers private members) —
   The cache lives on the deps object so each runtime (and test
   harness) gets its own; a module-global would leak across tests. */
function getInstallationToken(deps, cfg, nowMs) {
  var ctx = makeFetchCtx(deps);
  var cache = deps.__instTokenCache || (deps.__instTokenCache = { value: null, goodUntil: 0 });
  var now = nowMs || Date.now();
  if (cache.value && now < cache.goodUntil) {
    return Promise.resolve({ ok: true, token: cache.value });
  }
  var jwt = appJWTValid(cfg, now);
  if (!jwt) return Promise.resolve({ err: "app_config_invalid" });
  var f = withTimeout(ctx);
  return f(ctx.apiBase + "/app/installations/" + encodeURIComponent(cfg.installationId) + "/access_tokens", {
    method: "POST",
    headers: {
      "accept": "application/vnd.github+json",
      "authorization": "Bearer " + jwt,
      "user-agent": "abyssal-sanctum"
    }
  }).then(function (res) {
    if (res.status === 404) return { ok: false, kind: "app-not-installed" };
    if (res.status === 401) return { ok: false, kind: "app-auth-invalid" };
    if (!res.ok) return { ok: false, kind: "app-token-failed" };
    return res.json().then(function (j) {
      if (!j || !j.token) return { ok: false, kind: "app-token-malformed" };
      cache.value = j.token;
      cache.goodUntil = now + 45 * 60 * 1000;
      return { ok: true, token: j.token };
    });
  }).catch(function () {
    return { ok: false, kind: "app-unreachable" };
  });
}

/* — GET /orgs/{org}/members/{login} — the authorization core.
   Never treat an infrastructure error as either membership or
   independent proof of non-membership; statuses classified:
   member | non-member | pending | invalid-token | unknown — */
function checkMembership(deps, cfg, token, login, opts) {
  var ctx = makeFetchCtx(deps);
  var f = withTimeout(ctx);
  var via = opts && opts.via || null;
  var url = ctx.apiBase + "/orgs/" + encodeURIComponent(cfg.org) + "/members/" + encodeURIComponent(login);
  return f(url, {
    headers: {
      "accept": "application/vnd.github+json",
      "authorization": token ? "Bearer " + token : "",
      "user-agent": "abyssal-sanctum"
    }
  }).then(function (res) {
    if (res.status === 204) return { state: "member", via: via || "explicit" };
    if (res.status === 404) return { state: "non-member", via: via };
    if (res.status === 401) return { state: "invalid-token" };
    if (res.status === 403) return { state: "pending", note: "org-restricted" };
    if (res.status === 302) return { state: "unknown" }; /* requester can't see */
    return { state: "unknown", http: res.status };
  }).catch(function (e) {
    return { state: "unknown", offline: true };
  });
}

module.exports = {
  makeFetchCtx: makeFetchCtx,
  exchangeUserCode: exchangeUserCode,
  fetchAuthedUser: fetchAuthedUser,
  getInstallationToken: getInstallationToken,
  checkMembership: checkMembership
};
