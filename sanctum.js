/* ══════════════════════════════════════════════════════════════
   THE INNER SANCTUM — client rite.
   Honest states only: it renders exactly what the API returns.
   All DOM text enters through textContent — the chamber walls
   cannot be painted by message bodies.
   ══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var ROOMS = [{ id: "general", title: "general" }];
  var ROSTER_POLL_MS = 45000;
  var PENDING_STATE = "pending";

  var gate = document.getElementById("gate");
  var gateTitle = document.getElementById("gate-title");
  var gateText = document.getElementById("gate-text");
  var gateActions = document.getElementById("gate-actions");
  var gateCard = gate.querySelector(".gate-card");
  var gateLive = document.getElementById("sanctum-live");
  var chamber = document.getElementById("chamber");
  var chamberBody = chamber.querySelector(".chamber-body");
  var connectionState = document.getElementById("connection-state");
  var identity = document.getElementById("identity");
  var roomsList = document.getElementById("rooms-list");
  var rosterList = document.getElementById("roster-list");
  var log = document.getElementById("message-log");
  var logEmpty = document.getElementById("log-empty");
  var composer = document.getElementById("composer");
  var composerInput = document.getElementById("composer-input");
  var composerHint = document.getElementById("composer-hint");
  var roomsNavButton = document.getElementById("panel-people");
  var logoutBtn = document.getElementById("logout-btn");

  var state = {
    me: null,
    csrf: null,
    room: "general",
    byId: new Map(),
    oldestId: null,
    hasMore: false,
    pendingId: null,
    rosterTimer: null,
    source: null,
    activeRoomRequestId: 0
  };

  /* ── denial reasons the callback may hand back ── */
  var REASONS = {
    "cancelled": { title: "The rite was withdrawn", text: "You stepped back before the seal was set. No record remains." },
    "bad-callback": { title: "The rite returned broken", text: "The door came back malformed — nothing was accepted, nothing was lost." },
    "bad-state": { title: "The rite fell out of step", text: "The seal check failed before GitHub was consulted. Start again, cleanly." },
    "state-failed": { title: "The rite fell out of step", text: "The seal check failed before GitHub was consulted. Start again, cleanly." },
    "oauth-failed": { title: "GitHub refused the rite", text: "The token exchange did not complete. This is a fault in the rite, not in you. Try again." },
    "bad-code": { title: "GitHub refused the rite", text: "The authorization code was spent or stale. Begin the rite again." },
    "bad-origin": { title: "The rite came from elsewhere", text: "The call did not return to this door. Use only the entrance." },
    "app-config-error": { title: "The chamber misconfigures itself", text: "The App wiring is broken on the operator's side. None of the fault is yours." },
    "unconfigured": { title: "The chamber is unbuilt", text: "The order has not yet laid its floors — persistence or oauth credentials are missing." },
    "bad-identity": { title: "GitHub spoke in riddles", text: "The identity returned cannot be trusted. Begin the rite again." },
    "github-token-rejected": { title: "The token was refused", text: "GitHub did not honor the token this rite carries. Start again." },
    "github-forbidden": { title: "GitHub withholds its judgment", text: "The directory refuses to answer. The seal stays closed for now." },
    "verify-failed": { title: "The verification failed", text: "The order could not ascertain your standing. Try again when the rite is calmer." },
    "membership-pending": { title: "The order has not confirmed you", text: "You are not yet inscribed as a member of the abyssal-oath org. Gain a member's invitation, then knock again." },
    "not-a-member": { title: "The chamber does not recognize you", text: "The rite completed, but you are not inscribed in the order it guards. There is no back door." },
    "login-rate-limited": { title: "The door resists hammering", text: "Too many rites went unanswered here. Wait a few minutes, then knock once — truly." }
  };

  function toBe(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function speak(live) { gateLive.textContent = live; }

  /* ═══ gate rendering ═══ */
  function clearGateActions() {
    while (gateActions.firstChild) gateActions.removeChild(gateActions.firstChild);
  }

  function oldChecksPresentFirst() { return !!gate.querySelector(".gate-checks"); }

  function gateButton(label, primary, onClick) {
    var b = el("button", "btn " + (primary ? "btn-primary" : "btn-ghost"), label);
    b.type = "button";
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }

  function gateLink(label, primary, href) {
    var a = el("a", "btn " + (primary ? "btn-primary" : "btn-ghost"), label);
    a.href = href;
    return a;
  }

  function showChecks(missing, configured) {
    var list = el("ul", "gate-checks");
    var keys = ["db", "oauth", "app"];
    keys.forEach(function (k) {
      var li = el("li");
      li.appendChild(el("span", "", k + " layer"));
      li.appendChild(el("span", "", configured[k] ? "founded" : "unbuilt"));
      list.appendChild(li);
    });
    if (missing && missing.length) {
      var li2 = el("li");
      li2.appendChild(el("span", "", "env"));
      li2.appendChild(el("span", "", "awaiting: " + missing.join(", ")));
      list.appendChild(li2);
    }
    if (oldChecksPresentFirst()) gate.removeChild(gate.querySelector(".gate-checks"));
    gateCard.insertBefore(list, document.getElementById("gate-meta"));
  }

  function showGate(title, text) {
    gateTitle.textContent = title;
    gateText.textContent = text;
    gate.hidden = false;
    chamber.hidden = true;
  }

  function setStateUnconfigured(me) {
    showGate(
      "The chamber is unbuilt",
      "The order has not laid the foundations this rite stands on. This page reports its truth instead of pretending otherwise — the Sanctum opens once the operator completes setup."
    );
    clearGateActions();
    gateActions.appendChild(gateLink("Back to the threshold", true, "/"));
    showChecks(me.missing || [], me.configured || {});
    speak("The Inner Sanctum is not configured yet. The page shows which layers are missing.");
  }

  function setStateSignIn(me) {
    showGate(
      "The Inner Sanctum",
      "The private chamber of the Abyssal Oath. Only the sworn — members of the abyssal-oath order — pass beyond this point."
    );
    clearGateActions();
    gateActions.appendChild(gateLink("Begin the rite", true, "/api/auth/start"));
    gateActions.appendChild(gateLink("Back to the threshold", false, "/"));
    var params = new URLSearchParams(location.search);
    var reason = params.get("reason");
    if (reason && REASONS[reason]) {
      showGate(REASONS[reason].title, REASONS[reason].text);
      clearGateActions();
      gateActions.appendChild(gateLink("Begin the rite", true, "/api/auth/start"));
      gateActions.appendChild(gateLink("Home", false, "/"));
      history.replaceState(null, "", "/sanctum");
    } else if (reason) {
      showGate("The rite ended unclearly", "The chamber received an unknown verdict. Try again — silence and murk are treated with suspicion.");
    }
    showChecks(me.missing || [], me.configured || {});
    speak("The sanctum is invite-only. Sign in through GitHub to continue.");
  }

  function setStatePending() {
    var g = REASONS["membership-pending"];
    showGate(g.title, g.text);
    clearGateActions();
    gateActions.appendChild(gateButton("Sequence the seal again", true, beginRite));
    gateActions.appendChild(gateLink("Home", false, "/"));
    speak("Your membership in the order could not be confirmed yet. You may try again.");
  }

  function beginRite() {
    location.assign("/api/auth/start");
  }

  /* ═══ chamber ═══ */
  function enterChamber(me) {
    state.me = me;
    state.csrf = me.csrf || null;
    gate.hidden = true;
    chamber.hidden = false;
    var user = me.user || {};
    while (identity.firstChild) identity.removeChild(identity.firstChild);
    if (user.avatar) {
      var img = document.createElement("img");
      img.className = "avatar";
      img.src = user.avatar;
      img.alt = "";
      img.width = 26; img.height = 26;
      img.referrerPolicy = "no-referrer";
      img.loading = "lazy";
      identity.appendChild(img);
      identity.appendChild(document.createTextNode("@" + (user.login || "")));
    } else {
      identity.appendChild(document.createTextNode("@" + (user.login || "sworn")));
    }
    buildRooms();
    loadHistory().catch(function () {
      setBeat("down", "sealed — the chamber could not load");
    });
    openStream();
    showRoster();
    document.querySelector(".skip").setAttribute("href", "#message-log");
    speak("Welcome back, member. The chamber is open.");
  }

  /* — rooms rail — */
  function buildRooms() {
    while (roomsList.firstChild) roomsList.removeChild(roomsList.firstChild);
    ROOMS.forEach(function (room) {
      var li = document.createElement("li");
      var b = el("button", "", room.title);
      b.type = "button";
      b.setAttribute("aria-current", String(room.id === state.room));
      b.addEventListener("click", function () { switchRoom(room.id); });
      li.appendChild(b);
      roomsList.appendChild(li);
    });
  }

  function switchRoom(id) {
    if (id === state.room) return;
    state.room = id;
    state.byId.clear();
    state.oldestId = null;
    state.hasMore = false;
    while (log.firstChild) log.removeChild(log.firstChild);
    buildRooms();
    var rid = ++state.activeRoomRequestId;
    loadHistory(rid).catch(function () { /* beat shows the fault */ });
    if (state.source) state.source.close();
    openStream();
    speak("You entered room " + id + ".");
  }

  /* — history — */
  function loadHistory(rid) {
    return fetch("/api/messages?room=" + encodeURIComponent(state.room) + "&limit=30", {
      credentials: "same-origin"
    }).then(function (r) {
      if (rid != null && rid !== state.activeRoomRequestId) return null;
      if (!r.ok) return null;
      return r.json();
    }).then(function (data) {
      if (!data) return;
      if (rid != null && rid !== state.activeRoomRequestId) return;
      (data.messages || []).forEach(function (m) { if (!state.byId.has(m.id)) appendMessage(m); });
      state.hasMore = !!data.hasMore;
      state.oldestId = (data.messages && data.messages.length) ? data.messages[0].id : null;
      log.scrollTop = log.scrollHeight;
      logEmpty.hidden = !!state.byId.size;
    });
  }

  function loadOlder() {
    if (!state.hasMore || state.oldestId == null || state.pendingId) return;
    var seenBatch = Array.from(state.byId.keys()).sort(function (a, b) { return a - b; })[0];
    state.pendingId = true;
    return fetch("/api/messages?room=" + encodeURIComponent(state.room) + "&before=" + seenBatch + "&limit=30", {
      credentials: "same-origin"
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (data) {
      state.pendingId = null;
      if (!data) return;
      var first = log.firstElementChild;
      (data.messages || []).forEach(function (m) {
        if (state.byId.has(m.id)) return;
        var node = messageNode(m);
        state.byId.set(m.id, node);
        log.insertBefore(node, first);
        first = node;
      });
      state.hasMore = !!data.hasMore;
      if (data.messages && data.messages.length) state.oldestId = data.messages[0].id;
    }).catch(function () { state.pendingId = null; });
  }

  log.addEventListener("scroll", function () {
    if (log.scrollTop < 80 && state.hasMore) loadOlder();
  });

  /* — message DOM — */
  function messageNode(m) {
    var li = document.createElement("li");
    li.className = "message";
    li.dataset.mid = m.id;

    var header = document.createElement("div");
    var head = el("div", "message-head");
    head.appendChild(el("span", "message-login", "@" + (m.login || "")));
    var when = m.createdAt ? new Date(m.createdAt) : null;
    head.appendChild(el("span", "message-time", when ? stamp(when) : ""));
    header.appendChild(head);
    var after = document.createElement("div");
    li.appendChild(header);

    var body = el("p", "message-body", m.body || "");
    after.appendChild(body);
    li.appendChild(after);

    if (m.avatar) {
      var a = document.createElement("img");
      a.className = "avatar";
      a.src = m.avatar;
      a.alt = "";
      a.referrerPolicy = "no-referrer";
      a.loading = "lazy";
      li.insertBefore(a, li.firstChild);
    }
    return li;
  }

  var stampFormatter = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
  function stamp(d) {
    var same = new Date().toDateString() === d.toDateString();
    return (same ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " · ") + stampFormatter.format(d);
  }

  function appendMessage(m) {
    if (state.byId.has(m.id)) return null;
    var node = messageNode(m);
    state.byId.set(m.id, node);
    log.appendChild(node);
    logEmpty.hidden = true;
    void log.scrollHeight;
    log.scrollTop = log.scrollHeight;
    trimLog();
    return node;
  }

  function trimLog() {
    var n = log.childElementCount;
    while (n > 400) {
      var first = log.firstElementChild;
      var mid = Number(first.dataset.mid);
      state.byId.delete(mid);
      log.removeChild(first);
      n--;
    }
  }

  /* — composer — */
  composer.addEventListener("submit", function (e) {
    e.preventDefault();
    var body = composerInput.value;
    if (!body.trim()) return;
    composerInput.disabled = true;
    fetch("/api/messages", {
      method: "POST",
      credentials: "same-origin",
      headers: Object.assign({ "content-type": "application/json" }, state.csrf ? { "x-csrf-token": state.csrf } : {}),
      body: JSON.stringify({ room: state.room, body: body })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data }; });
    }).then(function (res) {
      composerInput.disabled = false;
      if (res.status === 201) {
        composerInput.value = "";
        composerHint.textContent = "";
        if (res.data && res.data.message) appendMessage(res.data.message);
      } else if (res.status === 401) {
        leaveChamber();
      } else if (res.status === 429) {
        var wait = res.data && res.data.retryAfter;
        composerHint.textContent = "the void rejects — wait " + (wait || "60") + "s";
        composer.classList.add("is-rejecting");
        setTimeout(function () { composer.classList.remove("is-rejecting"); }, 2500);
      } else if (res.status === 400) {
        composerHint.textContent = "the chamber does not accept empty or malformed message";
      } else if (res.status === 403) {
        composerHint.textContent = "the chamber refused; your seal may have been lifted";
      } else if (res.status === 404) {
        composerHint.textContent = "this room is not founded";
      } else {
        composerHint.textContent = "sealed — the chamber could not be reached";
      }
      speak(composerHint.textContent);
    }).catch(function () {
      composerInput.disabled = false;
      composerHint.textContent = "sealed — the chamber could not be reached";
    });
  });

  var hintTimer = null;
  composerInput.addEventListener("input", function () {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(function () {
      var left = 1000 - composerInput.value.length;
      composerHint.textContent = left < 120 && left >= 0 ? (left + " glyphs remain") : "";
    }, 250);
  });

  /* — stream — */
  function setBeat(kind, word) {
    connectionState.dataset.state = kind;
    connectionState.textContent = word;
  }

  function openStream() {
    if (state.source) state.source.close();
    setBeat("wake", "connecting");
    var src = new EventSource("/api/stream?room=" + encodeURIComponent(state.room), { withCredentials: true });
    state.source = src;

    src.onopen = function () { setBeat("wake", "handshake"); };

    src.addEventListener("ready", function (e) {
      setBeat("live", "listening");
      try {
        void JSON.parse(e.data);
      } catch (err) { /* ignore malformed heartbeats */ }
    });

    src.addEventListener("message", function (e) {
      try {
        var m = JSON.parse(e.data);
        if (m && m.room === state.room) appendMessage(m);
      } catch (err) { /* ignore */ }
    });

    src.addEventListener("revoked", function () {
      src.close();
      state.source = null;
      showGate("The seal is lifted",
        "The order no longer recognizes your membership. You were removed from the chamber live; there is nothing to argue.");
      speak("Your access was revoked by the order.");
    });

    src.onerror = function () {
      if (state.source === src) setBeat("wake", "re-connecting");
    };
  }

  /* — roster — */
  function showRoster() {
    fetchRoster();
    clearInterval(state.rosterTimer);
    state.rosterTimer = setInterval(fetchRoster, ROSTER_POLL_MS);
  }

  function fetchRoster() {
    fetch("/api/members", { credentials: "same-origin" }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (data) {
      if (!data) return;
      while (rosterList.firstChild) rosterList.removeChild(rosterList.firstChild);
      var members = data.members || [];
      members.forEach(function (member) {
        var li = document.createElement("li");
        if (member.active) li.className = "is-active";
        li.appendChild(el("span", "presence-dot"));
        var a = el("a", "", member.login);
        a.href = member.url || "#";
        li.appendChild(a);
        rosterList.appendChild(li);
      });
      if (data.note) {
        var note = document.createElement("li");
        note.className = "roster-note";
        note.textContent = data.note;
        rosterList.appendChild(note);
      }
    }).catch(function () { /* roster is a candle, not a pillar */ });
  }

  /* — leave — */
  function leaveChamber() {
    if (state.source) { state.source.close(); state.source = null; }
    clearInterval(state.rosterTimer);
    gate.hidden = false;
    chamber.hidden = true;
    composerInput.value = "";
    composerHint.textContent = "";
    showGate("The chamber is closed to you", "You left the Inner Sanctum. The void acknowledges.");
    clearGateActions();
    gateActions.appendChild(gateLink("Begin the rite", true, "/api/auth/start"));
    gateActions.appendChild(gateLink("Home", false, "/"));
    speak("You left the sanctum.");
  }

  logoutBtn.addEventListener("click", function () {
    fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: Object.assign({ "content-type": "application/json" }, state.csrf ? { "x-csrf-token": state.csrf } : {}),
      body: JSON.stringify({})
    }).catch(function () { /* the seal expires on its own */ }).finally(function () {
      leaveChamber();
    });
  });

  /* — mobile panels — */
  roomsNavButton.addEventListener("click", function () {
    var open = chamberBody.dataset.panel === "roster";
    if (open) {
      delete chamberBody.dataset.panel;
    } else {
      chamberBody.dataset.panel = "roster";
    }
    roomsNavButton.setAttribute("aria-expanded", String(!open));
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && chamberBody.dataset.panel) {
      delete chamberBody.dataset.panel;
      roomsNavButton.setAttribute("aria-expanded", "false");
    }
  });

  /* ═══ boot ═══ */
  fetch("/api/me", { credentials: "same-origin" }).then(function (r) {
    return r.json();
  }).then(function (me) {
    state.me = me;
    if (me.state === "unconfigured") return setStateUnconfigured(me);
    if (me.state === "signed-out") return setStateSignIn(me);
    if (me.state === "member") return enterChamber(me);
    if (me.state === PENDING_STATE) return setStatePending();
    return setStateSignIn(me);
  }).catch(function () {
    showGate("The chamber is silent",
      "The sanctum did not answer. Connection fault, or the door is unreachable. Try again in a moment.");
    clearGateActions();
    gateActions.appendChild(gateButton("Consult the void again", true, function () { location.reload(); }));
  });
})();
