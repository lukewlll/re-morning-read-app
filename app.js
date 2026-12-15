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
const READ_KEY = "mr.read";
const ASK_KEY = "mr.ask";
const ASK_POLL_MS = 5000;               // how often to look for Claude's answer while one is pending
const ASK_GIVE_UP_MS = 20 * 60 * 1000;   // web searches can take several minutes
const TODAY = "__today";
const MORE = "__more";
const CATCH = "__catchup";
const CATCHUP_DAYS = 7;                // how far back Catch Up looks
const CATCHUP_MAX = 25;
const PUSH_KEY = "mr.push";             // this phone's notification subscription file, once turned on
const PUSH_CARD_KEY = "mr.pushCard";    // the one-time "turn on notifications" card was dismissed
// Public half of the Web Push (VAPID) key pair; the private half is a secret in the private repo.
const VAPID_PUBLIC = "BCC89JjY5kGxS4mUN1JVLkVK03XV4naAssbN-egbjfNDsqZEV_JtYEL_Ij088jDL_0H0IQGZC8DZxO-YzQhs5eI";

const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");
const $main = document.getElementById("main");
const $reader = document.getElementById("reader");
const $sheet = document.getElementById("sheet");
const $toast = document.getElementById("toast");
const $ptr = document.getElementById("ptr");

let config = loadJSON(CFG_KEY, null);
let index = null;
let current = null;       // the day's data
let currentDay = null;    // its date
let filter = TODAY;       // chip selected
let observer = null;
let readerOpen = false;
let catchup = null;
let runStatus = null;     // archive/status.json: did the last morning run work?       // {forDay, items}: earlier editions' stories not yet opened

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
const ICONS = {
  back: "M15 5l-7 7 7 7",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  gear: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.6 7.6 0 0 1-2 1.2l-.3 2h-4l-.3-2a7.6 7.6 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7.7 7.7 0 0 1 0-3L2.6 9.3l2-3.4 1.9.7a7.6 7.6 0 0 1 2-1.2l.3-2h4l.3 2a7.6 7.6 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7.7 7.7 0 0 1 0 3z",
  share: "M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  up: "M7 11l5-5 5 5M12 6v13",
  down: "M7 13l5 5 5-5M12 18V5",
  out: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  pin: "M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  chev: "M9 6l6 6-6 6",
  chevdown: "M6 9l6 6 6-6",
  check: "M5 12l5 5 9-10",
  alert: "M12 8v5M12 16.5h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  send: "M12 19V5M6 11l6-6 6 6",
  globe: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};
