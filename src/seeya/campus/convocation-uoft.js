// Seeya campus page: convocation day at the University of Toronto, as data.
// This file is Seeya's own. It holds no university artwork and no copied
// text: facts only, each with where it came from and when it was read.
// Positions come from OpenStreetMap by id (ui/seeya-campus/osm-kcc-base.js).
//
// The rule throughout: every entry says what it rests on.
//   official  a public page of the university, read on the date given
//   osm       mapped by OpenStreetMap volunteers; nobody from Seeya has stood there
//   inferred  worked out from two other facts; waiting for someone to confirm
// Nothing here has been walked yet. When someone walks it, entries gain "walk".
//
// Chinese and English sit side by side; other languages are files in
// ui/seeya-campus/lang/, keyed by the English sentence (see src/seeya/i18n.js).

import { CAMPUS_PLACE_IDS } from "./places.js";

export const READ_ON = "2026-12-07";

export const EDITION = {
  id: "uoft-convocation",
  name: { zh: "多伦多大学 · 毕业典礼日", en: "University of Toronto · convocation day" },
  where: { zh: "St. George 校区，Convocation Hall", en: "St. George campus, Convocation Hall" },
  campus: { zh: "多大 St. George 校区", en: "U of T St. George campus" },
  wording: {
    zh: "这里的时间和地点是学校为 2026 年秋季典礼（10 月 26–30 日）写的。2027 年春季典礼是 6 月 1–18 日，学校说细节在 2026 年底前公布。公布以后这一页要重新核对。",
    en: "The times and places here are what the university wrote for Fall 2026 (26–30 October). Spring 2027 runs 1–18 June, and the university says details will be published by the end of 2026. This page has to be checked again then.",
  },
  unofficial: {
    zh: "这不是多伦多大学的页面，学校没有参与制作。以学校发给你的邮件和典礼当天工作人员说的为准。",
    en: "This is not a University of Toronto page and the university took no part in it. Go by the emails the university sends you and by what staff tell you on the day.",
  },
};

const VIA = "read through a web tool";
export const SOURCES = {
  conv_home: { org: "U of T Office of Convocation", title: "Convocation", url: "https://www.registrar.utoronto.ca/convocation/", via: VIA },
  conv_grad: { org: "U of T Office of Convocation", title: "Graduating Students", url: "https://www.registrar.utoronto.ca/convocation/graduating-students/", via: VIA },
  conv_family: { org: "U of T Office of Convocation", title: "Family & Friends", url: "https://www.registrar.utoronto.ca/convocation/family-friends/", via: VIA },
  conv_access: { org: "U of T Office of Convocation", title: "Accessibility", url: "https://www.registrar.utoronto.ca/convocation/accessibility/", via: VIA },
  conv_contact: { org: "U of T Office of Convocation", title: "Contact", url: "https://www.registrar.utoronto.ca/convocation/contact/", via: VIA },
  conv_map: { org: "University of Toronto", title: "Fall Convocation 2026: convocation map and locations", url: "https://www.utoronto.ca/convocation/campus-locations", via: VIA },
  safety: { org: "U of T Campus Safety", title: "Contact us", url: "https://www.campussafety.utoronto.ca/contact-us", via: "search excerpt" },
  osm: { org: "OpenStreetMap", title: "Map data", url: "https://www.openstreetmap.org/copyright" },
};

// Minutes relative to the start of the ceremony, as the university states them.
export const OFFSETS = {
  regalia: -90, // "Arrive 90 minutes before"
  marshal: -75, // "at least 75 minutes before"
  doors: -60, // "opens 60 minutes prior"
  seated: -30, // graduates enter about 30 minutes before; guests are asked to be seated by then
  lengthMin: 90,
  lengthMax: 120,
  regaliaBack: 60, // "within 60 minutes of the end of your ceremony"
};

