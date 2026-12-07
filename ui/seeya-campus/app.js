// Seeya campus page: convocation day at the University of Toronto.
// It talks to the same small server as the map page (rooms, positions, messages) when there is one.
// server and the same rules: every fact shows what it rests on, nothing is
// stored but places and times, and the page still works with no server at all.

import { shared } from "./space.js";
import { OSM_KCC } from "./osm-kcc-base.js";
import { CAMPUS_LANGS, STR } from "./strings.js";
import { drawMap } from "./map.js";
import { enablePanZoom, fit } from "../seeya/map.js";
import { makeTranslator } from "../../src/seeya/i18n.js";
import { ACCESS, EDITION, HELP, MEET, ORIGINS, READ_ON, ROLES, SOURCES, buildCampus } from "../../src/seeya/campus/convocation-uoft.js";
import { buildGraph } from "../../src/seeya/campus/graph.js";
import { fmtClock, parseClock, planDay, walk } from "../../src/seeya/campus/day.js";
import { decodeShare, encodeShare, formatCode, parseCode } from "../../src/seeya/share.js";

const campus = buildCampus(OSM_KCC);
const graph = buildGraph(OSM_KCC);
const $ = (sel) => document.querySelector(sel);
const app = $("#app");
const KEY = "seeya.campus.v1";
const nowS = () => Date.now() / 1000;

// ---------- state ----------

const fresh = () => ({ lang: "zh", role: null, start: "", origin: "uoft-qp-nw", pace: "slow", done: {}, at: null, code: null, meet: null, meetT: 0, outbox: [] });
let state = fresh();
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved && typeof saved === "object") state = { ...fresh(), ...saved };
} catch { /* private mode or a damaged record: start clean */ }
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* nothing to do */ }
};
function tidy() {
  if (!CAMPUS_LANGS.some((l) => l.code === state.lang)) state.lang = "zh";
  if (!ROLES.some((r) => r.id === state.role)) state.role = null;
  if (parseClock(state.start) === null) state.start = "";
  if (!ORIGINS.some((o) => o.id === state.origin)) state.origin = "uoft-qp-nw";
  if (state.pace !== "usual") state.pace = "slow";
  if (state.meet && !campus.get(state.meet)) state.meet = null;
  if (state.at && !campus.get(state.at)) state.at = null;
  if (!state.done || typeof state.done !== "object") state.done = {};
  if (!Array.isArray(state.outbox)) state.outbox = [];
}
tidy();

const packs = {};
const { t, L } = makeTranslator({ getLang: () => state.lang, STR, getPack: () => packs[state.lang] ?? null });
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const langStatus = () => CAMPUS_LANGS.find((l) => l.code === state.lang)?.status;

async function useLang(code) {
  if (!CAMPUS_LANGS.some((l) => l.code === code)) return;
  if (!STR[code] && !packs[code]) {
    try { packs[code] = (await import(`./lang/${code}.js`)).default; } catch { return; }
  }
  state.lang = code;
  document.documentElement.lang = code === "zh" ? "zh-CN" : code;
  save();
}

function agoText(tSec) {
  const m = Math.max(0, Math.round((nowS() - tSec) / 60));
  const hours = Math.floor(m / 60);
  if (state.lang === "zh") return m < 1 ? "刚刚" : m < 60 ? `${m} 分钟前` : hours < 24 ? `${hours} 小时 ${m % 60} 分钟前` : `${Math.floor(hours / 24)} 天前`;
  if (state.lang === "fr") return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : hours < 24 ? `il y a ${hours} h ${m % 60} min` : `il y a ${Math.floor(hours / 24)} j`;
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : hours < 24 ? `${hours} h ${m % 60} min ago` : `${Math.floor(hours / 24)} d ago`;
}
const clockOf = (tSec) => {
  const d = new Date(tSec * 1000);
  return fmtClock(d.getHours() * 60 + d.getMinutes());
};

// ---------- the small server, if there is one ----------

const net = { server: null, room: null, roomGone: false };
const sent = new Set();

