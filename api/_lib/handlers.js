/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — route handlers (factories).
   Every handler receives deps = { cfg, store, now, fetchFn,
   githubApiBase, githubOauthBase, trustHttp }. Production api/*.js
   files wire the real deps; tests inject fakes.
   ══════════════════════════════════════════════════════════════ */
"use strict";

var httpx = require("./http.js");
var sec = require("./security.js");
var gh = require("./github.js");
var val = require("./validate.js");
var sess = require("./session.js");
var envLib = require("./env.js");

const CSRF_KEY = "csrf-session";
const MSG_RATE_1M = { windowMs: 60e3, max: 5 };
const MSG_RATE_5M = { windowMs: 5 * 60e3, max: 30 };
const RECHECK_DEFAULT_MS = 6 * 3600e3;

function parseDate(v) {
  if (v instanceof Date) return v;
  var t = new Date(v).getTime();
  return Number.isFinite(t) ? new Date(t) : null;
}
function nowOf(deps) {
  return deps.now ? deps.now() : Date.now();
}
function ctxOf(deps) {
  return gh.makeFetchCtx(deps);
}

/* ═══════════ Membership verification orchestration ═══════════
   Evidence order (strongest first):
     1. GitHub App installation token — org members incl. private.
     2. The user's own OAuth token (at LOGIN time only).
     3. Anonymous visibility check — public members; used for
        periodic rechecks when no installation is configured.
   Infrastructure failure NEVER means "member" or "not a member":
   it returns {state:"unknown"} and callers deny at login, keep
   prior verified evidence on recheck.
   ═════════════════════════════════════════════════════════════ */
function verifyMembership(deps, cfg, user, userToken) {
  var p;
  if (cfg.hasApp) {
    p = gh.getInstallationToken(deps, cfg).then(function (r) {
      if (r && r.ok) {
        return gh.checkMembership(deps, cfg, r.token, user.login, { via: "installation" });
      }
      /* App misconfigured — degrade to weaker evidence rather than
         trust nothing silently; the weaker path is labelled so the
         recheck policy can treat its verdicts as inconclusive. */
      if (userToken) {
        return gh.checkMembership(deps, cfg, userToken, user.login, { via: "user-token" });
      }
      return gh.checkMembership(deps, cfg, null, user.login, { via: "anonymous" });
    });
  } else if (userToken) {
    p = gh.checkMembership(deps, cfg, userToken, user.login, { via: "user-token" });
  } else {
    p = gh.checkMembership(deps, cfg, null, user.login, { via: "anonymous" });
  }
  return p.then(function (res) {
    return { state: res.state, via: res.via || "unknown", note: res.note };
  });
}

/* ═══════════ Session guard with sliding renewal ═══════════
   opts: { res?, csrf?, recheckMs? } — res enables cookie renewal
   on extension (never used for SSE, which can't re-header).
   Verdicts:
     { deny:{status,json} }  → respond and stop.
     { session, user, row }  → proceed.
   Recheck policy: explicit independent 404 (installation token,
   or fresh login-path evidence) revokes; anonymous-path 404 is
   inconclusive (private members would look identical) → keep
   service, record state, refresh timestamp to avoid hammering. */
