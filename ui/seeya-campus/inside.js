// Which buildings have an inside map, per campus, counted from the same files the map uses when this page
// is opened; then the teaching buildings that do not yet, and how a building gets one. Works on a static host:
// only the short form at the end needs a server, and it is shown only when one answers.
// Chinese or English, following the map's own language setting (or ?lang=); every other language reads English here.

import { CAMPUSES } from "../../src/seeya/campus/campuses.js";
import { insideLists } from "../../src/seeya/campus/inside.js";
import { ROOMS, ROOM_BUILDINGS, ROOMS_READ_ON } from "../../src/seeya/campus/utsg-rooms.js";
import { INDOOR_UTSG } from "./indoor-utsg.js";
import { INDOOR_UTSC } from "./indoor-utsc.js";
import { INDOOR_UTM } from "./indoor-utm.js";
import { hasServer } from "./space.js";

const S = {
  en: {
    tag: "Unofficial prototype · not a University of Toronto page",
    title: "Which buildings have an inside map",
    lead: "Google Maps and the university's own map stop at the door of these buildings. Inside the ones listed first, the map shows each floor, finds a room by its number and walks you to its door. The rest are listed so that anyone can see what is missing.",
    langOther: "中文",
    campus: { utsg: "St. George", utsc: "Scarborough", utm: "Mississauga" },
    mappedTitle: "With an inside map ({n})",
    mappedNone: "None yet on this campus.",
    floors: "Floors drawn: {list}",
    rooms: "{n} rooms and washrooms drawn",
    numbered: "{n} with a room number",
    numberedNone: "none with a room number yet",
    source: "From: {credit}",
    traced: "traced from the college's public floor maps",
    osm: "mapped by OpenStreetMap volunteers",
    read: "read {date}",
    edited: "last edited {date}",
    open: "Open it in the map",
    notTitle: "Not mapped yet ({n})",
    notBasisClassrooms: "The buildings on the university's central classroom list (Learning Space Management, read {date}), most classrooms first.",
    notBasisCodes: "The buildings with a code on the campus map, by code. Residences are left out.",
    classrooms: "{n} classrooms on the list",
    classroom1: "1 classroom on the list",
    notYet: "not mapped yet",
    notOnMap: "not placed on the map",
    howTitle: "How a building gets an inside map",
    how: [
      "<b>A floor map the university publishes.</b> University College's four floors were traced from the college's own public floor maps; any building whose floor maps are public can be done the same way.",
      "<b>A photograph of the floor directory on the wall,</b> the board by the entrance or the elevator that lists the rooms on each floor. It gives the room numbers and which floor they are on, and someone who walks the floor can place them.",
      "<b>People who know the building,</b> filling in what they know on its card in the map: what is on which floor, what is next to what, and how to reach a room.",
    ],
    howSource: "Every floor the map draws names where it came from, on the floor itself and under every way to a room, so a reader can see whether it was traced from a university map or drawn by volunteers.",
    sendTitle: "Tell us about a building",
    sendLead: "A link to a public floor map, or a description of what is where. A person reads it before anything changes; nothing you send is shown as it is. Sending a picture is not built yet.",
    sendBuilding: "Which building",
    sendText: "A link, or what you know (up to 140 characters)",
    sendPh: "https://… or: floor 2, rooms 201 to 230 along the north corridor",
    sendGo: "Send",
    sendOk: "Sent. It waits for a person to read it.",
    sendEmpty: "Write a link or a few words first.",
    sendSlow: "Too many in a short time. Try again in a few minutes.",
    sendFull: "Too many notes are waiting to be read. Try again another day.",
    sendFail: "That did not go through. Try again later.",
    foot: "<a href=\"./map.html\">Open the map</a> · <a href=\"./about.html\">What this page is</a>",
  },
  zh: {
    tag: "非官方原型 · 不是多伦多大学的页面",
    title: "哪些楼有室内图",
    lead: "谷歌地图和学校自己的地图，到这些楼的门口就停了。下面先列的几栋楼，地图能画出每一层、按房间号找到房间、带你走到门口。剩下的也列出来，谁都能看到还缺什么。",
    langOther: "English",
    campus: { utsg: "St. George", utsc: "Scarborough", utm: "Mississauga" },
    mappedTitle: "有室内图的（{n} 栋）",
    mappedNone: "这个校区还没有。",
    floors: "画了的楼层：{list}",
    rooms: "画了 {n} 个房间和洗手间",
    numbered: "{n} 个有房间号",
    numberedNone: "还没有带房间号的",
    source: "来源：{credit}",
    traced: "照学院公开的楼层图描的",
    osm: "开放地图志愿者画的",
    read: "{date} 读的",
    edited: "最后修改 {date}",
    open: "在地图上打开",
    notTitle: "还没有室内图的（{n} 栋）",
    notBasisClassrooms: "学校统一排课的教室表（Learning Space Management，{date} 读的）上的楼，教室多的排前面。",
    notBasisCodes: "校园地图上有代码的楼，按代码排。宿舍没有列。",
    classrooms: "表上有 {n} 间教室",
    classroom1: "表上有 1 间教室",
    notYet: "还没有室内图",
    notOnMap: "地图上还没对上",
    howTitle: "一栋楼怎样才能有室内图",
    how: [
      "<b>学校公开的楼层图。</b>University College 的四层就是照学院自己公开的楼层图描出来的；楼层图公开的楼，都能这样做。",
      "<b>墙上楼层索引的照片：</b>门口或电梯旁边那块列着每层有哪些房间的牌子。它给出房间号和在哪一层，再有人走一遍那一层，就能把房间放上去。",
      "<b>熟悉这栋楼的人</b>在地图里这栋楼的卡片上填自己知道的：哪层有什么、什么挨着什么、怎么走到某个房间。",
    ],
    howSource: "地图上画出来的每一层都写着来源，在楼层上写，在每条去房间的路下面也写，读的人能看出是照学校的图描的，还是志愿者画的。",
    sendTitle: "告诉我们一栋楼的情况",
    sendLead: "一个公开楼层图的链接，或者哪里有什么的描述。有人读过才会改动地图，你写的不会原样显示出来。发图片的功能还没有做。",
    sendBuilding: "哪栋楼",
    sendText: "链接，或者你知道的（最多 140 个字）",
    sendPh: "https://… 或者：二楼，201 到 230 在北边走廊",
    sendGo: "发送",
    sendOk: "发出去了，等人读。",
    sendEmpty: "先写一个链接或者几句话。",
    sendSlow: "短时间里发得太多了，过几分钟再试。",
    sendFull: "等着读的太多了，改天再试。",
    sendFail: "没发出去，过一会儿再试。",
    foot: "<a href=\"./map.html\">打开地图</a> · <a href=\"./about.html\">这一页是什么</a>",
  },
};

