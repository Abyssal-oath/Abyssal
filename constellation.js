/* ══════════════════════════════════════════════════════════════
   ABYSSAL OATH — the Order constellation
   Live public GitHub org members drawn as a ritual constellation.
   Official REST v3 endpoint only · pagination via Link headers ·
   no scraping, no tokens, no invented data · zero dependencies.
   ══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var ORG = "Abyssal-oath";
  var PER_PAGE = 100;
  var MAX_PAGES = 10; /* 1,000 members — beyond that the grid takes over */
  var API_BASE = "https://api.github.com/orgs/" + ORG + "/members";
  var REFRESH_MS = 15 * 60 * 1000; /* 15 min — keeps the 60/h budget safe */
  var POLL_MS = 60 * 1000;         /* heartbeat that decides, rarely fetches */
  var RETRY_MAX_MS = 15 * 60 * 1000;
  var CACHE_KEY = "abyssal-constellation-v1";
  var LOGIN_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;
  var AVATAR_HOSTS = ["avatars.githubusercontent.com", "github.com"];

  var members = [];        /* validated: { login, avatar, url } */
  var live = false;        /* true after a successful API answer */
  var fetchedAt = 0;       /* epoch ms of the last success */
  var cacheShown = false;
  var rateBlockedUntil = 0;
  var failStreak = 0;
  var query = "";
  var loading = false;
  var gridMode = false;
  var heartbeat = null;
  var ctrl = null;         /* AbortController for the live fetch chain */
  var lanes = [];          /* one SVG line per visible node */
  var dom = {};

  /* ── Validation: never trust remote strings blindly ── */
  function safeAvatar(u, login) {
    try {
      var a = document.createElement("a");
      a.href = String(u);
      if (a.protocol === "https:" && AVATAR_HOSTS.indexOf(a.hostname) !== -1 && a.pathname.length > 1) {
        return a.href;
      }
    } catch (e) { /* fall through to the honest default */ }
    return "https://github.com/" + login + ".png";
  }

  function resolve(list) {
    var out = [];
    var seen = {};
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var login = m && typeof m.login === "string" ? m.login.trim() : "";
      if (!LOGIN_RE.test(login) || seen[login.toLowerCase()]) continue;
      seen[login.toLowerCase()] = true;
      out.push({
        login: login,
        avatar: safeAvatar(m.avatar_url, login),
        url: "https://github.com/" + login
      });
    }
    return out;
  }

  function slot(id) {
    var e = document.getElementById(id);
    if (!e) throw new Error("constellation: missing #" + id);
    return e;
  }

  /* ── Data: official REST v3, Link-header pagination, dedupe ── */
  function apiPage(page) {
    var url = API_BASE + "?per_page=" + PER_PAGE + "&page=" + page;
    ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 10000);
    return fetch(url, {
      signal: ctrl.signal,
      cache: "no-cache",
      headers: { Accept: "application/vnd.github+json" }
    }).then(function (res) {
      clearTimeout(timer);
      var remaining = res.headers.get("x-ratelimit-remaining");
      var reset = parseInt(res.headers.get("x-ratelimit-reset") || "", 10);
      if ((res.status === 403 || res.status === 429) && remaining === "0" && reset) {
        var wait = Math.min(60 * 60 * 1000, Math.max(0, reset * 1000 - Date.now()) + 1000);
        rateBlockedUntil = Date.now() + wait;
        var err = new Error("ratelimited");
        err.rateLimited = true;
        throw err;
      }
      if (!res.ok) {
        var e2 = new Error("HTTP " + res.status);
        e2.status = res.status;
        throw e2;
      }
      return res.json().then(function (data) {
        return { data: data, link: res.headers.get("link") || "" };
      });
    }).catch(function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function nextPage(link) {
    var m = /<([^>]+)>;\s*rel="next"/.exec(link);
    if (!m) return -1;
    var p = /[?&]page=(\d+)/.exec(m[1]);
    return p ? parseInt(p[1], 10) : -1;
  }

  function load(fromUser) {
    if (loading) return;
    loading = true;
    setRefreshBusy(true);
    if (fromUser || !live) {
      status("consulting the public record…");
    }

    function step(acc, page) {
      return apiPage(page).then(function (r) {
        var data = Array.isArray(r.data) ? r.data.slice() : [];
        acc.data = acc.data.concat(data);
        acc.link = r.link;
        if (page < MAX_PAGES && data.length >= PER_PAGE) {
          var nxt = nextPage(r.link);
          /* Link header when readable; a full page alone is also evidence
             of a next page (or one empty probe page at the very end). */
          if (nxt <= page) nxt = page + 1;
          if (nxt > page) return step(acc, nxt);
        }
        return acc;
      }).catch(function (err) {
        /* partial paginated data is still honest data — keep what arrived */
        if (acc.data.length) {
          acc.partial = err;
          return acc;
        }
        throw err;
      });
    }

    step({ data: [], link: "" }, 1)
      .then(function (acc) {
        var list = resolve(acc.data);
        live = true;
        failStreak = 0;
        cacheShown = false;
        fetchedAt = Date.now();
        members = list;
        saveCache();
        layoutAll();
        syncBridge(true);
        var note = acc.partial ? " (later pages unreachable — partial record)" : "";
        status(list.length === 1
          ? "one public member keeps the seal — record consulted " + clockStamp(fetchedAt) + note
          : list.length + " public members keep the seal — record consulted " + clockStamp(fetchedAt) + note);
      })
      .catch(function (err) {
        failStreak += 1;
        var reason = err && err.rateLimited
          ? "GitHub’s public rate limit is spent"
          : err && err.name === "AbortError" ? "the request stalled out"
          : err && err.status ? "the record answered HTTP " + err.status
          : "the record is unreachable";
        if (members.length) {
          status("contact lost — still honoring the last record (" + reason + ")");
        } else {
          fallback(reason);
        }
      })
      .then(function () {
        loading = false;
        setRefreshBusy(false);
      });
  }

  function fallback(reason) {
    var cached = readCache();
    if (cached && cached.members.length) {
      members = cached.members;
      fetchedAt = cached.fetchedAt;
      live = false;
      cacheShown = true;
      layoutAll();
      syncBridge(false);
      status("offline — cached record from " + clockStamp(cached.fetchedAt) + " (" + reason + ") — nothing is invented");
    } else {
      members = [];
      layoutAll();
      syncBridge(true);
      status("the seal holds no public names yet — " + reason +
        " — confirm <a class='const-fallback-link' target='_blank' rel='noopener noreferrer' href='https://github.com/" + ORG + "/people'>on GitHub</a> ↗");
    }
  }

  function saveCache() {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify({
        v: 1,
        fetchedAt: fetchedAt,
        members: members.map(function (m) { return { login: m.login, avatar: m.avatar }; })
      }));
    } catch (e) { /* private mode — the cache simply lasts the visit */ }
  }
  function readCache() {
    try {
      var raw = window.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.members) || !parsed.members.length) return null;
      var list = [];
      for (var i = 0; i < parsed.members.length; i++) {
        var m = parsed.members[i];
        if (m && LOGIN_RE.test(m.login || "")) {
          list.push({
            login: m.login,
            avatar: safeAvatar(m.avatar, m.login),
            url: "https://github.com/" + m.login
          });
        }
      }
      return { fetchedAt: Number(parsed.fetchedAt) || 0, members: list };
    } catch (e) {
      return null;
    }
  }

  /* Bridge for the rest of the site (terminal “order”, roster count) */
  function syncBridge(isLive) {
    var plain = members.map(function (m) { return { login: m.login }; });
    window.__abyssMembers = plain;
    window.dispatchEvent(new CustomEvent("abyss:members", {
      detail: { members: plain.slice(), live: !!isLive, fetchedAt: fetchedAt }
    }));
  }

  /* ── Clock-safe stamps (UTC, no locale surprises) ── */
  function clockStamp(ms) {
    if (!ms) return "—";
    var d = new Date(ms);
    function pad(n) { return String(n).padStart(2, "0"); }
    return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + " UTC";
  }
  function status(html) {
    if (dom.status) dom.status.innerHTML = html;
  }
  function setRefreshBusy(busy) {
    if (dom.refresh) {
      dom.refresh.disabled = busy;
      dom.refresh.classList.toggle("is-busy", busy);
    }
  }

  /* ── Geometry: adaptive rings, or a grid when the void is cramped ── */
  function hash80(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 80;
    return h;
  }
  function planRings(count, w, h) {
    var min = Math.min(w, h);
    if (min < 240 || !count) return { grid: false, scale: 1, plan: null };
    var rMax = min / 2 - 30;
    var scale = Math.max(0.55, Math.min(1, min / 560));
    var inner = rMax * 0.42;
    var plan = null;
    for (var k = 1; k <= 6 && !plan; k++) {
      var radii = [], caps = [], sizes = [], totalCap = 0;
      for (var r = 0; r < k; r++) {
        var rad = k === 1 ? inner : inner + ((rMax - inner) * r) / (k - 1);
        var size = Math.round((r === 0 ? 64 : 58 - r * 4) * scale);
        var cap = r === 0 ? 1 : Math.max(1, Math.floor((2 * Math.PI * rad) / (size + 16)));
        radii.push(rad); caps.push(cap); sizes.push(size);
        totalCap += cap;
      }
      if (totalCap >= count) {
        plan = { radii: radii, caps: caps, sizes: sizes, totalCap: totalCap };
      }
    }
    return plan ? { grid: false, scale: scale, plan: plan } : { grid: true, scale: scale };
  }

  function distribute(count, caps) {
    var rings = caps.length;
    var filled = [];
    var left = count;
    for (var i = rings - 1; i >= 0 && left > 0; i--) {
      var give = Math.min(caps[i], Math.ceil(left / (i + 1)));
      filled[i] = give;
      left -= give;
    }
    /* density top-up: outer rings may still have spare room */
    for (var j = rings - 1; j >= 0 && left > 0; j--) {
      var spare = caps[j] - filled[j];
      var add = Math.min(spare, left);
      filled[j] += add;
      left -= add;
    }
    for (var k = 0; k < rings; k++) if (!filled[k]) filled[k] = 0;
    return left > 0 ? null : filled; /* null → the void is cramped → grid */
  }

  /* ── Paint ── */
  function keep(m) {
    if (!query) return true;
    return m.login.toLowerCase().indexOf(query) !== -1;
  }

  function layoutAll() {
    var visible = members.filter(keep);
    var w = dom.stage.clientWidth;
    var h = dom.stage.clientHeight;
    var fit = planRings(visible.length, w, h);
    var placeable = !fit.grid || false;
    if (!fit.grid && fit.plan) placeable = !!distribute(visible.length, fit.plan.caps);
    gridMode = !placeable;
    dom.root.classList.toggle("is-grid", gridMode);
    dom.stage.classList.toggle("is-empty", !visible.length);
    drawOrbits(fit, w, h);
    dom.nodes.innerHTML = "";
    if (visible.length) place(visible, fit, w, h);
    paintCount(visible.length, members.length);
    paintRoster(visible);
  }

  function drawOrbits(fit, w, h) {
    var svg = dom.orbits;
    var NS = "http://www.w3.org/2000/svg";
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    lanes = [];
    if (gridMode || !fit.plan) {
      svg.innerHTML = "";
      svg.classList.add("is-undrawn");
      return;
    }
    svg.classList.remove("is-undrawn");
    svg.innerHTML = "";
    var cx = w / 2, cy = h / 2;
    var plan = fit.plan;
    var halo = document.createElementNS(NS, "circle");
    halo.setAttribute("cx", cx); halo.setAttribute("cy", cy);
    halo.setAttribute("r", "34"); halo.setAttribute("class", "const-halo");
    svg.appendChild(halo);
    for (var i = 0; i < plan.radii.length; i++) {
      var c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", cx); c.setAttribute("cy", cy);
      c.setAttribute("r", plan.radii[i]);
      c.setAttribute("class", "const-ring" + (i % 2 ? " const-ring-b" : ""));
      svg.appendChild(c);
      var ticks = document.createElementNS(NS, "circle");
      ticks.setAttribute("cx", cx); ticks.setAttribute("cy", cy);
      ticks.setAttribute("r", plan.radii[i] - 5);
      ticks.setAttribute("class", "const-ticks");
      if (i % 2 === 1) ticks.setAttribute("transform", "rotate(8 " + cx + " " + cy + ")");
      svg.appendChild(ticks);
    }
    var visibleCount = members.filter(keep).length;
    for (var n = 0; n < visibleCount; n++) {
      var ln = document.createElementNS(NS, "line");
      ln.setAttribute("class", "const-lane");
      svg.appendChild(ln);
      lanes.push(ln);
    }
  }

  function place(list, fit, w, h) {
    if (gridMode) {
      list.forEach(function (m) {
        dom.nodes.appendChild(buildNode(m, list.length, null, null, 0, -1));
      });
      return;
    }
    var plan = fit.plan;
    var alloc = distribute(list.length, plan.caps);
    var idx = 0;
    var cx = w / 2, cy = h / 2;
    for (var ring = 0; ring < alloc.length; ring++) {
      var n = alloc[ring];
      var rad = plan.radii[ring];
      for (var j = 0; j < n; j++) {
        var frac = n === 1 ? 0 : j / n;
        var a = frac * 2 * Math.PI + ring * 2.3999632 + Math.PI / 2;
        var x = cx + Math.cos(a) * rad;
        var y = cy + Math.sin(a) * rad;
        dom.nodes.appendChild(buildNode(list[idx], idx, x, y, plan.sizes[ring], ring, cx, cy));
        idx += 1;
      }
    }
  }

  function buildNode(m, i, x, y, size, ring, cx, cy) {
    var a = document.createElement("a");
    a.className = "const-node";
    a.href = m.url;
    a.rel = "noopener noreferrer";
    a.target = "_blank";
    a.dataset.cursor = "relic";
    var seed = hash80(m.login);
    a.style.setProperty("--fd", (6 + (seed % 5)) + "s");
    a.style.setProperty("--fdel", (-((seed % 9) * 0.9)).toFixed(1) + "s");
    a.setAttribute("aria-label", "@" + m.login + " — public member. Opens github.com/" + m.login + " in a new tab");

    if (!gridMode && cx !== null) {
      /* x,y arrive already absolute (center + radius) */
      a.style.left = x.toFixed(1) + "px";
      a.style.top = y.toFixed(1) + "px";
      a.style.width = size + "px";
      a.style.height = size + "px";
      if (ring > 0) a.className += " const-node-r" + Math.min(ring, 3);
      if (lanes[i]) {
        lanes[i].setAttribute("x1", cx.toFixed(1));
        lanes[i].setAttribute("y1", cy.toFixed(1));
        lanes[i].setAttribute("x2", x.toFixed(1));
        lanes[i].setAttribute("y2", y.toFixed(1));
      }
    }

    var orb = document.createElement("span");
    orb.className = "const-orb";
    var img = document.createElement("img");
    img.src = m.avatar;
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.width = 1;
    img.height = 1;
    img.addEventListener("error", function () {
      a.classList.add("is-avatarless");
      img.remove();
    });
    orb.appendChild(img);
    a.appendChild(orb);

    function tipOn() {
      showTip(a, m.login);
      if (lanes[i]) lanes[i].classList.add("is-lit");
    }
    function tipOff() {
      hideTip();
      if (lanes[i]) lanes[i].classList.remove("is-lit");
    }
    a.addEventListener("mouseenter", tipOn);
    a.addEventListener("mouseleave", tipOff);
    a.addEventListener("focus", tipOn);
    a.addEventListener("blur", tipOff);
    return a;
  }

  function showTip(node, login) {
    if (!dom.tip) return;
    var nb = node.getBoundingClientRect();
    var sb = dom.stage.getBoundingClientRect();
    dom.tipName.textContent = "@" + login;
    dom.tip.hidden = false;
    var half = dom.tip.offsetWidth / 2;
    var lx = nb.left - sb.left + nb.width / 2;
    dom.tip.style.left = Math.max(4, Math.min(dom.stage.clientWidth - dom.tip.offsetWidth - 4, lx - half)) + "px";
    dom.tip.style.top = Math.max(2, (nb.top - sb.top - 40)) + "px";
  }
  function hideTip() {
    if (!dom.tip || dom.tip.hidden) return;
    dom.tip.hidden = true;
  }

  function paintCount(shown, total) {
    if (!dom.count) return;
    if (!total) {
      dom.count.textContent = "no public members — the seal rests · " + clockStamp(fetchedAt);
      return;
    }
    var filtered = shown !== total;
    var who = shown === 1 && !filtered ? "one public member keeps the seal"
      : filtered ? shown + " of " + total + " public members answer that name"
      : total + " public members keep the seal";
    dom.count.textContent = who + " · " + clockStamp(fetchedAt) + (live && !cacheShown ? "" : " · cached record");
  }

  /* ── Accessible alternative: the roster text list (existing element) ── */
  function paintRoster(list) {
    var ul = document.getElementById("roster-list");
    if (!ul) return;
    ul.innerHTML = "";
    if (!members.length) {
      var li = document.createElement("li");
      li.className = "roster-empty";
      li.textContent = "no public members to name — GitHub exposes only public membership; the record itself is the truth";
      ul.appendChild(li);
      return;
    }
    list.forEach(function (m) {
      var li = document.createElement("li");
      li.className = "roster-row";
      var a = document.createElement("a");
      a.href = m.url;
      a.rel = "noopener";
      var sig = document.createElement("span");
      sig.className = "roster-sigil";
      sig.setAttribute("aria-hidden", "true");
      sig.textContent = "◈";
      var name = document.createElement("span");
      name.className = "roster-name";
      name.textContent = "@" + m.login;
      var note = document.createElement("span");
      note.className = "roster-note";
      note.textContent = "public member — " + m.url.replace("https://", "");
      var arrow = document.createElement("span");
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = " ↗";
      note.appendChild(arrow);
      a.appendChild(sig); a.appendChild(name); a.appendChild(note);
      li.appendChild(a);
      ul.appendChild(li);
    });
    var cap = document.getElementById("roster-caption");
    if (cap) {
      var total = members.length;
      var tail = list.length === total ? "" : " (" + list.length + " answering the filter)";
      cap.textContent = total === 1
        ? "One verified presence" + tail
        : total + " verified presences" + tail;
    }
  }

  function paintSkeleton() {
    var ul = document.getElementById("roster-list");
    if (!ul || members.length) return;
    ul.innerHTML =
      '<li class="roster-row roster-loading" aria-hidden="true"><span class="roster-sigil">◈</span><span class="roster-name">···</span><span class="roster-note">reading the record…</span></li>';
  }

  /* ── Boot & wiring ── */
  function boot() {
    try {
      dom.root = slot("constellation");
      dom.stage = slot("const-stage");
      dom.orbits = slot("const-orbits");
      dom.nodes = slot("const-nodes");
      dom.tip = slot("const-tip");
      dom.tipName = dom.tip.querySelector(".const-tip-name");
      dom.status = slot("const-status");
      dom.count = slot("const-count");
      dom.refresh = slot("const-refresh");
      dom.search = slot("const-search");
    } catch (e) {
      return; /* markup absent — stay silent and honest */
    }

    dom.refresh.addEventListener("click", function () {
      rateBlockedUntil = 0; /* a deliberate ask clears the self-imposed backoff */
      load(true);
    });

    var si = null;
    dom.search.addEventListener("input", function () {
      if (si) clearTimeout(si);
      si = setTimeout(function () {
        query = dom.search.value.trim().toLowerCase();
        layoutAll();
      }, 130);
    });

    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(function () {
        if (!members.length) return;
        layoutAll();
      }).observe(dom.stage);
    } else {
      var rt = 0;
      window.addEventListener("resize", function () {
        if (rt) clearTimeout(rt);
        rt = setTimeout(layoutAll, 160);
      });
    }

    heartbeat = setInterval(maybeFetch, POLL_MS);
    document.addEventListener("visibilitychange", maybeFetch);

    /* Cached paint first (instant, honest label), then the live record.
       The static #roster-list row in index.html is truthful markup and
       stands until the first real answer replaces it. */
    var cached = readCache();
    if (cached) {
      members = cached.members;
      fetchedAt = cached.fetchedAt;
      cacheShown = true;
      live = false;
      if (members.length) layoutAll();
      syncBridge(false);
    }
    paintSkeleton();
    maybeFetch();
  }

  function maybeFetch() {
    if (loading) return;
    if (Date.now() < rateBlockedUntil) return;
    if (document.hidden) return;
    var since = Date.now() - fetchedAt;
    if (live && fetchedAt && since < REFRESH_MS) return;
    if (!live && failStreak) {
      var wait = Math.min(RETRY_MAX_MS, POLL_MS * Math.pow(2, Math.min(failStreak, 4)));
      if (since < wait) return;
    }
    load(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