// `anchor` says which mapped object gives the position:
//   transit / mark / entrance   an OSM node (or a named area's centre)
//   building + toward           the point of a building's outline nearest another mapped object,
//                               for buildings whose doors nobody has mapped
export const PLACES = [
  {
    id: "uoft-qp-nw", icon: "🚇", kind: "transit", basis: "osm", anchor: { transit: "n89447072" },
    names: { zh: "Queen's Park 地铁站 · 西北口", en: "Queen's Park station · north-west entrance" },
    where: { zh: "University 大道和 College 街路口，离校园最近的一个口", en: "Corner of University Avenue and College Street, the entrance nearest the campus" },
  },
  {
    id: "uoft-qp-ne", icon: "🚇", kind: "transit", basis: "osm", anchor: { transit: "n89447064" },
    names: { zh: "Queen's Park 地铁站 · 东北口", en: "Queen's Park station · north-east entrance" },
    where: { zh: "开放地图上标着可通轮椅", en: "Marked wheelchair-accessible on the open map" },
  },
  {
    id: "uoft-qp-se", icon: "🚇", kind: "transit", basis: "osm", anchor: { transit: "n89447066" },
    names: { zh: "Queen's Park 地铁站 · 东南口", en: "Queen's Park station · south-east entrance" },
    where: { zh: "学校的页面说电梯在东南角", en: "The university's page says the elevator is at the south-east corner" },
  },
  {
    id: "uoft-msb", icon: "🎓", kind: "building", basis: "official", approx: true, anchor: { entrance: "n14190739474" },
    names: { zh: "Medical Sciences 楼 · 领礼袍", en: "Medical Sciences Building · regalia" },
    where: { zh: "1 King's College Circle，楼里的 JJR Macleod Auditorium", en: "1 King's College Circle, in the JJR Macleod Auditorium" },
  },
  {
    id: "uoft-naylor-commons", icon: "🧍", kind: "building", basis: "official", approx: true, anchor: { entrance: "n14190739474" },
    names: { zh: "Naylor Commons · 列队区", en: "Naylor Commons · marshalling area" },
    where: { zh: "在 Medical Sciences 楼里面", en: "Inside the Medical Sciences Building" },
  },
  {
    id: "uoft-conhall", icon: "🏛️", kind: "building", basis: "osm", approx: true, anchor: { building: "w330718925", toward: "n14183595174" },
    names: { zh: "Convocation Hall · 礼堂门口", en: "Convocation Hall · at the doors" },
    where: { zh: "31 King's College Circle", en: "31 King's College Circle" },
  },
  {
    id: "uoft-conhall-seat", icon: "💺", kind: "building", basis: "osm", approx: true, anchor: { building: "w330718925", toward: "n14183595174" },
    names: { zh: "Convocation Hall · 已经入座", en: "Convocation Hall · seated inside" },
    where: { zh: "31 King's College Circle", en: "31 King's College Circle" },
  },
  {
    id: "uoft-sf", icon: "📺", kind: "building", basis: "official", anchor: { entrance: "n733203396" },
    names: { zh: "Sandford Fleming 楼 · 1101 室看直播", en: "Sandford Fleming Building · room 1101, live stream" },
    where: { zh: "10 King's College Road，礼堂正南", en: "10 King's College Road, directly south of the Hall" },
  },
  {
    id: "uoft-sf-acc", icon: "♿", kind: "building", basis: "osm", anchor: { entrance: "n854322016" },
    names: { zh: "Sandford Fleming 楼 · 西侧入口", en: "Sandford Fleming Building · west entrance" },
    where: { zh: "开放地图上这栋楼唯一标着可通轮椅的入口", en: "The only entrance of this building marked wheelchair-accessible on the open map" },
  },
  {
    id: "uoft-alumni-plaza", icon: "💐", kind: "mark", basis: "osm", anchor: { mark: "n14183595174" },
    names: { zh: "Alumni Plaza（礼堂旁的小广场）", en: "Alumni Plaza (the small square beside the Hall)" },
    where: { zh: "礼堂朝 King's College Circle 的一侧", en: "On the King's College Circle side of the Hall" },
  },
  {
    id: "uoft-toronto-time", icon: "🗿", kind: "mark", basis: "osm", anchor: { mark: "n746936560" },
    names: { zh: "“Toronto Time” 雕塑", en: "The “Toronto Time” sculpture" },
    where: { zh: "礼堂和 Sandford Fleming 楼之间", en: "Between the Hall and the Sandford Fleming Building" },
  },
  {
    id: "uoft-helix", icon: "🧬", kind: "mark", basis: "osm", anchor: { mark: "n11161387291" },
    names: { zh: "“Helix of Life” 雕塑", en: "The “Helix of Life” sculpture" },
    where: { zh: "Medical Sciences 楼前", en: "In front of the Medical Sciences Building" },
  },
  {
    id: "uoft-front-campus", icon: "🌳", kind: "mark", basis: "osm", approx: true, anchor: { mark: "w1558376199" },
    names: { zh: "Front Campus 大草坪", en: "Front Campus lawn" },
    where: { zh: "King's College Circle 圈里面的草坪。草坪很大，要说好在哪一边", en: "The lawn inside King's College Circle. It is large: agree on which side" },
  },
  {
    id: "uoft-simcoe", icon: "🏢", kind: "building", basis: "osm", approx: true, anchor: { building: "w10336055", toward: "n14183595174" },
    names: { zh: "Simcoe Hall 门口", en: "Outside Simcoe Hall" },
    where: { zh: "27 King's College Circle，紧挨礼堂西边的那栋楼", en: "27 King's College Circle, the building right beside the Hall to the west" },
  },
  {
    id: "uoft-naylor-building", icon: "⚠️", kind: "building", basis: "osm", approx: true, anchor: { building: "w23433584", toward: "n14190739474" },
    names: { zh: "C. David Naylor Building（不是列队的地方）", en: "C. David Naylor Building (not the marshalling area)" },
    where: { zh: "6 Queen's Park Crescent West，在 Medical Sciences 楼东边", en: "6 Queen's Park Crescent West, east of the Medical Sciences Building" },
  },
];