function requireMember(deps, req, opts) {
  var o = opts || {};
  var cfg = deps.cfg;
  var store = deps.store;
  var now = nowOf(deps);
  return sess.getLiveSession(deps, req).then(function (live) {
    if (!live) return { deny: { status: 401, json: { error: "auth-required" } } };
    var row = live.row;
    if (o.csrf && !sess.verifyCSRF(req, row)) {
      return { deny: { status: 403, json: { error: "csrf-failed" } } };
    }

    /* sliding renewal: slide when under 16 days of the 30-day TTL */
    var exp = parseDate(row.expires_at);
    var renewed = false;
    if (exp && exp.getTime() - now < sess.RENEW_BEFORE_MS) {
      renewed = true;
      store.extendSession(row.id, now + sess.SESSION_TTL_MS).catch(function () { /* next call retries */ });
      if (o.res) {
        var httpLib = require("./http.js");
        var secure = httpLib.isHTTPS(req, cfg.trustHttp);
        o.res.setHeader("set-cookie", [].concat(o.res.getHeader("set-cookie") || [], [
          httpLib.serializeCookie(sess.SESSION_COOKIE, live.raw, {
            httpOnly: true, secure: secure, sameSite: "Lax", path: "/", maxAge: Math.floor(sess.SESSION_TTL_MS / 1000)
          }),
          httpLib.serializeCookie(sess.CSRF_COOKIE, httpx.parseCookies(req)[sess.CSRF_COOKIE] || "", {
            httpOnly: false, secure: secure, sameSite: "Lax", path: "/", maxAge: Math.floor(sess.SESSION_TTL_MS / 1000)
          })
        ]));
      }
    }

    var checked = parseDate(row.member_checked_at);
    var age = checked ? now - checked.getTime() : Infinity;
    if (row.member_state === "member" && age < (o.recheckMs || cfg.recheckMs || RECHECK_DEFAULT_MS)) {
      return { session: live, user: u(row), row: row, renewed: renewed };
    }

    return verifyMembership(deps, cfg, { login: row.gh_login, id: row.gh_id }, null)
      .then(function (v) {
        if (v.state === "member") {
          return store.setMemberCheck(row.gh_id, "member", now).then(function () {
            return { session: live, user: u(row), row: row, renewed: renewed };
          });
        }
        if (v.state === "pending") {
          /* transient org-restricted view on weaker evidence; prior
             verification was stronger — keep service, don't touch
             the stamp so the next window re-tries */
          return { session: live, user: u(row), row: row, inconclusive: true, renewed: renewed };
        }
        if (v.state === "non-member") {
          var authoritative = v.via === "installation";
          if (authoritative) {
            return store.markRevokedAt(row.id, now).then(function () {
              return { deny: { status: 403, json: { error: "not-a-member" } } };
            });
          }
          /* anonymous 404 is inconclusive (private members look the
             same) — keep service, refresh stamp to pace retries */
          return store.setMemberCheck(row.gh_id, "member", now).then(function () {
            return { session: live, user: u(row), row: row, inconclusive: true, renewed: renewed };
          });
        }
        if (v.state === "invalid-token") {
          return store.markRevokedAt(row.id, now).then(function () {
            return { deny: { status: 403, json: { error: "not-a-member" } } };
          });
        }
        /* unknown — prior evidence stands; timestamp untouched */
        return { session: live, user: u(row), row: row, degraded: true, renewed: renewed };
      });
  });
}
function u(row) {
  return { login: row.gh_login, id: row.gh_id, avatar: row.gh_avatar };
}

/* ═══════════ /api/auth/start ═══════════ */
function authorizeURL(cfg, deps, redirectUri, state) {
  var base = (deps.githubOauthBase || "https://github.com");
  /* scope is ignored by GitHub Apps; respected by plain OAuth Apps */
  var scopes = cfg.hasApp ? "" : "&scope=read%3Auser%20read%3Aorg";
  return base + "/login/oauth/authorize?client_id=" + encodeURIComponent(cfg.clientId) +
    "&redirect_uri=" + encodeURIComponent(redirectUri) + scopes +
    "&state=" + encodeURIComponent(state);
}

function makeAuthStart(deps) {
  return function authStart(req, res) {
    if (req.method !== "GET") return httpx.json(res, 405, { error: "method" });
    var cfg = deps.cfg;
    if (!cfg.hasOAuth || !cfg.hasPersonal) {
      return httpx.json(res, 503, { error: "unconfigured", missing: envLib.missingKeys(cfg) });
    }
    var origin = httpx.requestOrigin(req, cfg.trustHttp);
    if (!origin) return httpx.json(res, 400, { error: "bad-origin" });
    var redirectUri = origin + "/api/auth/callback";
    var bag = sess.stateBag(cfg.sessionSecret, sec.randomToken(24), nowOf(deps));
    var secure = httpx.isHTTPS(req, cfg.trustHttp);
    var stateCookie = httpx.serializeCookie(sess.STATE_COOKIE, bag, {
      httpOnly: true, secure: secure, sameSite: "Lax", path: "/api/auth/callback", maxAge: sess.STATE_TTL_S
    });
    httpx.redirect(res, authorizeURL(cfg, deps, redirectUri, bag), {
      "set-cookie": [].concat(res.getHeader("set-cookie") || [], [stateCookie])
    });
  };
}

