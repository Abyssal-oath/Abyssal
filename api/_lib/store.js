/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — data access.
   One interface, two engines:
     · NeonStore  — pooled HTTP SQL (DATABASE_URL) + optional
                    LISTEN/NOTIFY socket (NEON_DIRECT_URL)
     · MemoryStore — for tests/local harness (tests/memory-store.js)
   Handlers depend only on this interface.
   ══════════════════════════════════════════════════════════════ */
"use strict";

var fs = require("fs");
var path = require("path");

/* DDL lives in db/schema.sql (handles $$ bodies when splitting). */
function loadSchemaSQL() {
  return fs.readFileSync(path.join(__dirname, "..", "..", "db", "schema.sql"), "utf8");
}
function splitStatements(sql) {
  var out = [];
  var cur = [];
  var dollar = false;
  var lines = String(sql).split("\n");
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (line.indexOf("$$") !== -1 && !dollar) dollar = true;
    else if (line.indexOf("$") !== -1 && dollar) dollar = false;
    cur.push(line);
    if (!dollar && /;\s*$/.test(line)) {
      out.push(cur.join("\n").trim());
      cur = [];
    }
  }
  if (cur.length) {
    var tail = cur.join("\n").trim();
    if (tail) out.push(tail);
  }
  /* Drop chunks whose every non-blank line is a comment — but never
     a real statement that merely starts with leading comments. */
  return out.filter(function (st) {
    var lines2 = st.split("\n");
    for (var j = 0; j < lines2.length; j++) {
      var t = lines2[j].trim();
      if (t && t.indexOf("--") !== 0) return true;
    }
    return false;
  });
}

