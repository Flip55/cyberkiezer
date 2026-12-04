/* Cybersecurity Quickscan: werking. Teksten en gewichten staan in quiz-config.js. */
(function () {
  "use strict";

  /* ---------- Score ---------- */

  function optionsFor(q, cfg) { return q.options || cfg.standardOptions; }

  function compute(answers, cfg) {
    var rows = cfg.questions.map(function (q, order) {
      var opts = optionsFor(q, cfg);
      var a = answers[q.id];
      var pct = (a != null && opts[a]) ? opts[a].pct : 0;
      return { q: q, order: order, pct: pct, points: q.weight * pct, loss: q.weight * (1 - pct) };
    });

    var total = Math.round(rows.reduce(function (s, r) { return s + r.points; }, 0) * 10) / 10;
    var level = cfg.levels.filter(function (l) { return total >= l.min; })[0];

    var domains = cfg.domains.map(function (d) {
      var mine = rows.filter(function (r) { return r.q.domain === d.id; });
      var max = mine.reduce(function (s, r) { return s + r.q.weight; }, 0);
      var got = mine.reduce(function (s, r) { return s + r.points; }, 0);
      return { id: d.id, label: d.label, pct: max ? Math.round(got / max * 100) : 0 };
    });

    var priorities = rows
      .filter(function (r) { return r.loss > 0; })
      .sort(function (a, b) { return (b.loss - a.loss) || (b.q.weight - a.q.weight) || (a.order - b.order); })
      .slice(0, 3)
      .map(function (r) { return r.q; });

    function pctOf(id) { return rows.filter(function (r) { return r.q.id === id; })[0].pct; }
    var insurable = !(pctOf("Q4") < 1 || pctOf("Q2") === 0 || pctOf("Q1") === 0);

    var sector = answers.P3, size = answers.P2, nis2 = null;
    if (cfg.nis2.sectors.indexOf(sector) !== -1) {
      nis2 = cfg.nis2.sizes.indexOf(size) !== -1 ? "direct" : "indirect";
    }

    return { total: total, level: level, domains: domains, priorities: priorities, insurable: insurable, nis2: nis2 };
  }

  /* ---------- Matching ---------- */

  var LEVEL_KEY = { low: "low", mid: "mid", good: "good" };

  function match(answers, cfg, data) {
    var W = data.weights;
    var lost = cfg.questions.map(function (q) {
      var opts = optionsFor(q, cfg);
      var a = answers[q.id];
      var pct = (a != null && opts[a]) ? opts[a].pct : 0;
      return { q: q, loss: q.weight * (1 - pct) };
    }).filter(function (r) { return r.loss > 0 && r.q.cap; })
      .sort(function (a, b) { return (b.loss - a.loss) || (b.q.weight - a.q.weight); });
    var lossSum = lost.reduce(function (s, r) { return s + r.loss; }, 0);
    var level = LEVEL_KEY[compute(answers, cfg).level.id];
    var sme = answers.P2 !== "250+";
    var wantsIt = answers.P4 === "self";

    return data.providers.map(function (p) {
      var capKeys = Object.keys(p.caps);
      var coverage = lossSum
        ? lost.reduce(function (s, r) { return s + r.loss * (p.caps[r.q.cap] || 0); }, 0) / lossSum
        : capKeys.reduce(function (s, k) { return s + p.caps[k]; }, 0) / capKeys.length;
      var levelFit = p.levels.length ? (p.levels.indexOf(level) !== -1 ? 1 : 0) : 0.5;
      var sectorFit = p.sectors.length ? (p.sectors.indexOf(answers.P3) !== -1 ? 1 : 0.3) : 0.5;
      var vlaioFit = (p.vlaio && sme) ? 1 : 0;
      var kindFit = wantsIt ? (p.kind === "it" ? 1 : 0.5) : (p.kind === "advies" ? 1 : 0.6);
      var score = W.coverage * coverage + W.level * levelFit + W.sector * sectorFit + W.vlaio * vlaioFit + W.kind * kindFit;
      var top = lost.slice(0, 3);
      return {
        provider: p,
        pct: Math.round(score),
        covered: top.filter(function (r) { return p.caps[r.q.cap] === 1; }).map(function (r) { return r.q.short; }),
        partly: top.filter(function (r) { return p.caps[r.q.cap] === 0.5; }).map(function (r) { return r.q.short; }),
        missing: top.filter(function (r) { return !p.caps[r.q.cap]; }).map(function (r) { return r.q.short; }),
        noGaps: !lossSum,
        levelFit: levelFit === 1,
        sectorFit: sectorFit === 1,
        vlaioFit: vlaioFit === 1,
        kindFit: kindFit === 1
      };
    }).sort(function (a, b) { return (b.pct - a.pct) || (a.provider.name < b.provider.name ? -1 : 1); }).slice(0, 3);
  }

  if (typeof module !== "undefined") { module.exports = { compute: compute, match: match }; }
  if (typeof document === "undefined") { return; }

  /* ---------- Opslag ---------- */

  var cfg = window.QUIZ_CONFIG;
  var root = document.getElementById("quiz");
  if (!cfg || !root) { return; }

  var steps = cfg.profile.concat(cfg.questions);
  var state = { i: -1, answers: {} };

  function load() {
    try {
      var saved = JSON.parse(localStorage.getItem(cfg.storageKey));
      if (saved && typeof saved.i === "number" && saved.answers) { state = saved; }
    } catch (e) { /* geen opslag beschikbaar: de quiz werkt zonder */ }
  }
  function save() {
    try { localStorage.setItem(cfg.storageKey, JSON.stringify(state)); } catch (e) { /* idem */ }
  }
  /* ---------- Meten ---------- */

  /*
   * Zet een gebeurtenis in de dataLayer van Google Tag Manager.
   * Er gaan nooit naam, e-mailadres, telefoonnummer of bedrijfsnaam mee.
   */
  function track(event, params) {
    var data = { event: event };
    Object.keys(params || {}).forEach(function (k) { data[k] = params[k]; });
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(data);
  }

  function stepInfo(i) {
    var step = steps[i];
    return {
      question_id: step.id,
      question_number: i + 1,
      question_total: steps.length,
      question_text: step.text,
      question_type: step.weight != null ? "score" : "profiel"
    };
  }

  function answerLabel(step, value) {
    if (step.weight == null || step.type === "dropdown") {
      var hit = step.options.filter(function (o) { return o.id === value; })[0];
      return hit ? hit.label : String(value);
    }
    var opts = step.options || cfg.standardOptions;
    return opts[value] ? opts[value].label : String(value);
  }

  function resultInfo() {
    var r = compute(state.answers, cfg);
    var best = matchesNow()[0];
    function label(id) { var st = steps.filter(function (x) { return x.id === id; })[0]; return st && state.answers[id] != null ? answerLabel(st, state.answers[id]) : ""; }
    return {
      score: Math.round(r.total * 10) / 10,
      level: r.level.label,
      company_size: label("P2"),
      sector: label("P3"),
      it_setup: label("P4"),
      best_match_pct: best ? best.pct : null
    };
  }

  function reset() {
    /* Contactgegevens blijven: wie opnieuw begint, hoeft ze geen tweede keer in te vullen. */
    state = { i: -1, answers: {}, contact: state.contact };
    try { localStorage.removeItem(cfg.storageKey); } catch (e) { /* idem */ }
  }

  /* ---------- Hulpjes ---------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text != null) { n.textContent = text; }
    return n;
  }
  function comma(n) { return n.toFixed(1).replace(".", ","); }
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function go(i) {
    state.i = i;
    save();
    render();
    root.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    root.focus({ preventScroll: true });
  }

  /* ---------- Schermen ---------- */

  function renderStart() {
    var box = el("div", "quiz-start");
    box.appendChild(el("h2", null, cfg.start.title));
    box.appendChild(el("p", "lead", cfg.start.subtitle));
    var hasProgress = Object.keys(state.answers).length > 0;
    var b = el("button", "btn primary big", hasProgress ? cfg.start.resume : cfg.start.button);
    b.type = "button";
    b.onclick = function () {
      var next = 0;
      while (next < steps.length && state.answers[steps[next].id] != null) { next++; }
      track(hasProgress ? "quiz_resume" : "quiz_start", { question_total: steps.length });
      go(hasProgress ? Math.min(next, steps.length) : 0);
    };
    box.appendChild(b);
    box.appendChild(el("p", "quiz-note", cfg.start.note));
    return box;
  }

  function renderQuestion() {
    var step = steps[state.i];
    var box = el("div", "quiz-card");

    var bar = el("div", "quiz-progress");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(steps.length));
    bar.setAttribute("aria-valuenow", String(state.i));
    var fill = el("i");
    fill.style.width = (state.i / steps.length * 100) + "%";
    bar.appendChild(fill);
    box.appendChild(bar);

    box.appendChild(el("p", "quiz-count",
      cfg.labels.progress.replace("{n}", state.i + 1).replace("{total}", steps.length)));
    box.appendChild(el("h2", "quiz-question", step.text));

    var det = el("details", "quiz-explain");
    det.appendChild(el("summary", null, cfg.labels.explain));
    det.appendChild(el("p", null, step.explain));
    box.appendChild(det);

    var current = state.answers[step.id];
    function answer(value) {
      var changed = state.answers[step.id] != null && state.answers[step.id] !== value;
      state.answers[step.id] = value;
      save();
      var info = stepInfo(state.i);
      info.answer_text = answerLabel(step, value);
      info.answer_changed = changed;
      track("quiz_answer", info);
      setTimeout(function () { go(state.i + 1); }, reduced ? 0 : 220);
    }

    if (step.type === "dropdown") {
      var sel = el("select", "quiz-select");
      sel.setAttribute("aria-label", step.text);
      var first = el("option", null, cfg.labels.choose);
      first.value = ""; first.disabled = true; first.selected = current == null;
      sel.appendChild(first);
      step.options.forEach(function (o) {
        var op = el("option", null, o.label);
        op.value = o.id; op.selected = current === o.id;
        sel.appendChild(op);
      });
      sel.onchange = function () { answer(sel.value); };
      box.appendChild(sel);
    } else {
      var list = el("div", "quiz-options");
      var opts = step.options || cfg.standardOptions;
      opts.forEach(function (o, idx) {
        var value = step.weight != null ? idx : o.id;
        var b = el("button", "quiz-option" + (current === value ? " selected" : ""), o.label);
        b.type = "button";
        b.setAttribute("aria-pressed", current === value ? "true" : "false");
        b.onclick = function () {
          Array.prototype.forEach.call(list.children, function (c) { c.classList.remove("selected"); });
          b.classList.add("selected");
          answer(value);
        };
        list.appendChild(b);
      });
      box.appendChild(list);
    }

    var nav = el("div", "quiz-nav");
    var prev = el("button", "btn ghost", cfg.labels.previous);
    prev.type = "button";
    prev.onclick = function () { track("quiz_back", stepInfo(state.i)); go(state.i - 1); };
    nav.appendChild(prev);
    if (current != null) {
      var next = el("button", "btn", cfg.labels.next);
      next.type = "button";
      next.onclick = function () { go(state.i + 1); };
      nav.appendChild(next);
    }
    box.appendChild(nav);
    return box;
  }

  function gauge(result) {
    var wrap = el("div", "gauge level-" + result.level.color);
    var len = Math.PI * 80; /* halve cirkel, straal 80 */
    wrap.innerHTML =
      '<svg viewBox="0 0 200 112" role="img" aria-label="">' +
      '<path class="gauge-track" d="M20 100 A80 80 0 0 1 180 100" />' +
      '<path class="gauge-fill" d="M20 100 A80 80 0 0 1 180 100" stroke-dasharray="' + len + '" stroke-dashoffset="' + len + '" />' +
      "</svg>";
    wrap.querySelector("svg").setAttribute("aria-label", comma(result.total) + " " + cfg.labels.outOf);
    var num = el("div", "gauge-num");
    var big = el("strong", null, reduced ? comma(result.total) : "0,0");
    num.appendChild(big);
    num.appendChild(el("span", null, cfg.labels.outOf));
    wrap.appendChild(num);

    var arc = wrap.querySelector(".gauge-fill");
    var target = len * (1 - result.total / 10);
    if (reduced) {
      arc.style.strokeDashoffset = target;
    } else {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { arc.style.strokeDashoffset = target; });
      });
      var t0 = null, dur = 900;
      var tick = function (t) {
        if (t0 === null) { t0 = t; }
        var p = Math.min(1, (t - t0) / dur);
        big.textContent = comma(result.total * (1 - Math.pow(1 - p, 3)));
        if (p < 1) { requestAnimationFrame(tick); }
      };
      requestAnimationFrame(tick);
    }
    return wrap;
  }

  function labelOf(step, value) {
    var opts = step.options || cfg.standardOptions;
    if (value == null) { return ""; }
    if (step.weight != null) { return opts[value] ? opts[value].label : ""; }
    var hit = opts.filter(function (o) { return o.id === value; })[0];
    return hit ? hit.label : "";
  }

  function leadPayload(r, values, optIn) {
    var data = {};
    Object.keys(cfg.lead.extraFields || {}).forEach(function (k) { data[k] = cfg.lead.extraFields[k]; });
    data.naam = values.name;
    data.email = values.email;
    data.telefoon = values.phone;
    data.bedrijf = values.company;
    data.toestemming = optIn ? "ja" : "nee";
    data.score = comma(r.total);
    data.niveau = r.level.label;
    data.prioriteiten = r.priorities.map(function (q) { return q.id; }).join(", ");
    data.verzekerbaar = r.insurable ? "ja" : "nee";
    data.nis2 = r.nis2 || "geen";
    steps.forEach(function (s) { data[s.id] = labelOf(s, state.answers[s.id]); });
    data.matches = matchesNow().map(function (m) { return m.provider.name + " (" + m.pct + "%)"; }).join("; ");
    data.pagina = location.href;
    return data;
  }

  /*
   * Formulier met contactgegevens. Twee vormen:
   *  - gate: voor de score. Naam, e-mail en bedrijf zijn verplicht; het vinkje voor een
   *    kennismaking is vrij en staat uit. Met vinkje komt het telefoonnummer erbij.
   *  - anders: op de resultaatpagina, voor wie het vinkje nog niet zette.
   */
  function renderLead(r, gate) {
    var L = cfg.lead, G = cfg.gate;
    var known = state.contact || {};
    var box = el("section", gate ? "lead gate" : "lead");
    box.id = "lead";
    var found = matchesNow();
    function fill(t) { return t.replace("{n}", found.length).replace("{pct}", found.length ? found[0].pct : ""); }
    box.appendChild(el(gate ? "h2" : "h3", null, gate ? G.title : L.title));
    box.appendChild(el("p", null, fill(gate ? G.intro : (found.length ? L.introMatches : L.intro))));
    var points = gate ? G.points : L.points;
    if (points) {
      var pts = el("ul", "lead-points");
      points.forEach(function (t) { pts.appendChild(el("li", null, t)); });
      box.appendChild(pts);
    }

    var form = el("form", "lead-form");
    var inputs = {}, wraps = {};
    [["name", "text", "name"], ["email", "email", "email"], ["company", "text", "organization"], ["phone", "tel", "tel"]]
      .forEach(function (f) {
        var wrap = el("label", "field");
        wrap.appendChild(el("span", null, L.fields[f[0]]));
        var input = el("input");
        input.type = f[1]; input.name = f[0]; input.required = true;
        input.value = known[f[0]] || "";
        input.setAttribute("autocomplete", f[2]);
        wrap.appendChild(input);
        inputs[f[0]] = input; wraps[f[0]] = wrap;
        form.appendChild(wrap);
      });

    /* Verborgen veld tegen spamrobots: mensen laten het leeg. */
    var trap = el("input", "trap");
    trap.type = "text"; trap.name = "website"; trap.tabIndex = -1;
    trap.setAttribute("autocomplete", "off");
    trap.setAttribute("aria-hidden", "true");
    form.appendChild(trap);

    var consent = el("label", "consent");
    var check = el("input");
    check.type = "checkbox"; check.required = !gate;
    consent.appendChild(check);
    var ctext = el("span");
    ctext.appendChild(el("strong", null, L.consent));
    ctext.appendChild(el("small", null, gate ? G.consentNote : L.consentNote));
    consent.appendChild(ctext);

    /* Zonder keuzevakje (gate.optIn uit) gaat elke aanvraag naar de specialisten en is alles verplicht. */
    var always = gate && G.optIn === false;
    if (always) { check.checked = true; }
    function syncPhone() {
      var on = !gate || check.checked;
      wraps.phone.hidden = !on;
      inputs.phone.required = on;
      consent.classList.toggle("is-on", check.checked);
    }
    if (always) { /* geen vakje */ }
    else if (gate) { form.insertBefore(consent, wraps.phone); } else { form.appendChild(consent); }
    check.onchange = syncPhone;
    syncPhone();

    var submit = el("button", "btn primary big", gate ? G.submit : L.submit);
    submit.type = "submit";
    form.appendChild(submit);

    var status = el("p", "lead-status");
    status.setAttribute("role", "status");
    form.appendChild(status);
    if (gate && G.privacy) { form.insertBefore(el("p", always ? "gate-notice" : "gate-privacy", G.privacy), submit); }

    /* Welke velden ingevuld raken, zonder de inhoud: zo zie je waar mensen in het formulier stoppen. */
    var started = false;
    Object.keys(inputs).forEach(function (k) {
      inputs[k].addEventListener("focus", function () {
        if (!started) { started = true; track("lead_form_start", { form_field: k }); }
      });
      inputs[k].addEventListener("change", function () {
        if (inputs[k].value.trim()) { track("lead_form_field", { form_field: k }); }
      });
    });

    form.onsubmit = function (e) {
      e.preventDefault();
      if (trap.value) { return; }
      track("lead_form_submit", resultInfo());
      submit.disabled = true;
      status.className = "lead-status";
      status.textContent = L.sending;
      var values = {};
      Object.keys(inputs).forEach(function (k) { values[k] = inputs[k].value.trim(); });
      var optIn = check.checked;
      if (!optIn) { values.phone = ""; }
      function remember(sent) {
        state.contact = { name: values.name, email: values.email, company: values.company, phone: values.phone, optIn: optIn, sent: sent };
        save();
      }
      fetch(L.endpoint, {
        method: "POST",
        headers: { "Content-Type": L.contentType || "application/json", "Accept": "application/json" },
        body: JSON.stringify(leadPayload(r, values, optIn))
      }).then(function (res) {
        if (!res.ok) { throw new Error("HTTP " + res.status); }
        return res.json().catch(function () { return {}; });
      }).then(function (body) {
        /* De ontvanger kan een fout melden met status 200 (Google Apps Script doet dat). */
        if (body && body.ok === false) { throw new Error(body.error || "geweigerd"); }
        remember(true);
        var done = resultInfo();
        done.email_domain_type = /@(gmail|hotmail|outlook|telenet|skynet|yahoo|live|icloud|proximus)\./i.test(values.email) ? "privé" : "zakelijk";
        track("lead_submitted", done);
        render();
        root.focus({ preventScroll: true });
        root.scrollIntoView({ block: "start" });
      }).catch(function () {
        /* Zonder vinkje houden we niemand tegen: de score komt er altijd. */
        if (gate && !optIn) { remember(false); render(); root.scrollIntoView({ block: "start" }); return; }
        track("lead_form_error", { error_type: "versturen mislukt" });
        submit.disabled = false;
        status.className = "lead-status is-error";
        status.textContent = L.error;
      });
    };

    box.appendChild(form);
    return box;
  }

  function renderLeadDone() {
    var box = el("section", "lead");
    box.id = "lead";
    box.appendChild(el("h3", null, cfg.lead.doneTitle));
    box.appendChild(el("p", "lead-done", cfg.lead.success));
    return box;
  }

  function matchesNow() {
    return window.MATCH_DATA ? match(state.answers, cfg, window.MATCH_DATA) : [];
  }

  function renderMatches() {
    var list = matchesNow();
    if (!list.length) { return null; }
    var T = cfg.labels;
    var box = el("section", "matches");
    box.appendChild(el("h3", null, T.matchEyebrow));
    box.appendChild(el("p", "matches-title", T.matchTitle));
    box.appendChild(el("p", "matches-intro", T.matchIntro));
    list.forEach(function (m, idx) {
      var card = el("article", "match");
      var top = el("div", "match-top");
      top.appendChild(el("span", "match-pct", T.matchPct.replace("{n}", m.pct)));
      top.appendChild(el("span", "match-meta", m.provider.region));
      card.appendChild(top);
      card.appendChild(el("h4", null, T.matchSpecialist.replace("{n}", idx + 1) + ": " + m.provider.label));
      var ul = el("ul");
      function line(cls, text) { ul.appendChild(el("li", cls, text)); }
      if (m.noGaps) { line(null, T.matchAll); }
      if (m.covered.length) { line(null, T.matchCovered.replace("{items}", m.covered.join(", "))); }
      if (m.partly.length) { line("partly", T.matchPartly.replace("{items}", m.partly.join(", "))); }
      if (m.missing.length) { line("miss", T.matchMissing.replace("{items}", m.missing.join(", "))); }
      if (m.levelFit) { line(null, T.matchLevel); }
      if (m.sectorFit) { line(null, T.matchSector); }
      if (m.vlaioFit) { line(null, T.matchVlaio); }
      if (m.kindFit) { line(null, m.provider.kind === "it" ? T.matchKindIt : T.matchKindAdvies); }
      card.appendChild(ul);
      box.appendChild(card);
    });
    var how = el("details", "match-how");
    how.appendChild(el("summary", null, T.matchHow));
    how.appendChild(el("p", null, T.matchHowText));
    box.appendChild(how);
    return box;
  }

  function renderResult() {
    var r = compute(state.answers, cfg);
    var box = el("div", "quiz-result");

    var head = el("div", "result-head");
    var left = el("div", "result-score");
    left.appendChild(el("h2", null, cfg.labels.resultTitle));
    left.appendChild(gauge(r));
    head.appendChild(left);
    var right = el("div", "result-level");
    right.appendChild(el("span", "badge level-" + r.level.color, r.level.label));
    right.appendChild(el("p", null, r.level.text));
    head.appendChild(right);
    box.appendChild(head);

    var leadOn = cfg.lead && cfg.lead.endpoint;
    var leadBox = !leadOn ? null : ((state.contact && state.contact.optIn) ? renderLeadDone() : renderLead(r, false));
    if (leadBox) { box.appendChild(leadBox); }

    var dom = el("section", "result-block");
    dom.appendChild(el("h3", null, cfg.labels.domainsTitle));
    r.domains.forEach(function (d) {
      var row = el("div", "bar-row");
      row.appendChild(el("span", "bar-label", d.label));
      var track = el("div", "bar-track");
      var fill = el("i");
      fill.style.width = (reduced ? d.pct : 0) + "%";
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("span", "bar-val", d.pct + "%"));
      dom.appendChild(row);
      if (!reduced) { requestAnimationFrame(function () { requestAnimationFrame(function () { fill.style.width = d.pct + "%"; }); }); }
    });
    box.appendChild(dom);

    var pri = el("section", "result-block");
    pri.appendChild(el("h3", null, cfg.labels.prioritiesTitle));
    if (r.priorities.length) {
      var ol = el("ol", "priorities");
      r.priorities.forEach(function (q) { ol.appendChild(el("li", null, q.tip)); });
      pri.appendChild(ol);
    } else {
      pri.appendChild(el("p", null, cfg.labels.noPriorities));
    }
    box.appendChild(pri);

    var notes = el("div", "result-notes");
    var ins = el("section", "note " + (r.insurable ? "note-ok" : "note-warn"));
    ins.appendChild(el("h3", null, cfg.labels.insuranceTitle));
    ins.appendChild(el("p", null, r.insurable ? cfg.insurance.ok : cfg.insurance.warning));
    notes.appendChild(ins);
    if (r.nis2) {
      var n2 = el("section", "note note-info");
      n2.appendChild(el("h3", null, cfg.labels.nis2Title));
      n2.appendChild(el("p", null, cfg.nis2[r.nis2]));
      notes.appendChild(n2);
    }
    box.appendChild(notes);

    var matchBox = renderMatches();
    if (matchBox) { box.appendChild(matchBox); }

    var actions = el("div", "result-actions");
    var cta = el("a", "btn primary big", cfg.cta.label);
    if (leadOn) {
      cta.href = "#lead";
      cta.onclick = function (e) {
        e.preventDefault();
        leadBox.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
        var first = leadBox.querySelector("input");
        if (first) { first.focus({ preventScroll: true }); }
      };
    } else {
      cta.href = cfg.cta.url;
    }
    if (!(state.contact && state.contact.optIn)) { actions.appendChild(cta); }
    var again = el("button", "btn ghost", cfg.labels.restart);
    again.type = "button";
    again.onclick = function () { track("quiz_restart", resultInfo()); reset(); go(-1); };
    actions.appendChild(again);
    box.appendChild(actions);

    box.appendChild(el("p", "disclaimer", cfg.labels.disclaimer));
    return box;
  }

  var firstRender = true;
  function render() {
    /* resumed: het scherm komt uit een eerder bezoek, niet uit een klik in deze sessie. */
    var resumed = firstRender;
    firstRender = false;
    root.innerHTML = "";
    root.className = "quiz";
    if (state.i < 0) { root.appendChild(renderStart()); }
    else if (state.i >= steps.length) {
      var gated = cfg.gate && cfg.lead && cfg.lead.endpoint && !state.contact;
      root.classList.add("is-result");
      root.appendChild(gated ? renderLead(compute(state.answers, cfg), true) : renderResult());
      var info = resultInfo();
      info.resumed = resumed;
      if (gated && !resumed && !state.completed) { state.completed = true; save(); track("quiz_complete", info); }
      track(gated ? "lead_form_view" : "quiz_result_view", info);
    }
    else {
      root.appendChild(renderQuestion());
      var q = stepInfo(state.i);
      q.resumed = resumed;
      track("quiz_question_view", q);
    }
  }

  load();
  if (state.i > steps.length) { state.i = steps.length; }
  root.setAttribute("tabindex", "-1");
  render();
})();