function icon(name, cls = "ico") {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", ICONS[name]);
  svg.append(p);
  return svg;
}
function safeUrl(u) {
  try { const url = new URL(u); return url.protocol === "https:" || url.protocol === "http:" ? url.href : null; }
  catch { return null; }
}
function safeImg(u) {
  if (typeof u === "string" && u.startsWith("data:image/")) return u;
  if (DEMO && typeof u === "string" && /^demo\/img\/[\w.-]+$/.test(u)) return u;   // bundled demo pictures
  try { const url = new URL(u); return url.protocol === "https:" ? url.href : null; } catch { return null; }
}
function dayDate(iso) { return new Date(iso + "T12:00:00"); }
function fmtLong(iso) { return dayDate(iso).toLocaleDateString("en-CA", { month: "long", day: "numeric" }); }
function fmtWeekday(iso) { return dayDate(iso).toLocaleDateString("en-CA", { weekday: "long" }); }
function fmtShort(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}
function fmtFull(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) + ", " +
         d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
}
function fmtTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
}
function publisher(s) { return (s.sources && s.sources[0]) || (s.outlets && s.outlets[0] && s.outlets[0][1]) || ""; }
function hue(str) { let n = 0; for (const c of str) n = (n * 31 + c.charCodeAt(0)) % 360; return n; }
function badge(name) {
  const letter = (name.replace(/^the\s+/i, "").match(/[A-Za-z0-9]/) || ["•"])[0].toUpperCase();
  return h("span", { class: "badge", "data-h": String(Math.round(hue(name) / 30) % 12) }, letter);
}
function dek(s) { return s.dek || s.line || (s.bullets && s.bullets[0]) || ""; }
function status(msg, cls = "status") { $main.replaceChildren(h("p", { class: cls }, msg)); }
function toast(msg) {
  $toast.textContent = msg; $toast.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("on"), 2200);
}
function picture(src, cls) {
  const url = safeImg(src);
  if (!url) return null;
  const img = h("img", { src: url, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
  const fig = h("div", { class: "pic " + cls }, img);
  img.addEventListener("load", () => fig.classList.add("loaded"));
  img.addEventListener("error", () => {
    const card = fig.closest(".card");
    const figure = fig.closest("figure");
    fig.remove();
    if (figure && !figure.querySelector(".pic")) figure.remove();
    if (card) card.classList.add("noimg");
  });
  return fig;
}

// ---------- data access ----------
class KeyError extends Error {}
class MissingError extends Error {}

async function getFile(path, immutable) {
  if (immutable && !DEMO) {
    const cached = localStorage.getItem(CACHE_PREFIX + path);   // past days never change
    if (cached !== null) return cached;
  }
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
  cacheCopy(path, text);
  return text;
}

function cacheCopy(path, text) {
  // Keep copies for offline reading; when storage is full, drop the oldest days first.
  try { localStorage.setItem(CACHE_PREFIX + path, text); return; } catch { /* full */ }
  const keys = Object.keys(localStorage).filter((k) => k.startsWith(CACHE_PREFIX) && !k.endsWith("index.json")).sort();
  for (const k of keys) {
    localStorage.removeItem(k);
    try { localStorage.setItem(CACHE_PREFIX + path, text); return; } catch { /* still full */ }
  }
}

function b64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

function dayOf(story) { return story._day || currentDay; }
function tapOf(story) { return loadJSON(TAPS_KEY, {})[`${dayOf(story)}:${story.story_id}`] || null; }

// Stories opened on this phone, so Catch Up can skip them. Kept for 30 days.
function readMap() { return loadJSON(READ_KEY, {}); }
function isRead(s) { return Boolean(readMap()[s.story_id]); }
function markRead(s) {
  const m = readMap();
  if (m[s.story_id]) return;
  m[s.story_id] = Date.now();
  const cutoff = Date.now() - 30 * 864e5;
  for (const k of Object.keys(m)) if (m[k] < cutoff) delete m[k];
  saveJSON(READ_KEY, m);
  document.querySelectorAll(".card[data-id]").forEach((c) => { if (c.dataset.id === s.story_id) c.classList.add("read"); });
}

async function saveTap(kind, story) {
  const taps = loadJSON(TAPS_KEY, {});
  taps[`${dayOf(story)}:${story.story_id}`] = kind;
  saveJSON(TAPS_KEY, taps);
  if (DEMO) return true;
  const at = new Date().toISOString();
  const name = `feedback/app/${at.replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 8)}.json`;
  const body = {
    message: `App feedback: ${kind}`,
    branch: "main",
    content: b64(JSON.stringify({ kind, at, edition: dayOf(story), story_id: story.story_id,
                                  title: story.title || story.line, sources: story.sources || [],
                                  outlets: story.outlets || [] }, null, 1)),
  };
  return putFile(name, body);
}

async function putFile(path, body) {
  const r = await fetch(`https://api.github.com/repos/${config.repo}/contents/${path}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${config.token}`, Accept: "application/vnd.github+json",
               "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return r.ok;
}

async function fileSha(path) {
  const r = await fetch(`https://api.github.com/repos/${config.repo}/contents/${path}?ref=main`, {
    headers: { Authorization: `Bearer ${config.token}`, Accept: "application/vnd.github+json",
               "X-GitHub-Api-Version": "2022-11-28" }, cache: "no-store" });
  return r.ok ? (await r.json()).sha : null;
}

// ---------- notifications ----------
// Turning them on subscribes this phone with Apple's push service and saves the subscription to
// subscriptions/<id>.json in the private repo. After each morning run publishes, GitHub sends the
// edition's headline to every saved subscription. iPhone allows this only for Home Screen apps.
function pushSupported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
function standalone() { return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches; }
function pushState() {
  if (DEMO) return "demo";
  if (!pushSupported()) return standalone() ? "unsupported" : "browser";
  if (Notification.permission === "denied") return "blocked";
  return localStorage.getItem(PUSH_KEY) && Notification.permission === "granted" ? "on" : "off";
}
function vapidKeyBytes() {
  const s = VAPID_PUBLIC.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function saveSubscription(sub) {
  const j = sub.toJSON();
  const path = `subscriptions/${(await sha256hex(j.endpoint)).slice(0, 24)}.json`;
  const body = { message: "Notifications on for a phone",
                 content: b64(JSON.stringify({ endpoint: j.endpoint, keys: j.keys, added: new Date().toISOString() }, null, 1)) };
  let ok = await putFile(path, body);
  if (!ok) {                                   // already saved once: replace it
    const sha = await fileSha(path);
    if (sha) ok = await putFile(path, { ...body, sha });
  }
  if (ok) localStorage.setItem(PUSH_KEY, path);
  return ok;
}

async function turnOnPush() {
  const state = pushState();
  if (state === "demo") { toast("Notifications work in the real app, not the demo"); return false; }
  if (state === "browser") { toast("Open Morning Read from your Home Screen to turn these on"); return false; }
  if (state === "unsupported") { toast("This iPhone needs iOS 16.4 or later for notifications"); return false; }
  const perm = await Notification.requestPermission();      // must come straight from the tap
  if (perm !== "granted") {
    toast(perm === "denied" ? "Allow them in iPhone Settings › Notifications › Morning Read" : "Notifications not turned on");
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ||
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes() });
    if (!(await saveSubscription(sub))) { toast("Couldn't save to GitHub. Check the key can write to the repo."); return false; }
    reg.showNotification("Notifications are on", {
      body: "Each weekday morning you'll get the top headline as soon as the edition is out.",
      tag: "push-on", icon: "icons/icon-192.png?v=8" }).catch(() => {});
    return true;
  } catch (e) {
    toast("Couldn't turn on notifications: " + (e && e.message ? e.message : e));
    return false;
  }
}

async function turnOffPush() {
  const path = localStorage.getItem(PUSH_KEY);
  localStorage.removeItem(PUSH_KEY);
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch { /* already gone */ }
  if (path && config) {
    const sha = await fileSha(path).catch(() => null);
    if (sha) await fetch(`https://api.github.com/repos/${config.repo}/contents/${path}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${config.token}`, Accept: "application/vnd.github+json",
                 "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Notifications off for a phone", sha }) }).catch(() => {});
  }
}

// On open: if notifications are on but iOS replaced the subscription, save the new one.
async function checkPush() {
  if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  if (pushState() !== "on" || !config) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes() });
    const want = `subscriptions/${(await sha256hex(sub.endpoint)).slice(0, 24)}.json`;
    if (want !== localStorage.getItem(PUSH_KEY)) await saveSubscription(sub);
  } catch { /* try again next time */ }
}

function pushCard() {
  // A one-time offer on the home feed, only where it can work (the Home Screen app).
  if (pushState() !== "off" || !standalone() || localStorage.getItem(PUSH_CARD_KEY)) return null;
  const card = h("div", { class: "card push-card" },
    h("div", { class: "push-head" }, icon("bell", "ico tiny"), "Get the top headline each morning"),
    h("p", {}, "A notification as soon as the edition is out, with its main story."),
    h("div", { class: "push-actions" },
      h("button", { class: "pill solid", onclick: async () => {
        if (await turnOnPush()) { card.remove(); toast("Notifications on"); }
      } }, "Turn on"),
      h("button", { class: "pill", onclick: () => { localStorage.setItem(PUSH_CARD_KEY, "1"); card.remove(); } }, "Not now")));
  return card;
}

function pushSettings() {
  const state = pushState();
  const text = {
    on: "Each weekday morning you get the top headline as soon as the edition is out.",
    off: "Get a notification with the top headline as soon as each edition is out.",
    blocked: "Turned off for Morning Read in iPhone Settings › Notifications. Turn them on there first.",
    browser: "Open Morning Read from your Home Screen to turn these on.",
    unsupported: "This iPhone needs iOS 16.4 or later for notifications.",
    demo: "Notifications work in the real app, not the demo.",
  }[state];
  const box = h("div", { class: "card form" },
    h("div", { class: "kv" }, h("span", {}, "Notifications"), h("span", {}, state === "on" ? "On" : "Off")),
    h("p", { class: "small" }, text));
  if (state === "on" || state === "off") {
    box.append(h("button", { class: "pill wide" + (state === "off" ? " solid" : ""), onclick: async () => {
      if (state === "on") { await turnOffPush(); toast("Notifications off"); }
      else if (await turnOnPush()) toast("Notifications on");
      showSettings();
    } }, state === "on" ? "Turn off notifications" : "Turn on notifications"));
  }
  return box;
}