async function call(path, method = "GET", body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const res = await fetch(new URL(await shared(`/api/${path}`), location.origin), {
      method,
      signal: ctl.signal,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ...data };
  } catch {
    return { status: 0, ok: false, error: "offline" };
  } finally {
    clearTimeout(timer);
  }
}

/** A count of how often a feature is used. Nothing about who. */
function signal(key) {
  if (!net.server || sent.has(key)) return;
  sent.add(key);
  call("signal", "POST", { key });
}

async function probe() {
  if (!/^https?:$/.test(location.protocol)) { net.server = false; return; }
  const r = await call("ping");
  net.server = r.ok === true;
  if (net.server) {
    signal("use:campus_open");
    signal(`lang_ui:${state.lang}`);
    if (state.code) await pollRoom();
  }
}

async function flush() {
  if (!net.server || !state.code || !state.outbox.length) return;
  const rest = [];
  for (const body of state.outbox) {
    const r = await call(`rooms/${state.code}/position`, "POST", body);
    if (r.status === 0 || r.status === 429) rest.push(body);
  }
  state.outbox = rest;
  save();
}

/** Tell the family room about a place: note is the role that tapped, or "meet". */
async function tell(at, note) {
  if (!state.code) return;
  state.outbox.push({ at, note });
  save();
  // Send it, then read the room back, so this phone shows what the others will see.
  if (await pollRoom()) render();
}

async function pollRoom() {
  if (!net.server || !state.code) return false;
  await flush();
  const r = await call(`rooms/${state.code}`);
  if (r.status === 404) {
    const was = net.roomGone;
    net.roomGone = true;
    net.room = null;
    return !was;
  }
  if (!r.ok) return false;
  const before = net.room?.positions.length ?? -1;
  net.room = r;
  net.roomGone = false;
  // Whoever chose the meeting point last, everyone follows.
  const meet = roomView().meet;
  let moved = false;
  if (meet && meet.t > (state.meetT ?? 0) && campus.get(meet.at)) {
    moved = state.meet !== meet.at;
    state.meet = meet.at;
    state.meetT = meet.t;
    save();
  }
  return moved || before !== r.positions.length;
}

function roomView() {
  const out = { meet: null, who: {} };
  for (const p of net.room?.positions ?? []) {
    if (!campus.get(p.at)) continue; // a room code from another site on the same server: its places mean nothing here
    if (p.note === "meet") out.meet = p;
    else if (ROLES.some((r) => r.id === p.note)) out.who[p.note] = p;
  }
  return out;
}

// ---------- small pieces ----------

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t("copied"));
  } catch {
    toast(t("copyFail"));
  }
}

const placeName = (id) => L(campus.get(id)?.names);
const BASIS = { official: "basisOfficial", osm: "basisOsm", inferred: "basisInferred" };

function srcLine(fact) {
  const basis = t(BASIS[fact.basis] ?? "basisOsm", { date: READ_ON });
  const links = (fact.src ?? []).map((key) => SOURCES[key]).filter(Boolean)
    .map((s) => `<a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">${h(s.org)} · ${h(s.title)}</a>`).join("; ");
  return `<span class="src">${h(basis)}${links ? ` · ${links}` : ""}</span>`;
}
const factList = (facts) => (facts?.length ? `<ul class="facts">${facts.map((f) => `<li>${h(L(f.t))}${srcLine(f)}</li>`).join("")}</ul>` : "");

function walkText(leg) {
  if (!leg || leg.same) return "";
  if (leg.ok === false) return `<div class="walk">${h(t("walkNone"))}</div>`;
  const from = placeName(leg.from);
  const main = leg.lo === leg.hi
    ? t("walkOne", { from, n: leg.hi, m: leg.metres })
    : t("walkRange", { from, lo: leg.lo, hi: leg.hi, s: leg.straight, m: leg.metres });
  const extra = [leg.lo !== leg.hi ? t("walkWhy") : "", leg.steps > 0 && leg.via === "paths" ? t("walkSteps") : ""].filter(Boolean).join(" ");
  return `<div class="walk">🚶 ${h(main)}${extra ? `<small>${h(extra)}</small>` : ""}</div>`;
}
const walkShort = (leg) => (!leg || leg.ok === false ? "—" : leg.same ? t("mins", { n: 0 }) : leg.lo === leg.hi ? t("mins", { n: leg.hi }) : t("minsRange", { lo: leg.lo, hi: leg.hi }));

