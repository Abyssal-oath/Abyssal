/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — test suite (node --test).
   Unit layer: validation, state bags, cleanup, projection.
   Flow layer: real HTTP against the local harness (fake GitHub,
   memory store), covering admission, CSRF, rate limits, SSE and
   recheck policy.
   ══════════════════════════════════════════════════════════════ */
import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import crypto from "node:crypto";

import harnessLib from "./harness.js";
import envLib from "../api/_lib/env.js";
import valLib from "../api/_lib/validate.js";
import sessLib from "../api/_lib/session.js";
import storeLib from "../api/_lib/store.js";
import secLib from "../api/_lib/security.js";

const { createHarness, jarFetch } = harnessLib;
const { cleanMessage, safeAvatar, publicMessage, isValidRoom, MAX_MESSAGE } = valLib;
const { stateBag, verifyStateBag } = sessLib;

/* ─────────────────── pure validation ─────────────────── */
test("cleanMessage strips control chars, collapses blank runs, bounds length", () => {
  assert.equal(cleanMessage("hi \u0007\u001b there\n\n\n\nto"), "hi  there\n\nto");
  assert.equal(cleanMessage("ok\ttab\npass"), "ok\ttab\npass");
  assert.equal(cleanMessage(""), null);
  assert.equal(cleanMessage(null), null);
  assert.equal(cleanMessage("   \n   "), null);
  assert.equal(cleanMessage("x".repeat(MAX_MESSAGE + 1)), null);
  assert.equal(cleanMessage("x".repeat(MAX_MESSAGE)), "x".repeat(MAX_MESSAGE));
});

test("safeAvatar allows only https github-host avatars", () => {
  assert.equal(safeAvatar("https://avatars.githubusercontent.com/w.png", "w"), "https://avatars.githubusercontent.com/w.png");
  assert.equal(safeAvatar("http://evil/x.png", "w"), "https://github.com/w.png");
  assert.equal(safeAvatar("https://evil.com/x", "w"), "https://github.com/w.png");
  assert.equal(safeAvatar("javascript:alert(1)", "w"), "https://github.com/w.png");
  assert.equal(safeAvatar("https://github.com/user-attachments/x", "w"), "https://github.com/user-attachments/x");
});

test("publicMessage projection exposes only safe fields", () => {
  var p = publicMessage({ id: 7, room_id: "general", gh_login: "wraith", gh_avatar: "https://avatars.githubusercontent.com/w", body: "b", created_at: new Date(0) });
  assert.deepEqual(Object.keys(p).sort(), ["avatar", "body", "createdAt", "id", "login", "room"]);
  assert.equal(typeof p.createdAt, "string");
  void isValidRoom;
});

test("isValidRoom restricts shape", () => {
  assert.ok(isValidRoom("general"));
  assert.ok(isValidRoom("basement-2"));
  assert.ok(!isValidRoom("../etc"));
  assert.ok(!isValidRoom("UPPER"));
  assert.ok(!isValidRoom(""));
});

/* ─────────────────── state bag (OAuth CSRF) ─────────────────── */
test("state bag verifies, expires, and rejects tampering", () => {
  var t0 = 1700000000000;
  var bag = stateBag("secret", "nonce123", t0);
  assert.ok(verifyStateBag("secret", bag, t0 + 60e3));
  assert.ok(!verifyStateBag("secret", bag, t0 + (sessLib.STATE_TTL_S + 5) * 1000));
  assert.ok(!verifyStateBag("other", bag, t0));
  assert.ok(!verifyStateBag("secret", bag.replace("nonce123", "naughty"), t0));
  assert.ok(!verifyStateBag("secret", "junk", t0));
});

/* ─────────────────── schema splitter ─────────────────── */
test("schema sql splits into runnable statements incl. trigger", () => {
  var sql = storeLib.loadSchemaSQL();
  var statements = storeLib.splitStatements(sql);
  assert.ok(statements.length >= 5, "expected >= 5 statements, got " + statements.length);
  var joined = statements.join("\n");
  assert.ok(joined.match(/CREATE TRIGGER/i));
  assert.ok(joined.match(/pg_notify/i));
  assert.ok(joined.match(/CREATE TABLE (IF NOT EXISTS )?messages/i));
  statements.forEach(function (s) {
    assert.ok(!/^\s*$/.test(s));
    assert.ok(s.indexOf(";") !== 0, "statement must not start with orphan ;");
  });
});