/* ═══════════ /api/auth/callback ═══════════ */
function makeAuthCallback(deps) {
  return function authCallback(req, res) {
    var cfg = deps.cfg;
    var store = deps.store;
    var now = nowOf(deps);
    function bail(reason) {
      sess.clearAuthCookies(res, req, cfg.trustHttp, true);
      var q = reason ? "?reason=" + encodeURIComponent(reason) : "";
      return httpx.redirect(res, "/sanctum" + q);
    }
    if (!cfg.hasOAuth || !cfg.hasPersonal || !cfg.hasDb) return bail("unconfigured");
    if (req.method !== "GET") return httpx.json(res, 405, { error: "method" });

    var url = new URL(req.url, "http://internal");
    var code = url.searchParams.get("code");
    var stateParam = url.searchParams.get("state");
    var cookies = httpx.parseCookies(req);
    var stateCookie = cookies[sess.STATE_COOKIE];

    var authErr = url.searchParams.get("error");
    if (authErr) {
      var renames = { access_denied: "cancelled", wrong_client: "app-config-error" };
      return bail(renames[authErr] || "oauth-error");
    }
    if (!code || !stateParam || code.length > 128) return bail("bad-callback");
    if (!stateCookie || !sess.verifyStateBag(cfg.sessionSecret, stateCookie, now)) return bail("state-failed");
    if (!sec.timingSafeEqualStr(stateCookie, stateParam)) return bail("state-failed");

    var origin = httpx.requestOrigin(req, cfg.trustHttp);
    if (!origin) return bail("bad-origin");
    var ctx = ctxOf(deps);
    var finished = false;
    function done(fn) {
      if (finished) return;
      finished = true;
      try { fn(); } catch (e) {
        /* never leave the client hanging on an internal error */
        try {
          res.writeHead(500, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(JSON.stringify({ error: "login-gateway-error" }));
        } catch (e2) { /* response already gone */ }
      }
    }

    /* Login-hammering guard, IP-keyed (pre-exchange). */
    var ipKey = httpx.clientKey(req, sec.sha256hex);
    store.rateLimit("login:" + ipKey, 10 * 60e3, 10).then(function (rl) {
      if (!rl.ok) {
        return done(function () {
          httpx.json(res, 429, { error: "rate-limited", retryAfter: 600 });
        });
      }
      return beginExchange();
    }, function () {
      /* limiter unavailable — fail closed */
      return done(function () { bail("verify-failed"); });
    });

    function beginExchange() {
      gh.exchangeUserCode(ctx, cfg, code, origin + "/api/auth/callback").then(function (r) {
      if (r.err) {
        var reason = r.err === "bad_code" ? "bad-code" : "oauth-failed";
        return done(function () { bail(reason); });
      }
      return gh.fetchAuthedUser(ctx, r.token).then(function (uu) {
        if (uu.err) {
          var m = {
            invalid_token: "github-token-rejected",
            forbidden: "github-forbidden",
            user_lookup_unreachable: "verify-failed"
          };
          return done(function () { bail(m[uu.err] || "verify-failed"); });
        }
        if (!val.isValidLogin(uu.login)) return done(function () { bail("bad-identity"); });
        return verifyMembership(deps, cfg, uu, r.token).then(function (v) {
          if (v.state === "member") {
            return store.upsertUser(uu.id, uu.login, val.safeAvatar(uu.avatarUrl, uu.login))
              .then(function () {
                return store.setMemberCheck(uu.id, "member", now);
              })
              .then(function () {
                var raw = sec.randomToken(32);
                var csrf = sec.randomToken(24);
                return store.createSession({
                  userId: uu.id,
                  tokenHash: sec.sha256hex(cfg.sessionSecret + ":" + raw),
                  csrfHash: sec.hmacHex(CSRF_KEY, csrf),
                  ipHash: httpx.clientKey(req, sec.sha256hex),
                  ua: String(req.headers["user-agent"] || "").slice(0, 180) || null,
                  expiresAt: now + sess.SESSION_TTL_MS
                }).then(function () {
                  done(function () {
                    sess.clearStateCookie(res, req, cfg.trustHttp);
                    sess.issueSessionCookies(res, raw, csrf, req, cfg.trustHttp);
                    httpx.redirect(res, "/sanctum");
                  });
                });
              });
          }
          var denyMap = {
            pending: "membership-pending",
            "non-member": "not-a-member",
            "invalid-token": "github-token-rejected"
          };
          return done(function () {
            bail(v.state === "pending" ? denyMap.pending : (denyMap[v.state] || "verify-failed"));
          });
        });
      });
    }).catch(function () {
      done(function () { bail("verify-failed"); });
    });
    }
  };
}

/* ═══════════ /api/logout (POST, CSRF) ═══════════ */
function makeLogout(deps) {
  return function logout(req, res) {
    var cfg = deps.cfg;
    if (req.method !== "POST") return httpx.json(res, 405, { error: "method" });
    if (!httpx.sameOrigin(req, cfg.trustHttp)) return httpx.json(res, 403, { error: "bad-origin" });
    return sess.getLiveSession(deps, req).then(function (live) {
      if (live && !sess.verifyCSRF(req, live.row)) {
        return httpx.json(res, 403, { error: "csrf-failed" });
      }
      var revoke = live
        ? deps.store.markRevokedAt(live.row.id, nowOf(deps)).catch(function () { })
        : Promise.resolve();
      return revoke.then(function () {
        sess.clearAuthCookies(res, req, cfg.trustHttp, false);
        httpx.json(res, 200, { ok: true, already: !live });
      });
    });
  };
}

/* ═══════════ /api/me ═══════════ */
function makeMe(deps) {
  return function me(req, res) {
    if (req.method !== "GET") return httpx.json(res, 405, { error: "method" });
    var cfg = deps.cfg;
    var base = {
      org: cfg.org,
      configured: { db: cfg.hasDb, oauth: cfg.hasOAuth, app: cfg.hasApp },
      missing: envLib.missingKeys(cfg)
    };
    if (!cfg.hasDb || !cfg.hasOAuth || !cfg.hasPersonal) {
      return httpx.json(res, 200, Object.assign(base, { state: "unconfigured" }));
    }
    return sess.getLiveSession(deps, req).then(function (live) {
      if (!live) return httpx.json(res, 200, Object.assign(base, { state: "signed-out" }));
      var row = live.row;
      deps.store.touchSession(row.id).catch(function () { });
      return httpx.json(res, 200, Object.assign(base, {
        state: "member",
        user: { login: row.gh_login, id: row.gh_id, avatar: val.safeAvatar(row.gh_avatar, row.gh_login) },
        membership: {
          state: row.member_state,
          checkedAt: parseDate(row.member_checked_at)
            ? new Date(row.member_checked_at).toISOString()
            : null
        },
        csrf: httpx.parseCookies(req)[sess.CSRF_COOKIE] || null
      }));
    });
  };
}

/* ═══════════ /api/messages — GET history · POST send ═══════════ */
function makeMessagesGet(deps) {
  return function messagesGet(req, res) {
    var cfg = deps.cfg;
    if (!cfg.hasDb) return httpx.json(res, 503, { error: "unconfigured" });
    if (req.method !== "GET") return httpx.json(res, 405, { error: "method" });
    var url = new URL(req.url, "http://internal");
    var room = url.searchParams.get("room") || "general";
    if (!val.isValidRoom(room)) return httpx.json(res, 400, { error: "bad-room" });
    var limit = val.intBetween(url.searchParams.get("limit"), 1, 50, 30);
    var beforeId = val.intBetween(url.searchParams.get("before"), 1, Number.MAX_SAFE_INTEGER, null);

    return requireMember(deps, req, { res: res }).then(function (guard) {
      if (guard.deny) return httpx.json(res, guard.deny.status, guard.deny.json);
      deps.store.touchSession(guard.row.id).catch(function () { });
      return deps.store.roomExists(room).then(function (exists) {
        if (!exists) return httpx.json(res, 404, { error: "room-not-found" });
        var q = beforeId != null
          ? { beforeId: beforeId, limit: limit }
          : { limit: limit }; /* newest page, ascending */
        return deps.store.listMessages(room, q).then(function (page) {
          httpx.json(res, 200, {
            messages: page.rows.map(val.publicMessage),
            hasMore: !!page.hasMore
          });
        });
      });
    }).catch(function () {
      if (!res.headersSent) httpx.json(res, 503, { error: "storage-unavailable" });
    });
  };
}

function makeMessagesPost(deps) {
  return function messagesPost(req, res) {
    var cfg = deps.cfg;
    if (!cfg.hasDb) return httpx.json(res, 503, { error: "unconfigured" });
    if (req.method !== "POST") return httpx.json(res, 405, { error: "method" });
    if (!httpx.sameOrigin(req, cfg.trustHttp)) return httpx.json(res, 403, { error: "bad-origin" });
    var ctype = String(req.headers["content-type"] || "");
    if (ctype.indexOf("application/json") !== 0) return httpx.json(res, 415, { error: "bad-content-type" });

    return httpx.readBodyJSON(req, 16 * 1024)
      .catch(function () { return { __err: true }; })
      .then(function (body) {
        if (body && body.__err) return httpx.json(res, 400, { error: "bad-json" });
        var b = body || {};
        return requireMember(deps, req, { res: res, csrf: true }).then(function (guard) {
          if (guard.deny) return httpx.json(res, guard.deny.status, guard.deny.json);
          deps.store.touchSession(guard.row.id).catch(function () { });
          var room = b.room || "general";
          if (!val.isValidRoom(room)) return httpx.json(res, 400, { error: "bad-room" });
          var text = val.cleanMessage(b.body);
          if (!text) return httpx.json(res, 400, { error: "bad-message" });
          var user = guard.user;
          return deps.store.rateLimit("msg:" + String(user.id), MSG_RATE_1M.windowMs, MSG_RATE_1M.max)
            .then(function (rl1) {
              if (!rl1.ok) return httpx.json(res, 429, { error: "rate-limited", retryAfter: 60 });
              return deps.store.rateLimit("msg5:" + String(user.id), MSG_RATE_5M.windowMs, MSG_RATE_5M.max)
                .then(function (rl2) {
                  if (!rl2.ok) return httpx.json(res, 429, { error: "rate-limited", retryAfter: 300 });
                  return deps.store.roomExists(room).then(function (exists) {
                    if (!exists) return httpx.json(res, 404, { error: "room-not-found" });
                    return deps.store.insertMessage({
                      room: room, userId: user.id, login: user.login, avatar: user.avatar, body: text
                    }).then(function (created) {
                      httpx.json(res, 201, { message: val.publicMessage(created) });
                    }).catch(function () {
                      httpx.json(res, 503, { error: "storage-unavailable" });
                    });
                  });
                });
            }).catch(function () {
              if (!res.headersSent) httpx.json(res, 503, { error: "storage-unavailable" });
            });
        });
      });
  };
}

/* ═══════════ /api/members — directory + live presence ═══════════ */
function makeMembers(deps) {
  return function members(req, res) {
    var cfg = deps.cfg;
    if (!cfg.hasDb) return httpx.json(res, 503, { error: "unconfigured" });
    if (req.method !== "GET") return httpx.json(res, 405, { error: "method" });
    return requireMember(deps, req, { res: res, recheckMs: 60 * 60e3 }).then(function (guard) {
      if (guard.deny) return httpx.json(res, guard.deny.status, guard.deny.json);
      var ctx = ctxOf(deps);
      var src = cfg.hasApp
        ? gh.getInstallationToken(deps, cfg).then(function (t) {
          return t && t.ok ? fetchOrgMembers(ctx, t.token, cfg.org, 3) : Promise.resolve([]);
        })
        : fetchOrgMembers(ctx, null, cfg.org, 3);
      return src.then(function (list) {
        return deps.store.presence(5).then(function (actives) {
          var act = {};
          (actives || []).forEach(function (w) { act[String(w.gh_login).toLowerCase()] = true; });
          var members = list.filter(function (m) { return val.isValidLogin(m.login); }).map(function (m) {
            return {
              login: m.login,
              avatar: val.safeAvatar(m.avatar, m.login),
              url: val.safeProfileURL(m.login),
              active: !!act[m.login.toLowerCase()]
            };
          });
          members.sort(function (a, b) {
            return (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.login.localeCompare(b.login);
          });
          httpx.json(res, 200, {
            members: members,
            membershipSource: cfg.hasApp ? "installation" : "public",
            note: cfg.hasApp ? null : "public members only — private membership requires the installed GitHub App"
          });
        });
      }).catch(function () {
        if (!res.headersSent) httpx.json(res, 503, { error: "directory-unavailable" });
      });
    });
  };
}

function fetchOrgMembers(ctx, token, org, maxPages) {
  var out = [];
  function page(n) {
    var headers = { "accept": "application/vnd.github+json", "user-agent": "abyssal-sanctum" };
    if (token) headers.authorization = "Bearer " + token;
    return ctx.fetchFn(ctx.apiBase + "/orgs/" + encodeURIComponent(org) + "/members?per_page=100&page=" + n, {
      headers: headers
    }).then(function (res) {
      if (res.status === 403 || !res.ok) return out; /* org hides listing → empty */
      return res.json().then(function (arr) {
        if (!Array.isArray(arr)) return out;
        arr.forEach(function (m) {
          if (m && val.isValidLogin(m.login)) out.push({ login: m.login, avatar: m.avatar_url });
        });
        if (arr.length >= 100 && n < (maxPages || 3) && ("link" in (res.headers ? res.headers : {}))) {
          var link = res.headers.get("link") || "";
          if (link.indexOf('rel="next"') !== -1) return page(n + 1);
        }
        return out;
      });
    }).catch(function () {
      return out; /* partial directory on transient failure */
    });
  }
  return page(1);
}

/* ═══════════ /api/stream — SSE ═══════════ */
function makeStream(deps) {
  return function stream(req, res) {
    var cfg = deps.cfg;
    if (!cfg.hasDb) return httpx.json(res, 503, { error: "unconfigured" });
    if (req.method !== "GET") return httpx.json(res, 405, { error: "method" });

    return requireMember(deps, req, { recheckMs: 15 * 60e3 }).then(function (guard) {
      if (guard.deny) return httpx.json(res, guard.deny.status, guard.deny.json);
      var row = guard.row;
      var harness = guard.user;
      var url = new URL(req.url, "http://internal");
      var room = url.searchParams.get("room") || "general";
      if (!val.isValidRoom(room)) return httpx.json(res, 400, { error: "bad-room" });

      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store, no-transform",
        "connection": "keep-alive",
        "x-accel-buffering": "no"
      });
      res.write("retry: 4000\n\n");

      var closed = false;
      var readySent = false;
      var cursorSet = false;
      var lastId = val.intBetween(req.headers["last-event-id"] || url.searchParams.get("since"),
        1, Number.MAX_SAFE_INTEGER, null);
      var lastBeat = nowOf(deps);
      var lastTouch = 0;
      var lastRecheck = nowOf(deps);
      var timer = null;
      var listenProxy = deps.store.createListenProxy
        ? deps.store.createListenProxy(onNotify)
        : null;

      function write(str) {
        if (closed) return false;
        try { res.write(str); return true; } catch (e) { cleanup(); return false; }
      }
      function sendNamed(evt, data, id) {
        write((id != null ? "id: " + id + "\n" : "") + "event: " + evt + "\ndata: " + JSON.stringify(data) + "\n\n");
      }
      function cleanup() {
        if (closed) return;
        closed = true;
        if (timer) { clearInterval(timer); timer = null; }
        if (listenProxy) { try { listenProxy.close(); } catch (e) { } listenProxy = null; }
        try { res.end(); } catch (e) { }
      }
      req.on("close", cleanup);
      req.on("error", cleanup);

      function onNotify(payload) {
        if (!payload || closed) return;
        if (payload.room && payload.room !== room) return;
        if (payload.id != null) drainFrom(Math.max(0, Number(payload.id) - 1));
      }

      function drainFrom(fromExclusive) {
        var start = Number(fromExclusive) || 0;
        return deps.store.listMessages(room, { afterId: start, limit: 100 })
          .then(function (page) {
            if (closed) return;
            page.rows.forEach(function (m) {
              var mid = Number(m.id);
              if (mid > (lastId != null ? lastId : 0)) {
                sendNamed("message", val.publicMessage(m), mid);
                lastId = mid;
              }
            });
          }).catch(function () { /* transient — next beat retries */ });
      }

      function tick() {
        if (closed) return;
        var now = nowOf(deps);
        if (now - lastBeat > 15000) {
          lastBeat = now;
          write(": hb " + now + "\n\n");
        }
        if (row && now - lastTouch > 60e3) {
          lastTouch = now;
          deps.store.touchSession(row.id).catch(function () { });
        }
        if (now - lastRecheck > 15 * 60e3) {
          lastRecheck = now;
          verifyMembership(deps, cfg, { login: harness.login, id: harness.id }, null).then(function (v) {
            if (closed) return;
            if (v.state === "non-member" && v.via === "installation") {
              deps.store.markRevokedAt(row.id, now).catch(function () { });
              sendNamed("revoked", { reason: "membership-lost" });
              cleanup();
            } else if (v.state === "member") {
              deps.store.setMemberCheck(row.gh_id, "member", now).catch(function () { });
            }
            /* pending / non-member-on-anonymous / unknown — keep streaming */
          }).catch(function () { /* next window retries */ });
        }
        if (!listenProxy) {
          if (!readySent) {
            readySent = true;
            if (lastId == null) {
              /* fresh connect: announce cursor only; the client loads
                 history through /api/messages, never a full replay */
              deps.store.maxMessageId(room).then(function (mx) {
                lastId = Number(mx) || 0;
                cursorSet = true;
                if (!closed) sendNamed("ready", { cursor: lastId, room: room, mode: "scan" });
              }).catch(function () {
                cursorSet = true;
                if (!closed) sendNamed("ready", { cursor: 0, room: room, mode: "scan" });
              });
            } else {
              /* reconnect from Last-Event-ID: announce the real high-water
                 mark, then cover the gap */
              cursorSet = true;
              deps.store.maxMessageId(room).then(function (mx) {
                if (!closed) sendNamed("ready", { cursor: Number(mx) || 0, room: room, mode: "scan" });
              }).catch(function () {
                if (!closed) sendNamed("ready", { cursor: 0, room: room, mode: "scan" });
              });
              drainFrom(lastId);
            }
          } else if (cursorSet || lastId != null) {
            drainFrom(lastId != null ? lastId : 0);
          }
        }
      }

      if (!listenProxy) {
        timer = setInterval(tick, 1200);
        tick();
      } else {
        listenProxy.ready.then(function () {
          if (closed) return;
          if (lastId == null) {
            deps.store.maxMessageId(room).then(function (mx) {
              lastId = Number(mx) || 0;
              cursorSet = true;
              sendNamed("ready", { cursor: lastId, room: room, mode: "push" });
              drainFrom(lastId); /* cover the disconnect gap once */
            }).catch(function () {
              cursorSet = true;
              lastId = 0;
              sendNamed("ready", { cursor: 0, room: room, mode: "push" });
              drainFrom(0);
            });
          } else {
            cursorSet = true;
            sendNamed("ready", { cursor: lastId, room: room, mode: "push" });
            drainFrom(lastId);
          }
          timer = setInterval(tick, 30000); /* heartbeat + presence + recheck */
        }, function () {
          /* WebSocket failed → degrade to scan mode */
          if (closed) return;
          try { listenProxy.close(); } catch (e) { }
          listenProxy = null;
          timer = setInterval(tick, 1200);
          tick();
        });
      }
    }).catch(function () {
      if (!res.headersSent) httpx.json(res, 503, { error: "stream-unavailable" });
    });
  };
}

/* ═══════════ composed API for thin routes + tests ═══════════ */
function createAPI(deps) {
  return {
    authStart: makeAuthStart(deps),
    authCallback: makeAuthCallback(deps),
    logout: makeLogout(deps),
    me: makeMe(deps),
    messagesGet: makeMessagesGet(deps),
    messagesPost: makeMessagesPost(deps),
    members: makeMembers(deps),
    stream: makeStream(deps),
    /* exposed for tests/harness introspection */
    _verifyMembership: verifyMembership,
    _requireMember: requireMember
  };
}

module.exports = {
  createAPI: createAPI,
  verifyMembership: verifyMembership,
  requireMember: requireMember,
  HMAC_CSRF_KEY: CSRF_KEY
};
