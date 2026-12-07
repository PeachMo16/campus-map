// Seeya campus map: the map is the page.
// A full-screen map, a search box that leads straight to a route, and Seeya
// folded into a button at the lower right. Same rules as the rest of Seeya:
// every fact shows what it rests on, the phone's location never leaves the
// phone, and nothing here needs a language model.

import { GO_LANGS, STR } from "./go-strings.js";
import { WELCOME } from "./welcome-strings.js";
import { PHOTOS } from "./photos.js";
import { WANT, makeTranslator } from "../../src/seeya/i18n.js";
import { OPEN_FACTOR, buildGraph, minutes } from "../../src/seeya/campus/graph.js";
import { buildUTSG } from "../../src/seeya/campus/utsg.js";
import { createFinder } from "../../src/seeya/campus/find.js";
import { describeRoute, progress } from "../../src/seeya/campus/directions.js";
import { createCampusAgent } from "../../src/seeya/campus/agent.js";
import { READ_ON, ROOM_RULE, SOURCES as SOURCES_UTSG } from "../../src/seeya/campus/utsg-notes.js";
import { SOURCES_UTSC } from "../../src/seeya/campus/utsc-notes.js";
import { SOURCES_UTM } from "../../src/seeya/campus/utm-notes.js";
import { CAMPUSES, campusAt } from "../../src/seeya/campus/campuses.js";
import { hasServer, shared } from "./space.js";

// ---------- which campus ----------
// One page, several campuses. The choice is kept on the phone; "?campus=utsc" in a link picks one for whoever opens it.
const CAMPUS_KEY = "seeya.campus.which";
const asked = new URLSearchParams(location.search).get("campus");
let kept = null;
try { kept = localStorage.getItem(CAMPUS_KEY); } catch { /* private mode */ }
const campus = CAMPUSES[asked] ?? CAMPUSES[kept] ?? CAMPUSES.utsg;
// each campus is one extract of the open map; only the one in use is downloaded
const BASE = campus.id === "utsc" ? (await import("./osm-utsc-base.js")).OSM_UTSC : campus.id === "utm" ? (await import("./osm-utm-base.js")).OSM_UTM : (await import("./osm-utsg-base.js")).OSM_UTSG;
const SOURCES = { ...SOURCES_UTSG, ...SOURCES_UTSC, ...SOURCES_UTM };
function switchCampus(id) {
  if (!CAMPUSES[id] || id === campus.id) return;
  try { localStorage.setItem(CAMPUS_KEY, id); } catch { /* it will last for this visit only */ }
  location.replace(`${location.pathname}?campus=${id}`);
}

const Lf = window.L;
const graph = buildGraph(BASE);
const lib = buildUTSG(BASE, graph, campus);
const SAFETY = lib.safety;
const finder = createFinder(lib);
const agent = createCampusAgent({ lib, finder });
const $ = (sel) => document.querySelector(sel);
const KEY = "seeya.campus.go.v1";
const nowS = () => Date.now() / 1000;

// ---------- positions: the base's metres ↔ the map's latitude and longitude ----------

const { lat: LAT0, lon: LON0 } = BASE.meta.origin;
const KX = Math.cos((LAT0 * Math.PI) / 180) * 111320;
const KY = 110574;
const ll = (p) => [LAT0 - p[1] / KY, LON0 + p[0] / KX];
const xy = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const [BX0, BY0, BX1, BY1] = BASE.bounds;
const onCampus = (p) => p[0] > BX0 - 150 && p[0] < BX1 + 150 && p[1] > BY0 - 150 && p[1] < BY1 + 150;

// ---------- state ----------

const fresh = () => ({ lang: "zh", welcomed: false, origin: null, chat: [], session: {}, pace: "usual", big: false, hc: false, speak: false, noSteps: false, shareWalks: null, walks: [] });
let state = fresh();
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved && typeof saved === "object") state = { ...fresh(), ...saved };
} catch { /* private mode or a damaged record: start clean */ }
// Language and display settings follow the person; where they started from, what they walked and what
// they said to Seeya belong to one campus. Each campus keeps its own, and only the one in use is in hand.
const LISTS = ["origin", "chat", "session", "walks"];
state.per = state.per && typeof state.per === "object" ? state.per : {};
if ((state.listsOf ?? "utsg") !== campus.id) {
  state.per[state.listsOf ?? "utsg"] = Object.fromEntries(LISTS.map((k) => [k, state[k]]));
  Object.assign(state, { origin: null, chat: [], session: {}, walks: [] }, state.per[campus.id] ?? {});
}
state.listsOf = campus.id;
delete state.per[campus.id];
if (!Array.isArray(state.chat)) state.chat = [];
if (!Array.isArray(state.walks)) state.walks = [];
if (state.origin && (state.origin.id ? !lib.get(state.origin.id) : !(state.origin.at && onCampus(state.origin.at)))) state.origin = null; // a starting point on the other campus is no use here
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ ...state, chat: state.chat.slice(-60), walks: state.walks.slice(-40) })); } catch { /* nothing to do */ }
};
const ui = { sheet: null, nav: null, chat: false, backToChat: false, me: null, watch: null, strayed: 0, askedArrived: false, popular: [], popularTotal: 0, crowd: {}, reports: null, reportsAt: 0, hints: {}, timer: null };

/** Large text and high contrast are classes on the page; everything else follows from the stylesheet. */
function applyPrefs() {
  document.body.classList.toggle("big", Boolean(state.big));
  document.body.classList.toggle("hc", Boolean(state.hc));
}
const VOICE = { zh: "zh-CN", en: "en-CA", fr: "fr-CA", "zh-Hant": "zh-TW", hi: "hi-IN", pa: "pa-IN", ko: "ko-KR", ja: "ja-JP" };
/** Read a sentence aloud, when the person has asked for that. The phone's own voice; nothing is sent anywhere. */
function speak(text) {
  if (!state.speak || !("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = VOICE[state.lang] ?? "en-CA";
    window.speechSynthesis.speak(u);
  } catch { /* no voice on this phone */ }
}

const packs = {};
const { t, L: say } = makeTranslator({ getLang: () => state.lang, STR, getPack: () => packs[state.lang] ?? null });
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
if (!GO_LANGS.some((l) => l.code === state.lang)) state.lang = "zh";
const langStatus = () => GO_LANGS.find((l) => l.code === state.lang)?.status;
/** Chinese and English are built in; any other language is one file, fetched when someone picks it. */
async function useLang(code) {
  if (!GO_LANGS.some((l) => l.code === code)) return false;
  if (!STR[code] && !packs[code]) {
    try { packs[code] = (await import(`./lang/go-${code}.js`)).default; } catch { return false; }
  }
  state.lang = code;
  document.documentElement.lang = code === "zh" ? "zh-CN" : code;
  save();
  return true;
}

// ---------- the small server, if there is one ----------

// "online" means a server answers behind this page. On a static host everything below still runs on the phone,
// and the parts that would send something in (reports, what students know, walking times, counts) are not shown.
const online = await hasServer();
const sent = new Set();
function signal(key, { every = false } = {}) {
  if (!online || (!every && sent.has(key))) return;
  sent.add(key);
  shared("/api/signal").then((url) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) })).catch(() => {});
}
async function loadPopular() {
  if (!online) return;
  try {
    const r = await (await fetch(await shared("/api/popular"))).json();
    ui.popularTotal = r.total ?? 0;
    ui.popular = (r.top ?? []).map((x) => x.place).filter((id) => lib.get(id));
  } catch { /* no server: popularity stays unknown, and the assistant says so */ }
}

// ---------- the map ----------