function mapBox(opts) {
  return `<div class="mapbox">${drawMap({ base: OSM_KCC, approxLabel: t("approx"), aria: t("mapLabel"), credit: OSM_KCC.meta.attribution, ...opts })}` +
    `<div class="zoom"><button type="button" data-act="zoom-in" aria-label="${h(t("zoomIn"))}">+</button><button type="button" data-act="zoom-out" aria-label="${h(t("zoomOut"))}">−</button></div></div>`;
}

function shareLink(id, { meet = false } = {}) {
  const query = encodeShare({ at: id, t: nowS(), code: state.code ?? undefined });
  const extra = [meet ? "m=1" : "", state.start ? `start=${encodeURIComponent(state.start)}` : ""].filter(Boolean).join("&");
  return `${location.origin}${location.pathname}#/see?${query}${extra ? `&${extra}` : ""}`;
}

// ---------- routes ----------

function route() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  return { path: path || "", query: new URLSearchParams(query) };
}
const go = (path) => { location.hash = `#/${path}`; };

/** A link can carry a setup: a graduate sends "#/day?start=14:30&role=guest" to the family. */
async function absorb(query) {
  let touched = false;
  const role = query.get("role");
  if (ROLES.some((r) => r.id === role)) { state.role = role; touched = true; }
  const start = query.get("start");
  if (parseClock(start) !== null) { state.start = fmtClock(parseClock(start)); touched = true; }
  const meet = query.get("meet");
  if (meet && campus.get(meet)) { state.meet = meet; touched = true; }
  const lang = query.get("lang");
  if (lang && lang !== state.lang) { await useLang(lang); touched = true; }
  if (touched) save();
}

function top(title, sub) {
  const langs = CAMPUS_LANGS.map((l) => `<button type="button" data-act="lang" data-v="${l.code}" aria-pressed="${l.code === state.lang}" lang="${l.code}">${h(l.name)}</button>`).join("");
  return `<header class="top"><div class="row"><span class="brand">${h(t("brand"))}</span><span class="tag">${h(t("unofficialTag"))}</span><div class="langs" role="group" aria-label="${h(t("chooseLang"))}">${langs}</div></div>` +
    `<h1>${h(title)}</h1>${sub ? `<div class="sub">${h(sub)}</div>` : ""}</header>` +
    (langStatus() === "draft" ? `<div class="pad" style="padding-bottom:0"><div class="note">${h(t("draftTag"))} · ${h(t("draftNote"))}</div></div>` : "");
}

function nav(current) {
  const item = (path, icon, label) => `<a href="#/${path}" ${current === path ? 'aria-current="page"' : ""}><span class="ic" aria-hidden="true">${icon}</span>${h(t(label))}</a>`;
  return `<nav class="nav"><div class="in">${item("day", "🗓️", "navDay")}${item("meet", "📍", "navMeet")}${item("family", "👪", "navFamily")}${item("help", "🛟", "navHelp")}</div></nav>`;
}

const foot = () => `<p class="foot">${h(L(EDITION.unofficial))} <a href="#/about">${h(t("aboutTitle"))}</a></p>`;

