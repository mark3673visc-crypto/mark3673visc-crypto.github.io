/*
 * Site editor.
 * Click the hidden circle in the hero -> password -> edit board.
 * "Save & publish" writes index.html back to GitHub through the GitHub API,
 * so it needs a GitHub token (entered once, kept in this browser only).
 * The editor only rewrites page content; it never touches this file or admin.css.
 */
(function () {
  "use strict";

  var CFG = {
    owner: "mark3673visc-crypto",
    repo: "mark3673visc-crypto.github.io",
    branch: "main",
    page: "index.html",
    resume: "assets/Mark_Lenin_Viscaino_Resume.pdf",
    // SHA-256 of the editor password
    passHash: "ffc523ce313a37f3dc1a63291a7ee6eb59f28c3c84203d38d6ef506af8778692",
    tokenKey: "portfolio-editor-token"
  };
  var API = "https://api.github.com/repos/" + CFG.owner + "/" + CFG.repo + "/contents/";
  var TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

  var token = null;
  var state = null; // { source, sha, model, dirty }
  var overlay = null;
  var uid = 0;

  /* ---------- small helpers ---------- */

  function h(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === "class") node.className = v;
        else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function append(node, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function T(node) { return node ? norm(node.textContent) : ""; }
  function q(root, sel) { return root ? root.querySelector(sel) : null; }
  function qa(root, sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }
  function ind(n) { return "\n" + new Array(n + 1).join("  "); }

  // Text with `code` spans <-> HTML with <code> elements
  function readRich(node) {
    if (!node) return "";
    var c = node.cloneNode(true);
    qa(c, "code").forEach(function (code) { code.replaceWith("`" + code.textContent + "`"); });
    return norm(c.textContent);
  }
  function rich(s) { return esc(s).replace(/`([^`]+)`/g, "<code>$1</code>"); }

  // Heading with an optional highlighted (teal) part
  function readAccent(node) {
    if (!node) return { before: "", accent: "", after: "" };
    var a = q(node, ".accent");
    if (!a) return { before: T(node), accent: "", after: "" };
    var before = "", after = "", seen = false;
    Array.prototype.forEach.call(node.childNodes, function (n) {
      if (n === a) { seen = true; return; }
      if (seen) after += n.textContent; else before += n.textContent;
    });
    return { before: norm(before), accent: T(a), after: norm(after) };
  }
  function accentHTML(o) {
    var s = esc(o.before || "");
    if (o.accent) s += (s ? " " : "") + '<span class="accent">' + esc(o.accent) + "</span>";
    if (o.after) s += (!s || /^[.,!?;:)]/.test(o.after) ? "" : " ") + esc(o.after);
    return s;
  }
  function ownText(node) {
    if (!node) return "";
    var s = "";
    Array.prototype.forEach.call(node.childNodes, function (n) { if (n.nodeType === 3) s += n.textContent; });
    return norm(s);
  }
  function url(s) {
    s = norm(s);
    if (s && !/^https?:\/\//i.test(s)) s = "https://" + s;
    return s;
  }

  /* ---------- page <-> model ---------- */

  function readHead(doc, id) {
    var head = q(doc, "#" + id + " .section__head");
    return { label: T(q(head, ".eyebrow")), heading: T(q(head, "h2")), sub: T(q(head, ".section__sub")) };
  }
  function writeHead(doc, id, m) {
    var head = q(doc, "#" + id + " .section__head");
    if (!head) return;
    head.innerHTML =
      ind(5) + '<p class="eyebrow mono">' + esc(m.label) + "</p>" +
      ind(5) + "<h2>" + esc(m.heading) + "</h2>" +
      (m.sub ? ind(5) + '<p class="section__sub">' + esc(m.sub) + "</p>" : "") +
      ind(4);
  }

  function readModel(doc) {
    var meta = function (sel) { var n = q(doc, sel); return n ? n.getAttribute("content") || "" : ""; };
    var brand = q(doc, ".nav__brand");
    var footer = q(doc, ".footer__inner > span");
    var links = qa(doc, ".contact__links a");
    var find = function (re) {
      for (var i = 0; i < links.length; i++) if (re.test(links[i].getAttribute("href") || "")) return links[i].getAttribute("href");
      return "";
    };

    return {
      meta: {
        title: T(q(doc, "title")),
        description: meta('meta[name="description"]'),
        share: meta('meta[property="og:description"]')
      },
      brand: { main: ownText(brand), suffix: T(q(brand, ".muted")) },
      hero: {
        eyebrow: T(q(doc, ".hero .eyebrow")),
        name: T(q(doc, ".hero__name")),
        headline: readAccent(q(doc, ".hero h1")),
        lede: T(q(doc, ".hero .lede")),
        stats: qa(doc, ".stats li").map(function (li) {
          return { value: T(q(li, "strong")), label: T(q(li, "span")) };
        })
      },
      runlog: {
        title: T(q(doc, ".runlog__bar .mono")),
        steps: qa(doc, ".runlog__body li").map(function (li) {
          return { name: T(q(li, "b")), detail: T(q(li, "span")), warn: li.getAttribute("data-status") === "warn" };
        })
      },
      work: {
        head: readHead(doc, "work"),
        cases: qa(doc, ".cases .case").map(function (c) {
          var tag = q(c, ".tag");
          return {
            tag: T(tag),
            highlight: !!(tag && tag.classList.contains("tag--accent")),
            when: T(q(c, ".case__meta span:not(.tag)")),
            title: T(q(c, "h3")),
            problem: readRich(q(c, ".case__problem")),
            bullets: qa(c, ".case__list li").map(readRich),
            stack: T(q(c, ".case__stack"))
          };
        })
      },
      approach: {
        head: readHead(doc, "approach"),
        items: qa(doc, ".principles li").map(function (li) {
          return { title: T(q(li, "h3")), text: readRich(q(li, "p")) };
        })
      },
      experience: {
        head: readHead(doc, "experience"),
        items: qa(doc, ".timeline__item").map(function (li) {
          var h3 = q(li, "h3");
          return {
            when: T(q(li, ".timeline__when")),
            role: ownText(h3),
            company: T(q(h3, ".muted")).replace(/^·\s*/, ""),
            where: T(q(li, ".timeline__where")),
            text: T(q(li, ".timeline__what p:not(.timeline__where)")),
            edu: li.classList.contains("timeline__item--edu")
          };
        })
      },
      skills: {
        head: readHead(doc, "skills"),
        groups: qa(doc, ".skills__group").map(function (g) {
          return {
            name: T(q(g, "h3")),
            featured: g.classList.contains("skills__group--feature"),
            chips: qa(g, ".chips li").map(T)
          };
        })
      },
      contact: {
        label: T(q(doc, ".contact .eyebrow")),
        headline: readAccent(q(doc, ".contact h2")),
        lede: T(q(doc, ".contact .lede")),
        email: find(/^mailto:/i).replace(/^mailto:/i, ""),
        linkedin: find(/linkedin\.com/i),
        github: find(/github\.com/i)
      },
      footer: { name: footer ? ownText(footer).replace(/^©\s*/, "") : "" }
    };
  }

  function writeModel(doc, m) {
    var set = function (sel, fn) { var n = q(doc, sel); if (n) fn(n); };

    set("title", function (n) { n.textContent = m.meta.title; });
    set('meta[property="og:title"]', function (n) { n.setAttribute("content", m.meta.title); });
    set('meta[name="description"]', function (n) { n.setAttribute("content", m.meta.description); });
    set('meta[property="og:description"]', function (n) { n.setAttribute("content", m.meta.share); });

    set(".nav__brand", function (n) {
      n.innerHTML = '<span class="mono accent">&gt;_</span> ' + esc(m.brand.main) +
        '<span class="muted">' + esc(m.brand.suffix) + "</span>";
    });

    // Hero
    set(".hero .eyebrow", function (n) { n.innerHTML = '<span class="dot"></span> ' + esc(m.hero.eyebrow); });
    set(".hero__name", function (n) { n.textContent = m.hero.name; });
    set(".hero h1", function (n) { n.innerHTML = accentHTML(m.hero.headline); });
    set(".hero .lede", function (n) { n.textContent = m.hero.lede; });
    set(".stats", function (n) {
      n.innerHTML = m.hero.stats.map(function (s) {
        return ind(6) + "<li><strong>" + esc(s.value) + "</strong><span>" + esc(s.label) + "</span></li>";
      }).join("") + ind(5);
    });
    set(".runlog__bar .mono", function (n) { n.textContent = m.runlog.title; });
    set(".runlog__body", function (n) {
      n.innerHTML = m.runlog.steps.map(function (s) {
        return ind(6) + '<li data-status="' + (s.warn ? "warn" : "ok") + '"><b>' + esc(s.name) +
          "</b><span>" + esc(s.detail) + "</span></li>";
      }).join("") + ind(5);
    });

    // Work
    writeHead(doc, "work", m.work.head);
    set(".cases", function (n) {
      n.innerHTML = m.work.cases.map(function (c) {
        return ind(5) + '<article class="case">' +
          ind(6) + '<div class="case__meta mono"><span class="tag' + (c.highlight ? " tag--accent" : "") + '">' +
            esc(c.tag) + "</span><span>" + esc(c.when) + "</span></div>" +
          ind(6) + "<h3>" + esc(c.title) + "</h3>" +
          (c.problem ? ind(6) + '<p class="case__problem">' + rich(c.problem) + "</p>" : "") +
          (c.bullets.length
            ? ind(6) + '<ul class="case__list">' +
              c.bullets.map(function (b) { return ind(7) + "<li>" + rich(b) + "</li>"; }).join("") +
              ind(6) + "</ul>"
            : "") +
          (c.stack ? ind(6) + '<p class="case__stack mono">' + esc(c.stack) + "</p>" : "") +
          ind(5) + "</article>";
      }).join("\n") + ind(4);
    });

    // Approach
    writeHead(doc, "approach", m.approach.head);
    set(".principles", function (n) {
      n.innerHTML = m.approach.items.map(function (p, i) {
        return ind(5) + "<li>" +
          ind(6) + '<span class="principles__n mono">' + (i < 9 ? "0" : "") + (i + 1) + "</span>" +
          ind(6) + "<h3>" + esc(p.title) + "</h3>" +
          ind(6) + "<p>" + rich(p.text) + "</p>" +
          ind(5) + "</li>";
      }).join("") + ind(4);
    });

    // Experience
    writeHead(doc, "experience", m.experience.head);
    set(".timeline", function (n) {
      n.innerHTML = m.experience.items.map(function (e) {
        return ind(5) + '<li class="timeline__item' + (e.edu ? " timeline__item--edu" : "") + '">' +
          ind(6) + '<div class="timeline__when mono">' + esc(e.when) + "</div>" +
          ind(6) + '<div class="timeline__what">' +
          ind(7) + "<h3>" + esc(e.role) + (e.company ? ' <span class="muted">· ' + esc(e.company) + "</span>" : "") + "</h3>" +
          (e.where ? ind(7) + '<p class="timeline__where mono">' + esc(e.where) + "</p>" : "") +
          (e.text ? ind(7) + "<p>" + esc(e.text) + "</p>" : "") +
          ind(6) + "</div>" +
          ind(5) + "</li>";
      }).join("") + ind(4);
    });

    // Skills
    writeHead(doc, "skills", m.skills.head);
    set(".skills", function (n) {
      n.innerHTML = m.skills.groups.map(function (g) {
        return ind(5) + '<div class="skills__group' + (g.featured ? " skills__group--feature" : "") + '">' +
          ind(6) + "<h3>" + esc(g.name) + "</h3>" +
          ind(6) + '<ul class="chips">' + g.chips.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul>" +
          ind(5) + "</div>";
      }).join("") + ind(4);
    });

    // Contact
    set(".contact .eyebrow", function (n) { n.textContent = m.contact.label; });
    set(".contact h2", function (n) { n.innerHTML = accentHTML(m.contact.headline); });
    set(".contact .lede", function (n) { n.textContent = m.contact.lede; });
    set(".contact__links", function (n) {
      var c = m.contact, out = "";
      var email = norm(c.email);
      if (email) out += ind(5) + '<a class="btn" href="mailto:' + esc(email) + '">' + esc(email) + "</a>";
      if (norm(c.linkedin)) out += ind(5) + '<a class="btn btn--ghost" href="' + esc(url(c.linkedin)) + '" target="_blank" rel="noopener">LinkedIn</a>';
      if (norm(c.github)) out += ind(5) + '<a class="btn btn--ghost" href="' + esc(url(c.github)) + '" target="_blank" rel="noopener">GitHub</a>';
      out += ind(5) + '<a class="btn btn--ghost" href="' + CFG.resume + '" target="_blank" rel="noopener">Résumé (PDF)</a>';
      n.innerHTML = out + ind(4);
    });

    set(".footer__inner > span", function (n) {
      n.innerHTML = '© <span id="year">' + new Date().getFullYear() + "</span> " + esc(m.footer.name);
    });
  }

  function parse(text) { return new DOMParser().parseFromString(text, "text/html"); }
  function serialize(doc) {
    return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML.replace(/\s*<\/body>\s*<\/html>\s*$/, "\n</body>\n</html>") + "\n";
  }

  /* ---------- GitHub API ---------- */

  function b64ToText(b64) {
    var bin = atob(String(b64).replace(/\s/g, ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function bytesToB64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  function gh(method, path, body) {
    var u = API + path.split("/").map(encodeURIComponent).join("/") +
      (method === "GET" ? "?ref=" + encodeURIComponent(CFG.branch) + "&t=" + Date.now() : "");
    var headers = { Accept: "application/vnd.github+json", Authorization: "Bearer " + token };
    if (body) headers["Content-Type"] = "application/json";
    return fetch(u, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (data) {
          if (!r.ok) {
            var err = new Error((data && data.message) || "HTTP " + r.status);
            err.status = r.status;
            throw err;
          }
          return data;
        });
      });
  }

  function loadToken() { try { return localStorage.getItem(CFG.tokenKey); } catch (e) { return null; } }
  function storeToken(t) { try { localStorage.setItem(CFG.tokenKey, t); } catch (e) { /* not persisted */ } }
  function forgetToken() { token = null; try { localStorage.removeItem(CFG.tokenKey); } catch (e) { /* ignore */ } }

  function explain(err) {
    if (err.status === 401) return "GitHub rejected the token (wrong or expired). Enter a new one.";
    if (err.status === 403 || err.status === 404) return "This token can't access the repository. Check that it includes " + CFG.repo + " with Contents: Read and write.";
    if (err.status === 409) return "The page was changed on GitHub after the editor opened. Close the editor, reopen it, and make your edits again.";
    if (!err.status) return "Couldn't reach GitHub. Check your internet connection.";
    return "GitHub error: " + err.message;
  }

  /* ---------- dialogs ---------- */

  function sha256(s) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }

  function close() {
    if (state && state.dirty && !confirm("You have unpublished changes. Close the editor and discard them?")) return;
    if (overlay) overlay.remove();
    overlay = null;
    state = null;
    document.documentElement.classList.remove("pe-lock");
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) { if (e.key === "Escape") close(); }

  function open(content, wide) {
    if (overlay) overlay.remove();
    overlay = h("div", { class: "pe-overlay" + (wide ? " pe-overlay--wide" : ""), role: "dialog", "aria-modal": "true" }, content);
    overlay.addEventListener("mousedown", function (e) { if (e.target === overlay && !wide) close(); });
    document.body.appendChild(overlay);
    document.documentElement.classList.add("pe-lock");
    document.removeEventListener("keydown", onKey);
    document.addEventListener("keydown", onKey);
    var first = overlay.querySelector("input, button");
    if (first) first.focus();
  }

  function askPassword() {
    var input = h("input", { type: "password", class: "pe-input", autocomplete: "off", placeholder: "Password", "aria-label": "Password" });
    var form = h("form", { class: "pe-card pe-card--small" },
      h("h2", { class: "pe-title" }, "Editor access"),
      input,
      h("div", { class: "pe-actions" },
        h("button", { type: "button", class: "pe-btn pe-btn--ghost", onclick: close }, "Cancel"),
        h("button", { type: "submit", class: "pe-btn" }, "Unlock")));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!window.crypto || !crypto.subtle) { close(); return; }
      sha256(input.value).then(function (hash) {
        if (hash !== CFG.passHash) { close(); return; }
        token = token || loadToken();
        if (token) startEditor(); else askToken();
      });
    });
    open(form);
  }

  function askToken(message) {
    var input = h("input", { type: "password", class: "pe-input", autocomplete: "off", placeholder: "github_pat_…", "aria-label": "GitHub token" });
    var remember = h("input", { type: "checkbox", checked: true });
    var err = h("p", { class: "pe-error" }, message || "");
    var go = h("button", { type: "submit", class: "pe-btn" }, "Connect");
    var form = h("form", { class: "pe-card pe-card--small" },
      h("h2", { class: "pe-title" }, "Connect GitHub (one time)"),
      h("p", { class: "pe-text" }, "Saving publishes straight to the GitHub repo, so the editor needs a GitHub token. You only do this once per browser."),
      h("ol", { class: "pe-steps" },
        h("li", null, "Open ", h("a", { href: TOKEN_URL, target: "_blank", rel: "noopener" }, "GitHub → New fine-grained token"), " (sign in as Mark)."),
        h("li", null, "Repository access: ", h("b", null, "Only select repositories"), " → ", h("b", null, CFG.repo), "."),
        h("li", null, "Permissions → Repository → ", h("b", null, "Contents: Read and write"), "."),
        h("li", null, "Click Generate token, copy it and paste it here.")),
      input,
      h("label", { class: "pe-check" }, remember, " Remember on this device"),
      err,
      h("div", { class: "pe-actions" },
        h("button", { type: "button", class: "pe-btn pe-btn--ghost", onclick: close }, "Cancel"),
        go));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = input.value.trim();
      if (!t) return;
      token = t;
      go.disabled = true;
      go.textContent = "Checking…";
      startEditor().then(function (ok) {
        if (ok && remember.checked) storeToken(t);
      });
    });
    open(form);
  }

  /* ---------- editor ---------- */

  function startEditor() {
    return gh("GET", CFG.page).then(function (file) {
      var source = b64ToText(file.content);
      var model = readModel(parse(source));
      state = { source: source, sha: file.sha, model: model, saved: JSON.stringify(model), dirty: false };
      renderEditor();
      return true;
    }).catch(function (err) {
      if (err.status === 401 || err.status === 403 || err.status === 404) forgetToken();
      askToken(explain(err));
      return false;
    });
  }

  var statusEl, saveBtn, panel;

  function setStatus(text, kind) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = "pe-status" + (kind ? " pe-status--" + kind : "");
  }
  function markDirty() {
    if (!state) return;
    state.dirty = true;
    setStatus("Unpublished changes", "warn");
  }

  var TABS = [
    ["Page info", renderPage],
    ["Hero", renderHero],
    ["Work", renderWork],
    ["Approach", renderApproach],
    ["Experience", renderExperience],
    ["Skills", renderSkills],
    ["Contact", renderContact],
    ["Résumé", renderResume]
  ];

  function renderEditor() {
    statusEl = h("span", { class: "pe-status" }, "Everything is up to date");
    saveBtn = h("button", { type: "button", class: "pe-btn", onclick: save }, "Save & publish");
    panel = h("div", { class: "pe-panel" });
    var nav = h("nav", { class: "pe-tabs", "aria-label": "Sections" });

    TABS.forEach(function (tab, i) {
      var b = h("button", { type: "button", class: "pe-tab", onclick: function () { show(i); } }, tab[0]);
      nav.appendChild(b);
    });
    function show(i) {
      Array.prototype.forEach.call(nav.children, function (b, j) { b.classList.toggle("is-active", i === j); });
      panel.innerHTML = "";
      panel.appendChild(h("h2", { class: "pe-panel__title" }, TABS[i][0]));
      TABS[i][1](panel, state.model);
      panel.scrollTop = 0;
    }

    var board = h("div", { class: "pe-board" },
      h("header", { class: "pe-board__head" },
        h("div", { class: "pe-board__title" }, h("strong", null, "Edit portfolio"), statusEl),
        h("div", { class: "pe-board__actions" },
          h("button", { type: "button", class: "pe-btn pe-btn--ghost pe-btn--quiet", title: "Remove the saved GitHub token from this browser", onclick: function () {
            if (!confirm("Remove the saved GitHub token from this browser? You'll need to paste it again next time.")) return;
            forgetToken();
            if (state) state.dirty = false;
            close();
          } }, "Forget token"),
          h("button", { type: "button", class: "pe-btn pe-btn--ghost", onclick: close }, "Close"),
          saveBtn)),
      h("div", { class: "pe-board__body" }, nav, panel));

    open(board, true);
    show(0);
  }

  function save() {
    if (!state) return;
    var snapshot = JSON.stringify(state.model);
    if (snapshot === state.saved) {
      state.dirty = false;
      setStatus("No changes to publish", "ok");
      return;
    }
    var doc = parse(state.source);
    writeModel(doc, state.model);
    var out = serialize(doc);
    saveBtn.disabled = true;
    setStatus("Publishing…");
    gh("PUT", CFG.page, {
      message: "Update portfolio content (site editor)",
      content: bytesToB64(new TextEncoder().encode(out)),
      sha: state.sha,
      branch: CFG.branch
    }).then(function (res) {
      state.sha = res.content.sha;
      state.source = out;
      state.saved = snapshot;
      state.dirty = false;
      setStatus("Published ✓ The live site updates in about a minute.", "ok");
    }).catch(function (err) {
      setStatus(explain(err), "error");
    }).then(function () { saveBtn.disabled = false; });
  }

  /* ---------- form building blocks ---------- */

  function field(label, obj, key, opt) {
    opt = opt || {};
    var id = "pe-f" + (++uid);
    var val = obj[key];
    if (opt.list === "lines") val = (val || []).join("\n");
    if (opt.list === "comma") val = (val || []).join(", ");
    var input = opt.rows || opt.list
      ? h("textarea", { id: id, class: "pe-input", rows: opt.rows || 3 })
      : h("input", { id: id, class: "pe-input", type: opt.type || "text", placeholder: opt.placeholder });
    input.value = val || "";
    input.addEventListener("input", function () {
      var v = input.value;
      if (opt.list === "lines") v = v.split("\n").map(norm).filter(Boolean);
      else if (opt.list === "comma") v = v.split(",").map(norm).filter(Boolean);
      obj[key] = v;
      markDirty();
      if (opt.onchange) opt.onchange();
    });
    return h("div", { class: "pe-field" + (opt.half ? " pe-field--half" : "") },
      h("label", { for: id, class: "pe-label" }, label),
      input,
      opt.hint ? h("p", { class: "pe-hint" }, opt.hint) : null);
  }

  function check(label, obj, key) {
    var box = h("input", { type: "checkbox" });
    box.checked = !!obj[key];
    box.addEventListener("change", function () { obj[key] = box.checked; markDirty(); });
    return h("label", { class: "pe-check" }, box, " " + label);
  }

  function group(title) {
    var g = h("section", { class: "pe-group" }, title ? h("h3", { class: "pe-group__title" }, title) : null);
    for (var i = 1; i < arguments.length; i++) append(g, arguments[i]);
    return g;
  }
  function row() {
    var r = h("div", { class: "pe-row" });
    for (var i = 0; i < arguments.length; i++) append(r, arguments[i]);
    return r;
  }

  function headFields(head, withSub) {
    return group("Section heading",
      row(field("Small label", head, "label", { half: true }), field("Heading", head, "heading", { half: true })),
      withSub || head.sub ? field("Subtitle", head, "sub", { hint: "Leave empty to hide." }) : null);
  }

  function accentFields(o) {
    return [
      field("Text before the highlight", o, "before"),
      field("Highlighted text (teal)", o, "accent"),
      field("Text after the highlight", o, "after")
    ];
  }

  // Repeatable items: reorder, remove, add
  function list(arr, opts) {
    var wrap = h("div", { class: "pe-list" });
    function tool(label, title, fn, disabled) {
      return h("button", { type: "button", class: "pe-tool", title: title, "aria-label": title, disabled: disabled,
        onclick: function (e) { e.preventDefault(); e.stopPropagation(); fn(); } }, label);
    }
    function draw(openIndex) {
      wrap.innerHTML = "";
      arr.forEach(function (item, i) {
        var titleEl = h("span", { class: "pe-item__name" }, opts.title(item, i) || "(empty)");
        var refresh = function () { titleEl.textContent = opts.title(item, i) || "(empty)"; };
        var d = h("details", { class: "pe-item", open: openIndex === i || opts.open },
          h("summary", { class: "pe-item__head" },
            titleEl,
            h("span", { class: "pe-item__tools" },
              tool("↑", "Move up", function () { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); markDirty(); draw(i - 1); }, i === 0),
              tool("↓", "Move down", function () { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); markDirty(); draw(i + 1); }, i === arr.length - 1),
              tool("✕", "Remove", function () {
                if (!confirm("Remove “" + (opts.title(item, i) || "this item") + "”?")) return;
                arr.splice(i, 1); markDirty(); draw();
              }))),
          h("div", { class: "pe-item__body" }, opts.render(item, refresh)));
        wrap.appendChild(d);
      });
      wrap.appendChild(h("button", { type: "button", class: "pe-btn pe-btn--ghost pe-add", onclick: function () {
        arr.push(opts.create()); markDirty(); draw(arr.length - 1);
      } }, "+ " + opts.add));
    }
    draw();
    return wrap;
  }

  /* ---------- tabs ---------- */

  function renderPage(p, m) {
    p.appendChild(group("Browser tab & search results",
      field("Page title", m.meta, "title", { hint: "Shown on the browser tab and in Google results." }),
      field("Search description", m.meta, "description", { rows: 3 }),
      field("Link preview text", m.meta, "share", { rows: 2, hint: "Shown when the link is shared on LinkedIn, WhatsApp, etc." })));
    p.appendChild(group("Logo (top left)",
      row(field("Name", m.brand, "main", { half: true }), field("Grey ending (optional)", m.brand, "suffix", { half: true }))));
    p.appendChild(group("Footer",
      field("Name after ©", m.footer, "name", { hint: "The year updates automatically." })));
  }

  function renderHero(p, m) {
    p.appendChild(group("Intro",
      field("Line above the name", m.hero, "eyebrow"),
      field("Big name", m.hero, "name"),
      h("p", { class: "pe-label" }, "Headline (under the name)"),
      accentFields(m.hero.headline),
      field("Intro paragraph", m.hero, "lede", { rows: 5 })));
    p.appendChild(group("Numbers",
      list(m.hero.stats, {
        add: "Add number",
        open: true,
        title: function (s) { return [s.value, s.label].filter(Boolean).join(" "); },
        create: function () { return { value: "", label: "" }; },
        render: function (s, refresh) {
          return row(
            field("Number", s, "value", { half: true, placeholder: "9+", onchange: refresh }),
            field("Label", s, "label", { half: true, placeholder: "years engineering", onchange: refresh }));
        }
      })));
    p.appendChild(group("Workflow card (right side)",
      field("Card title", m.runlog, "title"),
      list(m.runlog.steps, {
        add: "Add step",
        title: function (s) { return s.name; },
        create: function () { return { name: "", detail: "", warn: false }; },
        render: function (s, refresh) {
          return [
            row(field("Step", s, "name", { half: true, onchange: refresh }), field("Detail", s, "detail", { half: true })),
            check("Show as warning (orange)", s, "warn")
          ];
        }
      })));
  }

  function renderWork(p, m) {
    p.appendChild(headFields(m.work.head, true));
    p.appendChild(group("Projects",
      list(m.work.cases, {
        add: "Add project",
        title: function (c) { return c.title; },
        create: function () { return { tag: "", highlight: false, when: "", title: "", problem: "", bullets: [], stack: "" }; },
        render: function (c, refresh) {
          return [
            field("Title", c, "title", { onchange: refresh }),
            row(field("Tag", c, "tag", { half: true, placeholder: "AI · LLM" }),
                field("Company · years", c, "when", { half: true, placeholder: "Callback · 2024–now" })),
            check("Highlight the tag in teal", c, "highlight"),
            field("Problem (one paragraph)", c, "problem", { rows: 3 }),
            field("What I did (one point per line)", c, "bullets", { list: "lines", rows: 7,
              hint: "Wrap words in `backticks` to show them as code." }),
            field("Tech stack", c, "stack", { placeholder: "Python · FastAPI · PostgreSQL" })
          ];
        }
      })));
  }

  function renderApproach(p, m) {
    p.appendChild(headFields(m.approach.head));
    p.appendChild(group("Principles",
      h("p", { class: "pe-hint" }, "Numbers (01, 02…) are added automatically."),
      list(m.approach.items, {
        add: "Add principle",
        title: function (it, i) { return (i + 1) + ". " + it.title; },
        create: function () { return { title: "", text: "" }; },
        render: function (it, refresh) {
          return [field("Title", it, "title", { onchange: refresh }), field("Text", it, "text", { rows: 3 })];
        }
      })));
  }

  function renderExperience(p, m) {
    p.appendChild(headFields(m.experience.head));
    p.appendChild(group("Timeline",
      list(m.experience.items, {
        add: "Add entry",
        title: function (e) { return [e.role, e.company].filter(Boolean).join(" · "); },
        create: function () { return { when: "", role: "", company: "", where: "", text: "", edu: false }; },
        render: function (e, refresh) {
          return [
            row(field("Role / degree", e, "role", { half: true, onchange: refresh }),
                field("Company / school", e, "company", { half: true, onchange: refresh })),
            row(field("Dates", e, "when", { half: true, placeholder: "Jan 2023 — Nov 2024" }),
                field("Location", e, "where", { half: true, placeholder: "Remote (US)" })),
            field("Description", e, "text", { rows: 3, hint: "Leave empty to hide." }),
            check("Education entry (grey dot)", e, "edu")
          ];
        }
      })));
  }

  function renderSkills(p, m) {
    p.appendChild(headFields(m.skills.head));
    p.appendChild(group("Skill groups",
      list(m.skills.groups, {
        add: "Add group",
        title: function (g) { return g.name; },
        create: function () { return { name: "", featured: false, chips: [] }; },
        render: function (g, refresh) {
          return [
            field("Group name", g, "name", { onchange: refresh }),
            field("Skills (separate with commas)", g, "chips", { list: "comma", rows: 3 }),
            check("Feature this group (teal border)", g, "featured")
          ];
        }
      })));
  }

  function renderContact(p, m) {
    p.appendChild(group("Text",
      field("Small label", m.contact, "label"),
      accentFields(m.contact.headline),
      field("Paragraph", m.contact, "lede", { rows: 3 })));
    p.appendChild(group("Links",
      field("Email", m.contact, "email", { type: "email" }),
      field("LinkedIn URL", m.contact, "linkedin", { hint: "Leave empty to hide the button." }),
      field("GitHub URL", m.contact, "github", { hint: "Leave empty to hide the button." })));
  }

  function renderResume(p) {
    var fileInput = h("input", { type: "file", accept: "application/pdf,.pdf", class: "pe-file" });
    var msg = h("p", { class: "pe-status" });
    var btn = h("button", { type: "button", class: "pe-btn", disabled: true }, "Upload new résumé");
    fileInput.addEventListener("change", function () { btn.disabled = !fileInput.files.length; msg.textContent = ""; });
    btn.addEventListener("click", function () {
      var f = fileInput.files[0];
      if (!f) return;
      if (!/\.pdf$/i.test(f.name)) { msg.textContent = "Please choose a PDF file."; msg.className = "pe-status pe-status--error"; return; }
      if (f.size > 20 * 1024 * 1024) { msg.textContent = "That file is over 20 MB. Please use a smaller PDF."; msg.className = "pe-status pe-status--error"; return; }
      btn.disabled = true;
      msg.textContent = "Uploading…";
      msg.className = "pe-status";
      Promise.all([
        f.arrayBuffer(),
        gh("GET", CFG.resume).then(function (x) { return x.sha; }).catch(function (e) { if (e.status === 404) return null; throw e; })
      ]).then(function (r) {
        var body = { message: "Update résumé PDF (site editor)", content: bytesToB64(new Uint8Array(r[0])), branch: CFG.branch };
        if (r[1]) body.sha = r[1];
        return gh("PUT", CFG.resume, body);
      }).then(function () {
        msg.textContent = "Uploaded ✓ The new résumé is live in about a minute.";
        msg.className = "pe-status pe-status--ok";
        fileInput.value = "";
      }).catch(function (err) {
        msg.textContent = explain(err);
        msg.className = "pe-status pe-status--error";
        btn.disabled = false;
      });
    });
    p.appendChild(group("Résumé PDF",
      h("p", { class: "pe-text" }, "The Download résumé buttons link to ",
        h("a", { href: CFG.resume, target: "_blank", rel: "noopener" }, "the current PDF"),
        ". Uploading replaces it right away; you don't need to click Save & publish."),
      fileInput,
      h("div", { class: "pe-actions pe-actions--start" }, btn),
      msg));
  }

  /* ---------- hook up the trigger ---------- */

  var trigger = document.querySelector(".pe-trigger");
  if (trigger) trigger.addEventListener("click", function () { if (!overlay) askPassword(); });
})();
