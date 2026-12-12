"use strict";
// Morning Read reader app.
// Reads the daily editions from the PRIVATE repo through the GitHub API, using a key limited to
// that one repo, which is stored only on this device. This public repo holds no news and no keys.
// Demo mode (?demo=1) uses the bundled sample data in ./demo and saves nothing anywhere.

const DEFAULT_REPO = "lukewlll/re-morning-read";
const PAGE = 10;                       // ranked stories revealed per scroll
const CFG_KEY = "mr.config";
const TAPS_KEY = "mr.taps";
const CACHE_PREFIX = "mr.cache.";

const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");
const $main = document.getElementById("main");
const $day = document.getElementById("day");
const $refresh = document.getElementById("refresh");
const $settings = document.getElementById("settings");

let config = loadJSON(CFG_KEY, null);
let index = null;
let current = null;
let moreShown = 0;
let observer = null;

// ---------- small helpers ----------
function loadJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));   // text only, never HTML
  }
  return el;
}
function safeUrl(u) {
  try { const url = new URL(u); return url.protocol === "https:" || url.protocol === "http:" ? url.href : null; }
  catch { return null; }
}
function safeImg(u) {
  if (typeof u === "string" && u.startsWith("data:image/")) return u;
  try { const url = new URL(u); return url.protocol === "https:" ? url.href : null; } catch { return null; }
}
function fmtDay(iso) {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });
}
function fmtShort(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}
function link(url, child, attrs = {}) {
  const href = safeUrl(url);
  return href ? h("a", { href, target: "_blank", rel: "noopener noreferrer", ...attrs }, child) : child;
}
function status(msg, cls = "status") { $main.replaceChildren(h("p", { class: cls }, msg)); }

// ---------- data access ----------
class KeyError extends Error {}
class MissingError extends Error {}

async function getFile(path) {
  if (DEMO) {
    const name = path === "archive/index.json" ? "index.json" : path.split("/").pop();
    const r = await fetch("demo/" + name, { cache: "no-store" });
    if (!r.ok) throw new MissingError(path);
    return r.text();
  }
  const url = `https://api.github.com/repos/${config.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=main`;
  let r;
  try {
    r = await fetch(url, {
      headers: { Authorization: `Bearer ${config.token}`, Accept: "application/vnd.github.raw+json",
                 "X-GitHub-Api-Version": "2022-11-28" },
      cache: "no-store",
    });
  } catch (e) {
    const cached = localStorage.getItem(CACHE_PREFIX + path);
    if (cached !== null) return cached;          // offline: last copy we saw
    throw e;
  }
  if (r.status === 401 || r.status === 403) throw new KeyError(String(r.status));
  if (r.status === 404) throw new MissingError(path);
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const text = await r.text();
  try { localStorage.setItem(CACHE_PREFIX + path, text); } catch { /* full: fine */ }
  return text;
}

function b64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

