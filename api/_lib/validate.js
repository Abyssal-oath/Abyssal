/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — input validation. Deny by default.
   ══════════════════════════════════════════════════════════════ */
"use strict";

var LOGIN_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;
var ROOM_RE = /^[a-z0-9_][a-z0-9_-]{0,31}$/;
var MAX_MESSAGE = 1000;
var AVATAR_HOSTS = ["avatars.githubusercontent.com", "github.com"];

function isValidLogin(login) {
  return typeof login === "string" && LOGIN_RE.test(login);
}

/* Only https avatars on GitHub-hosted origins pass; else the honest
   github.com/<login>.png default is constructed. */
function safeAvatar(url, login) {
  try {
    var u = new URL(String(url));
    if (u.protocol === "https:" && AVATAR_HOSTS.indexOf(u.hostname) !== -1 && u.pathname.length > 1) {
      return u.href;
    }
  } catch (e) { /* fallthrough */ }
  return "https://github.com/" + login + ".png";
}

/* Message text: type-checked, bounded, control chars (except
   newline/tab) removed. NO HTML escaping here — rendering is the
   client's job via textContent; we never build HTML from this. */
function cleanMessage(raw) {
  if (typeof raw !== "string") return null;
  var text = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text || text.length > MAX_MESSAGE) return null;
  return text;
}

function isValidRoom(room) {
  return typeof room === "string" && ROOM_RE.test(room);
}

function intBetween(v, min, max, fallback) {
  var n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

function safeProfileURL(login) {
  return isValidLogin(login) ? "https://github.com/" + login : null;
}

/* Public row projection of a message (no internal fields). */
function publicMessage(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    room: String(row.room_id || row.room || "general"),
    login: String(row.gh_login),
    avatar: safeAvatar(row.gh_avatar || row.avatar, row.gh_login || row.login),
    body: String(row.body),
    createdAt: (row.created_at instanceof Date ? row.created_at : new Date(row.created_at)).toISOString()
  };
}

module.exports = {
  LOGIN_RE: LOGIN_RE,
  ROOM_RE: ROOM_RE,
  MAX_MESSAGE: MAX_MESSAGE,
  isValidLogin: isValidLogin,
  safeAvatar: safeAvatar,
  cleanMessage: cleanMessage,
  isValidRoom: isValidRoom,
  intBetween: intBetween,
  safeProfileURL: safeProfileURL,
  publicMessage: publicMessage
};
