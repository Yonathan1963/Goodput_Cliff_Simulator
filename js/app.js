/* Goodput Cliff Simulator: controls, charts and playback. No dependencies. */
"use strict";
(function () {
const E = window.ENGINE, TX = window.TEXT, EX = window.EXPERIMENTS, D = E.DEFAULTS;
const $ = id => document.getElementById(id);
const SLO = 0.98, QUALITY = 95, KV = 160e3;           /* targets of the study check, KV bytes per token */
const STEPS = {
  batch: [8, 16, 32, 48, 64, 96, 128, 192, 256, 384, 512],
  queue: [0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64, 128, 256],
  prompt: [100, 250, 500, 750, 1000, 1250, 1500, 2000, 3000, 4000, 6000, 8000],
  output: [50, 80, 100, 120, 150, 200, 250, 300, 400, 500, 750, 1000],
  ttft: [0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10],
  tpot: [15, 20, 25, 30, 35, 40, 50, 60, 80, 100, 150]
};
const RANGE = { load: [0.5, 40, 0.1], cache: [0, 90, 5], quality: [50, 100, 1], price: [1, 100, 1], fixed: [2, 40, 1], perSeq: [0.02, 0.6, 0.01], prefill: [0, 0.1, 0.005], seed: [1, 20, 1] };
const MAIN = ["load", "batch", "queue", "prompt", "output", "tail", "ttft", "tpot", "quality"], MORE = ["price", "cache", "fixed", "perSeq", "prefill", "seed"];

let lang = "en", view = "cliff", P = Object.assign({}, D), A = null, exp = null, answered = null, better = false;
const doneExps = {}, rep = { load: 24, peak: 1.5, lost: "one" };
let cur = null, sweepA = null, sweepNow = null, xMax = 14;
const t = () => TX[lang];

/* ---------- numbers ---------- */
const F = {
  n: (x, d) => isFinite(x) ? x.toLocaleString(lang === "de" ? "de-DE" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–",
  nice: x => x.toLocaleString(lang === "de" ? "de-DE" : "en-US", { maximumFractionDigits: 3 }),
  pct: x => { const v = x * 100; return (v > 0 && v < 0.5 ? "<" + (lang === "de" ? " " : "") + "1" : v < 99.95 && v > 99.5 ? F.n(v, 1) : F.n(v, 0)) + (lang === "de" ? " %" : "%"); },
  usd: (x, d = 2) => lang === "de" ? F.n(x, d) + " $" : "$" + F.n(x, d),
  sec: x => x >= 120 ? F.n(x / 60, 1) + " min" : F.n(x, x >= 10 ? 0 : 1) + " s",
  cost: x => !isFinite(x) ? t().never : x >= 100 ? F.usd(x, 0) : F.usd(x)
};
const show = (k, v) => {
  const u = t().U;
  switch (k) {
    case "load": return F.n(v, 1) + " " + u.rps;
    case "batch": return F.nice(v) + " " + u.req;
    case "queue": return v ? F.nice(v) + " " + u.waiting : u.none;
    case "prompt": case "output": return F.nice(v) + " " + u.tokens;
    case "ttft": return F.nice(v) + " s";
    case "tpot": case "fixed": case "perSeq": case "prefill": return F.nice(v) + " ms";
    case "quality": case "cache": return F.n(v, 0) + (lang === "de" ? " %" : "%");
    case "price": return F.usd(v, 0);
    default: return String(v);
  }
};

/* ---------- runs, cached ---------- */
const cache = new Map();
function run(p, samples) {
  const key = JSON.stringify([samples ? 1 : 0, p]);
  let r = cache.get(key);
  if (!r) { if (cache.size > 1500) cache.clear(); r = E.run(p, samples); cache.set(key, r); }
  return r;
}
function range(p) { return Math.min(40, Math.max(14, 2 * Math.ceil(Math.max(E.capacity(p) * 1.3, p.load * 1.08) / 2))); }
/* The curve is calculated point by point between two frames, so the sliders stay smooth */
let job = 0;
function sweep(p, max, then) {
  const loads = [], step = max > 24 ? 1 : 0.5;
  for (let x = 1; x <= max + 1e-9; x += step) loads.push(x);
  const base = Object.assign({}, p, { quality: 100, price: 1 }), out = [];
  return { loads, base, out, then, next() { const l = loads[out.length], r = run(Object.assign({}, base, { load: l })); out.push({ load: l, done: r.done, goodput: r.goodput, share: r.share, tokens: r.tokens, rejected: r.rejectedShare }); return out.length < loads.length; } };
}
function work(list) {
  const id = ++job;
  (function slice() {
    if (id !== job) return;
    const end = performance.now() + 14;
    while (list.length && performance.now() < end) if (!list[0].next()) { const s = list.shift(); s.then(s.out); }
    if (list.length) setTimeout(slice, 0);
  })();
}
const safeLoad = s => { let x = 0; for (const q of s) { if (q.share < SLO || q.rejected > 0.02) break; x = q.load; } return x; };

/* ---------- controls ---------- */
const changed = k => P[k] !== D[k];
function control(k) {
  const L = t().L[k];
  let body;
  if (k === "tail") body = `<div class="opts">` + [1, 0].map(v => `<button data-k="tail" data-v="${v}" aria-pressed="${P.tail === v}">${t().tails[v]}</button>`).join("") + `</div>`;
  else {
    const s = STEPS[k], r = RANGE[k];
    const [min, max, step, val] = s ? [0, s.length - 1, 1, nearest(s, P[k])] : [r[0], r[1], r[2], P[k]];
    body = `<input type="range" id="c-${k}" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${val}" aria-valuetext="${show(k, P[k])}">`;
    if (k === "quality") body += `<div class="opts">` + t().formats.map(([n, q], i) => `<button data-k="quality" data-v="${q}" data-f="${i}" aria-pressed="${fmt === i && P.quality === q}">${n}</button>`).join("") + `</div>`;
  }
  return `<div class="ctl${changed(k) ? " changed" : ""}${k === "load" && view === "replicas" ? " off" : ""}" id="ctl-${k}"><div class="row"><label for="c-${k}">${L}</label>${k === "tail" ? "" : `<output id="o-${k}">${show(k, P[k])}</output>`}</div>${body}</div>`;
}
let fmt = 0;                                          /* chosen number format, only a shortcut for the quality value */
const nearest = (s, v) => s.reduce((b, x, i) => Math.abs(x - v) < Math.abs(s[b] - v) ? i : b, 0);
function renderControls() {
  $("controls").innerHTML = MAIN.map(control).join("");
  $("controls2").innerHTML = MORE.map(control).join("");
  if (view === "replicas") $("c-load").disabled = true;
}
function syncControls() {                             /* update values without replacing the slider in use */
  for (const k of MAIN.concat(MORE)) {
    $("ctl-" + k).classList.toggle("changed", changed(k));
    if (k === "tail") { document.querySelectorAll('[data-k="tail"]').forEach(b => b.setAttribute("aria-pressed", String(P.tail === +b.dataset.v))); continue; }
    const i = $("c-" + k); i.value = STEPS[k] ? nearest(STEPS[k], P[k]) : P[k];
    $("o-" + k).textContent = show(k, P[k]); i.setAttribute("aria-valuetext", show(k, P[k]));
  }
  document.querySelectorAll("[data-f]").forEach(b => b.setAttribute("aria-pressed", String(fmt === +b.dataset.f && P.quality === +b.dataset.v)));
}
function set(k, v) {
  P[k] = v; exp = null; answered = null; better = false;
  syncControls(); renderExps(); update();
}
$("left").addEventListener("input", e => {
  const k = e.target.dataset.k; if (!k) return;
  const v = STEPS[k] ? STEPS[k][+e.target.value] : +e.target.value;
  if (k === "quality") fmt = -1;
  set(k, v);
});
$("left").addEventListener("click", e => {
  const b = e.target.closest("button[data-k]"); if (!b) return;
  if (b.dataset.f) fmt = +b.dataset.f;
  set(b.dataset.k, +b.dataset.v);
});

/* ---------- experiments ---------- */
function renderExps() {
  $("exps").innerHTML = EX.map(x => `<button data-x="${x.id}" aria-pressed="${exp === x.id}" class="${doneExps[x.id] ? "done" : ""}">${t().exps[x.id].name}</button>`).join("");
  const q = $("question"); q.hidden = !exp; if (!exp) return;
  const x = EX.find(y => y.id === exp), c = t().exps[exp];
  let h = `<p>${c.q}</p>`;
  if (answered === null) h += `<div class="opts">` + c.o.map((o, i) => `<button data-a="${i}">${o}</button>`).join("") + `<button data-a="-1">${t().showMe}</button></div>`;
  else {
    const a = run(A, false), b = run(P, false);
    if (answered >= 0 && !better) h += `<p><span class="${answered === x.right ? "right" : "wrong"}">${answered === x.right ? "✓ " + t().right : "✗ " + t().wrong}</span> ${t().answer} ${c.o[answered]}</p>`;
    h += `<p>${better ? c.a2(a, b, F) : c.a(a, b, F)}</p><p class="hint">${t().before} ${t().learn} ${c.ref}</p>`;
    h += `<div class="opts">${x.better && !better ? `<button class="primary" data-better="1">${c.more}</button>` : ""}<button data-close="1">${t().closeQ}</button></div>`;
  }
  q.innerHTML = h;
}
function startExp(id) {
  const x = EX.find(y => y.id === id);
  exp = id; answered = null; better = false; A = null; fmt = 0; P = Object.assign({}, D, x.before);
  syncControls(); renderExps(); update();
}
$("exps").addEventListener("click", e => { const b = e.target.closest("[data-x]"); if (b) startExp(b.dataset.x); });
$("question").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const x = EX.find(y => y.id === exp);
  if (b.dataset.a !== undefined) {
    answered = +b.dataset.a; doneExps[exp] = true;
    A = Object.assign({}, D, x.before); P = Object.assign({}, D, x.after); fmt = P.quality === 91 ? 2 : 0;
  } else if (b.dataset.better) { better = true; P = Object.assign({}, D, x.better); fmt = 1; }
  else { exp = null; answered = null; }
  syncControls(); renderExps(); update();
});

/* ---------- main chart ---------- */
const line = (pts, x, y, k) => pts.map((q, i) => (i ? "L" : "M") + x(q.load).toFixed(1) + " " + y(q[k]).toFixed(1)).join("");
let geo = null;
function renderChart() {
  const box = $("chart"), w = Math.max(300, box.clientWidth), h = w < 520 ? 250 : 300, m = { l: 34, r: 14, t: 22, b: 40 };
  const all = [sweepNow, A && sweepA].filter(Boolean), T = t();
  let top = cur.done; for (const s of all) for (const q of s) top = Math.max(top, q.done);
  top = Math.max(4, 2 * Math.ceil(top * 1.06 / 2));
  const x = v => m.l + v / xMax * (w - m.l - m.r), y = v => h - m.b - v / top * (h - m.t - m.b);
  const every = xMax > 24 ? 5 : xMax > 14 && w < 520 ? 4 : 2, yEvery = top > 24 ? 10 : top > 12 ? 4 : 2;
  let s = "";
  if (sweepNow) {
    const safe = safeLoad(sweepNow), edge = x(safe);
    if (safe) s += `<rect x="${x(0)}" y="${m.t}" width="${edge - x(0)}" height="${h - m.t - m.b}" fill="var(--okBg)"/>`;
    s += `<rect x="${edge}" y="${m.t}" width="${x(xMax) - edge}" height="${h - m.t - m.b}" fill="var(--badBg)"/>`;
    s += safe ? `<text x="${Math.max(edge - 6, x(0) + 92)}" y="${m.t - 7}" text-anchor="end">${T.safeUp(F.nice(safe))}</text>` : `<text x="${x(0)}" y="${m.t - 7}">${T.noSafe}</text>`;
  }
  for (let v = 0; v <= top; v += yEvery) s += `<line x1="${x(0)}" x2="${x(xMax)}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${m.l - 7}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  for (let v = 0; v <= xMax; v += every) s += `<text x="${x(v)}" y="${h - m.b + 17}" text-anchor="middle">${v}</text>`;
  s += `<text x="${x(xMax)}" y="${h - 5}" text-anchor="end">${T.offered}, ${T.U.rps}</text>`;
  const path = (pts, k, c, dash) => `<path d="${line(pts, x, y, k)}" fill="none" stroke="var(--${c})" stroke-width="${dash ? 2 : 2.5}" stroke-linejoin="round" ${dash ? 'stroke-dasharray="5 4" opacity=".75"' : ""}/>`;
  if (A && sweepA) s += path(sweepA, "done", "grey", 1) + path(sweepA, "goodput", "green", 1);
  if (sweepNow) s += path(sweepNow, "done", "grey") + path(sweepNow, "goodput", "green");
  const cx = x(P.load), dot = (v, c) => `<circle cx="${cx}" cy="${y(v)}" r="6" fill="var(--${c})" stroke="var(--bg)" stroke-width="2"/>`;
  s += `<line x1="${cx}" x2="${cx}" y1="${m.t}" y2="${y(0)}" stroke="var(--ink)" stroke-dasharray="2 3"/>` + dot(cur.done, "grey") + dot(cur.goodput, "green");
  s += `<text class="strong" x="${Math.min(cx, w - 60)}" y="${h - 5}" text-anchor="${cx > 60 ? "middle" : "start"}">${cx < w - 170 ? T.now + ": " + F.nice(P.load) : ""}</text>`;
  s += `<g id="hover"></g>`;
  box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" height="${h}" role="img" aria-label="${T.chartTitle}">${s}</svg><div class="tip" hidden></div>`;
  geo = { x, y, w, h, m };
  const k = (c, d) => `<svg viewBox="0 0 24 8"><line x1="0" x2="24" y1="4" y2="4" stroke="var(--${c})" stroke-width="2.5" ${d ? 'stroke-dasharray="5 4"' : ""}/></svg>`;
  $("legend").innerHTML = `<span>${k("grey")}${T.completed}</span><span>${k("green")}${T.goodput}</span>` + (A ? `<span>${k("grey", 1)}${T.completedA}</span><span>${k("green", 1)}${T.goodputA}</span>` : "");
}
const chart = $("chart"); let drag = false;
const loadAt = e => { const b = chart.getBoundingClientRect(), v = (e.clientX - b.left) * geo.w / b.width; return Math.min(xMax, Math.max(0.5, Math.round((v - geo.m.l) / (geo.w - geo.m.l - geo.m.r) * xMax * 10) / 10)); };
function hover(e) {
  if (!sweepNow || !geo) return;
  const l = loadAt(e), q = sweepNow.reduce((b, s) => Math.abs(s.load - l) < Math.abs(b.load - l) ? s : b), T = t(), tip = chart.querySelector(".tip");
  const qa = A && sweepA && sweepA.find(s => s.load === q.load), px = geo.x(q.load);
  chart.querySelector("#hover").innerHTML = `<line x1="${px}" x2="${px}" y1="${geo.m.t}" y2="${geo.y(0)}" stroke="var(--sub)"/>` + ["done", "goodput"].map(k => `<circle cx="${px}" cy="${geo.y(q[k])}" r="4" fill="var(--${k === "done" ? "grey" : "green"})" stroke="var(--bg)" stroke-width="2"/>`).join("");
  const row = (n, k, f) => `<div>${n}: <b>${f(q[k])}</b>${qa ? ` · A <b>${f(qa[k])}</b>` : ""}</div>`;
  tip.innerHTML = `<div><b>${F.nice(q.load)} ${T.U.rps}</b></div>` + row(T.completed, "done", v => F.n(v, 1)) + row(T.goodput, "goodput", v => F.n(v, 1)) + row(T.share, "share", F.pct);
  tip.hidden = false;
  const s = chart.clientWidth / geo.w, at = px * s;
  tip.style.left = (at + 14 + tip.offsetWidth > chart.clientWidth ? Math.max(0, at - 14 - tip.offsetWidth) : at + 14) + "px"; tip.style.top = "30px";
}
chart.addEventListener("pointerdown", e => { drag = true; if (e.pointerType === "mouse") chart.setPointerCapture(e.pointerId); set("load", loadAt(e)); });
chart.addEventListener("pointermove", e => { if (drag) set("load", loadAt(e)); else hover(e); });
for (const n of ["pointerup", "pointercancel"]) chart.addEventListener(n, () => drag = false);
chart.addEventListener("pointerleave", () => { drag = false; const p = chart.querySelector(".tip"); if (p) { p.hidden = true; chart.querySelector("#hover").innerHTML = ""; } });

function renderSweepTable() {
  if (!sweepNow) return; const T = t();
  $("sweeptable").innerHTML = `<table><thead><tr><th>${T.offered}, ${T.U.rps}</th><th>${T.rows.tokens}</th><th>${T.completed}</th><th>${T.goodput}</th><th>${T.share}</th></tr></thead><tbody>` +
    sweepNow.map(q => `<tr><th>${F.nice(q.load)}</th><td>${F.n(q.tokens, 0)}</td><td>${F.n(q.done, 1)}</td><td>${F.n(q.goodput, 1)}</td><td>${F.pct(q.share)}</td></tr>`).join("") + "</tbody></table>";
}

/* ---------- inside the replica ---------- */
let at = -1, playing = false, last = 0;               /* position in the samples, -1 = the end */
const probe = document.createElement("span"); probe.hidden = true; document.body.appendChild(probe);
const color = n => { probe.style.color = `var(--${n})`; return getComputedStyle(probe).color; };
let S = [];
const pos = () => at < 0 ? S.length - 1 : Math.min(S.length - 1, Math.floor(at));
function renderInside() {
  S = cur.samples; const T = t(), s = S[pos()], cv = $("inside"), w = cv.clientWidth, dpr = window.devicePixelRatio || 1;
  const small = w < 520, gap = 24, lw = Math.floor((w - gap) * 0.42), rw = w - gap - lw;
  const n = P.batch, cell = Math.max(5, Math.min(22, Math.floor(Math.sqrt(rw * 118 / n)))), cols = Math.max(1, Math.floor(rw / cell)), rows = Math.ceil(n / cols);
  const h = Math.max(150, rows * cell + 52);
  cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + "px";
  const c = cv.getContext("2d"); c.scale(dpr, dpr);
  const ink = color("ink"), sub = color("sub"), font = '"Liberation Sans",Arimo,Arial,sans-serif', slow = s.ms > P.tpot;
  const text = (v, x, y, b, col) => { c.font = (b ? "700 " : "") + (small ? 12 : 14) + "px " + font; c.fillStyle = col || ink; c.fillText(v, x, y); };
  text(T.outside(F.nice(s.waiting)), 0, 16, true);
  if (s.over) text(small ? "● " + F.nice(s.over) : `${F.nice(s.over)} ${T.overdue}`, 0, 34, false, color("red"));
  text(small ? `${s.batch} / ${n}` : T.inside(F.nice(s.batch), F.nice(n)), lw + gap, 16, true);
  text(T.stepMs(F.n(s.ms, 0) + " ms"), lw + gap, 34, false, slow ? color("red") : sub);
  /* people outside: the one next to the door has waited longest */
  const d = 13, qc = Math.floor(lw / d), qr = Math.floor((h - 62) / d), room = qc * qr, drawn = Math.min(room, s.waiting), red = color("red"), blue = color("blue");
  for (let i = 0; i < drawn; i++) {
    c.fillStyle = i < s.over ? red : blue; c.beginPath();
    c.arc(lw - d / 2 - Math.floor(i / qr) * d, 50 + (i % qr) * d, 4.5, 0, 7); c.fill();
  }
  if (s.waiting > drawn) text(T.more(F.nice(s.waiting - drawn)), 0, h - 4, false, sub);
  const full = color(slow ? "amber" : "purple"), empty = color("line");
  for (let i = 0; i < n; i++) {
    const x = lw + gap + (i % cols) * cell, y = 44 + Math.floor(i / cols) * cell;
    if (i < s.batch) { c.fillStyle = full; c.fillRect(x, y, cell - 2, cell - 2); }
    else { c.strokeStyle = empty; c.strokeRect(x + .5, y + .5, cell - 3, cell - 3); }
  }
  cv.setAttribute("aria-label", `${T.outside(s.waiting)}. ${T.inside(s.batch, n)}. ${T.stepMs(F.n(s.ms, 0) + " ms")}`);
  const sum = s.good + s.late + s.rejected || 1, part = [["good", s.good, "green"], ["late", s.late, "red"], ["refused", s.rejected, "grey"]].filter(q => q[1] || q[0] !== "refused");
  $("tally").innerHTML = `<div class="tallybar">` + part.map(q => q[1] ? `<i style="width:${q[1] / sum * 100}%;background:var(--${q[2]})"></i>` : "").join("") + `</div><div class="tallytxt">` + part.map(q => `<span><i style="background:var(--${q[2]})"></i><b>${F.nice(q[1])}</b> ${T[q[0]]}</span>`).join("") + `</div>`;
  const sec = Math.min(1800, Math.round(s.t)); $("clock").textContent = String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  const seek = $("seek"); seek.max = S.length - 1; seek.value = pos(); seek.setAttribute("aria-label", T.clock); seek.setAttribute("aria-valuetext", $("clock").textContent);
  $("play").textContent = playing ? T.pause : T.play;
  renderStrip();
}
let stripKey = "";
function renderStrip() {
  const box = $("strip"), w = Math.max(300, box.clientWidth), h = 84, T = t(), l = 44, x = v => l + v / E.SECONDS * (w - l - 8), key = [w, lang, JSON.stringify(P)].join();
  const top = Math.max(4, ...S.map(s => s.waiting)), y = v => h - 18 - v / top * (h - 40);
  if (key !== stripKey) {
    stripKey = key;
    let p = `M${x(0)} ${y(0)}`; for (const s of S) p += `L${x(Math.min(s.t, 1800)).toFixed(1)} ${y(s.waiting).toFixed(1)}`; p += `L${x(1800)} ${y(0)}Z`;
    box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" height="${h}" role="img" aria-label="${T.stripTitle}"><text x="0" y="12">${T.stripTitle}</text><text x="${l - 6}" y="${y(top) + 8}" text-anchor="end">${F.nice(top)}</text><text x="${l - 6}" y="${y(0) + 2}" text-anchor="end">0</text><path d="${p}" fill="var(--blue)" fill-opacity=".25" stroke="var(--blue)" stroke-width="1.5"/>` +
      [0, 10, 20, 30].map(v => `<text x="${x(v * 60)}" y="${h - 3}" text-anchor="${v === 30 ? "end" : "middle"}">${v} min</text>`).join("") + `<line id="head" y1="18" y2="${y(0)}" stroke="var(--ink)" stroke-width="2"/></svg>`;
  }
  const hd = box.querySelector("#head"), px = x(Math.min(1800, S[pos()].t)); hd.setAttribute("x1", px); hd.setAttribute("x2", px);
}
function tick(ts) {
  if (!playing) return;
  if (last) at += (ts - last) / 1000 * (1800 / E.SAMPLE / 30);
  last = ts;
  if (at >= S.length - 1) { at = -1; playing = false; }
  renderInside();
  if (playing) requestAnimationFrame(tick);
}
$("play").addEventListener("click", () => { playing = !playing; last = 0; if (playing) { if (at < 0) at = 0; requestAnimationFrame(tick); } else renderInside(); });
$("seek").addEventListener("input", e => { playing = false; at = +e.target.value; renderInside(); });

/* ---------- results ---------- */
function status(r) {
  if (r.share < 0.9) return "bad";
  return r.share < SLO || r.rejectedShare > 0.02 || r.p.quality < QUALITY ? "warn" : "ok";
}
function renderResults() {
  const T = t(), r = cur, a = A && run(A, false), sh = r.share >= SLO ? "ok" : r.share >= 0.9 ? "warn" : "bad";
  const tile = (n, v, sub, c) => `<div class="tile ${c || ""}"><small>${n}</small><b>${v}</b> <span>${sub}</span></div>`;
  $("tiles").innerHTML = tile(T.tThroughput, F.n(r.tokens, 0), "tok/s") + tile(T.tGood, F.n(r.results, 1), "/ s, " + T.tGoodSub, status(r)) + tile(T.tShare, F.pct(r.share), T.ofCompleted, sh) + tile(T.tCost, F.cost(r.costGood), "", r.costGood > 1.5 * r.costDone ? "bad" : "");
  /* what breaks, in words */
  const box = $("diagnosis"), st = status(r), p = [];
  let head;
  if (r.share >= SLO) {
    head = r.rejectedShare > 0.02 ? T.dBound : T.dOk; p.push(r.rejectedShare > 0.02 ? T.dRejected(r, F) : T.dOkText(r, F));
    if (r.p.quality < QUALITY) p.push(T.dQuality(r, F), T.dTryQuality);
    else if (sweepNow && r.rejectedShare <= 0.02) { const s = safeLoad(sweepNow); if (s) p.push(T.dHeadroom(Math.max(s, P.load), F)); }
  } else {
    head = r.share >= 0.9 ? T.dEdge : T.dCliff;
    const both = Math.min(r.lateFirst, r.lateRhythm) > 0.1, q = r.lateFirst >= r.lateRhythm;
    p.push(both ? T.dBoth(r, F) : q ? T.dQueue(r, F) : T.dRhythm(r, F));
    if (r.share < 0.5) p.push(T.dBusy(r, F));
    if (r.p.quality < QUALITY) p.push(T.dQuality(r, F));
    p.push(q ? T.dTryQueue : T.dTryBatch);
  }
  box.className = "diagnosis " + st; box.innerHTML = `<h3>${head}</h3>` + p.map(x => `<p>${x}</p>`).join("");
  const R = T.rows, mark = (v, ok) => `<span class="${ok ? "good" : "bad"}">${ok ? "✓" : "✗"}</span> ${v}`;
  const rows = [
    [T.slide], [R.tokens, q => F.n(q.tokens, 0)], [R.done, q => F.n(q.done, 2)], [R.costDone, q => F.cost(q.costDone)],
    [T.user], [R.ttft, q => F.sec(q.ttft99)], [R.tpot, q => F.n(q.tpot99, 0) + " ms"], [R.e2e, q => F.sec(q.e2e99)], [R.share, q => mark(F.pct(q.share), q.share >= SLO)],
    [R.rejected, q => q.p.queue ? F.pct(q.rejectedShare) : "–"], [R.quality, q => mark(show("quality", q.p.quality), q.p.quality >= QUALITY)], [R.results, q => F.n(q.results, 1)],
    [T.owner], [R.costGood, q => F.cost(q.costGood)], [R.kv, q => "≈ " + F.n(q.peakHeld * KV / 1e9, 0) + " GB"]
  ];
  $("compare").innerHTML = `<h3>${T.cmpTitle}</h3><table><thead><tr><th></th>${a ? `<th>${T.cmpA}</th>` : ""}<th>${T.cmpNow}</th></tr></thead><tbody>` +
    rows.map(q => q.length === 1 ? `<tr class="group"><th colspan="${a ? 3 : 2}">${q[0]}</th></tr>` : `<tr><th>${q[0]}</th>${a ? `<td>${q[1](a)}</td>` : ""}<td class="now">${q[1](r)}</td></tr>`).join("") + `</tbody></table><p class="hint">${T.kvNote}</p>`;
}

/* ---------- replicas ---------- */
function renderRepControls() {
  const T = t(), sl = (k, l, min, max, step, v) => `<div class="ctl"><div class="row"><label for="r-${k}">${l}</label><output id="ro-${k}">${v}</output></div><input type="range" id="r-${k}" data-r="${k}" min="${min}" max="${max}" step="${step}" value="${rep[k]}"></div>`;
  $("repcontrols").innerHTML = sl("load", T.repLoad, 2, 120, 1, "") + sl("peak", T.repPeak, 1, 4, 0.1, "") + `<div class="ctl"><label>${T.repLost}</label><div class="opts">` + T.lost.map(([k, n]) => `<button data-l="${k}" aria-pressed="${rep.lost === k}">${n}</button>`).join("") + `</div></div>`;
}
let repJob = 0;
function renderReplicas() {
  const T = t(), id = ++repJob, unit = rep.lost === "one" ? 1 : rep.lost === "rack" ? 2 : 3, lost = n => rep.lost === "zone" ? n / 3 : unit;
  $("ro-load").textContent = F.nice(rep.load) + " " + T.U.rps; $("ro-peak").textContent = F.n(rep.peak, 1) + "×";
  const base = Object.assign({}, P), peak = rep.load * rep.peak, H = T.repHead, rows = [];
  let n = Math.max(unit, Math.floor(rep.load / Math.max(0.5, E.capacity(P)) / unit) * unit), pick = 0, extra = 0;
  const cell = l => {
    if (!isFinite(l)) return `<td class="c bad">✗ –</td>`;
    const r = l > 60 ? { share: 0, rejectedShare: 0 } : run(Object.assign({}, base, { load: l })), ok = r.share >= SLO && r.rejectedShare <= 0.02, c = ok ? "ok" : r.share >= 0.9 && r.rejectedShare <= 0.1 ? "warn" : "bad";
    return { ok, h: `<td class="c ${c}">${ok ? "✓" : c === "warn" ? "!" : "✗"} ${T.each(F.n(l, 1), F.pct(r.share * (1 - r.rejectedShare)))}</td>` };
  };
  (function next() {
    if (id !== repJob) return;
    const left = n - lost(n), loads = [rep.load / n, left > 0 ? rep.load / left : Infinity, peak / n, left > 0 ? peak / left : Infinity].map(l => isFinite(l) ? Math.round(l * 1000) / 1000 : l);
    const cs = loads.map(l => { const q = cell(l); return typeof q === "string" ? { ok: false, h: q } : q; }), ok = cs.every(q => q.ok);
    if (ok && !pick) pick = n;
    rows.push(`<tr class="${n === pick ? "pick cur" : ""}"><th>${n}</th>${cs.map(q => q.h).join("")}<td>${F.usd(n * P.price, 0)}</td><td>${F.usd(n * P.price / (rep.load * 3.6))}</td></tr>`);
    if (pick) extra++;
    n += unit;
    const go = rows.length < 40 && extra < 2;
    if (!go || rows.length % 3 === 0) {
      $("reptable").innerHTML = `<table><thead><tr>${[H.n, H.normal, H.normalLost, H.peak, H.peakLost, H.hour, H.per1000].map(v => `<th>${v}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
      $("represult").textContent = pick ? T.repResult(pick, F, F.usd(pick * P.price, 0)) : go ? "…" : T.repNone;
    }
    if (go) setTimeout(next, 0);
  })();
}
$("repcontrols").addEventListener("input", e => { if (e.target.dataset.r) { rep[e.target.dataset.r] = +e.target.value; renderReplicas(); writeHash(); } });
$("repcontrols").addEventListener("click", e => { const b = e.target.closest("[data-l]"); if (b) { rep.lost = b.dataset.l; renderRepControls(); renderReplicas(); } });

/* ---------- address: #en/cliff, #en/lab/load=12,batch=256, #de/replicas ---------- */
const diff = p => Object.keys(D).filter(k => p[k] !== D[k]).map(k => k + "=" + p[k]).join(",");
function writeHash() {
  const tail = diff(P), h = view === "replicas" ? "replicas" + (tail ? "/" + tail : "") : exp ? exp : "lab" + (tail ? "/" + tail : "");
  try { history.replaceState(null, "", `#${lang}/${h}`); } catch (e) { /* embedded view without its own address */ }
}
function readHash() {
  const q = location.hash.replace(/^#/, "").split("/");
  lang = q[0] === "de" || q[0] === "en" ? q[0] : (navigator.language || "").toLowerCase().startsWith("de") ? "de" : "en";
  P = Object.assign({}, D); A = null; exp = null; answered = null; better = false;
  for (const kv of (q[2] || "").split(",")) {
    const [k, v] = kv.split("="), x = parseFloat(v); if (!(k in D) || !isFinite(x)) continue;
    const s = STEPS[k] || RANGE[k] || [0, 1];
    P[k] = Math.min(Math.max(...s.slice(0, STEPS[k] ? undefined : 2)), Math.max(Math.min(...s.slice(0, STEPS[k] ? undefined : 2)), x));
    if (["batch", "queue", "tail", "prompt", "output", "seed"].includes(k)) P[k] = Math.round(P[k]);
  }
  fmt = P.quality === 95 ? 0 : P.quality === 91 ? 2 : -1;
  view = q[1] === "replicas" ? "replicas" : "cliff";
  const x = EX.find(y => y.id === q[1]); if (x) { exp = x.id; P = Object.assign({}, D, x.before); }
}

/* ---------- everything ---------- */
function update() {
  writeHash();
  cur = run(P, true); at = -1; playing = false;
  if (view === "replicas") { renderResults(); return renderReplicas(); }
  const old = xMax; xMax = Math.max(range(P), A ? range(A) : 0);
  const shape = p => diff(Object.assign({}, p, { load: D.load, quality: D.quality, price: D.price })), kNow = shape(P) + xMax, kA = A ? shape(A) + xMax : "";
  const jobs = [];
  if (update.now !== kNow) { sweepNow = null; jobs.push(sweep(P, xMax, s => { sweepNow = s; update.now = kNow; renderChart(); renderResults(); renderSweepTable(); })); }
  if (A && update.a !== kA) { sweepA = null; jobs.push(sweep(A, xMax, s => { sweepA = s; update.a = kA; renderChart(); })); }
  update.now = sweepNow ? kNow : ""; if (A && !sweepA) update.a = "";
  renderChart(); renderResults(); renderInside(); work(jobs);
  if (old !== xMax && !jobs.length) renderChart();
  $("pin").textContent = A ? t().unpin : t().pin;
}
function renderAll() {
  const T = t(); document.documentElement.lang = lang; document.title = T.title;
  document.querySelectorAll("[data-t]").forEach(e => e.textContent = T[e.dataset.t]);
  for (const l of ["en", "de"]) $("lang-" + l).setAttribute("aria-pressed", String(l === lang));
  for (const v of ["cliff", "replicas"]) { $("tab-" + v).setAttribute("aria-pressed", String(v === view)); $("view-" + v).hidden = v !== view; }
  $("pin").hidden = view === "replicas";
  renderControls(); renderExps(); renderRepControls(); renderSweepTable(); update();
}
for (const l of ["en", "de"]) $("lang-" + l).addEventListener("click", () => { lang = l; renderAll(); });
for (const v of ["cliff", "replicas"]) $("tab-" + v).addEventListener("click", () => { view = v; renderAll(); });
$("pin").addEventListener("click", () => { A = A ? null : Object.assign({}, P); update(); });
$("reset").addEventListener("click", () => { P = Object.assign({}, D); A = null; exp = null; answered = null; better = false; fmt = 0; Object.assign(rep, { load: 24, peak: 1.5, lost: "one" }); renderAll(); });
window.addEventListener("hashchange", () => { readHash(); renderAll(); });
let rs; window.addEventListener("resize", () => { clearTimeout(rs); rs = setTimeout(() => { if (view === "cliff") { renderChart(); renderInside(); } }, 80); });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (view === "cliff") renderInside(); });
readHash(); renderAll();
})();
