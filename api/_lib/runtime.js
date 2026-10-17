/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — runtime wiring for serverless routes.
   One instance per lambda (require cache). Secrets are never
   logged: failures surface as booleans and error codes only.
   ══════════════════════════════════════════════════════════════ */
"use strict";

var envLib = require("./env.js");
var storeLib = require("./store.js");
var handlers = require("./handlers.js");

/* Store that always fails closed — used when DATABASE_URL is set
   but the driver could not initialize. Handlers keep answering
   503 instead of crashing the isolate. */
function unavailableStore() {
  var reject = function () {
    return Promise.reject(new Error("db-unavailable"));
  };
  var noop = function () { return Promise.resolve(); };
  return {
    kind: "unavailable",
    ensureSchema: noop,
    upsertUser: reject, setMemberCheck: reject, createSession: reject,
    getSessionByTokenHash: reject, touchSession: noop, extendSession: noop,
    markRevokedAt: noop, rateLimit: reject, roomExists: reject,
    insertMessage: reject, listMessages: reject, maxMessageId: reject,
    presence: reject, createListenProxy: function () { return null; }
  };
}

function buildRuntime() {
  var cfg = envLib.readConfig(process.env);
  var store = null;
  if (cfg.hasDb) {
    try {
      var drv = require("@neondatabase/serverless");
      store = storeLib.createNeonStore(cfg, drv.neon);
    } catch (e) {
      store = null;
    }
  }
  if (!store) store = unavailableStore();

  var schemaPromise = store.ensureSchema ? store.ensureSchema().catch(function () { }) : Promise.resolve();

  var api = handlers.createAPI({
    cfg: cfg,
    store: store,
    now: null, /* real time */
    githubFetch: null, /* real fetch */
    githubApiBase: process.env.GITHUB_API_BASE || null,
    githubOauthBase: process.env.GITHUB_OAUTH_BASE || null,
    trustHttp: cfg.trustHttp
  });
  return {
    cfg: cfg,
    store: store,
    api: api,
    schemaPromise: schemaPromise
  };
}

/* require-cache memoization per lambda isolate */
var runtime = null;
module.exports = function getRuntime() {
  if (!runtime) runtime = buildRuntime();
  return runtime;
};