const map = Lf.map("map", { zoomControl: false, minZoom: 14, maxZoom: 19, preferCanvas: true, maxBounds: [ll([BX0 - 250, BY1 + 250]), ll([BX1 + 250, BY0 - 250])], maxBoundsViscosity: 0.8 });
map.attributionControl.setPrefix(false);
map.setView(ll(lib.centre), 16);
// With a server, map images come through it (it keeps a copy of each, and the reader's browser talks to nobody else).
// Without one, they come straight from OpenStreetMap's tile servers, which ask to be told which site is asking.
const tiles = Lf.tileLayer(online ? "/tiles/osm/{z}/{x}/{y}.png" : "https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, ...(online ? {} : { referrerPolicy: "strict-origin-when-cross-origin" }), attribution: `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${h(t("credit"))}</a>` }).addTo(map);
let tilesOk = 0;
let tilesBad = 0;
let drewFallback = false;
tiles.on("tileload", () => { tilesOk += 1; });
tiles.on("tileerror", () => {
  tilesBad += 1;
  if (!tilesOk && tilesBad >= 4 && !drewFallback) {
    // No tiles (a static host, or no connection): draw the buildings ourselves so the page still works.
    drewFallback = true;
    const group = Lf.layerGroup().addTo(map);
    for (const b of BASE.buildings) Lf.polygon(b.pts.map(ll), { color: "#c3ccd9", weight: 1, fillColor: b.name ? "#c9d6ee" : "#dfe4ec", fillOpacity: 0.9, interactive: false }).addTo(group);
    group.eachLayer((layer) => layer.bringToBack());
    toast(t("tilesDown"));
  }
});
const layers = { hi: Lf.layerGroup().addTo(map), route: Lf.layerGroup().addTo(map), pins: Lf.layerGroup().addTo(map), me: Lf.layerGroup().addTo(map) };
const pinIcon = (cls) => Lf.divIcon({ className: "", html: `<div class="pin ${cls}"><b></b></div>`, iconSize: cls ? [18, 18] : [30, 30], iconAnchor: cls ? [9, 9] : [15, 34] });
const labelIcon = (text) => Lf.divIcon({ className: "", html: `<div class="pin-label">${h(text)}</div>`, iconSize: [0, 0], iconAnchor: [-12, 34] });

function drawMe() {
  layers.me.clearLayers();
  if (!ui.me) return;
  Lf.circleMarker(ll(ui.me), { radius: 8, color: "#fff", weight: 3, fillColor: "#1b5fd1", fillOpacity: 1, interactive: false }).addTo(layers.me);
}

function showPlaceOnMap(place) {
  layers.hi.clearLayers();
  layers.pins.clearLayers();
  if (place.kind === "building") for (const ring of place.rings) Lf.polygon(ring.map(ll), { color: "#b3261e", weight: 2, fillColor: "#b3261e", fillOpacity: 0.1, interactive: false }).addTo(layers.hi);
  Lf.marker(ll(place.pin ?? place.at), { icon: pinIcon(""), interactive: false }).addTo(layers.pins);
  Lf.marker(ll(place.pin ?? place.at), { icon: labelIcon(place.title), interactive: false }).addTo(layers.pins);
}

function drawRoute(route, origin) {
  layers.route.clearLayers();
  if (!route?.ok) return;
  const line = route.pts.map(ll);
  Lf.polyline(line, { color: "#fff", weight: 10, opacity: 0.95, interactive: false }).addTo(layers.route);
  Lf.polyline(line, { color: "#1b5fd1", weight: 6, opacity: 0.95, dashArray: route.via === "open" ? "2 10" : null, interactive: false }).addTo(layers.route);
  if (origin && !ui.me) Lf.marker(ll(origin.at), { icon: pinIcon("from"), interactive: false }).addTo(layers.route);
}

/** Put a point where it can be seen: above whatever is covering the bottom of the screen. */
function reveal(p, zoom) {
  const covered = ui.sheet ? ($("#sheet").offsetHeight || window.innerHeight * 0.34) : 0;
  map.setView(ll(p), Math.max(map.getZoom(), zoom ?? 17), { animate: false });
  if (covered) map.panBy([0, covered / 2 - 20], { animate: false });
}

// ---------- small pieces ----------

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3200);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch { toast(t("copyFail")); }
}
const BASIS = { official: "basisOfficial", osm: "basisOsm", inferred: "basisInferred", general: "basisGeneral" };
function srcLine(fact) {
  const basis = t(BASIS[fact.basis] ?? "basisOsm", { date: READ_ON });
  const links = (fact.src ?? []).map((key) => SOURCES[key]).filter(Boolean).map((s) => `<a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">${h(s.org)} · ${h(s.title)}</a>`).join("; ");
  return `<span class="src">${h(basis)}${links ? ` · ${links}` : ""}</span>`;
}
/** A name from the open map is a proper name and is shown as written; only the names this page gave (services, ceremony spots) have translations. */
const nameOf = (p) => (p.osm ? p.title : say(p.names) || p.title);
/** Building photos (Wikimedia Commons) are keyed by OSM way; a building drawn as several same-named parts takes the photo of whichever part has one. */
const photoByName = new Map(BASE.buildings.filter((b) => b.name && PHOTOS[b.id]).map((b) => [b.name, PHOTOS[b.id]]));
const photoOf = (p) => (p.osm && PHOTOS[p.osm]) || (p.kind === "building" ? photoByName.get(p.title) : null) || null;
/** The photo with its credit right beside it: author, licence and a link to the file's page, as the licences ask. */
function photoCredit(ph) {
  return `<a href="${h(ph.page)}" target="_blank" rel="noopener noreferrer">${h(t("photoCredit", { by: ph.by, licence: ph.licence }))}</a>`;
}
function photoImg(p, ph, cls) {
  return `<img class="${cls}" src="./${h(ph.file)}" width="${Number(ph.w) || ""}" height="${Number(ph.h) || ""}" alt="${h(nameOf(p))}" loading="lazy" decoding="async">`;
}
/** The marks that join pieces of a sentence, in the reader's own typography. */
const punct = () => (["zh", "zh-Hant", "ja"].includes(state.lang) ? { colon: "：", semi: "；", comma: "，" } : state.lang === "fr" ? { colon: " : ", semi: " ; ", comma: ", " } : { colon: ": ", semi: "; ", comma: ", " });
const factItem = (f) => `<li>${h(say(f.t))}${srcLine(f)}</li>`;

function origin() {
  if (ui.me) return { at: ui.me, label: t("you"), id: null };
  if (state.origin?.id) {
    const p = lib.get(state.origin.id);
    if (p) return { at: p.at, label: p.title, id: p.id };
  }
  if (state.origin?.at) return { at: state.origin.at, label: t("pickedPoint"), id: null };
  return null;
}