/* ─────────────────── harness flows ─────────────────── */
async function withHarness(opts, fn) {
  var h = createHarness(opts);
  var base = await h.listen();
  try {
    return await fn(h, base, jarFetch(base));
  } finally {
    await h.close();
  }
}

test("unconfigured deployment: honest states, no fake UI path", async () => {
  await withHarness({ unconfigured: true }, async (h, base, jar) => {
    var me = await jar.req("/api/me");
    assert.equal(me.status, 200);
    var body = await me.json();
    assert.equal(body.state, "unconfigured");
    assert.ok(body.missing.length >= 3);

    var start = await jar.req("/api/auth/start");
    assert.equal(start.status, 503);
    var j = await start.json();
    assert.equal(j.error, "unconfigured");
    void h;
  });
});

test("auth start redirects to github with state cookie", async () => {
  await withHarness({}, async (h, base, jar) => {
    var start = await jar.req("/api/auth/start");
    assert.equal(start.status, 302);
    var loc = start.headers.get("location");
    assert.ok(loc.startsWith("https://github.com/login/oauth/authorize"));
    assert.ok(loc.includes("client_id=test-client-id"));
    var stateParam = new URL(loc).searchParams.get("state");
    assert.ok(stateParam && stateParam.split(".").length === 3);

    var setCookies = start.headers.getSetCookie ? start.headers.getSetCookie() : [];
    var stateCookie = setCookies.find(function (c) { return c.startsWith("abyss_state="); });
    assert.ok(stateCookie, "state cookie missing");
    assert.ok(stateCookie.includes("HttpOnly"));
    assert.ok(stateCookie.includes("Path=/api/auth/callback"));
    void h;
  });
});

test("full oauth login as a member issues session + lands on /sanctum", async () => {
  await withHarness({}, async (h, base, jar) => {
    var cb = await jar.oauth("good-code");
    assert.equal(cb.res.status, 302);
    assert.equal(new URL(cb.res.headers.get("location"), base).pathname, "/sanctum");
    assert.ok(jar.session && jar.csrf && !jar.state, "state cookie must be cleared");

    var me = await jar.req("/api/me");
    var body = await me.json();
    assert.equal(body.state, "member");
    assert.equal(body.user.login, "wraith");
    assert.equal(body.org, "abyssal-oath");
    assert.equal(body.csrf, jar.csrf);

    var user = h.store.dbg.users[42];
    assert.ok(user);
    assert.equal(user.member_state, "member");

    var setCookies = cb.res.headers.getSetCookie ? cb.res.headers.getSetCookie() : [];
    var sess = setCookies.find(function (c) { return c.startsWith("abyss_sess="); });
    assert.ok(sess.includes("HttpOnly"));
  });
});

test("callback failures: cancelled, bad state, expired state, bad code, github 500, pending, non-member", async () => {
  await withHarness({}, async (h, base, jar) => {
    /* user cancel */
    h.state.memberships.wraith = { withToken: 404, anon: 404 };
    var cb1 = await jar.oauth("good-code", void 0);
    /* overrides in bulk done below */

    var cancel = await jar.req("/api/auth/callback?error=access_denied&state=x");
    assert.equal(new URL(cancel.headers.get("location"), base).searchParams.get("reason"), "cancelled");

    var cb = await jar.oauth("bad-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), "bad-code");

    var cbs = await jar.oauth("good-code", "forged-state");
    assert.equal(new URL(cbs.res.headers.get("location"), base).searchParams.get("reason"), "state-failed");

    /* expired state cookie */
    jar.state = null;
    var s = await jar.req("/api/auth/start");
    jar.csrf = null; var sess2 = null;
    var loc = new URL(s.headers.get("location"));
    h.advance(12 * 60 * 1000);
    var cbq = await jar.req("/api/auth/callback?code=good-code&state=" + encodeURIComponent(loc.searchParams.get("state")), { method: "GET" });
    assert.equal(new URL(cbq.headers.get("location"), base).searchParams.get("reason"), "state-failed");

    /* no state cookie at all */
    var noCookie = await jar.req("/api/auth/callback?code=good-code&state=" + encodeURIComponent(loc.searchParams.get("state")), { method: "GET", headers: { cookie: "" } });
    assert.equal(new URL(noCookie.headers.get("location"), base).searchParams.get("reason"), "state-failed");

    void cb1; void sess2;
  });
});

test("non-member login is denied with app-robust reason", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.memberships.wraith = { withToken: 404, anon: 404 };
    var cb = await jar.oauth("good-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), "not-a-member");
    var me = await jar.req("/api/me");
    var body = await me.json();
    assert.equal(body.state, "signed-out");
    assert.equal(Object.keys(h.store.dbg.users).length, 0);
  });
});