function setupScreen() {
  const roles = ROLES.map((r) => `<button type="button" class="tile" data-act="role" data-v="${r.id}" aria-pressed="${state.role === r.id}"><span class="ic" aria-hidden="true">${r.icon}</span><span>${h(L(r.name))}</span></button>`).join("");
  const origins = ORIGINS.map((o) => `<option value="${o.id}" ${state.origin === o.id ? "selected" : ""}>${h(L(o.name))}</option>`).join("");
  return top(L(EDITION.name), L(EDITION.where)) + `<main class="pad">
    <div class="note plain">${h(L(EDITION.wording))}</div>
    <h2>${h(t("whoAreYou"))}</h2><div class="tiles">${roles}</div>
    <label class="field" for="start">${h(t("whenQ"))}</label>
    <input id="start" type="time" value="${h(state.start)}" data-field="start">
    <p class="hint">${h(t("whenHint"))}</p>
    <label class="field" for="origin">${h(t("fromQ"))}</label>
    <select id="origin" data-field="origin">${origins}</select>
    <label class="field" for="pace">${h(t("paceQ"))}</label>
    <select id="pace" data-field="pace"><option value="slow" ${state.pace === "slow" ? "selected" : ""}>${h(t("paceSlow"))}</option><option value="usual" ${state.pace === "usual" ? "selected" : ""}>${h(t("paceUsual"))}</option></select>
    <div class="btns"><button type="button" class="btn primary wide" data-act="go">${h(t("go"))}</button></div>
  </main>` + foot();
}

function currentPlan() {
  const start = parseClock(state.start);
  if (!state.role || start === null) return null;
  return planDay({ role: state.role, start, origin: state.origin, meet: state.meet, pace: state.pace, graph, campus });
}

function dayScreen() {
  const plan = currentPlan();
  if (!plan) return setupScreen();
  const role = ROLES.find((r) => r.id === state.role);
  const nowStep = plan.steps.find((s) => !state.done[s.id] && !s.span) ?? null;
  const focus = nowStep?.placeId ? campus.get(nowStep.placeId) : null;
  const pins = [];
  const meetPlace = state.meet ? campus.get(state.meet) : null;
  if (meetPlace?.at && meetPlace.id !== focus?.id) pins.push({ at: meetPlace.at, cls: "meet", label: t("roleMeet"), approx: meetPlace.approx });
  const me = state.at ? campus.get(state.at) : nowStep?.leg?.ok ? campus.get(nowStep.leg.from) : null;
  if (me?.at && me.id !== focus?.id) pins.push({ at: me.at, cls: "me" });
  if (focus?.at) pins.push({ at: focus.at, cls: focus.id === state.meet ? "meet" : "mark", label: L(focus.names).split(" · ")[0], approx: focus.approx });
  const leg = nowStep?.leg?.ok ? nowStep.leg : null;
  const view = fit(leg ? leg.pts : pins.length ? pins.map((p) => p.at) : [campus.get("uoft-conhall").at, campus.get("uoft-msb").at], { min: 200, pad: 50 });

  const cards = plan.steps.map((s) => {
    const done = state.done[s.id];
    const place = s.placeId ? campus.get(s.placeId) : null;
    let when = "";
    if (s.span) when = `${fmtClock(s.at)} · ${t("until", { a: fmtClock(s.until.earliest), b: fmtClock(s.until.latest) })}`;
    else if (typeof s.at === "number") when = t("by", { time: fmtClock(s.at) });
    else if (s.deadline) when = t("deadline", { a: fmtClock(s.deadline.earliest), b: fmtClock(s.deadline.latest) });
    const meetMissing = s.place === "meet" && !place;
    const button = s.span || meetMissing ? "" : done
      ? `<div class="btns"><span class="btn done">✓ ${h(t("arrivedAt", { time: clockOf(done) }))}</span><button type="button" class="btn quiet" data-act="undo" data-step="${s.id}">${h(t("undo"))}</button></div>`
      : `<div class="btns"><button type="button" class="btn primary" data-act="arrive" data-step="${s.id}" data-place="${h(s.placeId ?? "")}">${h(t("arrived"))}</button></div>`;
    return `<section class="step${done ? " done" : s === nowStep ? " now" : ""}">
      ${when ? `<span class="when">${h(when)}</span>` : ""}
      <h3>${h(L(s.title))}</h3>
      ${place ? `<div class="place">${place.icon} ${h(L(place.names))}</div><div class="where">${h(L(place.where))}</div>` : ""}
      ${meetMissing ? `<div class="btns"><a class="btn primary" href="#/meet">${h(t("meetNone"))}</a></div>` : ""}
      ${s.led ? `<div class="walk">${h(t("led"))}</div>` : walkText(s.leg)}
      ${factList(s.facts)}
      ${(s.unknown ?? []).map((u) => `<div class="unknown"><b>${h(t("notChecked"))}</b>${h(L(u))}</div>`).join("")}
      ${button}
    </section>`;
  }).join("");

  const leave = plan.leave !== null ? `<p><b>${h(t("leaveBy", { time: fmtClock(plan.leave), place: placeName(state.origin) }))}</b></p>` : "";
  return top(t("dayTitle", { role: L(role.short), time: fmtClock(plan.start) }), L(EDITION.where)) + `<main class="pad">
    <div class="card">${leave}<a class="btn quiet" href="#/setup">${h(t("change"))}</a></div>
    ${mapBox({ view, pins, line: leg ? { pts: leg.pts, open: leg.via === "open" } : null })}
    ${cards}
  </main>` + foot() + nav("day");
}

