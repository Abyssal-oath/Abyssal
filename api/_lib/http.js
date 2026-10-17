/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — tiny serverless http layer
   ══════════════════════════════════════════════════════════════ */
"use strict";

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    var limitBytes = limit || 64 * 1024;
    req.on("data", function (c) {
      size += c.length;
      if (size > limitBytes) {
        reject(new Error("body-too-large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", function () {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", function (e) {
      reject(e);
    });
  });
}

function readBodyJSON(req, limit) {
  return readBody(req, limit).then(function (raw) {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      throw new Error("invalid-json");
    }
  });
}

function json(res, status, obj, extraHeaders) {
  var body = JSON.stringify(obj == null ? {} : obj);
  res.writeHead(status, Object.assign({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  }, extraHeaders || {}));
  res.end(body);
}

function redirect(res, location, extraHeaders) {
  res.writeHead(302, Object.assign({
    location: location,
    "cache-control": "no-store"
  }, extraHeaders || {}));
  res.end();
}

function parseCookies(req) {
  var header = req.headers.cookie || "";
  var out = {};
  header.split(";").forEach(function (part) {
    var idx = part.indexOf("=");
    if (idx < 0) return;
    var k = part.slice(0, idx).trim();
    var v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

function serializeCookie(name, value, opts) {
  var o = opts || {};
  var parts = [name + "=" + encodeURIComponent(value)];
  parts.push("Path=" + (o.path || "/"));
  if (o.maxAge != null) parts.push("Max-Age=" + Math.floor(o.maxAge));
  if (o.httpOnly) parts.push("HttpOnly");
  if (o.secure) parts.push("Secure");
  if (o.sameSite) parts.push("SameSite=" + o.sameSite);
  return parts.join("; ");
}

/* Resolves to text pieces only — never a raw secret. */
function clientKey(req, hasher) {
  var fwd = (req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  var ip = fwd || req.socket && req.socket.remoteAddress || "local";
  var ua = String(req.headers["user-agent"] || "").slice(0, 180);
  return hasher(ip + "|" + ua);
}

function isHTTPS(req, trustHttp) {
  var proto = (req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  if (proto) return proto === "https";
  if (req.socket && typeof req.socket.encrypted === "boolean") return !!req.socket.encrypted;
  return !!trustHttp && !!(req.headers.host || "").match(/^127\.0\.0\.1|localhost/);
}

function requestOrigin(req, trustHttp) {
  var host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  if (!host || /[\r\n]/.test(host)) return null;
  return "http" + (isHTTPS(req, trustHttp) ? "s" : "") + "://" + host;
}

/* Strict same-origin POST check (CSRF layer #1; #2 is the token). */
function sameOrigin(req, trustHttp) {
  var origin = req.headers.origin;
  var referer = req.headers.referer;
  var originHost = requestOrigin(req, trustHttp);
  if (!originHost) return false;
  var presented = null;
  if (origin) presented = origin;
  else if (referer) {
    var m = /^https?:\/\/[^/]+/.exec(referer);
    presented = m ? m[0] : null;
  }
  if (!presented) return false;
  try {
    return new URL(presented).host === new URL(originHost).host;
  } catch (e) {
    return false;
  }
}

module.exports = {
  readBody: readBody,
  readBodyJSON: readBodyJSON,
  json: json,
  redirect: redirect,
  parseCookies: parseCookies,
  serializeCookie: serializeCookie,
  clientKey: clientKey,
  isHTTPS: isHTTPS,
  requestOrigin: requestOrigin,
  sameOrigin: sameOrigin
};