export const ROLES = [
  { id: "grad", icon: "🎓", name: { zh: "我是毕业生", en: "I am graduating" }, short: { zh: "毕业生", en: "Graduate" } },
  { id: "guest", icon: "🎟️", name: { zh: "我是家属 · 有票", en: "I am a guest with a ticket" }, short: { zh: "有票的家属", en: "Guest with ticket" } },
  { id: "view", icon: "📺", name: { zh: "我是家属或朋友 · 没有票", en: "I am a guest without a ticket" }, short: { zh: "看直播的家属", en: "Guest at the live stream" } },
];

// Where someone starts from. "here" means already on campus: no first walk is counted.
export const ORIGINS = [
  { id: "uoft-qp-nw", name: { zh: "坐地铁来，Queen's Park 站", en: "By subway, Queen's Park station" } },
  { id: "here", name: { zh: "我已经在校园里了", en: "I am already on campus" } },
];

const o = (zh, en, src) => ({ t: { zh, en }, basis: "official", src });

export const STEPS = {
  grad: [
    {
      id: "regalia", place: "uoft-msb", by: OFFSETS.regalia,
      title: { zh: "领礼袍和列队卡", en: "Collect your regalia and marshalling card" },
      facts: [
        o("典礼开始前 90 分钟到。", "Arrive 90 minutes before your ceremony.", ["conv_grad"]),
        o("在 Medical Sciences 楼的 JJR Macleod Auditorium 领礼袍和列队卡。", "Regalia and your marshalling card are collected at the JJR Macleod Auditorium in the Medical Sciences Building.", ["conv_grad"]),
      ],
      unknown: [{ zh: "从这栋楼的哪个门进去是礼堂，还没有人去现场看过。地图上的点是楼朝广场的那个门。", en: "Which door of this building leads to the auditorium has not been checked on site. The point on the map is the door facing the plaza." }],
    },
    {
      id: "marshal", place: "uoft-naylor-commons", by: OFFSETS.marshal,
      title: { zh: "到列队区，按卡上的号码排队", en: "Go to the marshalling area and line up by your card number" },
      facts: [
        o("列队区在 Medical Sciences 楼里的 Naylor Commons，至少提前 75 分钟到。", "The marshalling area is in Naylor Commons in the Medical Sciences Building. Be there at least 75 minutes before the ceremony.", ["conv_grad"]),
        o("按列队卡上的号码排队，由 Student Marshal 带进礼堂。", "Line up by the number on your marshalling card. Student Marshals lead you into the Hall.", ["conv_grad"]),
        { t: { zh: "别走错：Medical Sciences 楼东边紧挨着还有一栋楼叫 C. David Naylor Building，两栋楼的门相隔 100 到 150 米。列队不在那栋楼，在 Medical Sciences 楼里面。", en: "Do not mix them up: right next to the east end of the Medical Sciences Building there is a separate building called the C. David Naylor Building, its doors 100 to 150 m away. Marshalling is not there. It is inside the Medical Sciences Building." }, basis: "inferred", src: ["conv_grad", "osm"] },
      ],
    },
    {
      id: "enter", place: "uoft-conhall-seat", by: OFFSETS.seated, led: true,
      title: { zh: "跟着 Marshal 走进 Convocation Hall", en: "Follow the Marshals into Convocation Hall" },
      facts: [o("毕业生大约在典礼开始前 30 分钟进场。", "Graduates enter about 30 minutes before the start.", ["conv_family"])],
    },
    {
      id: "ceremony", place: "uoft-conhall-seat", by: 0, span: true,
      title: { zh: "典礼", en: "The ceremony" },
      facts: [
        o("入场和典礼一共大约 90 到 120 分钟。", "The procession and ceremony take about 90 to 120 minutes.", ["conv_access"]),
        o("签字以后，在座位区外面领毕业证。", "After signing for it, you collect your diploma outside the seating area.", ["conv_grad"]),
      ],
    },
    {
      id: "return", place: null, by: null, after: OFFSETS.regaliaBack,
      title: { zh: "还礼袍", en: "Return your regalia" },
      facts: [o("典礼结束后 60 分钟内归还。", "Return it within 60 minutes of the end of your ceremony.", ["conv_grad"])],
      unknown: [{ zh: "在哪里还，学校的页面没有写。领礼袍的时候问一句。", en: "The university's page does not say where. Ask when you collect it." }],
    },
    { id: "meet", place: "meet", by: null, title: { zh: "和家人会合", en: "Meet your family" }, facts: [] },
  ],
  guest: [
    {
      id: "doors", place: "uoft-conhall", by: OFFSETS.doors,
      title: { zh: "到 Convocation Hall 门口", en: "Arrive at Convocation Hall" },
      facts: [
        o("礼堂在典礼开始前 60 分钟开门。学校请大家不要提前一小时以上来排队。", "The Hall opens 60 minutes before the ceremony. The university asks guests not to line up more than one hour ahead.", ["conv_family"]),
        o("每位来宾都要有票。票是免费的，由毕业生申请，每位毕业生最多两张。", "Every guest needs a ticket. Tickets are free, requested by the graduate, at most two per graduate.", ["conv_family", "conv_grad"]),
        o("座位不对号，先到先坐。", "Seating is general admission: first come, first served.", ["conv_family"]),
        o("礼堂里没有衣帽间，外套和伞放在座位下面。婴儿车不能带进去。", "There is no coat check: coats and umbrellas go under your seat. Strollers are not allowed in the Hall.", ["conv_family"]),
      ],
      unknown: [{ zh: "开放地图上没有人标过礼堂的门在哪。地图上的点是楼朝小广场的那一面。", en: "Nobody has mapped the Hall's doors on the open map. The point shown is the side of the building facing the small square." }],
    },
    {
      id: "seated", place: "uoft-conhall-seat", by: OFFSETS.seated,
      title: { zh: "入座", en: "Be in your seat" },
      facts: [
        o("学校请来宾在毕业生进场前坐好，也就是开始前 30 分钟左右。", "Guests are asked to be seated before the graduates enter, about 30 minutes before the start.", ["conv_family"]),
        o("楼座和顶层只能走楼梯，礼堂里面没有电梯。", "Balcony and gallery seating can only be reached by stairs. There is no elevator inside the Hall.", ["conv_access"]),
      ],
    },
    {
      id: "ceremony", place: "uoft-conhall-seat", by: 0, span: true,
      title: { zh: "典礼", en: "The ceremony" },
      facts: [
        o("入场和典礼一共大约 90 到 120 分钟。", "The procession and ceremony take about 90 to 120 minutes.", ["conv_access"]),
        o("典礼中可以给毕业生拍照。", "Guests are welcome to photograph graduates during the ceremony.", ["conv_family"]),
      ],
    },
    { id: "meet", place: "meet", by: null, title: { zh: "和毕业生会合", en: "Meet your graduate" }, facts: [] },
  ],
  view: [
    {
      id: "room", place: "uoft-sf", by: 0,
      title: { zh: "到 Sandford Fleming 楼 1101 室", en: "Go to room 1101, Sandford Fleming Building" },
      facts: [
        o("没有票的来宾可以在这里看直播。这个房间在礼堂正南，全程无障碍。", "Guests without tickets can watch the live stream here. The room is directly south of the Hall and fully accessible.", ["conv_family", "conv_map"]),
        o("直播要到典礼开始才有画面。", "The stream only goes live once the ceremony starts.", ["conv_family"]),
      ],
      unknown: [{ zh: "1101 室在楼里怎么走，还没有人去现场看过。", en: "How to reach room 1101 inside the building has not been checked on site." }],
    },
    {
      id: "ceremony", place: "uoft-sf", by: 0, span: true,
      title: { zh: "看直播", en: "Watch the live stream" },
      facts: [o("入场和典礼一共大约 90 到 120 分钟。", "The procession and ceremony take about 90 to 120 minutes.", ["conv_access"])],
    },
    { id: "meet", place: "meet", by: null, title: { zh: "和毕业生会合", en: "Meet your graduate" }, facts: [] },
  ],
};

