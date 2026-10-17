/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — in-memory store. Minimal, faithful mirror
   of the Neon store semantics (same signatures, same row shapes,
   same ordering/gating) so handler logic is identical either way.
   Rate limits and timestamps run on an injected clock.
   ══════════════════════════════════════════════════════════════ */
"use strict";

function createMemoryStore(opts) {
  var o = opts || {};
  var now = o.now || function () { return Date.now(); };
  var seq = { user: 1, session: 1, message: 1 };

  var users = {}; /* gh_id → row */
  var sessions = {}; /* token_hash → row */
  var rooms = {}; /* id → true; 'general' always */
  var messages = {}; /* room → rows[] (sorted by id asc) */
  var lims = {}; /* key → {windowStart, count} */
  var msgArr = {}; /* room → rows[] (sorted by id asc) */
  var seqMsg = 0;

  rooms["general"] = true;
  msgArr["general"] = [];

  function firstOf(obj) {
    for (var k in obj) return obj[k];
    return undefined;
  }

  var store = {
    kind: "memory",
    ensureSchema: function () { return Promise.resolve(); },

    /* — users — */
    upsertUser: function (ghId, ghLogin, ghAvatar) {
      var u = users[ghId] || (users[ghId] = {
        gh_id: ghId, gh_login: ghLogin, gh_avatar: ghAvatar,
        member_state: null, member_checked_at: null
      });
      u.gh_login = ghLogin;
      u.gh_avatar = ghAvatar;
      return Promise.resolve(clone(u));
    },
    setMemberCheck: function (ghId, state, whenMs) {
      var u = users[ghId];
      if (!u) return Promise.reject(new Error("no-user"));
      u.member_state = state;
      u.member_checked_at = new Date(whenMs != null ? whenMs : now());
      return Promise.resolve();
    },

    /* — sessions — */
    createSession: function (s) {
      var row = {
        id: seq.session++,
        user_id: s.userId,
        token_hash: s.tokenHash,
        csrf_hash: s.csrfHash,
        ip_hash: s.ipHash,
        ua: s.ua || null,
        expires_at: new Date(s.expiresAt),
        revoked_at: null,
        last_seen_at: null
      };
      sessions[s.tokenHash] = row;
      return Promise.resolve({ id: row.id, expires_at: clone(row.expires_at) });
    },
    getSessionByTokenHash: function (hash) {
      var row = sessions[hash];
      if (!row) return Promise.resolve(null);
      var u = users[row.user_id];
      if (!u) return Promise.resolve(null);
      return Promise.resolve(clone(Object.assign({}, row, {
        gh_id: u.gh_id, gh_login: u.gh_login, gh_avatar: u.gh_avatar,
        member_state: u.member_state, member_checked_at: u.member_checked_at
      })));
    },
    touchSession: function (id) {
      forEachSession(function (s) { if (s.id === id) s.last_seen_at = new Date(now()); });
      return Promise.resolve();
    },
    extendSession: function (id, expiresAt) {
      forEachSession(function (s) { if (s.id === id) s.expires_at = new Date(expiresAt); });
      return Promise.resolve();
    },
    markRevokedAt: function (id, whenMs) {
      forEachSession(function (s) {
        if (s.id === id && !s.revoked_at) s.revoked_at = new Date(whenMs != null ? whenMs : now());
      });
      return Promise.resolve();
    },

    /* — rate limits (parity with the SQL upsert) — */
    rateLimit: function (key, windowMs, max) {
      var w = lims[key];
      var t = now();
      var count;
      if (!w || t - w.windowStart >= windowMs) {
        w = lims[key] = { windowStart: t, count: 0 };
      }
      w.count += 1;
      count = w.count;
      return Promise.resolve({ ok: count <= max, used: count, max: max });
    },

    /* — rooms & messages — */
    roomExists: function (id) {
      return Promise.resolve(!!rooms[id]);
    },
    insertMessage: function (m) {
      var row = {
        id: ++seqMsg,
        room_id: m.room,
        user_id: m.userId,
        gh_login: m.login,
        gh_avatar: m.avatar,
        body: m.body,
        created_at: new Date(now()),
        deleted_at: null
      };
      var arr = msgArr[m.room] || (msgArr[m.room] = []);
      arr.push(row);
      return Promise.resolve(clone(row));
    },
    listMessages: function (room, opts) {
      var limit = opts == null || opts.limit == null ? 30 : opts.limit;
      var src = (msgArr[room] || []).filter(function (m) { return m.deleted_at == null; });
      var rows;
      var hasMore = false;
      if (opts && opts.afterId != null) {
        rows = src.filter(function (m) { return m.id > opts.afterId; });
        hasMore = rows.length > limit;
        rows = rows.slice(0, limit);
      } else if (opts && opts.beforeId != null) {
        var cand = src.filter(function (m) { return m.id < opts.beforeId; });
        hasMore = cand.length > limit;
        rows = cand.slice(-limit);
      } else {
        hasMore = src.length > limit;
        rows = src.slice(-limit);
      }
      return Promise.resolve({ rows: rows.map(clone), hasMore: hasMore });
    },
    maxMessageId: function (room) {
      var src = (msgArr[room] || []).filter(function (m) { return m.deleted_at == null; });
      return Promise.resolve(src.length ? src[src.length - 1].id : 0);
    },
    presence: function (minutes) {
      var t = now();
      var seen = {};
      var out = [];
      Object.keys(sessions).forEach(function (h) {
        var s = sessions[h];
        if (s.revoked_at) return;
        if (new Date(s.expires_at).getTime() <= t) return;
        if (!s.last_seen_at) return;
        if (t - new Date(s.last_seen_at).getTime() > minutes * 60e3) return;
        if (seen[s.user_id]) {
          if (new Date(s.last_seen_at).getTime() > seen[s.user_id]) seen[s.user_id] = new Date(s.last_seen_at).getTime();
          return;
        }
        seen[s.user_id] = new Date(s.last_seen_at).getTime();
        var u = users[s.user_id];
        if (u) out.push({ gh_login: u.gh_login, gh_avatar: u.gh_avatar, last_seen: s.last_seen_at });
      });
      out.sort(function (a, b) { return new Date(b.last_seen) - new Date(a.last_seen); });
      return Promise.resolve(out);
    },
    createListenProxy: function () { return null; },

    /* — test introspection & seeding (never in production) — */
    dbg: {
      users: users,
      sessions: sessions,
      rooms: rooms,
      settings: { },
      counters: seq,
      messageSeq: function () { return seqMsg; },
      lims: lims,
      seedRoom: function (id) { rooms[id] = true; msgArr[id] = msgArr[id] || []; },
      seedMessage: function (room, fields) {
        var arr = msgArr[room] || (msgArr[room] = []);
        var row = Object.assign({
          id: ++seqMsg,
          user_id: null,
          gh_login: "drifter",
          gh_avatar: "https://avatars.githubusercontent.com/drifter.png",
          created_at: new Date(now()),
          deleted_at: null
        }, fields);
        arr.push(row);
        return clone(row);
      }
    }
  };
  Object.keys(msgArr).forEach(function (k) { void 0; });

  function forEachSession(fn) {
    Object.keys(sessions).forEach(function (h) { fn(sessions[h]); });
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  void firstOf;
  return store;
}

module.exports = { createMemoryStore: createMemoryStore };