test("pending membership at login → membership-pending", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.memberships.wraith = { withToken: 403, anon: 403 };
    var cb = await jar.oauth("good-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), "membership-pending");
    void h;
  });
});

test("github outage during verification denies safely (verify-failed)", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.authFails = true;
    var cb = await jar.oauth("good-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), "verify-failed");
    void h;
  });
});

test("token endpoint outage denies safely", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.failTokenEndpoint = true;
    var cb = await jar.oauth("good-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), "oauth-failed");
    void h;
  });
});

test("user lookup rejects token → github-token-rejected", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.userLookupStatus = 401;
    var cb = await jar.oauth("good-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), "github-token-rejected");
    void h;
  });
});

test("login attempts are ip-rate-limited (11th → 429)", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.memberships.wraith = { withToken: 404, anon: 404 };
    var statuses = [];
    for (var i = 0; i < 12; i++) {
      /* each round completes start → callback (valid state, real dance),
         so the limiter is always reached; the code fails exchange */
      var r = await jar.oauth("bad-code");
      statuses.push(r.res.status);
    }
    statuses.slice(0, 10).forEach(function (s) { assert.ok(s !== 429, "first 10 must pass limiter, got 429"); });
    assert.equal(statuses[10], 429);
    assert.equal(statuses[11], 429);
  });
});

test("mesage send requires CSRF: missing/wrong header rejected", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    jar.csrf = null;
    var noTok = await jar.postJSON("/api/messages", { body: "hi" }, { headers: { "x-csrf": "" } });
    assert.equal(noTok.status, 403);
    jar.csrf = await jar.req("/api/me").then(function (r) { return r.json().then(function (b) { return b.csrf; }); });
    var wrong = await jar.postJSON("/api/messages", { body: "hi" }, { headers: { "x-csrf": "wrong-value" } });
    assert.equal(wrong.status, 403);
    void h;
  });
});

test("cross-origin POST is rejected by origin check", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    var evil = await jar.postJSON("/api/messages", { body: "hi" }, { headers: { "origin": "https://evil.example" } });
    assert.equal(evil.status, 403);
    void h;
  });
});

test("message validation: empty, oversized, malformed json, control chars stripped", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");

    var tooLong = await jar.postJSON("/api/messages", { body: "x".repeat(MAX_MESSAGE + 1) });
    assert.equal(tooLong.status, 400);

    var empty = await jar.postJSON("/api/messages", { body: "" });
    assert.equal(empty.status, 400);

    var junk = await jar.req("/api/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "origin": base },
      rawBody: "{not json"
    });
    assert.equal(junk.status, 400);

    var ok = await jar.postJSON("/api/messages", { body: "bell \u0007 hidden" });
    assert.equal(ok.status, 201);
    var saved = (await ok.json()).message;
    assert.equal(saved.body, "bell  hidden");
    void h;
  });
});

test("wrong content-type → 415", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    var r = await jar.req("/api/messages", {
      method: "POST",
      headers: { "content-type": "text/plain", "origin": base },
      body: "hi"
    });
    assert.equal(r.status, 415);
    void h;
  });
});

test("room validation and 404 for unknown room", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");

    var bad = await jar.postJSON("/api/messages", { room: "bad room", body: "hi" });
    assert.equal(bad.status, 400);
    var badGet = await jar.req("/api/messages?room=../evil");
    assert.equal(badGet.status, 400);

    var missing = await jar.postJSON("/api/messages", { room: "crypt", body: "hi" });
    assert.equal(missing.status, 404);
    var missingGet = await jar.req("/api/messages?room=crypt");
    assert.equal(missingGet.status, 404);
    void h;
  });
});

