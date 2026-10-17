/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — local full-flow harness.
   Real HTTP dispatch, real cookie semantics, real SSE; the only
   fakes are GitHub (stateful, scriptable) and Postgres (memory).
   ══════════════════════════════════════════════════════════════ */
"use strict";

var http = require("http");
var memLib = require("./memory-store.js");
var envLib = require("../api/_lib/env.js");
var handlersLib = require("../api/_lib/handlers.js");

var ORG = "abyssal-oath";

/* — fake GitHub: usernames map to membership scripts — */
function fakeGithub(state) {
  /* state.memberships: login → script:
     { withToken: [status] , anon: [status] } or numeric code
     Example: { withToken: 204, anon: 404 } = private member */
  return function fakeFetch(url, opts) {
    opts = opts || {};
    var u = new URL(url, "https://github.com");
    var key = u.origin === "https://github.com"
      ? "gh" + u.pathname
      : "api" + u.pathname;
    var method = opts.method || "GET";

    function respond(status, body, headers) {
      return Promise.resolve({
        ok: status >= 200 && status < 300,
        status: status,
        headers: headers || {},
        json: function () { return Promise.resolve(body); }
      });
    }

    var auth = null;
    var h = opts.headers || {};
    if (h.authorization) auth = String(h.authorization).replace(/^Bearer /, "");

    if (u.origin === "https://github.com" && u.pathname === "/login/oauth/access_token" && method === "POST") {
      var body = {};
      try { body = JSON.parse(opts.body); } catch (e) { }
      if (state.failTokenEndpoint) return respond(500, { error: "server" });
      if (!body.code || !state.validCodes[body.code]) {
        return respond(400, { error: "bad_verification_code", error_description: "n/a" });
      }
      return respond(200, { access_token: state.validCodes[body.code], token_type: "bearer" });
    }

    if (u.origin === "https://api.github.com") {
      if (state.apiBaseError) return Promise.reject(new Error("offline"));
      if (u.pathname === "/user") {
        if (state.userLookupStatus) return respond(state.userLookupStatus, { message: "forced" });
        if (!auth || !state.tokens[auth]) return respond(401, { message: "bad credentials" });
        var t = state.tokens[auth];
        return respond(200, {
          login: t.login, id: t.id, type: "User",
          avatar_url: "https://avatars.githubusercontent.com/" + t.login
        }, {});
      }
      var mm = /^\/orgs\/([^/]+)\/members(?:\/([^/]+))?$/.exec(u.pathname);
      if (mm && mm[1] === ORG) {
        if (mm[2]) {
          var login = decodeURIComponent(mm[2]);
          var script = state.memberships[login] || { withToken: 404, anon: 404 };
          if (state.authFails) return respond(500, { message: "kaboom" });
          var code = auth ? script.withToken : script.anon;
          return respond(code, code < 300 ? null : { message: "no" });
        }
        /* directory listing */
        if (state.hideDirectory) return respond(403, { message: "hidden" });
        var list = Object.keys(state.memberships)
          .filter(function (l) { return (state.memberships[l].withToken === 204); })
          .map(function (l) {
            return { login: l, avatar_url: "https://avatars.githubusercontent.com/" + l };
          });
        return respond(200, list, { link: "" });
      }
      if (/^\/app\/installations\//.test(u.pathname) && method === "POST") {
        if (state.appInstalls) return respond(201, { token: "inst_tok_1" }, {});
        return respond(404, { message: "not installed" });
      }
    }

    return respond(404, { message: "unexpected github probe: " + key });
  };
}