function walkTo(place, from = origin()) {
  if (!from) return null;
  const straight = Math.round(dist(from.at, place.at));
  if (straight < 4) return { ok: true, metres: 0, straight: 0, lo: 0, hi: 0, pts: [from.at, place.at], via: "open", steps: 0 };
  let r = graph.route(from.at, place.at, { avoidSteps: Boolean(state.noSteps) });
  let stepsForced = false;
  // No way round the steps on the map: show the way with steps and say so, rather than no way at all.
  if (!r.ok && state.noSteps) { r = graph.route(from.at, place.at); stepsForced = r.ok; }
  if (!r.ok) return { ok: false };
  const hi = minutes(r.metres, state.pace);
  const wandering = r.via === "paths" && r.metres > straight * 1.6;
  return { ...r, straight, hi, lo: wandering ? minutes(straight * OPEN_FACTOR, state.pace) : hi, stepsForced };
}
function agoWords(tSec) {
  const m = Math.max(0, Math.round((nowS() - tSec) / 60));
  return m < 1 ? t("agoNow") : m < 60 ? t("agoMin", { n: m }) : m < 1440 ? t("agoHour", { n: Math.floor(m / 60) }) : t("agoDay", { n: Math.floor(m / 1440) });
}
const REPORT_KINDS = ["seen", "closed", "works", "queue", "gone"];
async function loadReports(force = false) {
  if (!online || (!force && nowS() - ui.reportsAt < 60)) return;
  try { const r = await (await fetch(await shared("/api/reports"))).json(); if (r.ok) { ui.reports = r.reports; ui.reportsAt = nowS(); } } catch { /* keep what we had */ }
}
async function loadCrowd(from, to) {
  if (!online || !from || ui.crowd[`${from}>${to}`]) return false;
  try {
    const r = await (await fetch(`/api/campus/walks?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).json();
    if (r.ok) { ui.crowd[`${from}>${to}`] = r; return Boolean(r.enough); }
  } catch { /* no campus counters on this host */ }
  return false;
}
async function loadHints(id) {
  if (!online) return;
  try { const r = await (await fetch(`/api/campus/hints?place=${encodeURIComponent(id)}`)).json(); if (r.ok) ui.hints[id] = r.hints; } catch { /* none */ }
}
function reportsBlock(p) {
  if (!online) return ""; // nowhere to send a report, so none is asked for
  const now = nowS();
  const active = (ui.reports ?? []).filter((r) => r.place === p.id && r.expires > now).sort((a, b) => b.last - a.last);
  const list = active.length ? active.map((r) => `<p class="line">• ${h(t("repLine", { kind: t(`rep_${r.kind}`), n: r.count, ago: agoWords(r.last) }))}</p>`).join("") : `<p class="line"><small>${h(t("repNone"))}</small></p>`;
  const buttons = REPORT_KINDS.map((k) => `<button type="button" class="chip line-chip" data-act="report" data-id="${h(p.id)}" data-kind="${k}">${h(t(`rep_${k}`))}</button>`).join("");
  return `<h3 class="sec">${h(t("repTitle"))}</h3>${list}<div class="wrapchips">${buttons}</div>`;
}
function hintLine(x) {
  const bits = [x.floor ? (x.floor.startsWith("B") ? t("hintFloorB") : t("hintFloorLine", { n: x.floor })) : "", x.name || (x.room ?? ""), x.next ? t("hintNextLine", { name: x.next }) : "", x.via ? t(`via_${x.via}`) : ""].filter(Boolean);
  return `<p class="line">${bits.length ? `<b>${h(bits.join(" · "))}</b>` : ""}${x.text ? `${bits.length ? "<br>" : ""}“${h(x.text)}”` : ""}</p>`;
}
/** The inside of a building, as far as anyone has told the page: what students left, and a form to leave more. */
function hintsBlock(p, room) {
  if (p.kind !== "building") return "";
  const floorKey = (x) => (x.floor ? (x.floor.startsWith("B") ? -1 : Number(x.floor) || 0) : 99);
  const shown = (ui.hints[p.id] ?? []).filter((x) => !room?.room || !x.room || x.room === room.room).sort((a, b) => floorKey(a) - floorKey(b));
  const list = shown.length ? `<p class="line"><small>${h(t("hintShown"))}</small></p>${shown.map(hintLine).join("")}` : "";
  const floors = ["B", ...Array.from({ length: Math.max(6, Math.min(25, Number(p.levels) || 6)) }, (_, k) => String(k + 1))];
  const opt = (v, label) => `<option value="${h(v)}">${h(label)}</option>`;
  if (!online) return `<h3 class="sec">${h(t("hintTitle"))}</h3><p class="line"><small>${h(t("indoorNote"))}</small></p>`;
  return `<h3 class="sec">${h(t("hintTitle"))}</h3><p class="line"><small>${h(t("indoorNote"))}</small></p>${list}
    <form class="hint" data-id="${h(p.id)}" data-room="${h(room?.room ?? "")}">
      <p class="line"><small>${h(t("hintIntro"))}</small></p>
      <label>${h(t("hintName"))}<input type="text" name="name" maxlength="60" value="${h(room?.room ? `${room.code} ${room.room}` : "")}"></label>
      <label>${h(t("hintFloor"))}<select name="floor">${opt("", t("hintAny"))}${floors.map((f) => opt(f, f === "B" ? t("hintFloorB") : f)).join("")}</select></label>
      <label>${h(t("hintNext"))}<input type="text" name="next" maxlength="60"></label>
      <label>${h(t("hintVia"))}<select name="via">${opt("", t("hintAny"))}${["level", "stairs", "elevator", "ramp"].map((v) => opt(v, t(`via_${v}`))).join("")}</select></label>
      <label>${h(t("hintTitle"))}<input type="text" name="text" maxlength="140" placeholder="${h(t("hintPh"))}"></label>
      <button type="submit" class="btn">${h(t("hintSend"))}</button>
    </form>`;
}
function linksBlock(p) {
  const name = p.kind === "building" ? p.title : lib.get(p.host ?? p.within ?? "")?.title ?? p.title;
  const q = encodeURIComponent(name.split(" (")[0]);
  const link = (url, label) => `<p class="line"><a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(t(label))} ↗</a></p>`;
  return `<h3 class="sec">${h(t("linksTitle"))}</h3>${campus.links.map ? link(campus.links.map(q), "linkMap") : ""}${campus.links.notices ? link(campus.links.notices(q), "linkNotices") : ""}${campus.id === "utsg" && p.codes?.some((c) => c.code === "UC") ? link("https://www.uc.utoronto.ca/building-navigation", "floorMaps") : ""}${campus.links.rooms && p.codes?.length ? link(campus.links.rooms, "linkLsm") : ""}${link("https://studentlife.utoronto.ca/service/askme-anything-faqs", "linkAskme")}`;
}
const etaText = (w) => (w.lo === w.hi ? t("eta", { n: w.hi }) : t("etaRange", { lo: w.lo, hi: w.hi }));
const subOf = (p) => {
  if (p.kind === "building") return [p.codes.length ? t("codes", { codes: p.codes.map((c) => c.code).join(" · ") }) : "", p.addr ?? ""].filter(Boolean).join(" · ");
  if (p.where) return say(p.where);
  if (p.kind === "poi") return [p.within ? t("insideOf", { name: lib.get(p.within).title }) : "", p.cuisine?.length ? p.cuisine.join(", ").replace(/_/g, " ") : "", p.addr ?? ""].filter(Boolean).join(" · ");
  return "";
};

// ---------- top: search and chips ----------

function renderTop() {
  const chip = (act, label, extra = "") => `<button type="button" class="chip" data-act="${act}" ${extra}>${h(t(label))}</button>`;
  $("#top").innerHTML = `<form class="search" id="searchform" role="search">
      <span class="tag">${h(t("unofficial"))}</span>
      <input id="q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${h(t("searchPh"))}" aria-label="${h(t("searchPh"))}">
      <button type="button" data-act="clear" aria-label="${h(t("clear"))}">✕</button>
      <button type="button" data-act="lang" aria-label="${h(t("langTitle"))}">🌐</button>
    </form>
    <div class="chips">${chip("ask-food", "chipFood")}${chip("q", "chipStudy", 'data-q="study"')}${chip("events", "chipEvents")}${chip("hint-class", "chipClass")}${chip("explore", "exploreChip")}${chip("q", "chipCoffee", 'data-q="coffee"')}${chip("q", "chipLibrary", 'data-q="library"')}${chip("q", "chipBookstore", 'data-q="bookstore"')}${chip("q", "chipTcard", 'data-q="tcard"')}${chip("q", "chipSubway", 'data-q="subway"')}${chip("q", "chipPhoto", 'data-q="photo"')}<a class="chip" href="./index.html#/day">${h(t("chipCeremony"))}</a></div>`;
  if (typeof tiles !== "undefined" && map.attributionControl) {
    // the credit was written when the map was made; say it again in the language now chosen
    const credit = `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${h(t("credit"))}</a>`;
    if (tiles.options.attribution !== credit) { map.attributionControl.removeAttribution(tiles.options.attribution); tiles.options.attribution = credit; map.attributionControl.addAttribution(credit); }
  }
  $("#locate").textContent = "◎";
  $("#locate").setAttribute("aria-label", t("locate"));
  $("#fab").innerHTML = `<span class="face" aria-hidden="true">💬</span>${h(t("agentOpen"))}`;
}

// ---------- the sheet ----------

function closeSheet({ keepMap = false } = {}) {
  ui.sheet = null;
  $("#sheet").hidden = true;
  $("#cross").hidden = true;
  lift();
  if (!keepMap && !ui.nav) { layers.hi.clearLayers(); layers.pins.clearLayers(); layers.route.clearLayers(); }
}

function safetyHtml() {
  return `<div class="warn"><b>${SAFETY.icon} ${h(say(SAFETY.names))}</b><p>${h(say(SAFETY.say.t))}${srcLine(SAFETY.say)}</p>
    <p><a class="btn danger" href="tel:${SAFETY.tel.replace(/[^0-9+]/g, "")}">${h(t("callBtn", { tel: SAFETY.tel }))}</a></p>
    <p>${h(say(SAFETY.walk.t))}</p><p><a class="btn" href="tel:${SAFETY.walkTel.replace(/[^0-9+]/g, "")}">${h(t("callBtn", { tel: SAFETY.walkTel }))}</a></p></div>`;
}

function resultsSheet(found) {
  const from = origin();
  let body = "";
  if (found.kind === "urgent") body = safetyHtml();
  else if (found.kind === "unplaced") body = `<div class="warn">${h(t("resUnplaced", { code: found.unplaced.code, official: found.unplaced.official_name }))}</div>`;
  else if (found.kind === "pointer") body = `<ul class="facts">${factItem(found.pointer.say)}</ul>${found.pointer.link ? `<a class="btn" href="${h(found.pointer.link)}" target="_blank" rel="noopener noreferrer">${h(t("openLink"))}</a>` : ""}`;
  else if (found.kind === "link") body = `<p class="line">${h(t("agCeremony"))}</p><a class="btn primary" href="./index.html#/day">${h(t("ceremonyLink"))}</a>`;
  else if (!found.results.length) body = `<p class="line">${h(t("resNone"))}</p>`;
  else {
    body = found.results.map((r) => {
      const p = r.place;
      const d = from ? t("metres", { m: Math.round(dist(from.at, p.at)) }) : "";
      return `<button type="button" class="row" data-act="open" data-id="${h(p.id)}"><span class="ico" aria-hidden="true">${p.icon}</span><span class="t"><b>${h(nameOf(p))}</b><span>${h(subOf(p))}</span></span><span class="d">${h(d)}</span></button>`;
    }).join("");
  }
  const title = found.results.length ? t("resTitle", { n: found.results.length }) : "";
  return `<div class="sh-head"><h2>${h(title)}</h2><button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">✕</button></div><div class="sh-body">${body}</div>`;
}

function placeSheet({ id, room, big }) {
  const p = lib.get(id);
  const from = origin();
  const w = walkTo(p, from);
  const name = nameOf(p);
  const lines = [];
  const ph = photoOf(p);
  if (big && ph) lines.push(`<figure class="photo">${photoImg(p, ph, "photo-img")}<figcaption class="pcredit">${photoCredit(ph)}</figcaption></figure>`);
  if (room?.room) lines.push(`<p class="line"><b>${h(room.floor === "B" ? t("roomLineB", { code: room.code, room: room.room }) : room.floor !== null && room.floor !== undefined ? t("roomLine", { code: room.code, room: room.room, n: room.floor }) : `${room.code} ${room.room}`)}</b>${srcLine(ROOM_RULE)}</p>`);
  if (room?.listed === true) lines.push(`<p class="line">✓ ${h(room.roomName ? t("roomNamed", { name: room.roomName }) : t("roomListed"))} <a href="${h(room.page)}" target="_blank" rel="noopener noreferrer">${h(t("roomPage"))} ↗</a></p>`);
  else if (room?.listed === false) lines.push(`<p class="line"><small>${h(t("roomNotListed"))}</small></p>`);
  if (!from) lines.push(`<p class="line"><button type="button" class="btn" data-act="origin" data-id="${h(id)}">📍 ${h(t("originAsk"))}</button></p>`);
  else if (!w?.ok) lines.push(`<p class="line walk">${h(t("routeNone"))}</p>`);
  else lines.push(`<p class="line walk">🚶 <b>${h(etaText(w))}</b> · ${h(t("metres", { m: w.metres }))} · ${h(t("fromLine", { from: from.label }))} <button type="button" class="chip" data-act="origin" data-id="${h(id)}">✎</button>${w.lo !== w.hi ? `<small>${h(t("rangeWhy"))}</small>` : ""}</p>`);
  const mine = from?.id ? [...state.walks].reverse().find((x) => x.from === from.id && x.to === id) : null;
  if (mine) lines.push(`<p class="line">⏱ ${h(t("walkYours", { n: Math.max(1, Math.round(mine.s / 60)) }))}</p>`);
  const crowd = from?.id ? ui.crowd[`${from.id}>${id}`] : null;
  if (crowd?.enough) lines.push(`<p class="line">👣 ${h(t("walkCrowd", { n: crowd.n, min: Math.max(1, Math.round(crowd.p50 / 60)) }))}</p>`);
  if (w?.stepsForced) lines.push(`<div class="warn">${h(t("noStepsNone"))}</div>`);
  const near = lib.near(p.pin ?? p.at, { not: p.host ?? p.within ?? p.id });
  if (near.length) lines.push(`<p class="line">${h(t("nearTitle"))}${punct().colon}${near.map((n) => h(t("nearLine", { name: n.place.title, dir: t(`dir_${n.dir}`), m: n.metres }))).join(punct().semi)}</p>`);
  let more = "";
  if (big) {
    const bits = [];
    for (const c of p.codes ?? []) {
      if (c.official && c.official !== p.title) bits.push(`<p class="line">${h(c.code)} · ${h(t("codeOfficial", { official: c.official }))}${srcLine({ basis: "official", src: ["codes"] })}</p>`);
      if (c.status === "position_only") bits.push(`<div class="warn">${h(t("codeNamesDiffer"))}</div>`);
    }
    if (p.hours) bits.push(`<p class="line">${h(t("hours", { h: p.hours }))}</p>`);
    if (p.diet?.length || p.cuisine?.length) bits.push(`<p class="line">${h(t("cuisine", { c: [...(p.cuisine ?? []), ...(p.diet ?? [])].join(", ").replace(/_/g, " ") }))}</p>`);
    if (p.kind === "building") bits.push(`<p class="line">${h(t(p.doorBasis === "mapped" ? "doorMapped" : "doorSide"))}${p.access?.length ? ` ${h(t("accessCount", { n: p.access.length }))}` : ""}</p>`);
    if (p.approx) bits.push(`<p class="line">${h(t("approxNote"))}</p>`);
    if (p.facts?.length) bits.push(`<ul class="facts">${p.facts.map(factItem).join("")}</ul>`);
    else bits.push(`<p class="line">${srcLine({ basis: p.basis, src: [p.basis === "osm" ? "osm" : "codes"] })}</p>`);
    bits.push(reportsBlock(p), hintsBlock(p, room), linksBlock(p));
    bits.push(`<p class="line"><button type="button" class="btn quiet" data-act="share" data-id="${h(id)}">${h(t("share"))}</button></p><p class="line"><small>${h(t("aboutLine2", { edition: campus.editionShort }))}</small></p>`);
    more = bits.join("");
  }
  const back = ui.backToChat ? `<button type="button" class="round" data-act="back-chat" aria-label="${h(t("back"))}">←</button>` : "";
  const title = `<h2>${h(name)}<span class="sub">${h(subOf(p))}</span></h2>`;
  // compact card: a small photo in place of the icon, its credit on one line under the name, so the walking time keeps its place
  const lead = ph && !big ? `${photoImg(p, ph, "thumb")}<div class="sh-title">${title}<p class="pcredit one">${photoCredit(ph)}</p></div>` : `<span class="ico" aria-hidden="true">${p.icon}</span>${title}`;
  return `<div class="sh-head">${back}${lead}<button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">✕</button></div>
    <div class="sh-body">${lines.join("")}${more}</div>
    <div class="sh-foot"><button type="button" class="btn quiet" data-act="toggle-big">${h(t(big ? "less" : "more"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="nav" data-id="${h(id)}">▲ ${h(t("navBtn"))}</button></div>`;
}

function originSheet() {
  const c = map.getCenter();
  const near = lib.near(xy(c.lat, c.lng), { n: 5, max: 320 });
  const rows = near.map((n) => `<button type="button" class="row" data-act="origin-place" data-id="${h(n.place.id)}"><span class="ico" aria-hidden="true">${n.place.icon}</span><span class="t"><b>${h(n.place.title)}</b></span><span class="d">${h(t("metres", { m: n.metres }))}</span></button>`).join("");
  return `<div class="sh-head"><h2>${h(t("originAsk"))}<span class="sub">${h(t("originHint"))}</span></h2><button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">✕</button></div>
    <div class="sh-body"><p class="line"><button type="button" class="btn primary" data-act="origin-here">${h(t("originHere"))}</button> <button type="button" class="btn" data-act="locate">${h(t("originGps"))}</button></p>
    <p class="line"><small>${h(t("locNote"))}</small></p>${rows ? `<p class="line">${h(t("originNear"))}</p>${rows}` : ""}</div>`;
}

function stepText(s, i, nav) {
  if (s.turn === "arrive") return t("turn_arrive", { name: lib.get(nav.to).title });
  const head = t(`turn_${s.turn}`, { dir: t(`dir_${s.dir}`), m: s.metres });
  const pass = s.passes.map((p) => t("pass", { name: p.name, side: t(`side_${p.side}`) })).join(punct().comma);
  return pass ? `${head}${punct().comma}${pass}` : head;
}

function navSheet({ steps }) {
  const nav = ui.nav;
  const w = nav.walk;
  const list = steps ? `<ol class="steps">${nav.steps.map((s, i) => `<li><span class="n">${i + 1}</span><span>${h(stepText(s, i, nav))}</span></li>`).join("")}</ol><p class="line"><small>${h(t("stepsNote"))}</small></p>` : "";
  const walked = Math.floor((nowS() - nav.t0) / 60);
  return `<div class="sh-body" style="padding-top:12px"><p class="line"><b style="font-size:20px">${h(etaText(w))}</b> · ${h(t("metres", { m: nav.left ?? w.metres }))} · ${h(t("fromLine", { from: nav.fromLabel }))}${w.lo !== w.hi ? `<small>${h(t("rangeWhy"))}</small>` : ""}<small>⏱ ${h(t("walkElapsed", { n: walked }))}</small></p>${list}</div>
    <div class="sh-foot"><button type="button" class="btn quiet" data-act="steps">${h(t(steps ? "less" : "stepsBtn"))}</button><button type="button" class="btn quiet" data-act="nav-end">${h(t("navEnd"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="arrived">✓ ${h(t("walkArrived"))}</button></div>`;
}

function langSheet() {
  const rows = GO_LANGS.map((l) => `<button type="button" class="row" data-act="set-lang" data-v="${l.code}" lang="${l.code}"><span class="ico">${l.code === state.lang ? "✓" : ""}</span><span class="t"><b>${h(l.name)}</b>${l.status === "draft" ? `<span>${h(t("draftTag"))}</span>` : ""}</span></button>`).join("");
  const pace = ["usual", "slow"].map((p) => `<button type="button" class="row" data-act="set-pace" data-v="${p}"><span class="ico">${p === state.pace ? "✓" : ""}</span><span class="t"><b>${h(t(p === "usual" ? "paceUsual" : "paceSlow"))}</b></span></button>`).join("");
  const toggle = (key, label, note = "") => `<button type="button" class="row" data-act="toggle" data-k="${key}" aria-pressed="${Boolean(state[key])}"><span class="ico">${state[key] ? "✓" : ""}</span><span class="t"><b>${h(t(label))}</b>${note ? `<span>${h(t(note))}</span>` : ""}</span></button>`;
  const walks = [...state.walks].reverse().slice(0, 8).map((x) => `<p class="line">${h(t("walksLine", { from: x.from ? lib.get(x.from)?.title ?? "?" : t("pickedPoint"), to: lib.get(x.to)?.title ?? "?", n: Math.max(1, Math.round(x.s / 60)), m: x.m }))} <small>${h(agoWords(x.t))}</small></p>`).join("");
  return `<div class="sh-head"><h2>${h(t("langTitle"))}</h2><button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">✕</button></div>
    <div class="sh-body">${langStatus() === "draft" ? `<div class="warn">${h(t("draftNote"))}</div>` : ""}${rows}
    <h3 class="sec">${h(t("campusTitle"))}</h3>${Object.values(CAMPUSES).map((c) => `<button type="button" class="row" data-act="campus" data-v="${c.id}"><span class="ico">${c.id === campus.id ? "✓" : ""}</span><span class="t"><b>${h(say(c.names))}</b></span></button>`).join("")}
    <h3 class="sec">${h(t("setTitle"))}</h3>${toggle("big", "setBig")}${toggle("hc", "setContrast")}${toggle("speak", "setSpeak")}${toggle("noSteps", "setNoSteps", "setNoStepsNote")}
    <h3 class="sec">${h(t("paceTitle"))}</h3>${pace}
    <h3 class="sec">${h(t("walksTitle"))}</h3>${walks || `<p class="line"><small>${h(t("walksNone"))}</small></p>`}${online ? toggle("shareWalks", "walksShare") : ""}${state.walks.length ? `<p class="line"><button type="button" class="btn quiet" data-act="walks-clear">${h(t("walksClear"))}</button></p>` : ""}
    <p class="line"><small>${h(t("aboutLine2", { edition: campus.editionShort }))}</small></p></div>`;
}

// ---------- the first screen: a language, before anything else ----------

function renderWelcome() {
  const el = $("#welcome");
  if (state.welcomed) { el.hidden = true; return; }
  el.hidden = false;
  const have = new Set(GO_LANGS.map((l) => l.code));
  const langs = GO_LANGS.map((l) => `<button type="button" class="w-lang" data-act="pick-lang" data-v="${l.code}" lang="${l.code}">${h(l.name)}${l.status === "draft" ? `<small>${h(WELCOME[l.code]?.draft ?? "draft")}</small>` : ""}</button>`).join("");
  const want = WANT.filter(([code]) => !have.has(code) && code !== "other").map(([code, name]) => `<button type="button" data-act="want-lang" data-v="${h(code)}" lang="${h(code)}">${h(name)}</button>`).join("");
  el.innerHTML = `<div class="w-in">
    <div class="w-brand">出口见 Seeya <span class="tag">非官方 · Unofficial</span></div>
    <h1>${h(WELCOME.zh.pick)} · ${h(WELCOME.en.pick)}</h1>
    <p class="w-sub">${["fr", "hi", "pa", "ko", "ja"].map((c) => `<span lang="${c}">${h(WELCOME[c].pick)}</span>`).join(" · ")}</p>
    <div class="w-langs">${langs}</div>
    <p class="w-want">${h(WELCOME.zh.want)}<br>${h(WELCOME.en.want)}</p>
    <div class="w-chips">${want}</div>
    <div class="w-campus">${Object.values(CAMPUSES).map((c) => `<button type="button" data-act="campus" data-v="${c.id}" aria-pressed="${c.id === campus.id}">${h(c.names.en)}</button>`).join("")}</div>
    <p class="w-foot">University of Toronto · not a University of Toronto page</p>
  </div>`;
}

function introSheet() {
  const w = WELCOME[state.lang] ?? WELCOME.en;
  return `<div class="sh-head intro"><h2>${h(w.title)}</h2></div><div class="sh-body intro"><p class="line">🔎 ${h(w.l1)}</p><p class="line">💬 ${h(w.l2)}</p><p class="line">ⓘ ${h(w.l3)}</p></div>
    <div class="sh-foot"><span class="grow"></span><button type="button" class="btn primary" data-act="intro-go">${h(w.go)}</button></div>`;
}

/**
 * A walk past what is worth seeing nearby: for a visitor, a family on convocation day, a new student with an hour.
 * The stops are landmarks from the open map, nearest first, each next one the closest to the last. It is this
 * page's own ordering and says so; it is not the university's tour.
 */
function exploreStops() {
  const start = origin()?.at ?? lib.centre;
  const pool = lib.list().filter((p) => (p.kind === "mark" && ["statue", "sculpture", "memorial", "garden", "square", "monument", "installation"].includes(p.mark)) || p.kind === "spot" || (p.kind === "building" && p.cats.includes("library") && p.codes.length))
    .filter((p) => dist(start, p.pin ?? p.at) < 650);
  const stops = [];
  let at = start;
  let metres = 0;
  while (stops.length < 6 && pool.length) {
    pool.sort((a, b) => dist(at, a.pin ?? a.at) - dist(at, b.pin ?? b.at));
    const next = pool.shift();
    if (stops.some((x) => dist(x.pin ?? x.at, next.pin ?? next.at) < 45)) continue; // two plaques on one wall are one stop
    const r = graph.route(at, next.at);
    metres += r.ok ? r.metres : Math.round(dist(at, next.at) * 1.3);
    stops.push(next);
    at = next.at;
  }
  return { stops, metres };
}
function exploreSheet() {
  const { stops, metres } = exploreStops();
  const rows = stops.map((p, i) => `<button type="button" class="row" data-act="open" data-id="${h(p.id)}"><span class="ico" aria-hidden="true">${i + 1}</span><span class="t"><b>${h(nameOf(p))}</b><span>${h(subOf(p))}</span></span></button>`).join("");
  return `<div class="sh-head"><h2>${h(t("exploreTitle"))}</h2><button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">✕</button></div>
    <div class="sh-body">${stops.length ? `<p class="line">${h(t("exploreLoop", { min: minutes(metres, state.pace), m: metres }))}</p>${rows}` : `<p class="line">${h(t("resNone"))}</p>`}<p class="line"><small>${h(t("exploreNote"))}</small></p></div>
    ${stops.length ? `<div class="sh-foot"><span class="grow"></span><button type="button" class="btn primary" data-act="tour-start">▲ ${h(t("exploreStart"))}</button></div>` : ""}`;
}

/**
 * What is on. The page has no events of its own: the university's pages do, and none of them publishes a feed
 * that says which building an event is in. So this is a short list of where the university lists them.
 */
function eventsSheet() {
  const rows = (campus.events ?? []).map((e) => `<a class="row" href="${h(e.url)}" target="_blank" rel="noopener noreferrer"><span class="ico" aria-hidden="true">📅</span><span class="t"><b>${h(say(e.names))} ↗</b><span>${h(new URL(e.url).hostname.replace(/^www\./, ""))}</span></span></a>`).join("");
  return `<div class="sh-head"><h2>${h(t("eventsTitle"))}</h2><button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">✕</button></div>
    <div class="sh-body">${rows}<p class="line"><small>${h(t("eventsNote"))}</small></p></div>`;
}

function campusSheet({ to }) {
  return `<div class="sh-head"><h2>${h(t("campusTitle"))}</h2></div><div class="sh-body"><p class="line">${h(t("campusHere", { name: say(CAMPUSES[to].names) }))}</p></div>
    <div class="sh-foot"><button type="button" class="btn quiet" data-act="sheet-close">${h(t("campusStay"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="campus" data-v="${h(to)}">${h(t("campusSwitch"))}</button></div>`;
}

function shareSheet() {
  return `<div class="sh-head"><h2>⏱ ${h(t("walksTitle"))}</h2></div><div class="sh-body"><p class="line">${h(t("walkShareAsk"))}</p></div>
    <div class="sh-foot"><button type="button" class="btn quiet" data-act="share-walks" data-v="no">${h(t("walkShareNo"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="share-walks" data-v="yes">${h(t("walkShareYes"))}</button></div>`;
}

function renderSheet() {
  const el = $("#sheet");
  const s = ui.sheet;
  if (!s) { el.hidden = true; lift(); return; }
  el.hidden = false;
  el.className = (s.type === "place" && s.big) || s.type === "lang" || s.type === "explore" ? "big" : s.type === "nav" ? (s.steps ? "tall" : "navbar") : ["results", "origin", "intro", "share", "campus", "events"].includes(s.type) ? "tall" : "";
  if (s.type === "nav") el.style.height = s.steps ? "" : "auto";
  else el.style.height = "";
  el.innerHTML = s.type === "results" ? resultsSheet(s.found) : s.type === "place" ? placeSheet(s) : s.type === "origin" ? originSheet() : s.type === "nav" ? navSheet(s) : s.type === "intro" ? introSheet() : s.type === "share" ? shareSheet() : s.type === "campus" ? campusSheet(s) : s.type === "explore" ? exploreSheet() : s.type === "events" ? eventsSheet() : langSheet();
  $("#cross").hidden = s.type !== "origin";
  lift();
}

/** The two round buttons ride on top of whatever covers the bottom of the screen, and step aside when it covers most of it. */
function lift() {
  const el = $("#sheet");
  const height = el.hidden ? 0 : el.offsetHeight;
  document.body.style.setProperty("--lift", `${height}px`);
  document.body.classList.toggle("lifted", height > 0);
  document.body.classList.toggle("covered", height > window.innerHeight * 0.6);
}

function openPlace(id, { room = null, fromChat = false } = {}) {
  const p = lib.get(id);
  if (!p) return;
  if (ui.nav) endNav();
  ui.backToChat = fromChat;
  ui.sheet = { type: "place", id, room, big: false };
  showPlaceOnMap(p);
  renderSheet();
  const w = walkTo(p);
  if (w?.ok && w.metres) {
    drawRoute(w, origin());
    map.fitBounds(Lf.latLngBounds(w.pts.map(ll)), { paddingTopLeft: [40, 130], paddingBottomRight: [40, $("#sheet").offsetHeight + 30], animate: false, maxZoom: 18 });
  } else {
    layers.route.clearLayers();
    reveal(p.pin ?? p.at);
  }
  signal(`open:${id}`, { every: true });
  history.replaceState(null, "", `#p=${id}`);
  const showing = () => ui.sheet?.type === "place" && ui.sheet.id === id;
  loadCrowd(origin()?.id, id).then((changed) => { if (changed && showing()) renderSheet(); });
  Promise.all([loadReports(), loadHints(id)]).then(() => { if (showing() && ui.sheet.big) renderSheet(); });
}

// ---------- walking ----------

function renderNavTop() {
  const nav = ui.nav;
  const el = $("#navtop");
  if (!nav) { el.hidden = true; return; }
  el.hidden = false;
  const s = nav.steps[nav.idx];
  const next = nav.steps[nav.idx + 1];
  el.innerHTML = `<div class="big">${h(stepText(s, nav.idx, nav))}</div>${next ? `<div class="sm">${h(stepText(next, nav.idx + 1, nav))}</div>` : ""}`;
}

function startNav(id) {
  const p = lib.get(id);
  const from = origin();
  if (!p) return;
  if (!from) { ui.sheet = { type: "origin", then: id }; renderSheet(); return; }
  const w = walkTo(p, from);
  if (!w?.ok) { toast(t("routeNone")); return; }
  ui.nav = { to: id, fromId: from.id, fromLabel: from.label, walk: w, steps: describeRoute(w.pts, lib, { from: from.id, to: p.host ?? id }), idx: 0, left: w.metres, t0: nowS(), gps: 0, lastFix: null };
  clearInterval(ui.timer);
  ui.timer = setInterval(() => { if (ui.nav && ui.sheet?.type === "nav") renderSheet(); }, 20000);
  ui.strayed = 0;
  ui.askedArrived = false;
  document.body.classList.add("navving");
  showPlaceOnMap(p);
  drawRoute(w, from);
  ui.sheet = { type: "nav", steps: false };
  renderSheet();
  renderNavTop();
  map.fitBounds(Lf.latLngBounds(w.pts.map(ll)), { paddingTopLeft: [40, 120], paddingBottomRight: [40, 150], animate: false, maxZoom: 18 });
  signal(`way:${id.slice(0, 24)}`, { every: true });
  speak(stepText(ui.nav.steps[0], 0, ui.nav));
}

/**
 * The walk is over: write down how long it really took. This is the record the page exists to collect.
 * Kept on the phone always; sent in (start, end, seconds, metres, nothing else) only if the person has said yes.
 */
function finishWalk() {
  const nav = ui.nav;
  if (!nav) return;
  const seconds = Math.round(nowS() - nav.t0);
  const metres = nav.gps > nav.walk.metres * 0.5 ? Math.round(nav.gps) : nav.walk.metres;
  const to = nav.to;
  endNav();
  if (seconds >= 20) {
    state.walks.push({ from: nav.fromId ?? null, to, s: seconds, m: metres, t: Math.round(nowS()), gps: nav.gps > 0 });
    save();
    toast(t("walkSaved", { n: Math.max(1, Math.round(seconds / 60)) }));
    signal("use:campus_walked", { every: true });
    if (online && nav.fromId && state.shareWalks === null) { ui.pendingWalk = { from: nav.fromId, to, seconds, metres }; ui.sheet = { type: "share" }; renderSheet(); return; }
    if (nav.fromId && state.shareWalks) sendWalk({ from: nav.fromId, to, seconds, metres });
  }
  if (ui.tour && ui.tour.stops[ui.tour.i] === to) {
    ui.tour.i += 1;
    const next = lib.get(ui.tour.stops[ui.tour.i] ?? "");
    if (next) { state.origin = { id: to }; save(); openPlace(next.id); toast(t("tourNext", { name: nameOf(next) })); return; }
    ui.tour = null;
    signal("explore:done", { every: true });
    toast(t("tourDone"));
  }
  openPlace(to);
}
function sendWalk(walk) {
  if (!online) return;
  fetch("/api/campus/walks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(walk) }).then(() => { delete ui.crowd[`${walk.from}>${walk.to}`]; }).catch(() => {});
}

function endNav() {
  clearInterval(ui.timer);
  ui.nav = null;
  document.body.classList.remove("navving");
  $("#navtop").hidden = true;
  closeSheet();
}

function onFix(pos) {
  const p = xy(pos.coords.latitude, pos.coords.longitude);
  if (!onCampus(p)) {
    ui.me = null;
    drawMe();
    if (!onFix.warned) {
      onFix.warned = true;
      const other = campusAt(pos.coords.latitude, pos.coords.longitude);
      if (other && other !== campus.id && !ui.nav) { ui.sheet = { type: "campus", to: other }; renderSheet(); } else toast(t("locOutside"));
    }
    return;
  }
  const first = !ui.me;
  ui.me = p;
  drawMe();
  $("#locate").classList.add("on");
  if (first && !ui.nav) {
    map.setView(ll(p), Math.max(map.getZoom(), 17));
    if (ui.sheet?.type === "origin") { const then = ui.sheet.then; closeSheet({ keepMap: true }); if (then) openPlace(then); }
    else if (ui.sheet?.type === "place") openPlace(ui.sheet.id, { room: ui.sheet.room, fromChat: ui.backToChat });
  }
  const nav = ui.nav;
  if (!nav) return;
  if (nav.lastFix) { const step = dist(nav.lastFix, p); if (step > 3 && step < 80) nav.gps += step; }
  nav.lastFix = p;
  const pr = progress(nav.walk.pts, p);
  if (pr.off > 40) {
    ui.strayed += 1;
    if (ui.strayed >= 2) {
      // Left the route: draw a new one from here, but it is still the same walk. The clock, the distance
      // walked and where it began carry over, so the recorded time is the whole walk, wrong turn included.
      const keep = { t0: nav.t0, gps: nav.gps, lastFix: nav.lastFix, fromId: nav.fromId, fromLabel: nav.fromLabel, strays: (nav.strays ?? 0) + 1 };
      toast(t("offRoute"));
      startNav(nav.to);
      if (ui.nav) Object.assign(ui.nav, keep);
      // Counted by destination only ("people lose the way to this building"), never by where the phone was.
      signal(`where:${nav.to.slice(0, 24)}`, { every: true });
    }
    return;
  }
  ui.strayed = 0;
  nav.left = pr.left;
  let walked = 0;
  let idx = 0;
  for (let i = 0; i < nav.steps.length - 1; i += 1) { if (pr.done >= walked - 8) idx = i; walked += nav.steps[i].metres; }
  if (pr.left < 22) idx = nav.steps.length - 1;
  if (idx !== nav.idx) { nav.idx = idx; renderNavTop(); speak(stepText(nav.steps[idx], idx, nav)); }
  if (ui.sheet?.type === "nav") renderSheet();
  if (pr.left < 22 && !ui.askedArrived) {
    ui.askedArrived = true;
    finishWalk();
  }
}

function locate() {
  if (!navigator.geolocation) { toast(t("locDenied")); return; }
  if (ui.me) { map.setView(ll(ui.me), Math.max(map.getZoom(), 17)); return; }
  if (ui.watch !== null) return;
  toast(t("locNote"));
  ui.watch = navigator.geolocation.watchPosition(onFix, () => { ui.watch = null; toast(t("locDenied")); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

// ---------- the conversation ----------

const fill = (v = {}) => Object.fromEntries(Object.entries(v).map(([k, val]) => [k, typeof val === "string" && /^ag[A-Z]/.test(val) && STR.en[val] ? t(val) : val ?? ""]));

function agentMessage(out) {
  return {
    from: "ag",
    lines: out.lines.filter((l) => l.k).map((l) => t(l.k, fill(l.v))),
    facts: out.lines.filter((l) => l.fact).map((l) => ({ text: say(l.fact.t), src: srcLine(l.fact) })),
    chips: (out.chips ?? []).map((c) => ({ label: t(c.k, fill(c.v)), send: c.send })),
    cards: out.cards ?? [],
    trace: (out.trace ?? []).map((x) => t(x.k, fill(x.v))),
    safety: out.action?.type === "safety",
    link: out.link ?? null,
  };
}

function say2(text, label) {
  state.chat.push({ from: "me", lines: [label ?? text] });
  const before = state.session?.last;
  const out = agent.reply(state.session, text, { from: origin()?.at ?? null, popular: ui.popular, popularTotal: ui.popularTotal });
  state.session = out.session;
  const reply = agentMessage(out);
  state.chat.push(reply);
  save();
  speak(reply.lines[0] ?? reply.facts[0]?.text);
  signal("ask:msg", { every: true });
  if (out.miss) signal("ask:none", { every: true });
  // A taste counts when it was chosen, whether typed or tapped. "Three more" and "pick a taste" are menu chips.
  if (["#more", "#taste"].includes(text)) signal(`ask:taste-${text.slice(1)}`, { every: true });
  else if (out.session?.last && (out.session.last !== before || text === `#${out.session.last}`)) signal(`ask:taste-${String(out.session.last).slice(0, 18)}`, { every: true });
  renderChat();
}

function renderChat() {
  const el = $("#chat");
  if (!ui.chat) { el.hidden = true; document.body.classList.remove("chatting"); return; }
  document.body.classList.add("chatting");
  el.hidden = false;
  if (!state.chat.length) { const out = agent.reply({}, "", {}); state.session = out.session; state.chat.push(agentMessage(out)); save(); }
  const last = state.chat.length - 1;
  const log = state.chat.map((m, i) => {
    if (m.from === "me") return `<div class="msg me">${h(m.lines[0])}</div>`;
    const text = [...m.lines.map((x) => `<p>${h(x)}</p>`), ...(m.facts ?? []).map((f) => `<p>${h(f.text)}${f.src}</p>`)].join("");
    const safety = m.safety ? `<p><a class="btn danger" href="tel:${SAFETY.tel.replace(/[^0-9+]/g, "")}">${h(t("callBtn", { tel: SAFETY.tel }))}</a></p><p><a class="btn" href="tel:${SAFETY.walkTel.replace(/[^0-9+]/g, "")}">${h(t("callBtn", { tel: SAFETY.walkTel }))}</a></p>` : "";
    const link = m.link?.type === "ceremony" ? `<p><a class="btn primary" href="./index.html#/day">${h(t("ceremonyLink"))}</a></p>` : m.link?.type === "url" ? `<p><a class="btn" href="${h(m.link.url)}" target="_blank" rel="noopener noreferrer">${h(t("openLink"))}</a></p>` : "";
    const trace = m.trace?.length ? `<details><summary>${h(t("traceTitle"))}</summary><ul>${m.trace.map((x) => `<li>${h(x)}</li>`).join("")}</ul></details>` : "";
    const cards = m.cards?.length ? `<div class="cards">${m.cards.map((c) => {
      const p = lib.get(c.id);
      return p ? `<button type="button" class="card" data-act="card" data-id="${h(c.id)}"><span class="ico" aria-hidden="true">${p.icon}</span><span class="t"><b>${h(nameOf(p))}</b><span>${h([c.metres !== null && c.metres !== undefined ? t("metres", { m: c.metres }) : "", subOf(p)].filter(Boolean).join(" · "))}</span></span><span class="go">${h(t("viewCard"))} ›</span></button>` : "";
    }).join("")}</div>` : "";
    const chips = i === last && m.chips?.length ? `<div class="quick">${m.chips.map((c) => `<button type="button" data-act="chip-send" data-send="${h(c.send)}" data-label="${h(c.label)}">${h(c.label)}</button>`).join("")}</div>` : "";
    return `<div class="msg ag">${text}${safety}${link}${trace}</div>${cards}${chips}`;
  }).join("");
  el.innerHTML = `<div class="ch-head"><span class="face" aria-hidden="true">💬</span><b>${h(t("agentName"))}</b><button type="button" class="round" data-act="chat-clear" aria-label="${h(t("clearChat"))}">🗑</button><button type="button" class="round" data-act="chat-fold" aria-label="${h(t("fold"))}">⌄</button></div>
    <div class="ch-log" id="chlog">${log}</div><div class="ch-note">${h(t("chatSaved"))}</div>
    <form class="ch-in" id="chatform"><input id="say" type="text" enterkeyhint="send" autocomplete="off" placeholder="${h(t("agentPh"))}" aria-label="${h(t("agentPh"))}"><button type="submit" aria-label="${h(t("send"))}">➤</button></form>`;
  const logEl = $("#chlog");
  logEl.scrollTop = logEl.scrollHeight;
}

// ---------- search ----------

let lastFound = null;
function runSearch(text, { enter = false } = {}) {
  const found = finder.find(text, { from: origin()?.at ?? null });
  lastFound = found;
  if (found.kind === "none" && !text.trim()) { closeSheet(); return; }
  const top = found.results;
  const clear = top.length === 1 || (top.length > 1 && top[0].score !== undefined && top[1].score !== undefined && top[0].score - top[1].score > 0.25);
  // One clear answer and the person pressed Enter: straight to the place and its route.
  if (enter && top.length && (found.kind === "room" || found.kind === "code" || (found.kind === "name" && clear))) {
    signal(`search:${found.kind}`, { every: true });
    openPlace(top[0].place.id, { room: found.room ?? null });
    $("#q").blur();
    return;
  }
  if (enter) signal(found.results.length || ["pointer", "link", "urgent"].includes(found.kind) ? `search:${found.kind}` : found.kind === "unplaced" ? "search:unplaced" : "search:none", { every: true });
  if (found.intent && enter) signal(`need:${found.intent.id}`, { every: true });
  ui.backToChat = false;
  ui.sheet = { type: "results", found };
  layers.route.clearLayers();
  renderSheet();
}

// ---------- events ----------

let typing = null;
document.addEventListener("input", (e) => {
  if (e.target.id !== "q") return;
  clearTimeout(typing);
  typing = setTimeout(() => runSearch(e.target.value), 140);
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "searchform") { clearTimeout(typing); runSearch($("#q").value, { enter: true }); }
  if (e.target.id === "chatform") { const v = $("#say").value.trim(); if (v) say2(v); }
  if (e.target.classList.contains("hint")) {
    const form = e.target;
    const val = (k) => form.elements[k].value.trim();
    const body = { place: form.dataset.id, room: form.dataset.room || undefined, name: val("name") || undefined, floor: val("floor") || undefined, next: val("next") || undefined, via: val("via") || undefined, text: val("text") };
    if (body.text.length < 4 && !(body.name && (body.floor || body.next || body.via))) return; // nothing said yet
    if (!online) { toast(t("hintOffline")); return; }
    fetch("/api/campus/hints", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((r) => { toast(t(r.ok ? "hintThanks" : "hintOffline")); if (r.ok) { form.reset(); signal("use:campus_contrib", { every: true }); } }).catch(() => toast(t("hintOffline")));
  }
});
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  if (act === "pick-lang") {
    useLang(el.dataset.v).then((ok) => {
      if (!ok) { toast((WELCOME[el.dataset.v] ?? WELCOME.en).notReady); return; }
      state.welcomed = true;
      save();
      renderWelcome();
      renderTop();
      signal(`lang_ui:${state.lang}`);
      if (!ui.sheet) { ui.sheet = { type: "intro" }; renderSheet(); }
    });
  } else if (act === "want-lang") { signal(`lang_want:${el.dataset.v}`, { every: true }); el.classList.add("sent"); toast(`${WELCOME.zh.noted} ${WELCOME.en.noted}`); }
  else if (act === "intro-go") closeSheet();
  else if (act === "campus") switchCampus(el.dataset.v);
  else if (act === "events") { ui.sheet = { type: "events" }; renderSheet(); signal("need:events", { every: true }); }
  else if (act === "explore") { ui.sheet = { type: "explore" }; renderSheet(); signal("explore:open", { every: true }); }
  else if (act === "tour-start") {
    const { stops } = exploreStops();
    if (!stops.length) return;
    ui.tour = { stops: stops.map((p) => p.id), i: 0 };
    signal("explore:start", { every: true });
    if (!origin()) { openPlace(stops[0].id); return; } // it will ask where from, like any other route
    startNav(stops[0].id);
  }
  else if (act === "clear") { $("#q").value = ""; closeSheet(); $("#q").focus(); }
  else if (act === "q") { $("#q").value = ""; runSearch(el.dataset.q, { enter: true }); }
  else if (act === "hint-class") { $("#q").focus(); toast(t("classHint")); }
  else if (act === "ask-food") { ui.chat = true; closeSheet(); renderChat(); say2("#taste", t("agStartHungry")); signal("ask:open"); }
  else if (act === "lang") { ui.sheet = { type: "lang" }; renderSheet(); }
  else if (act === "set-lang") { useLang(el.dataset.v).then((ok) => { if (!ok) return; renderTop(); renderSheet(); signal(`lang_ui:${state.lang}`); if (langStatus() !== "draft") closeSheet(); }); }
  else if (act === "set-pace") { state.pace = el.dataset.v === "slow" ? "slow" : "usual"; save(); renderSheet(); }
  else if (act === "toggle") { const k = el.dataset.k; if (["big", "hc", "speak", "noSteps", "shareWalks"].includes(k)) { state[k] = !state[k]; save(); applyPrefs(); renderSheet(); signal(`pref:${k.toLowerCase()}_${state[k] ? "on" : "off"}`, { every: true }); } }
  else if (act === "walks-clear") { state.walks = []; save(); renderSheet(); }
  else if (act === "arrived") finishWalk();
  else if (act === "share-walks") {
    state.shareWalks = el.dataset.v === "yes";
    save();
    signal(`pref:sharewalks_${state.shareWalks ? "on" : "off"}`, { every: true });
    const walk = ui.pendingWalk;
    ui.pendingWalk = null;
    if (walk && state.shareWalks) sendWalk(walk);
    closeSheet();
    if (walk) openPlace(walk.to);
  } else if (act === "report") {
    if (!online) { toast(t("repOffline")); return; }
    shared("/api/reports").then((url) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ place: id, kind: el.dataset.kind }) }))
      .then((r) => r.json()).then(async (r) => { if (!r.ok) { toast(t("repOffline")); return; } await loadReports(true); toast(t("repThanks")); if (ui.sheet?.type === "place") renderSheet(); })
      .catch(() => toast(t("repOffline")));
  }
  else if (act === "sheet-close") { closeSheet(); if (ui.backToChat) { ui.backToChat = false; } history.replaceState(null, "", "#"); }
  else if (act === "open") openPlace(id, { room: lastFound?.room ?? null });
  else if (act === "toggle-big") { ui.sheet.big = !ui.sheet.big; renderSheet(); }
  else if (act === "share") copyText(t("shareText", { name: lib.get(id).title, url: `${location.origin}${location.pathname}#p=${id}` }));
  else if (act === "origin") { ui.sheet = { type: "origin", then: id }; renderSheet(); }
  else if (act === "origin-here") {
    const c = map.getCenter();
    state.origin = { at: xy(c.lat, c.lng).map((v) => Math.round(v * 10) / 10) };
    save();
    const then = ui.sheet?.then;
    closeSheet({ keepMap: true });
    if (then) openPlace(then);
  } else if (act === "origin-place") {
    state.origin = { id };
    save();
    const then = ui.sheet?.then;
    closeSheet({ keepMap: true });
    if (then) openPlace(then);
  } else if (act === "locate") locate();
  else if (act === "nav") startNav(id);
  else if (act === "nav-end") endNav();
  else if (act === "steps") { ui.sheet.steps = !ui.sheet.steps; renderSheet(); }
  else if (act === "chat-open") { ui.chat = true; closeSheet(); renderChat(); signal("ask:open"); loadPopular(); }
  else if (act === "chat-fold") { ui.chat = false; renderChat(); }
  else if (act === "chat-clear") { state.chat = []; state.session = {}; save(); renderChat(); }
  else if (act === "chip-send") say2(el.dataset.send, el.dataset.label);
  else if (act === "card") { ui.chat = false; renderChat(); openPlace(id, { fromChat: true }); }
  else if (act === "back-chat") { closeSheet(); ui.backToChat = false; ui.chat = true; renderChat(); }
});
map.on("click", (e) => {
  if (ui.sheet?.type === "origin" || ui.chat || ui.nav) return;
  const hit = lib.buildingAt(xy(e.latlng.lat, e.latlng.lng));
  if (hit) openPlace(hit.id);
});
map.on("moveend", () => { if (ui.sheet?.type === "origin") renderSheet(); });

// ---------- start ----------

const params = new URLSearchParams(location.hash.replace(/^#/, ""));
if (!(await useLang(params.get("lang") ?? state.lang))) await useLang("zh");
if (params.get("lang") && state.lang === params.get("lang")) { state.welcomed = true; save(); } // a link that names a language has already chosen one
applyPrefs();
renderTop();
renderWelcome();
if (params.get("from") && lib.get(params.get("from"))) state.origin = { id: params.get("from") };
if (params.get("p") && lib.get(params.get("p"))) openPlace(params.get("p"));
else if (params.get("q")) { $("#q").value = params.get("q"); runSearch(params.get("q"), { enter: true }); }
if (params.has("chat")) { ui.chat = true; renderChat(); }
signal("use:campus_map"); signal(`use:campus_at_${campus.id}`);
signal(`lang_ui:${state.lang}`);
loadPopular();
window.seeyaCampus = { lib, finder, map, ui, state }; // for looking at the page from the console; nothing reads this