// ---------- ask Claude about an article ----------
// The question is saved to questions/<id>.json in the private repo; a GitHub Actions job answers it
// into answers/<id>.json with the subscription's Claude, and the app picks the answer up.
let askBoxEl = null;
let askTimer = null;

function threads() { return loadJSON(ASK_KEY, {}); }
function threadKey(s) { return `${dayOf(s)}:${s.story_id}`; }
function getThread(s) { return threads()[threadKey(s)] || []; }
function updateThreads(fn) {
  const all = threads();
  fn(all);
  const keys = Object.keys(all);
  if (keys.length > 80) keys.slice(0, keys.length - 80).forEach((k) => delete all[k]);   // keep the newest threads
  saveJSON(ASK_KEY, all);
}
function patchTurn(id, patch) {
  updateThreads((all) => { for (const t of Object.values(all)) for (const turn of t) if (turn.id === id) Object.assign(turn, patch); });
}

// Text with web addresses turned into links (shown by site name, opened in Safari).
function linked(text) {
  return String(text).split(/(https?:\/\/[^\s)<>"]+)/).map((part, i) => {
    if (i % 2 === 0) return part;
    const url = part.replace(/[.,;:!?]+$/, "");
    let label = url;
    try { label = new URL(url).hostname.replace(/^www\./, ""); } catch { /* keep the address */ }
    return [h("a", { href: url, target: "_blank", rel: "noopener", onclick: (e) => e.stopPropagation() }, label), part.slice(url.length)];
  }).flat();
}

function answerEl(text, web) {
  const box = h("div", { class: "bubble a" }, h("div", { class: "who" }, "Claude",
    web ? h("span", { class: "who-web" }, icon("globe", "ico tiny"), "with web search") : null));
  const bullet = /^\s*[-•]\s+/;
  for (const block of String(text).split(/\n\s*\n/)) {
    const lines = block.split("\n").filter((l) => l.trim());
    if (!lines.length) continue;
    if (lines.every((l) => bullet.test(l))) box.append(h("ul", {}, lines.map((l) => h("li", {}, ...linked(l.replace(bullet, ""))))));
    else lines.forEach((l) => bullet.test(l)
      ? box.append(h("ul", {}, h("li", {}, ...linked(l.replace(bullet, ""))))) : box.append(h("p", {}, ...linked(l))));
  }
  return box;
}