function meetScreen() {
  const refs = [["uoft-conhall", "meetFromHall"], ["uoft-sf", "meetFromSF"], ["uoft-msb", "meetFromMSB"]];
  const cands = MEET.candidates.map((c) => {
    const place = campus.get(c.id);
    if (!place?.at) return "";
    const on = state.meet === c.id;
    const dists = refs.map(([from, label]) => `${h(t(label))} ${h(walkShort(walk(graph, campus, from, c.id, state.pace)))}`).join(" · ");
    return `<div class="cand${on ? " on" : ""}"><span class="ic" aria-hidden="true">${place.icon}</span><div class="body">
      <div class="name">${h(L(place.names))}</div><div class="where">${h(L(place.where))}</div>
      <div>${h(L(c.note.t))}${srcLine(c.note)}</div><div class="dist">🚶 ${dists}</div></div>
      <button type="button" class="btn${on ? " done" : ""}" data-act="pick" data-v="${c.id}" aria-pressed="${on}">${h(t(on ? "meetPicked" : "meetPick"))}</button></div>`;
  }).join("");
  const pins = MEET.candidates.map((c) => campus.get(c.id)).filter((p) => p?.at && p.id !== state.meet).map((p) => ({ at: p.at, cls: "dim" }));
  const chosen = state.meet ? campus.get(state.meet) : null;
  if (chosen?.at) pins.push({ at: chosen.at, cls: "meet", label: L(chosen.names).split("（")[0].split(" (")[0], approx: chosen.approx });
  const view = fit([...MEET.candidates.map((c) => campus.get(c.id)?.at).filter(Boolean), campus.get("uoft-conhall").at], { min: 220, pad: 40 });
  let share = "";
  if (chosen) {
    const text = `${t("meetSentence", { name: L(chosen.names), where: L(chosen.where) })} ${shareLink(chosen.id, { meet: true })}`;
    share = `<h2>${h(t("meetShare"))}</h2><div class="share" id="share-text">${h(text)}</div><div class="btns"><button type="button" class="btn primary" data-act="copy" data-from="share-text">${h(t("copy"))}</button></div>`;
  }
  return top(t("meetTitle"), chosen ? t("meetNow", { name: L(chosen.names) }) : t("meetNone")) + `<main class="pad">
    <div class="card"><p>${h(L(MEET.intro.t))}${srcLine(MEET.intro)}</p><p>${h(L(MEET.advice))}</p></div>
    ${mapBox({ view, pins })}
    ${cands}${share}
  </main>` + foot() + nav("meet");
}