// Places a family can agree on. The university names none.
export const MEET = {
  intro: o("学校只写了一句：在 Convocation Hall 外面和毕业生会合。没有指定地点。", "The university says only: meet up with your graduate outside Convocation Hall. No spot is named.", ["conv_family"]),
  advice: {
    zh: "典礼前就把地方定好。每场典礼有几百位毕业生，穿的都是一样的黑袍。",
    en: "Agree on the spot before the ceremony. Each ceremony has hundreds of graduates, all in the same black gown.",
  },
  candidates: [
    { id: "uoft-toronto-time", note: { t: { zh: "有名字的雕塑，离礼堂和看直播的楼都近。", en: "A named sculpture, close to both the Hall and the live-stream building." }, basis: "osm", src: ["osm"] } },
    { id: "uoft-helix", note: { t: { zh: "在领礼袍那栋楼前面，毕业生还礼袍顺路。", en: "In front of the building where regalia is collected: on the graduate's way." }, basis: "inferred", src: ["osm", "conv_grad"] } },
    { id: "uoft-front-campus", note: { t: { zh: "地方大，人散得开。", en: "Plenty of room for a crowd to spread out." }, basis: "osm", src: ["osm"] } },
    { id: "uoft-simcoe", note: { t: { zh: "紧挨礼堂，但不在正门口。", en: "Right beside the Hall, but not at its doors." }, basis: "osm", src: ["osm"] } },
    { id: "uoft-alumni-plaza", note: { t: { zh: "2026 年秋季，领花和买纪念品的棚子就搭在这里，多半最挤。", en: "In Fall 2026 the flower pick-up and bookstore canopies stood here, so it is likely the most crowded." }, basis: "inferred", src: ["conv_map"] } },
    { id: "uoft-sf", note: { t: { zh: "家里有人在这栋楼看直播的话，他们出门就到。", en: "If someone in the family is watching the stream here, they only have to step outside." }, basis: "official", src: ["conv_family"] } },
  ],
};