function askBox(s) {
  const wrap = h("section", { class: "card ask" });
  const log = h("div", { class: "ask-log" });
  const input = h("textarea", { rows: "1", maxlength: "2000", enterkeyhint: "send", "aria-label": "Ask Claude about this article" });
  const send = h("button", { class: "ask-send", "aria-label": "Send" }, icon("send"));
  // "Search the web": Claude may also search and read other sources for this question.
  let web = false;
  const webBtn = h("button", { class: "ask-web", "aria-pressed": "false", onclick: () => {
    web = !web; webBtn.classList.toggle("on", web); webBtn.setAttribute("aria-pressed", String(web)); render(true);
  } }, icon("globe", "ico tiny"), "Search the web");
  const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 160) + "px"; };
  input.addEventListener("input", () => { grow(); render(true); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } });
  send.addEventListener("click", submit);

  function render(inputOnly) {
    const t = getThread(s);
    const busy = t.some((x) => !x.a && !x.error);
    if (!inputOnly) {
      log.replaceChildren(...t.flatMap((turn) => [
        h("div", { class: "bubble q" }, turn.q),
        turn.a ? answerEl(turn.a, turn.web)
          : turn.error ? h("div", { class: "bubble a err" }, h("div", { class: "who" }, "Claude"), turn.error)
          : h("div", { class: "bubble a pending" }, h("span", { class: "typing" }, h("i"), h("i"), h("i")),
              turn.web ? "Searching the web… usually 2 to 5 minutes. You can keep reading."
                       : "Reading the article… usually 1 to 2 minutes. You can keep reading."),
      ]));
      log.hidden = !t.length;
    }
    input.disabled = busy;
    input.placeholder = busy ? "Waiting for Claude…" : web ? "Ask Claude, with a web search…"
      : t.length ? "Ask a follow-up…" : "Ask Claude about this article…";
    webBtn.disabled = busy;
    send.disabled = busy || !input.value.trim();
  }

  async function submit() {
    const text = input.value.trim();
    if (!text || getThread(s).some((x) => !x.a && !x.error)) return;
    const id = `${dayOf(s)}-${s.story_id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.replace(/[^A-Za-z0-9_-]/g, "");
    const history = getThread(s).filter((x) => x.a).slice(-10).map((x) => ({ q: x.q, a: x.a }));
    updateThreads((all) => { (all[threadKey(s)] = all[threadKey(s)] || []).push({ id, q: text, at: Date.now(), ...(web ? { web: true } : {}) }); });
    input.value = ""; grow(); render();
    let ok = false;
    if (DEMO) {
      ok = true;
      if (web) setTimeout(() => { patchTurn(id, { web: true, a: "This is the demo, so no real search ran. With Search the web on, Claude starts from the article, then searches for newer or outside information and says which points came from where.\n\nSources:\n- Example: https://www.bnnbloomberg.ca/" }); refreshAsk(); }, 2500);
      else setTimeout(() => { patchTurn(id, { a: "This is the demo, so no real question was sent. In the app, Claude answers from the article and its summary, says when the article doesn't cover something, and marks its own math.\n\n- Answers usually take 1 to 2 minutes\n- Follow-up questions keep the conversation" }); refreshAsk(); }, 2500);
    } else {
      const q = { id, day: dayOf(s), story_id: s.story_id, title: s.title || s.line, question: text, history, at: new Date().toISOString(),
                  ...(web ? { web: true } : {}) };
      ok = await putFile(`questions/${id}.json`, { message: "Question from the reader app", branch: "main", content: b64(JSON.stringify(q, null, 1)) }).catch(() => false);
    }
    if (!ok) patchTurn(id, { error: "Couldn't send that. Check your connection and try again." });
    render();
    if (ok && !DEMO) pollAnswers();
  }

  wrap.append(log, h("div", { class: "ask-row" }, input, send), h("div", { class: "ask-tools" }, webBtn));
  wrap.refresh = () => render();
  render();
  return wrap;
}

function refreshAsk() { if (askBoxEl && askBoxEl.isConnected) askBoxEl.refresh(); }

async function pollAnswers() {
  clearTimeout(askTimer);
  if (DEMO || !config) return;
  let waiting = false;
  for (const [key, t] of Object.entries(threads())) {
    for (const turn of t) {
      if (turn.a || turn.error) continue;
      if (Date.now() - turn.at > ASK_GIVE_UP_MS) {
        patchTurn(turn.id, { error: "No answer after 10 minutes. GitHub may be slow or the Ask Claude job failed; try asking again." });
        continue;
      }
      try {
        const r = JSON.parse(await getFile(`answers/${turn.id}.json`));
        patchTurn(turn.id, r.answer ? { a: r.answer, ...(r.web ? { web: true } : {}) } : { error: r.error || "Claude couldn't answer that." });
        const open = askBoxEl && askBoxEl.isConnected && askBoxEl.dataset.key === key;
        if (!open) toast("Claude answered your question");
      } catch { waiting = true; }        // not answered yet
    }
  }
  refreshAsk();
  if (waiting && !document.hidden) askTimer = setTimeout(pollAnswers, ASK_POLL_MS);
}

async function sendTap(kind, story, onDone) {
  const ok = await saveTap(kind, story).catch(() => false);
  if (ok) toast(kind === "more" ? "Saved: more like this" : "Saved: less like this");
  else {
    const taps = loadJSON(TAPS_KEY, {}); delete taps[`${dayOf(story)}:${story.story_id}`]; saveJSON(TAPS_KEY, taps);
    toast("Not saved. Check your connection and try again.");
  }
  if (onDone) onDone(ok);
}

// ---------- day model ----------
function allStories(d) { return d.sections.flatMap((s) => s.stories); }
function topIds(d) {
  const ids = new Set(allStories(d).map((s) => s.story_id));
  let top = (d.top_stories || []).filter((id) => ids.has(id));
  if (!top.length) top = d.sections.map((s) => s.stories[0] && s.stories[0].story_id).filter(Boolean).slice(0, 3);
  return top;
}
function findStory(id) {
  if (!current) return null;
  return allStories(current).find((s) => s.story_id === id) ||
         (current.missed_yesterday || []).find((s) => s.story_id === id) ||
         (current.more || []).find((s) => s.story_id === id) ||
         ((catchup && catchup.items) || []).find((s) => s.story_id === id) || null;
}

// ---------- cards ----------
function metaLine(s, withTime) {
  const parts = h("div", { class: "meta" });
  const when = withTime ? fmtFull(s.published) : (fmtShort(s.published) || s.date || "");
  if (when) parts.append(h("span", {}, when));
  if (s._day) parts.append(h("span", { class: "tag when" }, dayDate(s._day).toLocaleDateString("en-CA", { weekday: "short" }) + "'s edition"));
  if (s.outside) parts.append(h("span", { class: "tag accent" }, "Outside your list"));
  if (s.paywalled) parts.append(h("span", { class: "tag" }, icon("lock", "ico tiny"), "Paywalled"));
  return parts;
}

function pubRow(s) {
  const name = publisher(s);
  const extra = (s.sources || []).length > 1 ? ` +${s.sources.length - 1}` : "";
  return h("div", { class: "pub" }, name ? badge(name) : null, h("span", { class: "pub-name" }, name + extra));
}

function moreButton(s) {
  return h("button", { class: "dots", "aria-label": "Options", onclick: (e) => { e.stopPropagation(); openSheet(s); } },
           icon("dots", "ico"));
}

function openable(el, s) {
  el.dataset.id = s.story_id;
  if (isRead(s)) el.classList.add("read");
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.addEventListener("click", () => openReader(s));
  el.addEventListener("keydown", (e) => { if (e.key === "Enter") openReader(s); });
  return el;
}

function bigCard(s, hero) {
  const card = h("article", { class: "card big" + (hero ? " hero" : "") });
  const pic = picture(s.image, hero ? "hero-pic" : "big-pic");
  if (pic) card.append(pic); else card.classList.add("noimg");
  card.append(h("div", { class: "card-body" },
    pubRow(s),
    h("h3", { class: "title" }, s.title),
    dek(s) ? h("p", { class: "dek" }, dek(s)) : null,
    h("div", { class: "card-foot" }, metaLine(s), moreButton(s))));
  return openable(card, s);
}

function rowCard(s, small) {
  const card = h("article", { class: "card row" + (small ? " small" : "") });
  card.append(h("div", { class: "row-text" },
    pubRow(s),
    h("h3", { class: "title" }, s.title || s.line),
    s.why_missed ? h("p", { class: "why" }, s.why_missed) : null,
    h("div", { class: "card-foot" }, metaLine(s), moreButton(s))));
  const pic = picture(s.image, "thumb");
  if (pic) card.append(pic); else card.classList.add("noimg");
  return openable(card, s);
}

function heading(text, opts = {}) {
  return h("div", { class: "sec-head" + (opts.accent ? " accent" : "") },
    h("h2", {}, text, opts.link ? icon("chev", "ico chev") : null),
    opts.sub ? h("p", { class: "sub" }, opts.sub) : null);
}

// ---------- the day ----------
function renderDay(d, day) {
  current = d; currentDay = day;
  if (observer) observer.disconnect();
  const chipList = [[TODAY, "Today"], ...d.sections.map((s) => [s.name, s.name])];
  if ((d.more || []).length) chipList.push([MORE, "More stories"]);
  if (catchupItems(day).length) chipList.splice(1, 0, [CATCH, "Catch up"]);
  if (!chipList.some(([k]) => k === filter)) filter = TODAY;
  const chips = h("nav", { class: "chips", "aria-label": "Categories" });
  for (const [key, label] of chipList) {
    chips.append(h("button", { class: "chip-btn" + (filter === key ? " on" : ""), "data-k": key === CATCH ? "catch" : null,
                               onclick: () => pick(key) }, label));
  }

  const feed = h("div", { class: "feed" });
  if (filter === TODAY) todayFeed(d, feed);
  else if (filter === MORE) {
    feed.append(h("div", { class: "catchup-slot" }, catchupBlock(day, false)));
    moreFeed(feed, d.more || [], "More Stories", "Everything else worth a look, most relevant first.");
  }
  else if (filter === CATCH) feed.append(catchupBlock(day, true));
  else sectionFeed(d, feed, filter);

  $main.replaceChildren(masthead(d, day), chips, feed);
  const on = chips.querySelector(".on");
  if (on) chips.scrollLeft = Math.max(0, on.offsetLeft - 20);
}

function pick(key) {
  filter = key;
  const chips = $main.querySelector(".chips");
  const stuck = chips && chips.getBoundingClientRect().top <= 1;
  renderDay(current, currentDay);
  if (stuck) {
    const mast = $main.querySelector(".masthead");
    window.scrollTo({ top: mast.offsetTop + mast.offsetHeight, behavior: "instant" });
  }
}

function masthead(d, day) {
  const latest = index && index.days[0] && index.days[0].date === day;
  const many = index && index.days.length > 1;
  const select = many ? h("select", { class: "day-select", "aria-label": "Choose a day" },
    index.days.map((x, i) => h("option", { value: x.date, selected: x.date === day },
      `${fmtWeekday(x.date)}, ${fmtLong(x.date)}` + (i === 0 ? " (latest)" : "")))) : null;
  if (select) select.addEventListener("change", () => { filter = TODAY; loadDay(select.value).catch(() => toast("Could not load that day.")); });
  return h("header", { class: "masthead" },
    h("div", { class: "mast-row" },
      h("div", { class: "brand" }, h("span", { class: "brand-mark" }), "Morning Read"),
      h("div", { class: "mast-actions" },
        h("button", { class: "round", "aria-label": "Refresh", onclick: () => refresh() }, icon("refresh")),
        h("button", { class: "round", "aria-label": "Settings", onclick: () => showSettings() }, icon("gear")))),
    h("label", { class: "dateline" },
      h("span", {}, fmtLong(d.date || day)),
      many ? icon("chevdown", "ico dl-chev") : null,
      select),
    h("p", { class: "kicker" }, (latest ? fmtWeekday(day) : "Past edition · " + fmtWeekday(day)) +
      (d.generated_at ? " · " + fmtTime(d.generated_at) : "") + (d.quiet_day ? " · Quiet day" : "")));
}

function runAlert(d, day) {
  // The run failed after this edition was made: say so, so a missing morning is never silent.
  if (!runStatus || runStatus.status !== "failed" || !index || index.days[0].date !== day) return null;
  const madeAt = new Date(d.generated_at || day + "T23:59:59");
  const failedAt = new Date(runStatus.at);
  if (!(failedAt > madeAt)) return null;
  return h("div", { class: "card alert" },
    h("div", { class: "alert-head" }, icon("alert", "ico tiny"),
      `The ${failedAt.toLocaleDateString("en-CA", { weekday: "long" })} morning run didn't finish`),
    h("p", {}, `You're seeing the last edition that did, from ${fmtWeekday(day)}. ${runStatus.reason ? "Reason: " + runStatus.reason : ""}`));
}