function familyScreen() {
  let body = "";
  if (net.server === false) body = `<div class="note">${h(t("familyNoServer"))}</div>`;
  else if (state.code) {
    const rv = roomView();
    const rows = ROLES.map((r) => {
      const p = rv.who[r.id];
      return p ? `<div class="who">${r.icon} <span>${h(t("familyLast", { who: L(r.short), place: placeName(p.at), ago: agoText(p.t) }))}</span></div>` : "";
    }).join("");
    const meet = state.meet ? `<div class="who">📍 <span>${h(t("meetNow", { name: placeName(state.meet) }))}</span></div>` : "";
    body = (net.roomGone ? `<div class="note">${h(t("familyGone"))}</div>` : "") +
      `<div class="card"><div>${h(t("familyCode", { code: "" }))}</div><div class="code">${h(formatCode(state.code))}</div>
      <div class="btns"><button type="button" class="btn" data-act="copy" data-text="${h(formatCode(state.code))}">${h(t("copy"))}</button></div></div>
      <div class="card">${rows || meet ? rows + meet : `<p>${h(t("familyNobody"))}</p>`}</div>
      <div class="btns"><button type="button" class="btn quiet" data-act="room-leave">${h(t("familyLeave"))}</button></div>`;
  } else {
    body = `<div class="btns"><button type="button" class="btn primary wide" data-act="room-new">${h(t("familyNew"))}</button></div>
      <label class="field" for="code">${h(t("familyJoin"))}</label>
      <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="9" placeholder="1234 5678">
      <div class="btns"><button type="button" class="btn wide" data-act="room-join">${h(t("familyJoinBtn"))}</button></div>`;
  }
  return top(t("familyTitle"), "") + `<main class="pad"><p>${h(t("familyIntro"))}</p>${body}<p class="hint">${h(t("familyKeeps"))}</p></main>` + foot() + nav("family");
}

function helpScreen() {
  const people = HELP.map((p) => `<div class="card"><b>${p.icon} ${h(L(p.name))}</b><p>${h(L(p.say.t))}${srcLine(p.say)}</p>${p.tel ? `<a class="btn primary" href="tel:${h(p.tel.replace(/[^0-9+]/g, ""))}">${h(t("call", { tel: p.tel }))}</a>` : ""}</div>`).join("");
  return top(t("helpTitle"), "") + `<main class="pad">${people}<h2>${h(t("accessTitle"))}</h2><div class="card">${factList(ACCESS)}</div></main>` + foot() + nav("help");
}

function aboutScreen() {
  const sources = Object.values(SOURCES).map((s) => `<li><a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">${h(s.org)} · ${h(s.title)}</a></li>`).join("");
  return top(t("aboutTitle"), "") + `<main class="pad">
    <div class="card"><p><b>${h(L(EDITION.unofficial))}</b></p><p>${h(L(EDITION.wording))}</p><p>${h(t("aboutData", { date: (campus.stamp ?? "").slice(0, 10) }))}</p><p>${h(t("familyKeeps"))}</p></div>
    <h2>${h(t("aboutSources"))}</h2><div class="card"><ul class="facts">${sources}</ul><span class="src">${h(t("basisOfficial", { date: READ_ON }))}</span></div>
    <div class="btns"><a class="btn" href="#/day">${h(t("back"))}</a></div>
  </main>` + nav("");
}

function seeScreen(query) {
  const seen = decodeShare(query.toString(), { now: nowS() });
  const place = seen ? campus.get(seen.at) : null;
  if (!place?.at) return top(t("seeTitle"), "") + `<main class="pad"><div class="note">${h(t("seeBad"))}</div><div class="btns"><a class="btn primary" href="#/setup">${h(t("seeOpen"))}</a></div></main>`;
  const isMeet = query.get("m") === "1";
  const stale = seen.stale ? `<div class="note">${h(t("seeStale", { ago: agoText(seen.t) }))}</div>` : "";
  const title = isMeet ? t("seeMeet", { name: L(place.names) }) : `${L(place.names)} · ${agoText(seen.t)}`;
  const actions = isMeet
    ? `<button type="button" class="btn primary wide" data-act="adopt" data-v="${place.id}" data-code="${h(seen.code ?? "")}">${h(t("seeUse"))}</button>`
    : `<a class="btn primary wide" href="#/day">${h(t("seeOpen"))}</a>`;
  return top(t("seeTitle"), title) + `<main class="pad">${stale}
    ${mapBox({ view: fit([place.at, campus.get("uoft-conhall").at], { min: 200, pad: 50 }), pins: [{ at: place.at, cls: isMeet ? "meet" : "mark", label: L(place.names).split("（")[0].split(" (")[0], approx: place.approx }] })}
    <div class="card"><b>${place.icon} ${h(L(place.names))}</b><div class="where">${h(L(place.where))}</div></div>
    <div class="btns">${actions}</div>
  </main>` + foot();
}