export const ACCESS = [
  o("礼堂主层有坡道、无障碍入口、无障碍洗手间和轮椅座位。无障碍入口在正门的西南方向。", "The Hall's main floor has a ramp, an accessible entrance, accessible washrooms and wheelchair seating. The accessible entrance is to the south-west of the main entrance.", ["conv_access"]),
  o("楼座和顶层只能走楼梯，礼堂里面没有电梯。", "Balcony and gallery seating can only be reached by stairs. There is no elevator inside the Hall.", ["conv_access"]),
  o("无障碍座位要由毕业生在回复出席和订票的时候申请，给需要的来宾和一位陪同。", "Accessible seating is requested by the graduate when they RSVP and reserve tickets, for the guest who needs it and one companion.", ["conv_access"]),
  o("手语翻译要在回复出席的截止日期前申请。", "Sign-language interpretation must be requested no later than the RSVP deadline.", ["conv_access"]),
  o("学校的页面说，Queen's Park 站的电梯在 University 和 College 路口的东南角，西南口和东北口是扶梯。", "The university's page says the Queen's Park station elevator is at the south-east corner of University and College, and that the south-west and north-east entrances have escalators.", ["conv_family"]),
  { t: { zh: "开放地图上的标法不一样：东北口标的是可通轮椅，街角的东南口标的是不可。两边对不上，以地铁站现场和 TTC 自己的页面为准。", en: "The open map says something different: it marks the north-east entrance as wheelchair-accessible and the south-east street entrance as not. The two do not agree. Go by the station itself and the TTC's own page." }, basis: "osm", src: ["osm"] },
];

