/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — cryptographic primitives (node:crypto only)
   ══════════════════════════════════════════════════════════════ */
"use strict";

var crypto = require("crypto");

function sha256hex(input) {
  return crypto.createHash("sha256").update(String(input), "utf8").digest("hex");
}

function hmacHex(key, input) {
  return crypto.createHmac("sha256", String(key)).update(String(input), "utf8").digest("hex");
}

function randomToken(bytes) {
  return crypto.randomBytes(bytes || 32).toString("base64url");
}

/* Compare two hex digests in constant time; returns boolean. */
function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  var ah = Buffer.from(a, "hex");
  var bh = Buffer.from(b, "hex");
  if (!ah.length || !bh.length || ah.length !== bh.length) return false;
  return crypto.timingSafeEqual(ah, bh);
}

/* timingSafeEqual on raw strings (padded) for tokens like state */
function timingSafeEqualStr(a, b) {
  var ab = Buffer.from(String(a), "utf8");
  var bb = Buffer.from(String(b), "utf8");
  if (ab.length !== bb.length) {
    /* still burn a comparison to flatten timing */
    crypto.timingSafeEqual(ab, ab);
    return false;
  }
  return crypto.timingSafeEqual(ab, bb);
}

/* RS256 app JWT for GitHub installation tokens */
function signAppJWT(appId, privateKeyPem, nowMs) {
  if (!appId || !privateKeyPem) return null;
  var now = Math.floor((nowMs || Date.now()) / 1000);
  var header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  var payload = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) })).toString("base64url");
  var signer = crypto.createSign("RSA-SHA256");
  signer.update(header + "." + payload);
  var sig;
  try {
    sig = signer.sign(privateKeyPem, "base64url");
  } catch (e) {
    return null; /* malformed key — handled upstream, never logged */
  }
  return header + "." + payload + "." + sig;
}

module.exports = {
  sha256hex: sha256hex,
  hmacHex: hmacHex,
  randomToken: randomToken,
  timingSafeEqualHex: timingSafeEqualHex,
  timingSafeEqualStr: timingSafeEqualStr,
  signAppJWT: signAppJWT
};