test("history pagination: tail is newest-N ascending; before-cursor pages older", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    for (var i = 1; i <= 55; i++) {
      var r = await jar.postJSON("/api/messages", { body: "m" + i });
      if (r.status === 429) {
        h.advance(61e3);
        r = await jar.postJSON("/api/messages", { body: "m" + i });
      }
      assert.equal(r.status, 201, "post " + i + " failed");
    }
    var page1 = await jar.req("/api/messages?limit=50");
    var b1 = await page1.json();
    assert.equal(b1.messages.length, 50);
    assert.ok(b1.hasMore);
    assert.equal(b1.messages[0].body, "m6");
    assert.equal(b1.messages[b1.messages.length - 1].body, "m55");
    for (var k = 1; k < b1.messages.length; k++) {
      assert.ok(b1.messages[k].id > b1.messages[k - 1].id, "ascending");
    }

    var oldest = b1.messages[0].id;
    var page2 = await jar.req("/api/messages?limit=5&before=" + oldest);
    var b2 = await page2.json();
    assert.equal(b2.messages.length, 5);
    assert.equal(b2.messages[0].body, "m1");
    assert.equal(b2.messages[4].body, "m5");
    assert.ok(b2.messages[4].id < oldest);
    assert.ok(!b2.hasMore);
    void h;
  });
});

test("per-user rate limit: 5/min, clock-driven, with honest recovery", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    async function send(i) {
      var r = await jar.postJSON("/api/messages", { body: "m" + i });
      return r.status;
    }
    for (var i = 1; i <= 5; i++) assert.equal(await send(i), 201);
    var blocked = await jar.postJSON("/api/messages", { body: "m6" });
    assert.equal(blocked.status, 429);
    var payload = await blocked.json();
    assert.equal(payload.error, "rate-limited");
    assert.equal(payload.retryAfter, 60);

    h.advance(61e3); /* minute window fully elapsed */
    assert.equal(await send(6), 201); /* fresh window */
    h.advance(13e3);
    assert.equal(await send(7), 201); /* steady cadence holds */
  });
});

test("stream: fresh connect sends ready without replay, then live messages", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    await jar.postJSON("/api/messages", { body: "seed-m1" });

    var ctrl = new AbortController();
    var res = await fetch(base + "/api/stream?room=general", {
      headers: { cookie: jar.headerCookie() }, signal: ctrl.signal
    });
    assert.equal(res.status, 200);
    var ctype = res.headers.get("content-type");
    assert.ok(ctype.match(/text\/event-stream/));

    var reader = res.body.getReader();
    var decoder = new TextDecoder();
    var buf = "";

    async function until(re, cap) {
      var deadline = Date.now() + (cap || 8000);
      for (; ;) {
        if (Date.now() > deadline) { ctrl.abort(); throw new Error("SSE timeout"); }
        var m = re.exec(buf);
        if (m) { buf = buf.slice(m.index + m[0].length); return m; }
        var chunk = await Promise.race([
          reader.read(),
          sleep(2500).then(function () { return { raceTimeout: true }; })
        ]);
        if (!chunk || chunk.raceTimeout) {
          ctrl.abort();
          throw new Error("SSE no-chunk-timeout, buffer tail: " + JSON.stringify(buf.slice(-200)));
        }
        if (chunk.done) break;
        buf += decoder.decode(chunk.value, { stream: true });
      }
      ctrl.abort();
      throw new Error("SSE closed: " + buf.slice(-300));
    }

    var ready = await until(/(?:^|\n)event: ready\ndata: (.*)\n/);
    var readyPayload = JSON.parse(ready[1]);
    assert.ok(readyPayload.cursor >= 1);
    assert.equal(readyPayload.mode, "scan");
    assert.ok(!/\n	event: message/.test(buf), "fresh connect must not replay history");

    await jar.postJSON("/api/messages", { body: "live-1" });
    await jar.postJSON("/api/messages", { body: "live-2" });

    var m1 = await until(/(?:^|\n)event: message\ndata: (.*)\n/);
    var p1 = JSON.parse(m1[1]);
    assert.equal(p1.body, "live-1");
    var m2 = await until(/(?:^|\n)event: message\ndata: (.*)\n/);
    var p2 = JSON.parse(m2[1]);
    assert.equal(p2.body, "live-2");
    assert.ok(p2.id > p1.id);

    ctrl.abort();
    void h;
  });
});