export const HELP = [
  { icon: "🧑‍🎓", name: { zh: "Student Marshal（引导的学生）", en: "Student Marshals" }, say: o("典礼当天由他们带队，行动不便的来宾也可以找他们帮忙。", "They lead the procession on the day and can help guests with mobility needs.", ["conv_grad", "conv_access"]) },
  { icon: "☎️", name: { zh: "典礼热线", en: "Convocation hotline" }, tel: "416-978-5940", say: o("Office of Convocation 的典礼热线。", "The Office of Convocation's hotline.", ["conv_contact"]) },
  { icon: "🛟", name: { zh: "Campus Safety（校园安全，24 小时）", en: "Campus Safety (24 hours)" }, tel: "416-978-2222", say: o("校园里的紧急电话。有生命危险先打 911。", "The campus urgent line. If a life is in danger, call 911 first.", ["safety"]) },
];

const centre = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inside = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};
/** The point of a ring nearest to p. */
function nearestOn(ring, p) {
  let best = null;
  for (let i = 1; i < ring.length; i += 1) {
    const a = ring[i - 1];
    const b = ring[i];
    const len = dist(a, b);
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = dist(p, q);
    if (!best || d < best.d) best = { q, d, a, b };
  }
  return best;
}
/** Step a point on a wall a few metres out of the building, so that "is there a building in the way" starts from open ground. */
function stepOut(q, a, b, ring, by = 3) {
  const len = dist(a, b) || 1;
  const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
  const one = [q[0] + n[0] * by, q[1] + n[1] * by];
  const two = [q[0] - n[0] * by, q[1] - n[1] * by];
  return inside(one, ring) ? two : one;
}
const round = (p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];

/**
 * Join the notes above to positions in the generated base.
 * @param {object} base  OSM_KCC
 */
export function buildCampus(base) {
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const transit = byId(base.transit);
  const marks = byId(base.marks);
  const entrances = byId(base.entrances);
  const buildings = byId(base.buildings);
  const at = (ref) => transit.get(ref)?.at ?? marks.get(ref)?.at ?? entrances.get(ref)?.at ?? (buildings.get(ref) ? centre(buildings.get(ref).pts) : null);

  const places = new Map();
  for (const note of PLACES) {
    const a = note.anchor;
    let pos = null;
    let lost = null; // the mapped object the note pointed at is gone
    if (a.transit) pos = transit.get(a.transit)?.at ?? null;
    else if (a.mark) pos = marks.get(a.mark)?.at ?? null;
    else if (a.entrance) {
      const e = entrances.get(a.entrance);
      const ring = e?.b ? buildings.get(e.b)?.pts : null;
      if (e && ring) {
        const hit = nearestOn(ring, e.at);
        pos = stepOut(hit.q, hit.a, hit.b, ring);
      } else pos = e?.at ?? null;
    } else if (a.building) {
      const ring = buildings.get(a.building)?.pts;
      const toward = at(a.toward);
      if (ring && toward) {
        const hit = nearestOn(ring, toward);
        pos = stepOut(hit.q, hit.a, hit.b, ring);
      } else if (ring) pos = centre(ring);
    }
    if (!pos) lost = Object.values(a)[0];
    places.set(note.id, { ...note, at: pos ? round(pos) : null, lost });
  }

  const get = (id) => places.get(id) ?? null;
  // Shape share.js expects from a library.
  const locate = (id) => {
    const place = get(id);
    return place ? { place, zone: null, inside: false, level: null, levelName: null, approx: Boolean(place.approx) } : null;
  };
  return { places, get, locate, list: () => [...places.values()], ids: CAMPUS_PLACE_IDS, stamp: base.meta.osm_newest_edit };
}