function todayFeed(d, feed) {
  const alert = runAlert(d, currentDay);
  if (alert) feed.append(alert);
  const offer = pushCard();
  if (offer) feed.append(offer);
  const top = topIds(d);
  const byId = Object.fromEntries(allStories(d).map((s) => [s.story_id, s]));
  feed.append(heading("Top Stories", { accent: true }));
  top.forEach((id, i) => feed.append(bigCard(byId[id], i === 0)));

  if ((d.missed_yesterday || []).length) {
    feed.append(heading("Missed Yesterday", { accent: true, sub: "Caught by the day-after check." }));
    d.missed_yesterday.forEach((s) => feed.append(rowCard(s)));
  }

  for (const sec of d.sections) {
    const rest = sec.stories.filter((s) => !top.includes(s.story_id));
    if (!rest.length) continue;
    const head = heading(sec.name, { link: true });
    head.classList.add("tappable");
    head.addEventListener("click", () => pick(sec.name));
    feed.append(head);
    rest.forEach((s) => feed.append(rowCard(s)));
  }

  feed.append(h("div", { class: "catchup-slot" }, catchupBlock(currentDay, false)));
  if ((d.more || []).length) moreFeed(feed, d.more, "More Stories", `${d.more.length} more, ranked by relevance to you.`);
  feed.append(coverage(d));
}

function sectionFeed(d, feed, name) {
  const sec = d.sections.find((s) => s.name === name);
  const top = topIds(d);
  const stories = [...sec.stories].sort((a, b) => (top.includes(b.story_id) ? 1 : 0) - (top.includes(a.story_id) ? 1 : 0));
  feed.append(heading(name, { accent: true }));
  stories.forEach((s, i) => feed.append(i === 0 ? bigCard(s, false) : rowCard(s)));
  const extra = (d.more || []).filter((m) => m.section === name);
  if (extra.length) moreFeed(feed, extra, `More in ${name}`, `${extra.length} more, ranked by relevance.`);
}

function moreFeed(feed, items, title, sub) {
  feed.append(heading(title, { sub }));
  const list = h("div", { class: "more-list" });
  const btn = h("button", { class: "pill wide" });
  const sentinel = h("div", { class: "sentinel" });
  let shown = 0;
  function reveal() {
    items.slice(shown, shown + PAGE).forEach((m) => list.append(rowCard(m, true)));
    shown = Math.min(items.length, shown + PAGE);
    btn.textContent = `Show ${Math.min(PAGE, items.length - shown)} more  ·  ${shown} of ${items.length}`;
    if (shown >= items.length) { btn.remove(); sentinel.remove(); if (observer) observer.disconnect(); }
  }
  btn.addEventListener("click", reveal);
  feed.append(list, btn, sentinel);
  reveal();
  if (observer) observer.disconnect();
  observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) reveal(); },
                                      { rootMargin: "600px" });
  setTimeout(() => sentinel.isConnected && observer.observe(sentinel), 400);
}

// ---------- catch up: earlier editions' stories you haven't opened ----------
function catchupItems(day) {
  if (!catchup || catchup.forDay !== day) return [];
  return catchup.items.filter((s) => !isRead(s)).slice(0, CATCHUP_MAX);
}