async function saveTap(kind, story, day) {
  const taps = loadJSON(TAPS_KEY, {});
  const key = `${day}:${story.story_id}`;
  taps[key] = kind;
  saveJSON(TAPS_KEY, taps);
  if (DEMO) return true;
  const at = new Date().toISOString();
  const name = `feedback/app/${at.replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 8)}.json`;
  const body = {
    message: `App feedback: ${kind}`,
    branch: "main",
    content: b64(JSON.stringify({ kind, at, edition: day, story_id: story.story_id,
                                  title: story.title || story.line, sources: story.sources || [],
                                  outlets: story.outlets || [] }, null, 1)),
  };
  const r = await fetch(`https://api.github.com/repos/${config.repo}/contents/${name}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${config.token}`, Accept: "application/vnd.github+json",
               "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return r.ok;
}

// ---------- setup ----------
function showSetup(message) {
  $day.hidden = true; $refresh.hidden = true; $settings.hidden = !config;
  const token = h("input", { type: "password", id: "token", autocomplete: "off", autocapitalize: "off",
                             spellcheck: "false", placeholder: "github_pat_…" });
  const repo = h("input", { type: "text", id: "repo", value: (config && config.repo) || DEFAULT_REPO,
                            autocapitalize: "off", spellcheck: "false" });
  const err = h("p", { class: "error" }, message || "");
  const save = h("button", { class: "primary", onclick: async () => {
    const t = token.value.trim(), rp = repo.value.trim();
    if (!t || !/^[\w.-]+\/[\w.-]+$/.test(rp)) { err.textContent = "Paste your key, and check the repo name."; return; }
    config = { token: t, repo: rp };
    err.textContent = "Checking…";
    try {
      await getFile("archive/index.json");
      saveJSON(CFG_KEY, config);
      start();
    } catch (e) {
      if (e instanceof MissingError) { saveJSON(CFG_KEY, config); start(); return; }
      config = loadJSON(CFG_KEY, null);
      err.textContent = e instanceof KeyError
        ? "GitHub refused that key. Check it has access to the repo below, with Contents read and write."
        : "Could not reach GitHub. Check your connection and try again.";
    }
  } }, "Save and open");
  $main.replaceChildren(h("section", { class: "setup" },
    h("h1", {}, "Set up Morning Read"),
    h("p", {}, "Paste the GitHub key you made for this app. It stays on this phone and only opens your morning-read repo."),
    h("label", { for: "token" }, "Key"), token,
    h("label", { for: "repo" }, "Repo"), repo,
    save, err,
    h("p", { class: "fine" }, "No key yet? ", h("a", { href: "?demo=1" }, "Look at the demo"), " first."),
  ));
}

function showSettings() {
  const masked = config ? config.token.slice(0, 15) + "…" : "";
  $main.replaceChildren(h("section", { class: "setup" },
    h("h1", {}, "Settings"),
    h("p", {}, `Repo: ${config ? config.repo : "(demo)"}`),
    config ? h("p", {}, `Key: ${masked}`) : null,
    h("button", { class: "primary", onclick: () => showSetup() }, "Replace key"),
    h("button", { class: "secondary", onclick: () => {
      localStorage.removeItem(CFG_KEY);
      Object.keys(localStorage).filter((k) => k.startsWith(CACHE_PREFIX)).forEach((k) => localStorage.removeItem(k));
      config = null; showSetup("Signed out. The key was removed from this phone.");
    } }, "Remove key from this phone"),
    h("button", { class: "secondary", onclick: () => start() }, "Back"),
  ));
}

// ---------- rendering ----------
function tapButtons(story, day) {
  const taps = loadJSON(TAPS_KEY, {});
  const chosen = taps[`${day}:${story.story_id}`];
  const wrap = h("div", { class: "taps" });
  for (const kind of ["more", "less"]) {
    const btn = h("button", { class: "tap" + (chosen === kind ? " on" : ""), "aria-pressed": chosen === kind ? "true" : "false" },
                  kind === "more" ? "More like this" : "Less like this");
    btn.addEventListener("click", async () => {
      wrap.querySelectorAll("button").forEach((b) => { b.classList.remove("on"); b.disabled = true; });
      btn.classList.add("on");
      const ok = await saveTap(kind, story, day).catch(() => false);
      wrap.querySelectorAll("button").forEach((b) => { b.disabled = false; });
      if (!ok) { btn.classList.remove("on"); btn.textContent = "Not saved, tap again"; }
    });
    wrap.append(btn);
  }
  return wrap;
}

function meta(s) {
  const parts = [(s.sources || []).join(", ")];
  if (s.published || s.date) parts.push(fmtShort(s.published) || s.date);
  const el = h("div", { class: "meta" }, parts.filter(Boolean).join(" · "));
  if (s.outside) el.append(h("span", { class: "chip" }, "outside your list"));
  if (s.paywalled) el.append(h("span", { class: "chip grey" }, "paywalled"));
  return el;
}

function storyCard(s, day) {
  const img = safeImg(s.image);
  const imgEl = img ? h("img", { src: img, alt: "", loading: "lazy", referrerpolicy: "no-referrer",
                                 onerror: (e) => e.target.closest(".pic")?.remove() }) : null;
  const card = h("article", { class: "story" + (s.feature ? " feature" : "") });
  if (imgEl && s.feature) {
    card.append(h("figure", { class: "pic wide" }, link(s.url, imgEl),
      (s.caption || s.address) ? h("figcaption", {}, s.caption || s.address) : null));
  }
  const body = h("div", { class: "body" },
    h("h3", {}, link(s.url, s.title)),
    meta(s),
    s.why_missed ? h("p", { class: "why" }, s.why_missed) : null,
    h("ul", {}, (s.bullets || []).map((b) => h("li", {}, b))),
    tapButtons(s, day));
  if (imgEl && !s.feature) card.append(h("div", { class: "row" }, h("div", { class: "pic thumb" }, link(s.url, imgEl)), body));
  else card.append(body);
  return card;
}

function moreItem(m, day) {
  const img = safeImg(m.image);
  return h("li", { class: "more-item" },
    img ? h("div", { class: "pic mini" }, h("img", { src: img, alt: "", loading: "lazy", referrerpolicy: "no-referrer",
                                                     onerror: (e) => e.target.closest(".pic")?.remove() })) : null,
    h("div", { class: "more-body" },
      h("div", { class: "line" }, link(m.url, m.line)),
      meta(m),
      tapButtons(m, day)));
}

function renderDay(d, day) {
  current = d;
  moreShown = 0;
  if (observer) observer.disconnect();
  const frag = [];
  frag.push(h("section", { class: "top" },
    h("div", { class: "date" }, fmtDay(d.date)),
    h("h1", {}, d.headline),
    h("div", { class: "count" },
      `${d.sections.reduce((n, s) => n + s.stories.length, 0)} stories` +
      (d.more.length ? ` · ${d.more.length} more ranked` : "") + (d.quiet_day ? " · quiet day" : ""))));

  if (d.missed_yesterday && d.missed_yesterday.length) {
    frag.push(h("section", { class: "missed" }, h("h2", {}, "Missed yesterday"),
      d.missed_yesterday.map((s) => storyCard(s, day))));
  }
  for (const sec of d.sections) {
    frag.push(h("section", { class: "sec" }, h("h2", {}, sec.name), sec.stories.map((s) => storyCard(s, day))));
  }

  const list = h("ol", { class: "more-list" });
  const counter = h("p", { class: "fine" });
  const moreBtn = h("button", { class: "secondary" }, `Show ${PAGE} more`);
  const sentinel = h("div", { class: "sentinel" });
  function reveal() {
    const next = d.more.slice(moreShown, moreShown + PAGE);
    next.forEach((m) => list.append(moreItem(m, day)));
    moreShown += next.length;
    counter.textContent = `Showing ${moreShown} of ${d.more.length}, most relevant first.`;
    if (moreShown >= d.more.length) { moreBtn.remove(); if (observer) observer.disconnect(); }
  }
  moreBtn.addEventListener("click", reveal);
  if (d.more.length) {
    frag.push(h("section", { class: "sec radar" }, h("h2", {}, "On the radar"), list, counter, moreBtn, sentinel));
    reveal();
    observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) reveal(); },
                                        { rootMargin: "400px" });
    setTimeout(() => observer.observe(sentinel), 300);
  }

  const cov = d.coverage || {};
  const gatheredBtn = h("button", { class: "secondary" }, "See everything gathered");
  const gatheredBox = h("div", { class: "gathered" });
  gatheredBtn.addEventListener("click", async () => {
    gatheredBtn.disabled = true; gatheredBtn.textContent = "Loading…";
    const entry = (index.days || []).find((x) => x.date === day);
    try {
      gatheredBox.replaceChildren(renderGathered(await getFile(entry && entry.gathered ? entry.gathered : `archive/${day}-gathered.md`)));
      gatheredBtn.remove();
    } catch { gatheredBtn.disabled = false; gatheredBtn.textContent = "Could not load it, tap to retry"; }
  });
  frag.push(h("section", { class: "foot" },
    d.check_note ? h("p", {}, h("strong", {}, "Coverage check: "), d.check_note) : null,
    h("p", {}, h("strong", {}, "Gathered: "),
      `${cov.gathered ?? "?"} items; ${cov.candidates ?? "?"} candidates, ${cov.outside_items ?? 0} from outlets outside your list` +
      (cov.missed_checked ? `; ${cov.missed_checked} checked from yesterday.` : ".")),
    d.left_out ? h("p", {}, h("strong", {}, "Left out: "), d.left_out) : null,
    (cov.source_changes || []).length ? h("p", {}, h("strong", {}, "Source changes: "), cov.source_changes.join(" ")) : null,
    (cov.failures || []).length ? h("p", {}, h("strong", {}, "Not reached: "), cov.failures.join("; ")) : null,
    gatheredBtn, gatheredBox));

  $main.replaceChildren(...frag);
  window.scrollTo(0, 0);
}