/* — harness state + wiring — */
function createHarness(opts) {
  var o = opts || {};
  var state = {
    validCodes: { "good-code": "tok_main" },
    tokens: {
      tok_main: { login: o.login || "wraith", id: o.id || 42 },
      tok_member: { login: "BikramGole", id: 7 },
      tok_private: { login: "privatemember", id: 8 }
    },
    memberships: Object.assign({
      wraith: { withToken: 204, anon: 204 },
      BikramGole: { withToken: 204, anon: 204 },
      privatemember: { withToken: 204, anon: 404 }
    }, o.memberships || {}),
    failTokenEndpoint: false,
    apiBaseError: false,
    hideDirectory: false,
    appInstalls: false,
    authFails: false
  };

  var clock = { t: 1700000000000 };
  var now = function () { return clock.t; };
  var store = memLib.createMemoryStore({ now: now });

  var credEnv = {
    DATABASE_URL: "postgres://memory",
    SESSION_SECRET: "test-secret",
    GITHUB_CLIENT_ID: "test-client-id",
    GITHUB_CLIENT_SECRET: "test-client-secret",
    GITHUB_ORG: ORG,
    SANCTUM_TRUST_HTTP: "1"
  };
  if (o.appId) {
    credEnv.GITHUB_APP_ID = String(o.appId);
    credEnv.GITHUB_INSTALLATION_ID = String(o.installationId);
    credEnv.GITHUB_APP_PRIVATE_KEY = o.appPrivateKey;
  }
  var cfg = o.unconfigured
    ? envLib.readConfig({})
    : envLib.readConfig(credEnv);
  void cfg;

  var api = handlersLib.createAPI({
    cfg: cfg,
    store: store,
    now: now,
    githubFetch: fakeGithub(state),
    githubApiBase: "https://api.github.com",
    githubOauthBase: "https://github.com",
    trustHttp: true
  });

  function dispatch(req, res) {
    var url = (req.url || "").split("?")[0];
    if (req.method === "POST" || url === "/api/messages") {
      if (url === "/api/messages") return api.messagesGet(req, res);
      if (url === "/api/logout") return api.logout(req, res);
    }
    switch (url) {
      case "/api/messages": return api.messagesGet(req, res);
      case "/api/me": return api.me(req, res);
      case "/api/members": return api.members(req, res);
      case "/api/auth/start": return api.authStart(req, res);
      case "/api/auth/callback": return api.authCallback(req, res);
      case "/api/logout": return api.logout(req, res);
      case "/api/stream": return api.stream(req, res);
      default:
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "harness-no-route" }));
    }
  }

  function dispatchFixed(req, res) {
    var url = (req.url || "").split("?")[0];
    if (req.method === "POST") {
      if (url === "/api/messages") return api.messagesPost(req, res);
      if (url === "/api/logout") return api.logout(req, res);
      return api.messagesPost(req, res); /* unknown POST → same path */
    }
    switch (url) {
      case "/api/messages": return api.messagesGet(req, res);
      case "/api/me": return api.me(req, res);
      case "/api/members": return api.members(req, res);
      case "/api/auth/start": return api.authStart(req, res);
      case "/api/auth/callback": return api.authCallback(req, res);
      case "/api/logout": return api.logout(req, res);
      case "/api/stream": return api.stream(req, res);
      default:
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "harness-no-route" }));
    }
  }
  void dispatch;

  var server = http.createServer(dispatchFixed);
  server.on("clientError", function (err, socket) {
    try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch (e) { }
  });

  var h = {
    server: server,
    store: store,
    state: state,
    clock: clock,
    cfg: cfg,
    advance: function (ms) { clock.t += ms; },
    listen: function () {
      return new Promise(function (resolve) {
        server.listen(0, "127.0.0.1", function () {
          resolve("http://127.0.0.1:" + server.address().port);
        });
      });
    },
    close: function () {
      return new Promise(function (resolve) {
        try { server.closeAllConnections && server.closeAllConnections(); } catch (e) { }
        server.close(function () { resolve(); });
      });
    }
  };
  return h;
}

/* — tiny fetch-based client helpers — */
function jarFetch(base) {
  var st = { session: null, csrf: null, state: null };
  var api = {
    jar: st,
    req: function (path, opts) {
      var o = opts || {};
      var headers = Object.assign({
        "accept": "application/json",
        "cookie": ""
      }, o.headers || {});
      if (st.session) headers.cookie += (headers.cookie ? "; " : "") + "abyss_sess=" + st.session;
      if (st.csrf) headers.cookie += (headers.cookie ? "; " : "") + "abyss_csrf=" + st.csrf;
      if (st.state) headers.cookie += (headers.cookie ? "; " : "") + "abyss_state=" + st.state;
      var cookies = (o.cookies || "");
      if (cookies) headers.cookie += (headers.cookie ? "; " : "") + cookies;
      return fetch(base + path, {
        method: o.method || "GET",
        headers: headers,
        body: o.rawBody !== undefined ? o.rawBody : (o.body !== undefined ? JSON.stringify(o.body) : undefined),
        redirect: "manual"
      }).then(function (res) {
        var sc = [];
        if (res.headers.getSetCookie) sc = res.headers.getSetCookie();
        sc.forEach(function (line) {
          var m = /^(abyss_[a-z]+)=([^;]*)/.exec(line);
          if (!m) return;
          var deleted = /Max-Age=0/.test(line);
          if (deleted) { st[jarKey(m[1])] = null; }
          else st[jarKey(m[1])] = decodeURIComponent(m[2]);
        });
        return res;
      });
    },
    /** serialise the current jar for manual fetch calls (SSE tests) */
    headerCookie: function () {
      var parts = [];
      if (st.session) parts.push("abyss_sess=" + st.session);
      if (st.csrf) parts.push("abyss_csrf=" + st.csrf);
      if (st.state) parts.push("abyss_state=" + st.state);
      return parts.join("; ");
    },
    /** follow the OAuth dance: start → capture state → callback.
        Always resolves to { res: <final callback Response> } */
    oauth: function (code, fakeStateOverride) {
      var self = this;
      return this.req("/api/auth/start", { method: "GET" }).then(function (startRes) {
        if (startRes.status === 503) return startRes;
        var loc = new URL(startRes.headers.get("location"));
        var stateParam = fakeStateOverride != null ? fakeStateOverride : loc.searchParams.get("state");
        var q = "?code=" + encodeURIComponent(code) + "&state=" + encodeURIComponent(stateParam);
        return self.req("/api/auth/callback" + q, { method: "GET" });
      }).then(function (finalRes) {
        return { res: finalRes };
      });
    },
    postJSON: function (path, body, extra) {
      var headers = Object.assign({
        "content-type": "application/json",
        "origin": base
      }, (extra && extra.headers) || {});
      if (st.csrf) headers["x-csrf"] = st.csrf;
      return this.req(path, { method: "POST", headers: headers, body: body });
    }
  };
  /* tests read/write jar.session / jar.csrf / jar.state directly */
  ["session", "csrf", "state"].forEach(function (k) {
    Object.defineProperty(api, k, {
      get: function () { return st[k]; },
      set: function (v) { st[k] = v; },
      enumerable: true
    });
  });
  function jarKey(name) {
    return { abyss_sess: "session", abyss_csrf: "csrf", abyss_state: "state" }[name];
  }
  return api;
}

module.exports = { createHarness: createHarness, jarFetch: jarFetch, fakeGithub: fakeGithub };