function catchupBlock(day, all) {
  if (!catchup || catchup.forDay !== day || !catchup.days) return h("div");
  const items = catchupItems(day);
  const span = catchup.days === 1 ? "the last edition" : `the last ${catchup.days} editions`;
  if (!items.length) {
    return h("div", { class: "caught-up" }, icon("check", "ico tiny"), `You're caught up: you've opened every story from ${span}.`);
  }
  const box = h("div", {}, heading("Catch Up", { accent: true, sub: `Stories from ${span} you haven't opened, top stories first.` }));
  const list = h("div", { class: "more-list" });
  const first = all ? items.length : 5;
  items.slice(0, first).forEach((s) => list.append(rowCard(s, true)));
  box.append(list);
  if (items.length > first) {
    const btn = h("button", { class: "pill wide" }, `Show ${items.length - first} more from earlier days`);
    btn.addEventListener("click", () => { items.slice(first).forEach((s) => list.append(rowCard(s, true))); btn.remove(); });
    box.append(btn);
  }
  return box;
}

async function loadCatchUp(day) {
  if (!index || !index.days.length || index.days[0].date !== day) return;   // only for the latest edition
  if (catchup && catchup.forDay === day) return;
  const cutoff = dayDate(day).getTime() - CATCHUP_DAYS * 864e5;
  const past = index.days.filter((x) => x.date < day && dayDate(x.date).getTime() >= cutoff);
  const today = current;
  const shown = new Set([...allStories(today), ...(today.missed_yesterday || []), ...(today.more || [])].map((s) => s.story_id));
  const days = await Promise.all(past.map((x) => getFile(x.file, true).then(JSON.parse).catch(() => null)));
  const tops = [], rest = [];
  past.forEach((entry, i) => {
    const d = days[i];
    if (!d) return;
    const top = topIds(d);
    const byId = Object.fromEntries(allStories(d).map((s) => [s.story_id, s]));
    const add = (s, bucket) => {
      if (!s || shown.has(s.story_id)) return;
      shown.add(s.story_id);
      bucket.push({ ...s, _day: entry.date });
    };
    top.forEach((id) => add(byId[id], tops));
    (d.missed_yesterday || []).forEach((s) => add(s, tops));
    allStories(d).forEach((s) => add(s, rest));
  });
  catchup = { forDay: day, items: [...tops, ...rest], days: days.filter(Boolean).length };
  if (currentDay !== day || !current) return;
  const slot = $main.querySelector(".catchup-slot");
  if (slot) slot.replaceChildren(catchupBlock(day, false));
  const chips = $main.querySelector(".chips");
  if (chips && catchupItems(day).length && !chips.querySelector("[data-k=catch]")) {
    const chip = h("button", { class: "chip-btn", "data-k": "catch", onclick: () => pick(CATCH) }, "Catch up");
    chips.insertBefore(chip, chips.children[1] || null);
  }
}

function coverage(d) {
  const cov = d.coverage || {};
  const fails = cov.failures || [];
  const box = h("section", { class: "card coverage" },
    h("div", { class: "cov-head" }, icon("eye"), h("h3", {}, "How complete is this?")),
    h("div", { class: "stats" },
      stat(cov.gathered ?? "–", "gathered"),
      stat(cov.candidates ?? "–", "candidates"),
      stat(cov.outside_items ?? 0, "outside list"),
      stat(fails.length, "not reached", fails.length ? "warn" : "")),
    d.check_note ? h("p", { class: "note" }, d.check_note) : null,
    d.left_out ? h("p", { class: "small" }, h("strong", {}, "Left out: "), d.left_out) : null,
    (cov.source_changes || []).length ? h("p", { class: "small" }, h("strong", {}, "Source changes: "), cov.source_changes.join(" ")) : null);
  if (fails.length) {
    box.append(h("div", { class: "fails" }, h("p", { class: "small strong" }, icon("alert", "ico tiny"), "Not reached today"),
      h("ul", {}, fails.map((f) => h("li", {}, f)))));
  }
  const btn = h("button", { class: "pill wide" }, "See everything gathered");
  const out = h("div", { class: "gathered" });
  btn.addEventListener("click", async () => {
    btn.disabled = true; btn.textContent = "Loading…";
    const entry = (index.days || []).find((x) => x.date === currentDay);
    try {
      out.replaceChildren(renderGathered(await getFile(entry && entry.gathered ? entry.gathered : `archive/${currentDay}-gathered.md`)));
      btn.remove();
    } catch { btn.disabled = false; btn.textContent = "Could not load it. Tap to retry."; }
  });
  box.append(btn, out);
  return box;
}
function stat(n, label, cls = "") {
  return h("div", { class: "stat " + cls }, h("div", { class: "n" }, String(n)), h("div", { class: "l" }, label));
}

function renderGathered(md) {
  const rows = md.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Status") && !l.startsWith("| ---"));
  const list = h("ol", { class: "gathered-list" });
  for (const row of rows) {
    const cells = row.split(" | ").map((c) => c.replace(/^\|\s*|\s*\|$/g, "").trim());
    const [st, outlets, when, headline] = cells;
    const m = /^\[(.*)\]\((.*)\)$/.exec(headline || "");
    const href = m ? safeUrl(m[2]) : null;
    list.append(h("li", {},
      h("span", { class: "tag" + (st === "IN EDITION" ? " accent" : "") }, st),
      h("div", { class: "g-title" }, href ? h("a", { href, target: "_blank", rel: "noopener noreferrer" }, m[1]) : (m ? m[1] : headline || "")),
      h("div", { class: "meta" }, [outlets, when].filter(Boolean).join(" · "))));
  }
  return h("div", {}, h("h3", { class: "g-head" }, `Everything gathered (${rows.length})`), list);
}