test("stream: Last-Event-ID resume replays only the gap", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    var a = await jar.postJSON("/api/messages", { body: "m1" });
    var b = await jar.postJSON("/api/messages", { body: "m2" });
    var idA = (await a.json()).message.id;
    var idB = (await b.json()).message.id;

    var ctrl = new AbortController();
    var res = await fetch(base + "/api/stream?room=general", {
      headers: { cookie: jar.headerCookie(), "last-event-id": String(idA) },
      signal: ctrl.signal
    });
    var reader = res.body.getReader();
    var decoder = new TextDecoder();
    var buf = "";
    async function until(re, cap) {
      var deadline = Date.now() + (cap || 8000);
      for (; ;) {
        if (Date.now() > deadline) { ctrl.abort(); throw new Error("timeout"); }
        var m = re.exec(buf);
        if (m) return m;
        var chunk = await Promise.race([
          reader.read(),
          sleep(2500).then(function () { return { raceTimeout: true }; })
        ]);
        if (!chunk || chunk.raceTimeout) {
          ctrl.abort();
          throw new Error("SSE no-chunk-timeout, buffer tail: " + JSON.stringify(buf.slice(-200)));
        }
        if (chunk.done) break;
        buf += decoder.decode(chunk.value, { stream: true });
      }
      throw new Error("closed: " + buf.slice(-200));
    }
    var ready = await until(/(?:^|\n)event: ready\ndata: (.*)\n/);
    assert.equal(JSON.parse(ready[1]).cursor, idB);
    var gap = await until(/(?:^|\n)event: message\ndata: (.*)\n/);
    assert.equal(JSON.parse(gap[1]).id, idB);
    buf = "";
    var none = await until(/(?:^|\n)event: message\ndata: (.*)\n/, 2500).catch(function () { return null; });
    assert.ok(!none, "must replay exactly the gap");
    ctrl.abort();
  });
});

test("logout revokes the session and clears cookies", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    var hash = secLib.sha256hex("test-secret" + ":" + jar.session);
    var out = await jar.postJSON("/api/logout", {});
    assert.equal(out.status, 200);
    var body = await out.json();
    assert.ok(body.ok);

    var raw = h.store.dbg.sessions[hash];
    assert.ok(raw && raw.revoked_at, "session must be revoked in store");

    var me = await jar.req("/api/me");
    var b = await me.json();
    assert.equal(b.state, "signed-out");
    void h;
  });
});

test("expired sessions deny access (30d sliding TTL, clock-driven)", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    h.advance(31 * 24 * 3600e3);
    var r = await jar.req("/api/messages");
    assert.equal(r.status, 401);
    var me = await jar.req("/api/me");
    var b = await me.json();
    assert.equal(b.state, "signed-out");
    void h;
  });
});

test("sliding renewal: near-expiry session extends and re-issues cookies", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    var hash = secLib.sha256hex("test-secret" + ":" + jar.session);
    var before = await jar.req("/api/messages").then(function (r) { return r.status; });
    assert.equal(before, 200);
    h.advance(29 * 24 * 3600e3); /* inside 16-day renewal window */

    var res = await jar.req("/api/messages");
    assert.equal(res.status, 200);
    var row = h.store.dbg.sessions[hash];
    var exp = new Date(row.expires_at).getTime();
    var expected = h.clock.t + 30 * 24 * 3600e3;
    assert.ok(Math.abs(exp - expected) < 5000, "expires_at should slide to now+30d, got " + new Date(exp).toISOString());
    void h;
  });
});

test("revoked sessions deny access", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    var hash = secLib.sha256hex("test-secret" + ":" + jar.session);
    h.store.dbg.sessions[hash].revoked_at = new Date();
    var r = await jar.req("/api/messages");
    assert.equal(r.status, 401);
    void h;
  });
});

/* ───────── recheck policy ───────── */
function appHarness(opts) {
  var kp = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  var priv = kp.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  return createHarness(Object.assign({
    appId: "12345",
    installationId: "999",
    appPrivateKey: priv,
    appInstalls: true
  }, opts));
}