const $ = (sel) => document.querySelector(sel);
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const params = new URLSearchParams(location.search);
let stored = null;
try { stored = JSON.parse(localStorage.getItem("seeya.campus.go.v1") ?? "null")?.lang ?? null; } catch { /* private mode */ }
const lang = String(params.get("lang") ?? stored ?? "en").startsWith("zh") ? "zh" : "en";
const T = S[lang];
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
const first = CAMPUSES[params.get("campus")] ? params.get("campus") : null;

const DATA = { utsg: INDOOR_UTSG, utsc: INDOOR_UTSC, utm: INDOOR_UTM };
const lists = {};
for (const id of Object.keys(CAMPUSES)) lists[id] = insideLists({ campus: CAMPUSES[id], indoorData: DATA[id], classrooms: id === "utsg" ? { rooms: ROOMS, names: ROOM_BUILDINGS } : null });
const order = first ? [first, ...Object.keys(CAMPUSES).filter((x) => x !== first)] : Object.keys(CAMPUSES);
const mapLink = (cid, id) => `./map.html?campus=${cid}#p=${encodeURIComponent(id)}`;

function sourceLine(s) {
  const how = s.kind === "traced" ? T.traced : s.kind === "osm" ? T.osm : "";
  const when = s.kind === "traced" && s.date ? fill(T.read, { date: s.date }) : s.date ? fill(T.edited, { date: s.date }) : "";
  const credit = s.url ? `<a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">${h(s.credit)}</a>` : h(s.credit);
  return `<p class="src">${fill(T.source, { credit })}${how ? ` · ${h(how)}` : ""}${s.licence ? ` · ${h(s.licence)}` : ""}${when ? ` · ${h(when)}` : ""}</p>`;
}

