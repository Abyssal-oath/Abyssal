/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — config reader. No secrets are ever logged;
   `describe()` exposes only booleans and safe values.
   ══════════════════════════════════════════════════════════════ */
"use strict";

function truthy(v) {
  return typeof v === "string" && v.length > 0 && v.trim().length > 0;
}

function readConfig(processEnv) {
  var env = processEnv || {};
  var cfg = {
    dbUrl: truthy(env.DATABASE_URL) ? env.DATABASE_URL.trim() : null,
    directUrl: truthy(env.NEON_DIRECT_URL) ? env.NEON_DIRECT_URL.trim() : null,
    sessionSecret: truthy(env.SESSION_SECRET) ? env.SESSION_SECRET.trim() : null,
    clientId: truthy(env.GITHUB_CLIENT_ID) ? env.GITHUB_CLIENT_ID.trim() : null,
    clientSecret: truthy(env.GITHUB_CLIENT_SECRET) ? env.GITHUB_CLIENT_SECRET.trim() : null,
    org: (truthy(env.GITHUB_ORG) ? env.GITHUB_ORG.trim() : "Abyssal-Oath").toLowerCase(),
    appId: truthy(env.GITHUB_APP_ID) ? env.GITHUB_APP_ID.trim() : null,
    installationId: truthy(env.GITHUB_INSTALLATION_ID) ? env.GITHUB_INSTALLATION_ID.trim() : null,
    appPrivateKey: truthy(env.GITHUB_APP_PRIVATE_KEY) ? env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n") : null,
    /* Test/dev override: allow http origins (local harness only). */
    trustHttp: env.SANCTUM_TRUST_HTTP === "1"
  };
  cfg.hasDb = !!cfg.dbUrl;
  cfg.hasOAuth = !!cfg.clientId && !!cfg.clientSecret;
  cfg.hasPersonal = !!cfg.sessionSecret;
  cfg.hasApp = !!cfg.appId && !!cfg.installationId && !!cfg.appPrivateKey;
  return cfg;
}

// Only ever used for MISSING-key names in operator-facing copy.
function missingKeys(cfg) {
  var out = [];
  if (!cfg.hasDb) out.push("DATABASE_URL");
  if (!cfg.hasPersonal) out.push("SESSION_SECRET");
  if (!cfg.hasOAuth) {
    out.push("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET");
  } else if (!cfg.hasApp) {
    out.push("GITHUB_APP_ID", "GITHUB_INSTALLATION_ID", "GITHUB_APP_PRIVATE_KEY");
  }
  return out;
}

module.exports = { readConfig, missingKeys };
