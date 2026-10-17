/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — sessions, cookies, CSRF, admission.
   Tokens: opaque 256-bit; only SHA-256 hashes live in the DB.
   Cookies: HttpOnly+Secure(SameSite=Lax session, the OAuth redirect
   is a cross-site top-level GET), CSRF is a double-submit token.
   ══════════════════════════════════════════════════════════════ */
"use strict";

var sec = require("./security.js");

var SESSION_COOKIE = "abyss_sess";
var CSRF_COOKIE = "abyss_csrf";
var STATE_COOKIE = "abyss_state";
var SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
var STATE_TTL_S = 10 * 60;
var RENEW_BEFORE_MS = 16 * 24 * 60 * 60 * 1000; /* slide when under 16d left */

function issueSessionCookies(res, rawToken, csrfToken, req, trustHttp) {
  var http = require("./http.js");
  var secure = http.isHTTPS(req, trustHttp);
  var sess = http.serializeCookie(SESSION_COOKIE, rawToken, {
    httpOnly: true, secure: secure, sameSite: "Lax", path: "/", maxAge: Math.floor(SESSION_TTL_MS / 1000)
  });
  var csrf = http.serializeCookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false, secure: secure, sameSite: "Lax", path: "/", maxAge: Math.floor(SESSION_TTL_MS / 1000)
  });
  var prev = res.getHeader("set-cookie") || [];
  res.setHeader("set-cookie", [].concat(prev, [sess, csrf]));
}

function clearAuthCookies(res, req, trustHttp, stateCookieToo) {
  var http = require("./http.js");
  var secure = http.isHTTPS(req, trustHttp);
  var dead = function (v) { return v + "=; Path=/; Max-Age=0" + (secure ? "; Secure" : "") + "; SameSite=Lax"; };
  var out = [dead(SESSION_COOKIE), dead(CSRF_COOKIE)];
  if (stateCookieToo) out.push(dead(STATE_COOKIE));
  var prev = res.getHeader("set-cookie") || [];
  res.setHeader("set-cookie", [].concat(prev, out));
}

/* After a successful login the fresh session cookies must survive —
   only the OAuth state cookie may be dropped. */
function clearStateCookie(res, req, trustHttp) {
  var http = require("./http.js");
  var secure = http.isHTTPS(req, trustHttp);
  var dead = STATE_COOKIE + "=; Path=/; Max-Age=0" + (secure ? "; Secure" : "") + "; SameSite=Lax";
  var prev = res.getHeader("set-cookie") || [];
  res.setHeader("set-cookie", [].concat(prev, [dead]));
}

/* — admission: cookie → store row → live session — */
function getLiveSession(deps, req) {
  var http = require("./http.js");
  var store = deps.store;
  var cfg = deps.cfg;
  var cookies = http.parseCookies(req);
  var raw = cookies[SESSION_COOKIE];
  if (!raw || raw.length < 20 || raw.length > 200) return Promise.resolve(null);
  var hash = sec.sha256hex(cfg.sessionSecret + ":" + raw); /* peppered hash */
  return store.getSessionByTokenHash(hash).then(function (row) {
    if (!row) return null;
    if (row.revoked_at) return null;
    var exp = row.expires_at instanceof Date ? row.expires_at.getTime() : new Date(row.expires_at).getTime();
    var nowMs = deps.now ? deps.now() : Date.now();
    if (!exp || exp <= nowMs) return null;
    return { row: row, raw: raw };
  }).catch(function () {
    return null; /* infra failure → deny-safe */
  });
}

/* CSRF double-submit: the header must equal the cookie, and the
   cookie must hash to the row's stored csrf_hash. */
function verifyCSRF(req, row) {
  var http = require("./http.js");
  var cookies = http.parseCookies(req);
  var cookieTok = cookies[CSRF_COOKIE];
  var headerTok = req.headers["x-csrf"];
  if (!cookieTok || !headerTok) return false;
  if (!sec.timingSafeEqualStr(cookieTok, headerTok)) return false;
  var expected = sec.hmacHex("csrf-session", cookieTok);
  return sec.timingSafeEqualHex(expected, String(row.csrf_hash || ""));
}

/* — state (OAuth CSRF) signing — */
function stateBag(secret, nonce, nowMs) {
  var b = nowMs ? String(Math.floor(nowMs / 1000)) : String(Math.floor(Date.now() / 1000));
  var payload = nonce + "." + b;
  return payload + "." + sec.hmacHex("state:" + secret, payload);
}
function verifyStateBag(secret, bag, nowMs) {
  if (typeof bag !== "string" || bag.split(".").length !== 3) return false;
  var nonce = bag.slice(0, bag.lastIndexOf(".", bag.lastIndexOf(".") - 1));
  /* split from right: nonce possibly contains no dots; safer: recompute matches */
  var idx = bag.indexOf(".");
  var idx2 = bag.lastIndexOf(".");
  if (idx < 0 || idx2 <= idx) return false;
  nonce = bag.slice(0, idx);
  var issued = bag.slice(idx + 1, idx2);
  var sig = bag.slice(idx2 + 1);
  var ts = parseInt(issued, 10);
  if (!ts) return false;
  var exp = ts + STATE_TTL_S;
  var now = Math.floor((nowMs || Date.now()) / 1000);
  if (now > exp) return false;
  var expected = sec.hmacHex("state:" + secret, nonce + "." + issued);
  return sec.timingSafeEqualHex(expected, sig);
}

module.exports = {
  SESSION_COOKIE: SESSION_COOKIE,
  CSRF_COOKIE: CSRF_COOKIE,
  STATE_COOKIE: STATE_COOKIE,
  SESSION_TTL_MS: SESSION_TTL_MS,
  RENEW_BEFORE_MS: RENEW_BEFORE_MS,
  STATE_TTL_S: STATE_TTL_S,
  issueSessionCookies: issueSessionCookies,
  clearAuthCookies: clearAuthCookies,
  clearStateCookie: clearStateCookie,
  getLiveSession: getLiveSession,
  verifyCSRF: verifyCSRF,
  stateBag: stateBag,
  verifyStateBag: verifyStateBag
};