function renderGathered(md) {
  const rows = md.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Status") && !l.startsWith("| ---"));
  const list = h("ol", { class: "gathered-list" });
  for (const row of rows) {
    const cells = row.split(" | ").map((c) => c.replace(/^\|\s*|\s*\|$/g, "").trim());
    const [st, outlets, when, headline] = cells;
    const m = /^\[(.*)\]\((.*)\)$/.exec(headline || "");
    list.append(h("li", {},
      h("span", { class: "chip" + (st === "IN EDITION" ? "" : " grey") }, st),
      " ", m ? link(m[2], m[1]) : headline || "", h("div", { class: "meta" }, [outlets, when].filter(Boolean).join(" · "))));
  }
  return h("div", {}, h("h2", {}, `Everything gathered (${rows.length})`), list);
}

// ---------- flow ----------
async function loadDay(date) {
  const entry = index.days.find((x) => x.date === date) || index.days[0];
  status("Loading " + fmtDay(entry.date) + "…");
  const d = JSON.parse(await getFile(entry.file));
  renderDay(d, entry.date);
  localStorage.setItem("mr.lastDay", entry.date);
}

async function start() {
  $settings.hidden = false;
  if (!DEMO && !config) { showSetup(); return; }
  status("Loading…");
  try {
    index = JSON.parse(await getFile("archive/index.json"));
  } catch (e) {
    if (e instanceof KeyError) { showSetup("GitHub refused the saved key. It may have expired or been revoked: paste a new one."); return; }
    if (e instanceof MissingError) { status("No editions yet. The first real morning run will put one here. Tap ↻ to check again.", "status"); $refresh.hidden = false; return; }
    status("Could not reach GitHub. Pull down or tap ↻ to try again.", "status error"); $refresh.hidden = false; return;
  }
  if (!index.days || !index.days.length) { status("No editions yet. Tap ↻ to check again."); $refresh.hidden = false; return; }
  $day.replaceChildren(...index.days.map((x) => h("option", { value: x.date }, fmtShort(x.date + "T12:00:00") + (x === index.days[0] ? " (latest)" : ""))));
  $day.hidden = false; $refresh.hidden = false;
  $day.value = index.days[0].date;
  try { await loadDay(index.days[0].date); }
  catch { status("Could not load the edition. Tap ↻ to try again.", "status error"); }
}

$day.addEventListener("change", () => loadDay($day.value).catch(() => status("Could not load that day.", "status error")));
$refresh.addEventListener("click", () => start());
$settings.addEventListener("click", () => showSettings());

// Refresh when reopened after a while (the app stays in memory on iPhone).
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 30 * 60 * 1000 && (config || DEMO)) start();
});

if ("serviceWorker" in navigator && !DEMO) navigator.serviceWorker.register("sw.js").catch(() => {});
if (DEMO) document.body.classList.add("demo");
start();