function campusBlock(cid) {
  const L = lists[cid];
  const mapped = L.mapped.map((m) => `<li class="b" data-id="${h(m.id)}">
      <p class="bn"><b>${h(m.name)}</b>${m.code ? ` <span class="code">${h(m.code)}</span>` : ""}</p>
      <p>${h(fill(T.floors, { list: m.floors.join(", ") }))} · ${h(fill(T.rooms, { n: m.rooms }))} · ${h(m.numbered ? fill(T.numbered, { n: m.numbered }) : T.numberedNone)}</p>
      ${m.sources.map(sourceLine).join("")}
      <p><a class="btn" data-act="inside-open" href="${h(mapLink(cid, m.id))}">${h(T.open)}</a></p></li>`).join("");
  const not = L.notMapped.map((x) => `<li class="n" data-code="${h(x.code)}"><span class="nn"><b>${h(x.name)}</b> <span class="code">${h(x.code)}</span></span>
      <span class="meta">${x.classrooms ? `${h(x.classrooms === 1 ? T.classroom1 : fill(T.classrooms, { n: x.classrooms }))} · ` : ""}${h(T.notYet)}${x.id ? ` · <a href="${h(mapLink(cid, x.id))}">${h(T.open)}</a>` : ` · ${h(T.notOnMap)}`}</span></li>`).join("");
  return `<section class="campus" id="c-${cid}" data-campus="${cid}">
    <h2>${h(T.campus[cid])}</h2>
    <h3>${h(fill(T.mappedTitle, { n: L.mapped.length }))}</h3>
    ${L.mapped.length ? `<ul class="mapped">${mapped}</ul>` : `<p class="quiet">${h(T.mappedNone)}</p>`}
    <h3>${h(fill(T.notTitle, { n: L.notMapped.length }))}</h3>
    <p class="quiet">${h(L.basis === "classrooms" ? fill(T.notBasisClassrooms, { date: ROOMS_READ_ON }) : T.notBasisCodes)}</p>
    <ul class="not">${not}</ul></section>`;
}

function render() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = lang === "zh" ? "出口见 Seeya · 哪些楼有室内图（非官方）" : "Seeya campus map: which buildings have an inside map (unofficial prototype)";
  $("#tag").textContent = T.tag;
  $("#title").textContent = T.title;
  $("#lead").textContent = T.lead;
  const other = new URLSearchParams(params);
  other.set("lang", lang === "zh" ? "en" : "zh");
  $("#langs").innerHTML = `<a href="?${h(other.toString())}" lang="${lang === "zh" ? "en" : "zh"}">${h(T.langOther)}</a>`;
  $("#campuses").innerHTML = order.map((cid) => `<a href="#c-${cid}">${h(T.campus[cid])} · ${lists[cid].mapped.length}</a>`).join("");
  $("#lists").innerHTML = order.map(campusBlock).join("");
  $("#how").innerHTML = `<h2>${h(T.howTitle)}</h2><ol>${T.how.map((x) => `<li>${x}</li>`).join("")}</ol><p>${h(T.howSource)}</p>`;
  $("#foot").innerHTML = T.foot;
}
render();

// ---- the short form, only where a server can take it: a note of kind "floorplan", held for a person to read
if (await hasServer()) {
  const options = order.map((cid) => {
    const L = lists[cid];
    const all = [...L.mapped, ...L.notMapped].filter((x) => x.id);
    return `<optgroup label="${h(T.campus[cid])}">${all.map((x) => `<option value="${h(x.id)}">${h(x.name)}${x.code ? ` (${h(x.code)})` : ""}</option>`).join("")}</optgroup>`;
  }).join("");
  const box = $("#send");
  box.innerHTML = `<h2>${h(T.sendTitle)}</h2><p>${h(T.sendLead)}</p>
    <form id="sendform" autocomplete="off">
      <label for="send-b">${h(T.sendBuilding)}</label>
      <select id="send-b" required>${options}</select>
      <label for="send-t">${h(T.sendText)}</label>
      <textarea id="send-t" rows="3" maxlength="140" placeholder="${h(T.sendPh)}"></textarea>
      <p><button type="submit" class="btn primary" id="send-go">${h(T.sendGo)}</button></p>
      <p id="send-status" role="status" aria-live="polite"></p>
    </form>`;
  box.hidden = false;
  $("#sendform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#send-t").value.trim();
    const say = (s) => { $("#send-status").textContent = s; };
    if (text.length < 4) { say(T.sendEmpty); return; }
    $("#send-go").disabled = true;
    try {
      const res = await fetch("/api/campus/hints", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ place: $("#send-b").value, kind: "floorplan", text }) });
      const r = await res.json().catch(() => ({}));
      if (r.ok) { say(T.sendOk); $("#send-t").value = ""; }
      else say(res.status === 429 ? T.sendSlow : r.error === "full" ? T.sendFull : r.error === "empty" ? T.sendEmpty : T.sendFail);
    } catch { say(T.sendFail); }
    $("#send-go").disabled = false;
  });
}