let pz = null;
function render() {
  const { path, query } = route();
  const screens = { "": dayScreen, day: dayScreen, setup: setupScreen, meet: meetScreen, family: familyScreen, help: helpScreen, about: aboutScreen };
  app.innerHTML = path === "see" ? seeScreen(query) : (screens[path] ?? dayScreen)();
  document.title = `${t("brand")} · ${L(EDITION.name)} (${t("unofficialTag")})`;
  pz = enablePanZoom(app.querySelector("svg.c-map")) ?? null;
}

// ---------- actions ----------

app.addEventListener("change", (e) => {
  const field = e.target?.dataset?.field;
  if (!field) return;
  state[field] = e.target.value;
  tidy();
  save();
});

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  if (act === "lang") { await useLang(el.dataset.v); signal(`lang_ui:${state.lang}`); render(); }
  else if (act === "role") { state.role = el.dataset.v; save(); render(); }
  else if (act === "go") {
    const typed = $("#start")?.value;
    if (parseClock(typed) !== null) state.start = fmtClock(parseClock(typed));
    if (!state.role) return toast(t("needRole"));
    if (parseClock(state.start) === null) return toast(t("needTime"));
    save();
    signal(`use:campus_${state.role}`);
    go("day");
  } else if (act === "arrive") {
    state.done[el.dataset.step] = nowS();
    const place = el.dataset.place;
    if (place && campus.get(place)) { state.at = place; tell(place, state.role); }
    save();
    signal("use:campus_arrive");
    render();
  } else if (act === "undo") { delete state.done[el.dataset.step]; save(); render(); }
  else if (act === "pick") {
    state.meet = el.dataset.v;
    state.meetT = nowS();
    save();
    tell(state.meet, "meet");
    signal("use:campus_meet");
    render();
  } else if (act === "copy") copyText(el.dataset.text ?? document.getElementById(el.dataset.from)?.textContent ?? "");
  else if (act === "zoom-in") pz?.zoomIn();
  else if (act === "zoom-out") pz?.zoomOut();
  else if (act === "room-new") {
    const r = await call("rooms", "POST", {});
    if (r.ok) {
      state.code = r.code;
      save();
      signal("use:campus_code");
      if (state.meet) await tell(state.meet, "meet");
      await pollRoom();
    } else toast(t("familyNoServer"));
    render();
  } else if (act === "room-join") {
    const code = parseCode($("#code")?.value);
    if (!code) return toast(t("familyBad"));
    state.code = code;
    net.roomGone = false;
    save();
    await pollRoom();
    if (net.roomGone) { state.code = null; save(); toast(t("familyGone")); }
    render();
  } else if (act === "room-leave") { state.code = null; state.outbox = []; net.room = null; net.roomGone = false; save(); render(); }
  else if (act === "adopt") {
    state.meet = el.dataset.v;
    state.meetT = nowS();
    const code = parseCode(el.dataset.code);
    if (code && !state.code) state.code = code;
    save();
    go(currentPlan() ? "day" : "setup");
    if (state.code && net.server) pollRoom();
  }
});

window.addEventListener("hashchange", async () => {
  await absorb(route().query);
  render();
  window.scrollTo(0, 0);
  // Opening a screen is a reason to look: nobody should wait for the next tick to see their family.
  if (state.code && net.server && (await pollRoom())) render();
});

setInterval(async () => {
  if (document.hidden || !state.code || !net.server) return;
  if (await pollRoom()) render();
}, 8000);

await useLang(state.lang);
await absorb(route().query);
render();
probe().then(render);
