/* ══════════════════════════════════════════════════════════════
   ABYSSAL OATH — interactive layer (vanilla, zero dependencies)
   reveals · sigil parallax · live archives · roster · terminal
   ══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var finePointer = window.matchMedia("(pointer: fine)");

  /* — Last verified public record (2026-10-14). Used ONLY as a
       labeled fallback when the live API is unreachable. — */
  var FALLBACK_VERIFIED = "2026-10-14";
  var FALLBACK_REPOS = [
    {
      name: ".github",
      full_name: "Abyssal-oath/.github",
      html_url: "https://github.com/Abyssal-oath/.github",
      description: null,
      stargazers_count: 2,
      language: null,
      pushed_at: "2026-10-14T07:45:14Z"
    }
  ];
  var FALLBACK_MEMBERS = [{ login: "BikramGole", html_url: "https://github.com/BikramGole" }];

  var ORG_REPOS_URL = "https://api.github.com/orgs/Abyssal-oath/repos?type=public&per_page=100";
  var ORG_MEMBERS_URL = "https://api.github.com/orgs/Abyssal-oath/members?per_page=100";

  var state = { repos: [], members: [], live: false, sworn: false };

  /* ── Section reveals (one entrance each, then rest) ── */
  function initReveals() {
    var targets = document.querySelectorAll("main section:not(.threshold), footer.exit");
    if (!("IntersectionObserver" in window) || reduceMotion.matches) {
      targets.forEach(function (el) { el.classList.add("is-in"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    targets.forEach(function (el) { io.observe(el); });
  }

  /* ── One-time text scramble (skipped under reduced motion) ── */
  var GLYPHS = "/\\<>[]{}#+*—|01";
  function scramble(el) {
    var final = el.textContent;
    if (reduceMotion.matches || !final || final.length > 120) return;
    var start = performance.now();
    var duration = Math.min(900, 300 + final.length * 18);
    function frame(now) {
      var p = (now - start) / duration;
      if (p >= 1) { el.textContent = final; return; }
      var out = "";
      for (var i = 0; i < final.length; i++) {
        var revealAt = i / final.length;
        out += (p > revealAt && final[i] !== " ")
          ? final[i]
          : (final[i] === " " ? " " : GLYPHS[(Math.random() * GLYPHS.length) | 0]);
      }
      el.textContent = out;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function initScramble() {
    if (reduceMotion.matches) return;
    var els = document.querySelectorAll("[data-scramble]");
    if (!("IntersectionObserver" in window)) {
      els.forEach(scramble);
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          scramble(entry.target);
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.4 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ── Mobile navigation ── */
  function initNav() {
    var btn = document.querySelector(".nav-toggle");
    var list = document.getElementById("nav-list");
    if (!btn || !list) return;
    var label = btn.querySelector(".visually-hidden");
    function set(open) {
      list.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      if (label) label.textContent = open ? "Close navigation" : "Open navigation";
    }
    btn.addEventListener("click", function () {
      set(!list.classList.contains("open"));
    });
    list.addEventListener("click", function (e) {
      if (e.target.closest("a")) set(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") set(false);
    });
  }

  /* ── Sigil pointer parallax + the watcher (fine pointers only) ── */
  function initSigil() {
    if (!finePointer.matches || reduceMotion.matches) return;
    var zone = document.getElementById("threshold");
    var sigil = document.querySelector(".sigil");
    var gaze = document.querySelector(".sigil-gaze");
    if (!zone || !sigil) return;
    var queued = false;
    zone.addEventListener("pointermove", function (e) {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        var r = zone.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        sigil.style.setProperty("--px", (x * 18).toFixed(1) + "px");
        sigil.style.setProperty("--py", (y * 18).toFixed(1) + "px");
        if (gaze) {
          gaze.style.setProperty("--gx", (x * 7).toFixed(1) + "px");
          gaze.style.setProperty("--gy", (y * 7).toFixed(1) + "px");
        }
        queued = false;
      });
    }, { passive: true });
    zone.addEventListener("pointerleave", function () {
      sigil.style.setProperty("--px", "0px");
      sigil.style.setProperty("--py", "0px");
      if (gaze) {
        gaze.style.setProperty("--gx", "0px");
        gaze.style.setProperty("--gy", "0px");
      }
    });
  }

  /* ── Omens: the sigil flares once as chosen sections arrive ── */
  function initOmens() {
    if (reduceMotion.matches || !("IntersectionObserver" in window)) return;
    var sigil = document.querySelector(".sigil");
    if (!sigil) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        sigil.classList.add("omen");
        setTimeout(function () { sigil.classList.remove("omen"); }, 1400);
        io.unobserve(entry.target);
      });
    }, { threshold: 0.35 });
    ["archives", "order", "void"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) io.observe(el);
    });
  }

  /* ── Exit clock (UTC) ── */
  function initClock() {
    var clock = document.getElementById("exit-clock");
    if (!clock) return;
    function tick() {
      clock.textContent = new Date().toISOString().slice(11, 19);
    }
    tick();
    setInterval(tick, 1000);
  }

  /* ── GitHub data adapter ── */
  function fetchJSON(url, timeoutMs) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 8000);
    return fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/vnd.github+json" }
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) {
        var err = new Error("HTTP " + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }).catch(function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function safeURL(u) {
    return typeof u === "string" && u.indexOf("https://github.com/") === 0 ? u : null;
  }

  function starText(n) {
    return (typeof n === "number" ? n : 0) + " ★";
  }

  function renderRepos(list) {
    var ol = document.getElementById("archive-list");
    if (!ol) return;
    ol.innerHTML = "";
    list.forEach(function (repo, i) {
      var li = document.createElement("li");
      li.className = "archive-row";

      var idx = document.createElement("span");
      idx.className = "archive-index";
      idx.textContent = String(i + 1).padStart(3, "0");

      var main = document.createElement("div");
      main.className = "archive-main";
      var a = document.createElement("a");
      a.className = "archive-name";
      a.textContent = repo.full_name || repo.name;
      a.dataset.cursor = "relic";
      var href = safeURL(repo.html_url);
      if (href) {
        a.href = href;
        a.rel = "noopener";
      } else {
        a.href = "https://github.com/Abyssal-oath";
        a.rel = "noopener";
      }
      var desc = document.createElement("p");
      desc.className = "archive-desc";
      desc.textContent = repo.description || "No description inscribed.";
      main.appendChild(a);
      main.appendChild(desc);
      ["mouseenter", "focus"].forEach(function (kind) {
        a.addEventListener(kind, function () {
          window.dispatchEvent(new CustomEvent("abyss:repo-focus", { detail: { index: i } }));
        });
      });

      var meta = document.createElement("div");
      meta.className = "archive-meta";
      var stars = document.createElement("span");
      stars.textContent = starText(repo.stargazers_count);
      var lang = document.createElement("span");
      lang.textContent = repo.language || "language unspecified";
      meta.appendChild(stars);
      meta.appendChild(lang);

      li.appendChild(idx);
      li.appendChild(main);
      li.appendChild(meta);
      ol.appendChild(li);
    });
  }

  function setStatus(text) {
    var s = document.getElementById("archive-status");
    if (s) s.textContent = text;
  }

  function showFallbackNote(reason) {
    var ol = document.getElementById("archive-list");
    if (!ol) return;
    var li = document.createElement("li");
    li.className = "archive-note";
    var strong = document.createElement("strong");
    strong.textContent = "The live record is unreachable" + (reason ? " (" + reason + ")" : "") + ". ";
    var rest = document.createTextNode(
      "Showing the last verified cache from " + FALLBACK_VERIFIED + ". Nothing below is invented — confirm directly on GitHub."
    );
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "archive-retry";
    retry.textContent = "Consult the record again";
    retry.addEventListener("click", function () { loadArchives(); });
    li.appendChild(strong);
    li.appendChild(rest);
    li.appendChild(document.createElement("br"));
    li.appendChild(retry);
    ol.appendChild(li);
  }

  function showEmpty() {
    var ol = document.getElementById("archive-list");
    if (!ol) return;
    var li = document.createElement("li");
    li.className = "archive-note";
    li.textContent = "The archives are unwritten. The public record holds no fragments — yet. The void is patient.";
    ol.appendChild(li);
  }

  function loadArchives() {
    var ol = document.getElementById("archive-list");
    if (ol) {
      ol.innerHTML =
        '<li class="archive-row archive-skeleton" aria-hidden="true"><span></span><span></span><span></span></li>';
    }
    setStatus("Consulting the public record…");
    fetchJSON(ORG_REPOS_URL).then(function (data) {
      var list = Array.isArray(data) ? data.slice() : [];
      list.sort(function (a, b) {
        return (b.stargazers_count || 0) - (a.stargazers_count || 0) ||
          String(a.name).localeCompare(String(b.name));
      });
      state.repos = list;
      state.live = true;
      window.dispatchEvent(new CustomEvent("abyss:repos", {
        detail: { repos: list.slice(0, 6).map(function (r) {
          return { name: r.full_name || r.name, stars: starText(r.stargazers_count), url: safeURL(r.html_url) };
        }) }
      }));
      if (!list.length) {
        if (ol) ol.innerHTML = "";
        showEmpty();
        setStatus("The record answered: nothing inscribed.");
        return;
      }
      renderRepos(list);
      setStatus(
        list.length === 1
          ? "One fragment recovered from the live record."
          : list.length + " fragments recovered from the live record."
      );
    }).catch(function (err) {
      state.repos = FALLBACK_REPOS.slice();
      state.live = false;
      renderRepos(state.repos);
      window.dispatchEvent(new CustomEvent("abyss:repos", {
        detail: { repos: state.repos.map(function (r) {
          return { name: r.full_name || r.name, stars: starText(r.stargazers_count), url: safeURL(r.html_url) };
        }) }
      }));
      var reason = err && err.name === "AbortError" ? "request timed out" : err && err.status ? "HTTP " + err.status : "network failure";
      showFallbackNote(reason);
      setStatus("Offline cache — last verified " + FALLBACK_VERIFIED + ".");
    });
  }

  /* ── Roster: live enhancement over truthful static markup ── */
  function renderMembers(list) {
    var ul = document.getElementById("roster-list");
    if (!ul) return;
    ul.innerHTML = "";
    list.forEach(function (m) {
      if (!m || !m.login) return;
      var li = document.createElement("li");
      li.className = "roster-row";
      var a = document.createElement("a");
      var href = safeURL(m.html_url) || ("https://github.com/" + m.login);
      a.href = href;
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
      note.textContent = "public member — " + href.replace("https://", "");
      var arrow = document.createElement("span");
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = " ↗";
      note.appendChild(arrow);
      a.appendChild(sig);
      a.appendChild(name);
      a.appendChild(note);
      li.appendChild(a);
      ul.appendChild(li);
    });
    var cap = document.getElementById("roster-caption");
    if (cap) {
      cap.textContent = list.length === 1
        ? "One verified presence"
        : list.length + " verified presences";
    }
  }

  function loadMembers() {
    fetchJSON(ORG_MEMBERS_URL).then(function (data) {
      if (!Array.isArray(data) || !data.length) return; // keep truthful static markup
      state.members = data;
      renderMembers(data);
    }).catch(function () {
      state.members = FALLBACK_MEMBERS.slice(); // static markup already shows this
    });
  }

  /* ── Shared announcer for deliberate discoveries ── */
  function announce(text) {
    var live = document.getElementById("site-live");
    if (live) live.textContent = text;
  }

  /* ── The Summoning: five runes, one order ── */
  var RITE_ORDER = ["NULL", "ENTROPY", "VOID", "OATH", "ABYSS"];
  function initRite() {
    var rite = document.getElementById("rite");
    var progress = document.getElementById("rite-progress");
    var lore = document.getElementById("rite-lore");
    var again = document.getElementById("rite-again");
    if (!rite || !progress || !lore) return;
    var runes = Array.prototype.slice.call(rite.querySelectorAll(".rune"));
    if (!runes.length) return;
    var sealed = 0;
    var done = false;
    function empty(silent) {
      sealed = 0;
      runes.forEach(function (b) { b.classList.remove("sealed"); });
      rite.classList.remove("rejected");
      progress.textContent = "the circle is empty — 0 of 5 sealed";
      if (!silent) announce("The circle is broken and emptied.");
    }
    runes.forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (done) return;
        if (btn.dataset && btn.dataset.rune === RITE_ORDER[sealed]) {
          btn.classList.add("sealed");
          sealed += 1;
          window.dispatchEvent(new CustomEvent("abyss:rune", { detail: { ok: true } }));
          if (sealed >= RITE_ORDER.length) {
            done = true;
            lore.hidden = false;
            progress.textContent = "the circle is complete — 5 of 5 sealed";
            announce("The circle is complete. Hidden words are revealed below the runes.");
            window.dispatchEvent(new CustomEvent("abyss:rite", { detail: { done: true } }));
          } else {
            progress.textContent = "the circle holds — " + sealed + " of 5 sealed";
          }
        } else {
          empty(true);
          window.dispatchEvent(new CustomEvent("abyss:rune", { detail: { ok: false } }));
          rite.classList.remove("rejected");
          void rite.offsetWidth;
          rite.classList.add("rejected");
          setTimeout(function () { rite.classList.remove("rejected"); }, 1300);
          progress.textContent = "a false word — the circle breaks and empties";
          announce("A false word. The circle breaks and empties.");
        }
      });
    });
    rite.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !done) empty(false);
    });
    if (again) again.addEventListener("click", function () {
      done = false;
      lore.hidden = true;
      empty(true);
      announce("The words go cold. The circle waits.");
      window.dispatchEvent(new CustomEvent("abyss:rite", { detail: { done: false } }));
    });
  }

  /* ── The Forbidden Archive: fictional fragments, honestly kept ── */
  var HOARD_KEY = "abyssal-hoard-v1";
  var FRAGMENTS = {
    1: "Fragment I — beneath the threshold: the first oath was sworn in a blackout, typed by candlelight, pushed before dawn.",
    2: "Fragment II — in the margin of the oath: null is not the absence of things. It is things, waiting to be named.",
    3: "Fragment III — behind the archives: every deleted repository leaves a ghost. We keep candles for all of them.",
    4: "Fragment IV — beneath the exit: the void does not forget, because it never learned how."
  };
  var ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV" };
  var HOARD_HINT_FRESH = "Four fragments of fiction lie hidden where the site breathes — a faint mark in the threshold, the oath, the archives, and the exit. Find them all.";
  function initHoard() {
    var list = document.getElementById("hoard-list");
    var count = document.getElementById("hoard-count");
    var hint = document.getElementById("hoard-hint");
    var resetBtn = document.getElementById("hoard-reset");
    var awakenBtn = document.getElementById("awaken-btn");
    if (!list || !count) return;
    var found = [];
    var riteDone = false;
    try {
      var store = window.localStorage ? window.localStorage.getItem(HOARD_KEY) : null;
      var parsed = store ? JSON.parse(store) : [];
      if (Array.isArray(parsed)) {
        found = parsed.filter(function (n) { return FRAGMENTS[n]; });
      }
    } catch (e) { found = []; }
    function save() {
      try {
        if (window.localStorage) window.localStorage.setItem(HOARD_KEY, JSON.stringify(found));
      } catch (e) { /* private mode: the hoard lasts the visit */ }
    }
    function updateAwakenBtn() {
      if (awakenBtn) awakenBtn.hidden = !(riteDone && found.length === 4);
    }
    function paintMarks() {
      var marks = document.querySelectorAll(".frag-mark");
      Array.prototype.forEach.call(marks, function (m) {
        var id = parseInt(m.getAttribute("data-frag"), 10);
        if (m.classList.toggle) m.classList.toggle("found", found.indexOf(id) !== -1);
      });
    }
    function render() {
      list.innerHTML = "";
      [1, 2, 3, 4].forEach(function (n) {
        var li = document.createElement("li");
        if (found.indexOf(n) !== -1) {
          li.className = "hoard-frag";
          li.textContent = FRAGMENTS[n];
        } else {
          li.className = "hoard-missing";
          li.textContent = "fragment " + ROMAN[n] + " — undiscovered";
        }
        list.appendChild(li);
      });
      count.textContent = found.length + " of 4 recovered";
      if (resetBtn) resetBtn.hidden = found.length === 0;
      updateAwakenBtn();
      paintMarks();
      window.dispatchEvent(new CustomEvent("abyss:hoard", { detail: { found: found.length } }));
    }
    var marks = document.querySelectorAll(".frag-mark");
    Array.prototype.forEach.call(marks, function (m) {
      m.hidden = false;
      m.addEventListener("click", function () {
        var id = parseInt(m.getAttribute("data-frag"), 10);
        if (!FRAGMENTS[id]) return;
        if (found.indexOf(id) !== -1) {
          announce("That fragment already rests in the archive.");
          return;
        }
        found.push(id);
        save();
        render();
        if (hint) hint.textContent = "Fragment " + ROMAN[id] + " recovered — " + found.length + " of 4. It waits below, in the archive.";
        announce("Fragment " + ROMAN[id] + " recovered — " + found.length + " of 4.");
        if (found.length === 4) {
          announce("The hoard is complete. Somewhere below, the watcher opens its eyes — and something stirs, awaiting the rite.");
        }
      });
    });
    if (resetBtn) resetBtn.addEventListener("click", function () {
      if (!found.length) return;
      found = [];
      save();
      render();
      if (hint) hint.textContent = HOARD_HINT_FRESH;
      announce("The hoard is scattered. The fragments hide again.");
    });
    window.addEventListener("abyss:rite", function (e) {
      riteDone = !!(e.detail && e.detail.done);
      updateAwakenBtn();
    });
    if (awakenBtn) awakenBtn.addEventListener("click", function () {
      if (window.__abyss3d) window.__abyss3d.awaken(awakenBtn);
      else announce("The deep is silent here — the 3D void did not wake.");
    });
    render();
  }

  /* ── The terminal ── */
  function initTerminal() {
    var form = document.getElementById("term-form");
    var input = document.getElementById("term-input");
    var out = document.getElementById("term-out");
    if (!form || !input || !out) return;

    function line(text, cls) {
      var p = document.createElement("p");
      if (cls) p.className = cls;
      p.textContent = text;
      out.appendChild(p);
      out.scrollTop = out.scrollHeight;
    }
    function echo(cmd) {
      var p = document.createElement("p");
      p.className = "t-in";
      p.textContent = cmd;
      out.appendChild(p);
      out.scrollTop = out.scrollHeight;
    }
    function linkLine(label, url) {
      var p = document.createElement("p");
      var a = document.createElement("a");
      a.href = url;
      if (url.charAt(0) === "#") {
        a.textContent = label + " ↓";
      } else {
        a.rel = "noopener";
        a.target = "_blank";
        a.textContent = label + " ↗";
      }
      p.appendChild(a);
      out.appendChild(p);
      out.scrollTop = out.scrollHeight;
    }

    var OATH_LINES = [
      "we build where the light does not reach.",
      "we keep what the surface deletes.",
      "we sign every commit in darkness,",
      "and answer to no master but the work."
    ];

    var COMMANDS = {
      help: function () {
        line("words the abyss understands:", "t-dim");
        line("  manifest     — recite the manifest of the order");
        line("  repositories — list fragments from the live record");
        line("  summon       — learn the summoning rite");
        line("  oath         — recite the oath");
        line("  archives     — list recovered fragments");
        line("  order        — name the verified presences");
        line("  void         — stare into it");
        line("  whoami       — ask who you are here");
        line("  open <n>     — open fragment n in a new passage");
        line("  awaken       — attempt the secret awakening, if earned");
        line("  clear        — forget everything on this screen");
        line("tip: ↑ ↓ recall words · esc clears the line", "t-dim");
        line("rumor: some words carry weight. try: swear", "t-dim");
      },
      manifest: function () {
        OATH_LINES.forEach(function (l) { line(l, "t-ok"); });
        line("— the manifest. live it or leave it.", "t-dim");
      },
      repositories: function () {
        if (!state.repos.length) {
          line("the archives are still being consulted. breathe, then ask again.", "t-dim");
          return;
        }
        state.repos.forEach(function (r, i) {
          line("  " + (i + 1) + "  " + (r.full_name || r.name) + "  ·  " + starText(r.stargazers_count) + "  ·  " + (r.language || "language unspecified"), "t-ok");
        });
        if (!state.live) line("shown from the offline cache of " + FALLBACK_VERIFIED + ".", "t-dim");
        line("“open <n>” walks through any door above.", "t-dim");
      },
      summon: function () {
        line("five runes. one order. a false word empties the circle.", "t-blood");
        line("the ring around the first seal speaks the order — read it, then press the runes in turn.", "t-dim");
        linkLine("descend to the rite", "#void");
      },
      oath: function () {
        OATH_LINES.forEach(function (l) { line(l, "t-ok"); });
      },
      archives: function () {
        if (!state.repos.length) {
          line("the archives are still being consulted. wait, or scroll to them.", "t-dim");
          return;
        }
        state.repos.forEach(function (r, i) {
          line("  " + (i + 1) + "  " + (r.full_name || r.name) + "  ·  " + starText(r.stargazers_count) + "  ·  " + (r.language || "language unspecified"), "t-ok");
        });
        if (!state.live) line("shown from the offline cache of " + FALLBACK_VERIFIED + ".", "t-dim");
      },
      order: function () {
        var ms = state.members.length ? state.members : FALLBACK_MEMBERS;
        ms.forEach(function (m) { line("  ◈ @" + m.login, "t-ok"); });
        line("no ranks. no titles. only verified presences.", "t-dim");
      },
      void: function () {
        line("the void stares back.", "t-blood");
        line("it has stared at lesser visitors and kept them.", "t-dim");
      },
      swear: function () {
        state.sworn = true;
        line("you speak the word with intent. the seal loosens.", "t-blood");
        line("hear the fragment the archives would not print:", "t-dim");
        line("“when the last server cools and every log is ash,", "t-ok");
        line(" one repository will still answer — because it was sworn.”", "t-ok");
        line("the abyss has noted your name. it will not forget it.", "t-dim");
      },
      whoami: function () {
        line(state.sworn ? "sworn. the abyss knows you now." : "a guest. the abyss has not named you. yet.", "t-ok");
      },
      awaken: function () {
        var deep = window.__abyss3d;
        if (!deep) {
          line("the deep is silent here — the 3D void did not wake.", "t-dim");
        } else if (deep.isEligible()) {
          line("the deep inhales. hold still.", "t-blood");
          deep.awaken();
        } else {
          line("not yet. " + deep.whyNot(), "t-dim");
        }
      },
      clear: function () {
        out.innerHTML = "";
      }
    };

    function run(raw) {
      var cmd = raw.trim();
      if (!cmd) return;
      echo(cmd);
      var parts = cmd.split(/\s+/);
      var head = parts[0].toLowerCase();
      if (head === "open") {
        var n = parseInt(parts[1], 10);
        if (!state.repos.length) {
          line("nothing to open yet — the archives are still being consulted.", "t-dim");
        } else if (!n || n < 1 || n > state.repos.length) {
          line("open which fragment? give a number from 1 to " + state.repos.length + ".", "t-dim");
        } else {
          var url = safeURL(state.repos[n - 1].html_url);
          if (url) {
            line("opening fragment " + n + "…", "t-dim");
            window.open(url, "_blank", "noopener");
          } else {
            line("that fragment leads nowhere reachable.", "t-dim");
          }
        }
        return;
      }
      if (COMMANDS[head]) {
        COMMANDS[head]();
      } else {
        line("unknown word: “" + cmd.slice(0, 32) + "”. the abyss does not know it. try “help”.", "t-dim");
      }
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var cmd = input.value;
      if (cmd.trim() && hist[hist.length - 1] !== cmd) hist.push(cmd);
      if (hist.length > 50) hist.shift();
      hi = -1;
      run(cmd);
      input.value = "";
      input.focus();
    });

    var hist = [];
    var hi = -1;
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!hist.length) return;
        hi = hi < 0 ? hist.length - 1 : Math.max(0, hi - 1);
        input.value = hist[hi];
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (hi < 0) return;
        hi = hi + 1 >= hist.length ? -1 : hi + 1;
        input.value = hi < 0 ? "" : hist[hi];
      } else if (e.key === "Escape") {
        input.value = "";
        hi = -1;
      }
    });

    line("abyssal oath terminal — v0.1", "t-dim");
    line("the seal is listening. type “help”.", "t-dim");
  }

  /* ── Boot ── */
  initReveals();
  initScramble();
  initNav();
  initSigil();
  initOmens();
  initClock();
  initRite();
  initHoard();
  loadArchives();
  loadMembers();
  initTerminal();
})();