function createNeonStore(cfg, neonFactory) {
  var neon = neonFactory || null; /* injected @neondatabase/serverless */
  if (!neon) throw new Error("neon-driver-missing");
  if (!cfg.dbUrl) throw new Error("db-unconfigured");
  var sql = neon(cfg.dbUrl);
  var schemaDone = null;

  function ensureSchema() {
    if (!schemaDone) {
      schemaDone = (async function () {
        var statements = splitStatements(loadSchemaSQL());
        /* Filter pure comments; run in one transaction-ish sequence */
        for (var i = 0; i < statements.length; i++) {
          var st = statements[i];
          if (!st || st.split("\n").every(function (l) { var t = l.trim(); return !t || t.startsWith("--"); })) continue;
          await sql(st);
        }
      })().catch(function (e) {
        schemaDone = null;
        throw e;
      });
    }
    return schemaDone;
  }

  function upsertUser(ghId, ghLogin, ghAvatar) {
    return sql`INSERT INTO users (gh_id, gh_login, gh_avatar)
      VALUES (${ghId}, ${ghLogin}, ${ghAvatar})
      ON CONFLICT (gh_id) DO UPDATE SET gh_login = ${ghLogin}, gh_avatar = ${ghAvatar}
      RETURNING gh_id, gh_login, gh_avatar, member_state, member_checked_at`
      .then(function (rows) { return rows[0]; });
  }

  function setMemberCheck(ghId, state, whenMs) {
    return sql`UPDATE users SET member_state = ${state}, member_checked_at = ${new Date(whenMs || Date.now())} WHERE gh_id = ${ghId}`;
  }

  function createSession(s) {
    return sql`INSERT INTO sessions (user_id, token_hash, csrf_hash, ip_hash, ua, expires_at)
      VALUES (${s.userId}, ${s.tokenHash}, ${s.csrfHash}, ${s.ipHash}, ${s.ua}, ${new Date(s.expiresAt)})
      RETURNING id, expires_at`;
  }

  function getSessionByTokenHash(hash) {
    return sql`SELECT s.id, s.token_hash, s.csrf_hash, s.expires_at, s.revoked_at,
      s.last_seen_at, u.gh_id, u.gh_login, u.gh_avatar, u.member_state, u.member_checked_at
      FROM sessions s JOIN users u ON u.gh_id = s.user_id
      WHERE s.token_hash = ${hash} LIMIT 1`
      .then(function (rows) { return rows[0] || null; });
  }

  function touchSession(id) {
    return sql`UPDATE sessions SET last_seen_at = now() WHERE id = ${id}`;
  }

  function extendSession(id, expiresAt) {
    return sql`UPDATE sessions SET expires_at = ${new Date(expiresAt)} WHERE id = ${id}`;
  }

  function markRevokedAt(id, whenMs) {
    return sql`UPDATE sessions SET revoked_at = ${new Date(whenMs || Date.now())} WHERE id = ${id} AND revoked_at IS NULL`;
  }

  function rateLimit(key, windowMs, max) {
    /* One atomic statement: window reset + increment + verdict */
    return sql`INSERT INTO rate_limits (key, window_start, count)
      VALUES (${key}, now(), 1)
      ON CONFLICT (key) DO UPDATE SET
        count = CASE
          WHEN rate_limits.window_start < now() - (${windowMs}::text || ' milliseconds')::interval THEN 1
          ELSE rate_limits.count + 1 END,
        window_start = CASE
          WHEN rate_limits.window_start < now() - (${windowMs}::text || ' milliseconds')::interval THEN now()
          ELSE rate_limits.window_start END
      RETURNING count`
      .then(function (rows) {
        var used = rows[0] ? Number(rows[0].count) : 0;
        return { ok: used <= max, used: used, max: max };
      });
  }

  function roomExists(roomId) {
    return sql`SELECT 1 FROM rooms WHERE id = ${roomId} LIMIT 1`.then(function (r) { return r.length > 0; });
  }

  function insertMessage(m) {
    return sql`INSERT INTO messages (room_id, user_id, gh_login, gh_avatar, body)
      VALUES (${m.room}, ${m.userId}, ${m.login}, ${m.avatar}, ${m.body})
      RETURNING id, room_id, gh_login, gh_avatar, body, created_at`
      .then(function (rows) { return rows[0]; });
  }

  /* Three query shapes (rows always ascending):
       tail   {limit}           → newest N
       page   {beforeId, limit} → older than cursor
       poll   {afterId, limit}  → newer than cursor
     Returns { rows, hasMore }; hasMore is exact (limit+1 probe). */
  function listMessages(room, opts) {
    var o = opts || {};
    var n = o.limit != null ? o.limit : 30;
    if (o.afterId != null) {
      return sql`SELECT id, room_id, gh_login, gh_avatar, body, created_at
        FROM messages WHERE room_id = ${room} AND deleted_at IS NULL AND id > ${o.afterId}
        ORDER BY id ASC LIMIT ${n + 1}`
        .then(function (rows) {
          return { rows: rows.slice(0, n), hasMore: rows.length > n };
        });
    }
    if (o.beforeId != null) {
      /* nearest-to-cursor window, then ascending for the reader */
      return sql`SELECT id, room_id, gh_login, gh_avatar, body, created_at
        FROM messages WHERE room_id = ${room} AND deleted_at IS NULL AND id < ${o.beforeId}
        ORDER BY id DESC LIMIT ${n + 1}`
        .then(function (desc) {
          var hasMore = desc.length > n;
          var top = desc.slice(0, n);
          return { rows: top.slice().reverse(), hasMore: hasMore };
        });
    }
    return sql`SELECT id, room_id, gh_login, gh_avatar, body, created_at
      FROM messages WHERE room_id = ${room} AND deleted_at IS NULL
      ORDER BY id DESC LIMIT ${n + 1}`
      .then(function (desc) {
        var hasMore = desc.length > n;
        return { rows: desc.slice(0, n).slice().reverse(), hasMore: hasMore };
      });
  }

  function maxMessageId(room) {
    return sql`SELECT MAX(id) AS mx FROM messages WHERE room_id = ${room} AND deleted_at IS NULL`
      .then(function (rows) { return rows[0] && rows[0].mx != null ? Number(rows[0].mx) : 0; });
  }

  function presence(minutes) {
    return sql`SELECT u.gh_login, u.gh_avatar, MAX(s.last_seen_at) AS last_seen
      FROM sessions s JOIN users u ON u.gh_id = s.user_id
      WHERE s.revoked_at IS NULL AND s.expires_at > now()
        AND s.last_seen_at > now() - (${minutes}::text || ' minutes')::interval
      GROUP BY u.gh_login, u.gh_avatar
      ORDER BY last_seen DESC`;
  }

  /* LISTEN client when a direct (unpooled) url is configured.
     Requires a runtime with a global WebSocket (Node ≥ 22); the
     pooled scan path takes over otherwise. */
  function createListenProxy(onEvent) {
    if (!cfg.directUrl || typeof WebSocket === "undefined") return null;
    var Client = require("@neondatabase/serverless").Client;
    var client = new Client({ connectionString: cfg.directUrl });
    var dead = false;
    client.on("notification", function (msg) {
      if (dead) return;
      try {
        onEvent(JSON.parse(msg && msg.payload));
      } catch (e) {
        onEvent(null);
      }
    });
    client.on("error", function () {
      if (!dead) onEvent({ transport: "error" });
    });
    var ready = client
      .connect()
      .then(function () { return client.query("LISTEN sanctum_events"); });
    return {
      ready: ready,
      close: function () {
        dead = true;
        try { client.end(); } catch (e) { /* already closed */ }
      }
    };
  }

  return {
    kind: "neon",
    ensureSchema: ensureSchema,
    upsertUser: upsertUser,
    setMemberCheck: setMemberCheck,
    createSession: createSession,
    getSessionByTokenHash: getSessionByTokenHash,
    touchSession: touchSession,
    extendSession: extendSession,
    markRevokedAt: markRevokedAt,
    rateLimit: rateLimit,
    roomExists: roomExists,
    insertMessage: insertMessage,
    listMessages: listMessages,
    maxMessageId: maxMessageId,
    presence: presence,
    createListenProxy: createListenProxy
  };
}

module.exports = { createNeonStore: createNeonStore, splitStatements: splitStatements, loadSchemaSQL: loadSchemaSQL };