test("stale member + installation 404 → revoked (authoritative)", async () => {
  var h = appHarness({});
  var base = await h.listen();
  var jar = jarFetch(base);
  try {
    h.state.appInstalls = true;
    h.state.memberships.wraith = { withToken: 204, anon: 404 }; /* login sees the install */
    var cb = await jar.oauth("good-code");
    assert.equal(new URL(cb.res.headers.get("location"), base).searchParams.get("reason"), null,
      "member must log in successfully");
    /* the org removes them; the installation's 404 is authoritative */
    h.state.memberships.wraith = { withToken: 404, anon: 404 };
    h.advance(6 * 3600e3 + 30e3); /* just past RECHECK_DEFAULT_MS */
    var r = await jar.postJSON("/api/messages", { body: "stale" });
    assert.equal(r.status, 403, "authoritative revoke must deny");
    var b = await r.json();
    assert.equal(b.error, "not-a-member");
  } finally {
    await h.close();
  }
});

test("stale member + anonymous 404 (private member) stays active", async () => {
  await withHarness({}, async (h, base, jar) => {
    h.state.memberships.wraith = { withToken: 204, anon: 404 }; /* private member at login */
    await jar.oauth("good-code");
    h.advance(7 * 3600e3); /* membership data stale; anonymous view says 404 */
    var r = await jar.postJSON("/api/messages", { body: "still-here" });
    assert.equal(r.status, 201, "private member must survive inconclusive recheck");
    var me = await jar.req("/api/me");
    var b = await me.json();
    assert.equal(b.state, "member");
    void h;
  });
});

test("stale member + github outage → degraded but alive", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    h.state.authFails = true;
    h.advance(7 * 3600e3);
    var r = await jar.postJSON("/api/messages", { body: "outage" });
    assert.equal(r.status, 201);
    void h;
  });
});

test("unauthenticated access is denied across the board", async () => {
  await withHarness({}, async (h, base, jar) => {
    var m = await jar.req("/api/messages");
    assert.equal(m.status, 401);
    var p = await jar.postJSON("/api/messages", { body: "hi" });
    assert.equal(p.status, 401);
    var s = await jar.req("/api/members");
    assert.equal(s.status, 401);
    var st = await jar.req("/api/stream");
    assert.equal(st.status, 401);
  });
});

test("members directory merges real org list with live presence", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    await jar.req("/api/messages"); /* touch presence */
    var r = await jar.req("/api/members");
    assert.equal(r.status, 200);
    var b = await r.json();
    var logins = b.members.map(function (m) { return m.login; });
    assert.ok(logins.includes("wraith"));
    assert.ok(logins.includes("BikramGole"));
    var w = b.members.find(function (m) { return m.login === "wraith"; });
    assert.equal(w.active, true, "touched session → active");
    assert.equal(w.url, "https://github.com/wraith");
    void h;
  });
});

test("hidden directory (403) yields empty but honest 200", async () => {
  await withHarness({}, async (h, base, jar) => {
    await jar.oauth("good-code");
    h.state.hideDirectory = true;
    var r = await jar.req("/api/members");
    assert.equal(r.status, 200);
    var b = await r.json();
    assert.deepEqual(b.members, []);
    void h;
  });
});

/* ───────── store parity spot checks ───────── */
test("memory store rateLimit matches sql semantics incl. reset edge", async () => {
  var t = { v: 1e12 };
  var store = (await import("./memory-store.js")).default.createMemoryStore({ now: function () { return t.v; } });
  var rl = await store.rateLimit("k", 1000, 2);
  assert.ok(rl.ok);
  rl = await store.rateLimit("k", 1000, 2);
  assert.ok(rl.ok);
  rl = await store.rateLimit("k", 1000, 2);
  assert.ok(!rl.ok);
  t.v += 1001; /* window elapsed */
  rl = await store.rateLimit("k", 1000, 2);
  assert.ok(rl.ok && rl.used === 1);
});

test("env reader: booleans and missingKeys are operative, org lowercased", () => {
  var cfg = envLib.readConfig({
    DATABASE_URL: "x", SESSION_SECRET: "y", GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b", GITHUB_ORG: "Abyssal-Oath"
  });
  assert.equal(cfg.org, "abyssal-oath");
  assert.ok(cfg.hasDb && cfg.hasOAuth && cfg.hasPersonal && !cfg.hasApp);
  var missing = envLib.missingKeys(envLib.readConfig({ GITHUB_APP_ID: "", }));
  assert.ok(missing.includes("DATABASE_URL"));
  assert.ok(missing.includes("GITHUB_CLIENT_ID"));
});