// ---------- reader (story page) ----------
function openReader(s, fromHistory) {
  if (!s) return;
  markRead(s);
  const url = safeUrl(s.url);
  const name = publisher(s) || "the source";
  const chosen = tapOf(s);
  const summary = (s.bullets && s.bullets.length) ? s.bullets : (s.line ? [s.line] : []);
  const paras = Array.isArray(s.text) ? s.text : [];

  const fb = h("div", { class: "feedback" });
  for (const kind of ["more", "less"]) {
    const b = h("button", { class: "pill" + (chosen === kind ? " on" : ""), "aria-pressed": chosen === kind ? "true" : "false" },
      icon(kind === "more" ? "up" : "down", "ico tiny"), kind === "more" ? "More like this" : "Less like this");
    b.addEventListener("click", () => {
      fb.querySelectorAll("button").forEach((x) => { x.classList.remove("on"); x.disabled = true; });
      b.classList.add("on");
      sendTap(kind, s, (ok) => {
        fb.querySelectorAll("button").forEach((x) => { x.disabled = false; });
        if (!ok) b.classList.remove("on");
      });
    });
    fb.append(b);
  }

  const pic = picture(s.image, "reader-pic");
  const headlineOnly = /headline only/i.test(summary.join(" "));
  const article = paras.length
    ? h("div", { class: "article" }, h("div", { class: "label" }, "Article"), paras.map((p) => h("p", {}, p)))
    : h("div", { class: "card empty-article" },
        h("p", {}, s.paywalled ? `This one is behind ${name}'s paywall, so only what's above was read.`
          : headlineOnly ? "Only the headline could be read for this one."
          : "The full article isn't saved in this edition."),
        url ? h("a", { class: "pill", href: url, target: "_blank", rel: "noopener noreferrer" }, `Open at ${name}`, icon("out", "ico tiny")) : null);

  const backLabel = filter !== TODAY && filter !== MORE ? filter : "Today";
  askBoxEl = askBox(s);
  askBoxEl.dataset.key = threadKey(s);
  const page = h("div", { class: "reader-page" },
    h("div", { class: "reader-bar" },
      h("button", { class: "back", onclick: () => closeReader() }, icon("back"), h("span", {}, backLabel)),
      h("div", { class: "bar-actions" },
        url && navigator.share ? h("button", { class: "round", "aria-label": "Share", onclick: () => navigator.share({ title: s.title || s.line, url }).catch(() => {}) }, icon("share")) : null,
        url ? h("a", { class: "round", href: url, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open at ${name}` }, icon("out")) : null)),
    pic ? h("figure", { class: "reader-fig" }, pic, (s.caption || s.address) ? h("figcaption", {}, s.caption || s.address) : null) : null,
    h("div", { class: "reader-body" },
      pubRow(s),
      h("h1", { class: "reader-title" }, s.title || s.line),
      metaLine(s, true),
      s.why_missed ? h("p", { class: "why" }, "Missed yesterday: " + s.why_missed) : null,
      s._day ? h("p", { class: "small" }, `From the ${fmtWeekday(s._day)}, ${fmtLong(s._day)} edition.`) : null,
      summary.length ? h("section", { class: "card summary" },
        h("div", { class: "label" }, "Summary"),
        h("ul", {}, summary.map((b) => h("li", {}, b))),
        s.address ? h("p", { class: "address" }, icon("pin", "ico tiny"), s.address) : null,
        (s.sources || []).length > 1 ? h("p", { class: "small" }, "Reported by " + s.sources.join(", ")) : null) : null,
      askBoxEl,
      fb,
      article,
      url && paras.length ? h("a", { class: "pill wide solid", href: url, target: "_blank", rel: "noopener noreferrer" },
        `Read it at ${name}`, icon("out", "ico tiny")) : null));

  $reader.replaceChildren(page);
  $reader.hidden = false;
  $reader.scrollTop = 0;
  $reader.style.transform = "";
  requestAnimationFrame(() => requestAnimationFrame(() => $reader.classList.add("open")));
  document.body.classList.add("noscroll");
  readerOpen = true;
  if (!fromHistory) history.pushState({ story: s.story_id, day: currentDay }, "");
}

function closeReader(fromHistory) {
  if (!readerOpen) return;
  if (!fromHistory) { history.back(); return; }
  readerOpen = false;
  $reader.classList.remove("open");
  $reader.style.transform = "";
  document.body.classList.remove("noscroll");
  setTimeout(() => { if (!readerOpen) { $reader.hidden = true; $reader.replaceChildren(); } }, 320);
}

window.addEventListener("popstate", (e) => {
  if (readerOpen) closeReader(true);
  else if (e.state && e.state.story && e.state.day === currentDay) openReader(findStory(e.state.story), true);
});

// Swipe right from the left edge to go back, like a native app.
(function edgeSwipe() {
  let x0 = null, y0 = 0, dx = 0;
  $reader.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (t.clientX < 28) { x0 = t.clientX; y0 = t.clientY; dx = 0; $reader.classList.add("dragging"); }
  }, { passive: true });
  $reader.addEventListener("touchmove", (e) => {
    if (x0 === null) return;
    const t = e.touches[0];
    dx = Math.max(0, t.clientX - x0);
    if (Math.abs(t.clientY - y0) > 40 && dx < 30) { x0 = null; $reader.classList.remove("dragging"); $reader.style.transform = ""; return; }
    $reader.style.transform = `translateX(${dx}px)`;
  }, { passive: true });
  $reader.addEventListener("touchend", () => {
    if (x0 === null) return;
    $reader.classList.remove("dragging");
    x0 = null;
    if (dx > 90) closeReader(); else $reader.style.transform = "";
  });
})();

// ---------- options sheet (•••) ----------
function openSheet(s) {
  const url = safeUrl(s.url);
  const chosen = tapOf(s);
  const close = () => { $sheet.classList.remove("open"); setTimeout(() => { $sheet.hidden = true; $sheet.replaceChildren(); }, 250); };
  const act = (label, ico, fn, on) => h("button", { class: "sheet-item" + (on ? " on" : ""), onclick: () => { close(); fn(); } },
    icon(ico, "ico"), h("span", {}, label), on ? icon("check", "ico check") : null);
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-label": "Story options" },
    h("div", { class: "sheet-title" }, s.title || s.line),
    h("div", { class: "sheet-group" },
      act("More like this", "up", () => sendTap("more", s), chosen === "more"),
      act("Less like this", "down", () => sendTap("less", s), chosen === "less")),
    h("div", { class: "sheet-group" },
      url && navigator.share ? act("Share", "share", () => navigator.share({ title: s.title || s.line, url }).catch(() => {})) : null,
      url ? act(`Open at ${publisher(s) || "source"}`, "out", () => window.open(url, "_blank", "noopener,noreferrer")) : null),
    h("button", { class: "sheet-cancel", onclick: close }, "Cancel"));
  sheet.querySelectorAll(".sheet-group").forEach((g) => { if (!g.children.length) g.remove(); });
  $sheet.replaceChildren(h("div", { class: "scrim", onclick: close }), sheet);
  $sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => $sheet.classList.add("open")));
}

// ---------- setup and settings ----------
function simplePage(title, ...children) {
  return [h("header", { class: "masthead" },
    h("div", { class: "mast-row" }, h("div", { class: "brand" }, h("span", { class: "brand-mark" }), "Morning Read")),
    h("div", { class: "dateline static" }, title)),
  h("div", { class: "feed" }, ...children)];
}

function showSetup(message) {
  const token = h("input", { type: "password", id: "token", autocomplete: "off", autocapitalize: "off",
                             spellcheck: "false", placeholder: "github_pat_…" });
  const repo = h("input", { type: "text", id: "repo", value: (config && config.repo) || DEFAULT_REPO,
                            autocapitalize: "off", spellcheck: "false" });
  const err = h("p", { class: "error" }, message || "");
  const save = h("button", { class: "pill wide solid", onclick: async () => {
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
  $main.replaceChildren(...simplePage("Set up",
    h("p", { class: "lede" }, "Paste the GitHub key you made for this app. It stays on this phone and only opens your morning-read repo."),
    h("div", { class: "card form" },
      h("label", { for: "token" }, "Key"), token,
      h("label", { for: "repo" }, "Repo"), repo),
    save, err,
    h("p", { class: "small center" }, "No key yet? ", h("a", { href: "?demo=1" }, "Look at the demo"), " first.")));
}

function showSettings() {
  const masked = config ? config.token.slice(0, 15) + "…" : "";
  $main.replaceChildren(...simplePage("Settings",
    h("div", { class: "card form" },
      h("div", { class: "kv" }, h("span", {}, "Repo"), h("span", {}, config ? config.repo : "(demo)")),
      config ? h("div", { class: "kv" }, h("span", {}, "Key"), h("span", {}, masked)) : null),
    h("button", { class: "pill wide solid", onclick: () => start(currentDay) }, "Back to the news"),
    pushSettings(),
    config ? h("button", { class: "pill wide", onclick: () => {
      navigator.clipboard.writeText(config.token).then(() => toast("Key copied"), () => toast("Couldn't copy. Use Replace key instead."));
    } }, "Copy key") : null,
    h("p", { class: "small" }, "To get a new app icon: tap Copy key, delete Morning Read from your Home Screen, open the app's link in Safari, tap Share, then Add to Home Screen, and paste the key when asked."),
    h("button", { class: "pill wide", onclick: () => showSetup() }, "Replace key"),
    h("button", { class: "pill wide danger", onclick: () => {
      localStorage.removeItem(CFG_KEY);
      Object.keys(localStorage).filter((k) => k.startsWith(CACHE_PREFIX)).forEach((k) => localStorage.removeItem(k));
      config = null; showSetup("Signed out. The key was removed from this phone.");
    } }, "Remove key from this phone")));
  window.scrollTo(0, 0);
}

// ---------- flow ----------
async function loadDay(date) {
  const entry = index.days.find((x) => x.date === date) || index.days[0];
  const latest = entry === index.days[0];
  const d = JSON.parse(await getFile(entry.file, !latest));
  renderDay(d, entry.date);
  window.scrollTo(0, 0);
  if (latest) loadCatchUp(entry.date).catch(() => {});
}

function emptyState(msg) {
  $main.replaceChildren(...simplePage("Today",
    h("div", { class: "card empty" }, h("p", {}, msg),
      h("button", { class: "pill wide solid", onclick: () => refresh() }, icon("refresh", "ico tiny"), "Check again"))));
}

async function start(keepDay) {
  if (!DEMO && !config) { showSetup(); return; }
  if (!current) status("Loading…");
  try {
    index = JSON.parse(await getFile("archive/index.json"));
  } catch (e) {
    if (e instanceof KeyError) { showSetup("GitHub refused the saved key. It may have expired or been revoked: paste a new one."); return; }
    if (e instanceof MissingError) { emptyState("No editions yet. The first real morning run will put one here."); return; }
    if (current) { renderDay(current, currentDay); toast("Offline. Showing the last copy."); return; }
    emptyState("Could not reach GitHub. Check your connection."); return;
  }
  try { runStatus = JSON.parse(await getFile("archive/status.json")); } catch { runStatus = null; }
  if (!index.days || !index.days.length) {
    emptyState(runStatus && runStatus.status === "failed" ? "The first run didn't finish. Reason: " + runStatus.reason : "No editions yet.");
    return;
  }
  const day = keepDay && index.days.some((x) => x.date === keepDay) ? keepDay : index.days[0].date;
  try { await loadDay(day); }
  catch { emptyState("Could not load the edition."); }
}

async function refresh() {
  $ptr.classList.add("spin");
  catchup = null;
  const latestBefore = index && index.days[0] && index.days[0].date;
  const viewing = currentDay && currentDay !== latestBefore ? currentDay : null;
  await start(viewing);
  $ptr.classList.remove("spin", "pull", "ready");
  if (latestBefore && index && index.days && index.days[0] && index.days[0].date !== latestBefore) toast("New edition");
}

// Pull down at the top to refresh.
(function pullToRefresh() {
  let y0 = null, pulled = 0;
  window.addEventListener("touchstart", (e) => {
    y0 = (!readerOpen && $sheet.hidden && window.scrollY <= 0) ? e.touches[0].clientY : null; pulled = 0;
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    pulled = e.touches[0].clientY - y0;
    $ptr.classList.toggle("pull", pulled > 30);
    $ptr.classList.toggle("ready", pulled > 90);
  }, { passive: true });
  window.addEventListener("touchend", () => {
    if (y0 === null) return;
    y0 = null;
    if (pulled > 90) refresh(); else $ptr.classList.remove("pull", "ready");
  });
})();

// Refresh when reopened after a while (the app stays in memory on iPhone).
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { pollAnswers(); if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); }
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 30 * 60 * 1000 && (config || DEMO) && !readerOpen) refresh();
});

if ("serviceWorker" in navigator && !DEMO) navigator.serviceWorker.register("sw.js").catch(() => {});
if (DEMO) document.body.classList.add("demo");
history.replaceState(null, "");
start().then(() => { pollAnswers(); checkPush(); });
// Tapping a notification while the app is open: show the new edition.
if ("serviceWorker" in navigator && !DEMO) navigator.serviceWorker.addEventListener("message", (e) => {
  if (e.data && e.data.type === "edition" && !readerOpen) refresh();
});
