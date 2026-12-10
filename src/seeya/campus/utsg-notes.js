// Seeya campus map: Seeya's own notes for the St. George campus.
// Facts only, each with where it came from and when it was read. Positions come
// from OpenStreetMap by id; codes come from scripts/build-seeya-campus-codes.py.
//
// Same rule as everywhere: every entry says what it rests on.
//   official  a public page of the university, read on the date given
//   osm       mapped by OpenStreetMap volunteers; nobody from Seeya has stood there
//   inferred  worked out from two other facts; waiting for someone to confirm
//   general   how things usually work at this university; not checked for this building

export const READ_ON = "2026-12-07";

const VIA = "read through a web tool";
const DIRECT = "fetched and read directly";
export const SOURCES = {
  codes: { org: "University of Toronto", title: "St. George Campus map 2019-20 (codes and building list)", url: "https://www.mie.utoronto.ca/wp-content/uploads/2019/11/3D_Map20190723.pdf" },
  tcard_contact: { org: "U of T TCard Services", title: "Contact us", url: "https://tcard.utoronto.ca/contact-us/", via: VIA },
  tcard_get: { org: "U of T TCard Services", title: "Get your UTORid and TCard", url: "https://tcard.utoronto.ca/get-your-utorid-tcard/", via: VIA },
  askme_faq: { org: "U of T Student Life", title: "ASKme Anything FAQs", url: "https://studentlife.utoronto.ca/service/askme-anything-faqs", via: VIA },
  relocated: { org: "U of T Student Life", title: "Relocated Services (posted 13 June 2024)", url: "https://blogs.studentlife.utoronto.ca/renovation/?p=311", via: VIA },
  conv_map: { org: "University of Toronto", title: "Fall Convocation 2026: convocation map and locations", url: "https://www.utoronto.ca/convocation/campus-locations", via: VIA },
  conv_family: { org: "U of T Office of Convocation", title: "Family & Friends", url: "https://www.registrar.utoronto.ca/convocation/family-friends/", via: VIA },
  safety: { org: "U of T Campus Safety", title: "Contact us", url: "https://www.campussafety.utoronto.ca/contact-us", via: "search excerpt" },
  osm: { org: "OpenStreetMap", title: "Map data", url: "https://www.openstreetmap.org/copyright" },
  // everyday things (prayer rooms, lost and found): each page fetched and read on 2026-12-07
  faith_spaces: { org: "University of Toronto Mississauga", title: "Spiritual & Faith Spaces (all three campuses)", url: "https://www.utm.utoronto.ca/utm-engage/interfaith-spirituality/spiritual-faith-spaces", via: DIRECT },
  fs_lost: { org: "U of T Facilities & Services", title: "Lost & Found", url: "https://www.fs.utoronto.ca/lost-found", via: DIRECT },
};

const o = (zh, en, src) => ({ t: { zh, en }, basis: "official", src });

/**
 * One everyday thing a university page says is in a building (a microwave, a printer, a prayer room), as a
 * service of its own: a place on the map and in search, anchored to the building. `kinds` say what it is
 * for search and for the building's card; `floor` is the floor the page gives ("B" for below ground), or
 * null when the page names a spot instead ("by the cashiers"). The English name ends with what the thing
 * is, never a shop's name, because the place library drops a mapped shop whose name shares a service's last word.
 */
export const everyday = (id, kinds, anchor, names, where, floor, facts, more = {}) => ({ id, cats: ["everyday", ...kinds], everyday: kinds, anchor, names, where, floor, facts, ...more });

// How a room number is usually read. True of most buildings here, promised by nobody.
export const ROOM_RULE = {
  t: {
    zh: "这所学校的房间号，通常第一位数字是楼层：1160 在一楼，2117 在二楼；B 开头是地下一层。多数楼是这样，这一栋没有人核实过。",
    en: "At this university the first digit of a room number is usually the floor: 1160 is on the first floor, 2117 on the second, and a leading B means the basement. That holds for most buildings; nobody has checked it for this one.",
  },
  basis: "general",
  src: [],
};

// Services and points a newcomer asks for by what they do, not by a building's name.
// `anchor` is { code } (a building code), { osm } (an OSM building/mark/poi id) or { near: osm id } for "next door to".
export const SERVICES = [
  {
    id: "uoft-s-tcard", icon: "🪪", cats: ["tcard"], anchor: { near: "w54777891" }, approx: true,
    names: { zh: "TCard 办公室", en: "TCard Office" },
    where: { zh: "800 Bay Street 五楼，Bay 和 College 路口。不在校园里面", en: "800 Bay Street, 5th floor, at Bay and College. It is not inside the campus" },
    facts: [
      o("办公室在 800 Bay Street 五楼，周一到周五 9:00 到 16:45。", "The office is at 800 Bay Street, 5th floor, open Monday to Friday, 9:00 a.m. to 4:45 p.m.", ["tcard_contact"]),
      o("照片和证件先在网上传，批准后 24 小时可以去领，不用预约。带学号或 UTORid，再带一张没过期的带照片的政府证件原件。照片和电子版不收。", "Upload your photo and documents online first. You can pick the card up 24 hours after approval, with no appointment. Bring your student number or UTORid and an original, unexpired government photo ID. Photos and digital copies of ID are not accepted.", ["tcard_get"]),
      o("开学最忙的那两周，领卡改在 255 McCaul Street 的 Exam Centre。去之前看一眼 TCard 的网站。", "In the two busiest weeks at the start of term, pick-up moves to the Exam Centre at 255 McCaul Street. Check the TCard website before you go.", ["askme_faq"]),
      { t: { zh: "开放地图上没有标 800 号这个门牌，地图上的点落在隔壁的 790 号。", en: "The open map has no building numbered 800 here; the point on the map is the building next door, number 790." }, basis: "osm", src: ["osm"] },
    ],
  },
  {
    id: "uoft-s-bookstore", icon: "📚", cats: ["books", "gifts", "ceremony"], anchor: { code: "KS" },
    names: { zh: "U of T Bookstore（学校书店）", en: "U of T Bookstore" },
    where: { zh: "214 College Street，Koffler Student Services Centre 里", en: "214 College Street, in the Koffler Student Services Centre" },
    facts: [
      o("Koffler 楼在装修，很多办公室搬走了，书店还在这栋楼里。", "The Koffler building is being renovated and many offices have moved out, but the Bookstore is still in the building.", ["relocated"]),
      o("毕业典礼那几天，相框和纪念品在书店买。", "On convocation days, diploma frames and gifts are sold at the Bookstore.", ["conv_map"]),
    ],
  },
  {
    id: "uoft-s-examcentre", icon: "📝", cats: ["exam", "tcard"], anchor: { code: "EX" },
    names: { zh: "Exam Centre（考试中心）", en: "Exam Centre" },
    where: { zh: "255 McCaul Street，College 街以南", en: "255 McCaul Street, south of College Street" },
    facts: [o("开学最忙的那两周，TCard 在这里领。", "In the two busiest weeks at the start of term, TCards are picked up here.", ["askme_faq"])],
  },
  {
    id: "uoft-s-flowers", icon: "💐", cats: ["flowers", "ceremony"], anchor: { osm: "n14183595174" },
    names: { zh: "领花的棚子（典礼日）", en: "Flower pick-up canopy (convocation days)" },
    where: { zh: "Alumni Plaza，Convocation Hall 旁边", en: "Alumni Plaza, beside Convocation Hall" },
    facts: [o("2026 年秋季典礼，领花的棚子和书店卖泰迪熊的棚子都搭在 Alumni Plaza。", "For Fall 2026 convocation the flower pick-up canopy and the Bookstore's teddy-bear canopy both stood on Alumni Plaza.", ["conv_map"])],
  },
  {
    id: "uoft-s-alumni-booth", icon: "🎓", cats: ["ceremony", "gifts"], anchor: { osm: "n14183595175" }, approx: true,
    names: { zh: "校友摊位（典礼日）", en: "Alumni booth (convocation days)" },
    where: { zh: "Medical Sciences 楼前的广场", en: "On the plaza of the Medical Sciences Building" },
    facts: [o("2026 年秋季典礼，校友摊位在 Medical Sciences 楼的广场上，毕业生在这里领校友徽章。", "For Fall 2026 convocation the alumni booth stood on the Medical Sciences Building plaza, where graduates collect an alumni pin.", ["conv_map", "conv_family"])],
  },
  {
    id: "uoft-s-viewing", icon: "📺", cats: ["ceremony"], anchor: { code: "SF" },
    names: { zh: "典礼直播室（没有票的家属）", en: "Convocation live stream room (guests without tickets)" },
    where: { zh: "Sandford Fleming 楼 1101 室，礼堂正南", en: "Room 1101, Sandford Fleming Building, directly south of the Hall" },
    facts: [o("没有票的来宾可以在这里看直播，全程无障碍。", "Guests without tickets can watch the live stream here. The room is fully accessible.", ["conv_family", "conv_map"])],
  },
  // ---- everyday things: only those whose page says which building and which room, floor or spot (read 2026-12-07)
  everyday("uoft-s-pray-falconer", ["prayer"], { code: "FH" },
    { zh: "Falconer Hall（法学院）：多信仰祈祷室", en: "Falconer Hall (Law): multi-faith room" },
    { zh: "地下一层 20 室", en: "Basement, room 20" }, "B",
    [o("法学院的多信仰祈祷室在 Falconer Hall 地下一层 20 室。门锁密码在法学院前台问。", "The Faculty of Law's multi-faith room is in the basement of Falconer Hall, room 20. The code for the door is given at the reception office.", ["faith_spaces"])]),
  everyday("uoft-s-pray-pharmacy", ["prayer"], { code: "PB" },
    { zh: "Leslie Dan 药学楼：多信仰祈祷室", en: "Leslie Dan Pharmacy Building: multi-faith rooms" },
    { zh: "地下一层 B220 和 B222", en: "Basement, rooms B220 and B222" }, "B",
    [o("在 144 College St.，Queen's Park 地铁站旁边。祈祷室在地下一层 B220 和 B222，每间最多五个人。", "At 144 College St., next to Queen's Park subway station. The multi-faith spaces are in the basement, rooms B220 and B222; each holds up to five people.", ["faith_spaces"])]),
  everyday("uoft-s-pray-oise", ["prayer"], { code: "OI" },
    { zh: "OISE：多信仰祈祷室", en: "OISE: multi-faith room" },
    { zh: "四楼 4-409 室", en: "4th floor, room 4-409" }, "4",
    [o("OISE 四楼 4-409 室，大楼开门的时间都开，能坐 10 到 15 个人，铺地毯，有隔断。", "On the 4th floor of OISE, room 4-409. It is open during regular building hours and holds 10 to 15 people; carpeted, with a partition.", ["faith_spaces"])]),
  everyday("uoft-s-pray-emmanuel", ["prayer"], { code: "EM" },
    { zh: "Emmanuel College：祈祷室", en: "Emmanuel College: prayer room" },
    { zh: "地下一层 EM005 室", en: "Lower level, room EM005" }, "B",
    [o("Emmanuel College 地下一层 EM005 室（法学院对面），在 Victoria College 校园里。穆斯林祈祷专门留出的时间：周一到周五 12:30 到 15:00，15:30 到 20:00。", "Room EM005, on the lower level of Emmanuel College (across the street from the Faculty of Law), on the Victoria College campus. Times kept for Muslim prayer: Monday to Friday, 12:30 to 3 p.m. and 3:30 to 8 p.m.", ["faith_spaces"])]),
  everyday("uoft-s-pray-bahen", ["prayer"], { code: "BA" },
    { zh: "Bahen Centre：多信仰祈祷空间", en: "Bahen Centre: multi-faith space" },
    { zh: "Megabits Café 旁边", en: "Beside Megabits Café" }, null,
    [o("在 Megabits Café 旁边，是一块开放的空间，有垫子，能容 20 到 30 人，大楼开门的时间都开。", "Beside Megabits Café: an open space with mats provided, for 20 to 30 people, open during regular building hours.", ["faith_spaces"])]),
  everyday("uoft-s-lostfound", ["lostfound"], { near: "w62003841" },
    { zh: "St. George 失物招领", en: "St. George lost and found" },
    { zh: "33 Ursula Franklin St. 四楼，4027 室门外", en: "33 Ursula Franklin St., 4th floor, outside room 4027" }, "4",
    [
      o("St. George 校区的失物招领在 33 Ursula Franklin St. 四楼，4027 室门外，敲门就有人。", "The St. George campus lost and found office is on the fourth floor of 33 Ursula Franklin St., outside room 4027. Knock on the door for assistance.", ["fs_lost"]),
      o("捡到东西：周一或周五 10:00 到 15:00 送到 4027 室。", "Found something? Drop it off at room 4027 on Monday or Friday between 10 a.m. and 3 p.m.", ["fs_lost"]),
      { t: { zh: "开放地图上 33 号这栋楼没有名字，所以地图上的点落在旁边约 50 米的 University Substation。", en: "The open map has no name for the building at 33 Ursula Franklin Street, so the point on this map is the University Substation beside it, about 50 m away." }, basis: "osm", src: ["osm"] },
    ], { approx: true }),
];

// Photo spots and places to eat that the university itself lists for convocation days (Fall 2026).
export const CEREMONY_SPOTS = [
  { cat: "photo", anchor: { code: "HH" }, names: { zh: "拍照：Hart House", en: "Photo spot: Hart House" } },
  { cat: "photo", anchor: { code: "OH" }, names: { zh: "拍照：Odette Hall", en: "Photo spot: Odette Hall" } },
  { cat: "photo", anchor: { osm: "walk-philosopherswalk" }, names: { zh: "拍照：Philosopher's Walk", en: "Photo spot: Philosopher's Walk" } },
  { cat: "photo", anchor: { osm: "r18262424" }, names: { zh: "拍照：Queen's Park", en: "Photo spot: Queen's Park" } },
  { cat: "photo", anchor: { osm: "w468498724" }, names: { zh: "拍照：Sir Daniel Wilson Quad", en: "Photo spot: Sir Daniel Wilson Quad" } },
  { cat: "photo", anchor: { code: "TC" }, names: { zh: "拍照：Trinity College 的院子", en: "Photo spot: Trinity College Quad" } },
  { cat: "photo", anchor: { code: "VC" }, names: { zh: "拍照：Victoria College 的院子", en: "Photo spot: Victoria College Quad" } },
  { cat: "dining", anchor: { code: "HH" }, names: { zh: "吃饭：The Arbor Room（Hart House 里）", en: "Dining: The Arbor Room (in Hart House)" } },
  { cat: "dining", anchor: { code: "HH" }, names: { zh: "吃饭：The Gallery Grill（Hart House 里）", en: "Dining: The Gallery Grill (in Hart House)" } },
  { cat: "photo", anchor: { code: "TR" }, names: { zh: "Soldiers' Tower 钟楼", en: "Soldiers' Tower carillon" } },
];
export const CEREMONY_SPOT_FACT = o("这是学校为 2026 年秋季典礼列出来的地点之一。", "This is one of the places the university listed for Fall 2026 convocation.", ["conv_map"]);

// Things with no place on the map: the answer is a pointer or a phone number.
export const POINTERS = [
  {
    id: "registrar", icon: "🗂️", cats: ["registrar"],
    names: { zh: "你的 registrar's office（教务办公室）", en: "Your registrar's office" },
    say: o("每个书院和学院有自己的 registrar，不在同一个地方。学校的名单在 uoft.me/registrars。", "Each college and faculty has its own registrar, in different places. The university's list is at uoft.me/registrars.", ["askme_faq"]),
    link: "https://uoft.me/registrars",
  },
  {
    id: "timetable", icon: "🗓️", cats: ["timetable"],
    names: { zh: "我的课在哪间教室", en: "Which room is my class in" },
    say: o("课表在 ACORN 的 Timetable & Exams 里。上面写的是两个字母的楼代码加房间号，把它输进这里的搜索框。", "Your schedule is in ACORN under Timetable & Exams. It shows a two-letter building code and a room number: type that into the search box here.", ["askme_faq"]),
  },
];

export const SAFETY = {
  icon: "🛟",
  names: { zh: "Campus Safety（校园安全，24 小时）", en: "Campus Safety (24 hours)" },
  tel: "416-978-2222",
  say: o("校园里的紧急电话，24 小时有人接。有生命危险先打 911。", "The campus urgent line, answered 24 hours a day. If a life is in danger, call 911 first.", ["safety"]),
  walk: o("不想一个人走：TravelSafer 可以陪你走到校园里任何一栋楼或者旁边的地铁站，电话 416-978-7233。", "If you would rather not walk alone: TravelSafer will walk with you to any campus building or the nearby subway stations. Call 416-978-7233.", ["safety"]),
  walkTel: "416-978-7233",
};

// What a sentence is asking for, when it is not a name. Words in every language the page speaks,
// plus the ones people type anyway. `kinds` are OpenStreetMap place kinds.
export const INTENTS = [
  { id: "safety", urgent: true, words: ["मदद", "पीछा", "ਡਰ", "ਮਦਦ", "害怕", "危险", "跟踪", "跟着我", "尾随", "报警", "救命", "骚扰", "unsafe", "scared", "afraid", "following me", "followed", "harass", "danger", "emergency", "help me", "j'ai peur", "danger", "डर", "खतरा", "무서", "위험", "怖い"] },
  { id: "food", icon: "🍜", name: { zh: "吃的", en: "Food" }, kinds: ["restaurant", "fast_food", "food_court"], hint: "food", words: ["खाने", "रेस्टोरेंट", "ਰੈਸਟੋਰੈਂਟ", "饿", "吃", "饭", "餐厅", "午饭", "晚饭", "food", "eat", "hungry", "restaurant", "lunch", "dinner", "manger", "faim", "खाना", "भूख", "ਭੁੱਖ", "ਖਾਣਾ", "배고", "밥", "먹", "お腹", "食べ", "ご飯"] },
  { id: "bubbletea", icon: "🧋", name: { zh: "奶茶", en: "Bubble tea" }, kinds: ["cafe"], cuisines: ["bubble_tea", "tea"], words: ["奶茶", "珍珠", "bubble tea", "boba", "버블티", "タピオカ"] },
  { id: "coffee", icon: "☕", name: { zh: "咖啡", en: "Coffee" }, kinds: ["cafe"], words: ["कैफ़े", "कैफे", "咖啡", "coffee", "cafe", "café", "tea", "कॉफी", "चाय", "커피", "コーヒー"] },
  { id: "library", icon: "📖", name: { zh: "图书馆 · 自习", en: "Library · study" }, kinds: ["library"], cats: ["study", "studyroom"], hint: "study", words: ["लाइब्रेरी", "ਲਾਇਬ੍ਰੇਰੀ", "图书馆", "自习", "library", "study", "bibliothèque", "पुस्तकालय", "도서관", "図書館"] },
  { id: "books", icon: "📚", name: { zh: "书店", en: "Bookstore" }, kinds: ["shop_books"], services: ["uoft-s-bookstore"], words: ["बुकस्टोर", "书店", "课本", "教材", "bookstore", "textbook", "book store", "librairie", "किताब"] },
  { id: "tcard", icon: "🪪", name: { zh: "TCard", en: "TCard" }, services: ["uoft-s-tcard"], words: ["tcard", "t-card", "t card", "学生卡", "学生证", "student card", "carte étudiante"] },
  { id: "registrar", icon: "🗂️", name: { zh: "Registrar", en: "Registrar" }, pointer: "registrar", services: ["uoft-s-registrar"], words: ["registrar", "教务", "注册办", "registraire"] },
  { id: "timetable", pointer: "timetable", words: ["课表", "我的课", "哪间教室", "timetable", "my class", "where is my class", "schedule", "horaire"] },
  { id: "pharmacy", icon: "💊", name: { zh: "药店", en: "Pharmacy" }, kinds: ["pharmacy"], words: ["फार्मेसी", "दवाई", "药店", "买药", "pharmacy", "drugstore", "pharmacie", "दवा"] },
  { id: "bank", icon: "🏦", name: { zh: "银行 · 取钱", en: "Bank · cash" }, kinds: ["bank", "atm"], words: ["बैंक", "एटीएम", "ਬੈਂਕ", "银行", "取钱", "取现", "atm", "bank", "cash", "banque"] },
  { id: "print", icon: "🖨️", name: { zh: "打印", en: "Printing" }, kinds: ["shop_copyshop"], cats: ["print"], hint: "printer", everyday: true, words: ["打印", "复印", "打印机", "扫描", "print", "printer", "printing", "photocopy", "copy shop", "scanner", "imprimer"] },
  { id: "subway", icon: "🚇", name: { zh: "地铁站", en: "Subway" }, transit: true, words: ["सबवे", "ਸਬਵੇ", "ਮੈਟਰੋ", "地铁", "subway", "ttc", "metro", "métro", "मेट्रो", "지하철", "地下鉄"] },
  { id: "gym", icon: "🏋️", name: { zh: "健身", en: "Gym" }, kinds: ["fitness_centre", "sports_centre"], words: ["जिम", "健身", "gym", "fitness", "athletic"] },
  { id: "residence", icon: "🛏️", name: { zh: "宿舍", en: "Residences" }, cat: "residence", words: ["宿舍", "dorm", "dormitory", "residence", "résidence", "हॉस्टल", "기숙사", "寮"] },
  { id: "washroom", icon: "🚻", name: { zh: "洗手间", en: "Washroom" }, kinds: ["toilets"], cats: ["washroom"], hint: "washroom", everyday: true, words: ["वॉशरूम", "टॉयलेट", "बाथरूम", "ਵਾਸ਼ਰੂਮ", "ਟਾਇਲਟ", "厕所", "洗手间", "卫生间", "washroom", "toilet", "bathroom", "restroom", "toilettes", "शौचालय", "화장실", "トイレ"] },
  { id: "flowers", icon: "💐", services: ["uoft-s-flowers"], words: ["领花", "买花", "鲜花", "flowers", "bouquet", "fleurs"] },
  { id: "gifts", icon: "🎁", services: ["uoft-s-bookstore", "uoft-s-alumni-booth"], words: ["纪念品", "相框", "礼物", "泰迪", "摊", "frames", "gift", "souvenir", "teddy", "booth", "stall"] },
  // Everyday things: what the university's pages say is in a building, then what students said (`hint` is the
  // kind of student note that answers the same need). `everyday` asks for a list even when no official one is known.
  { id: "microwave", everyday: true, name: { zh: "微波炉", en: "Microwaves" }, cats: ["microwave"], hint: "microwave", words: ["微波炉", "热饭", "热一下", "加热", "microwave", "heat up", "heat my"] },
  { id: "water", everyday: true, name: { zh: "接水的地方", en: "Water refill" }, kinds: ["drinking_water"], cats: ["water"], hint: "water", words: ["接水", "装水", "饮水", "喝水", "饮水机", "water", "water fountain", "refill", "drinking water", "bottle filling"] },
  { id: "quietstudy", everyday: true, name: { zh: "安静自习", en: "Quiet study" }, cats: ["study"], hint: "quiet", words: ["安静", "安静的地方", "安静自习", "quiet study", "quiet place", "quiet spot", "silent study", "somewhere quiet"] },
  { id: "studyrooms", everyday: true, name: { zh: "小组自习室", en: "Group study rooms" }, cats: ["studyroom"], hint: "study", words: ["小组讨论室", "讨论室", "自习室", "小组自习", "study room", "group study", "group room"] },
  { id: "prayer", everyday: true, name: { zh: "祈祷室 · 安静室", en: "Prayer and quiet rooms" }, cats: ["prayer"], words: ["祈祷", "祷告", "礼拜", "冥想", "祈祷室", "prayer", "pray", "meditation", "multifaith", "quiet room", "reflection room", "reflection bay"] },
  { id: "health", everyday: true, name: { zh: "看病", en: "Health clinic" }, cats: ["health"], words: ["看病", "医生", "诊所", "校医", "生病", "不舒服", "health", "doctor", "clinic", "nurse", "sick", "wellness", "counselling", "counseling"] },
  { id: "lostfound", everyday: true, name: { zh: "失物招领", en: "Lost and found" }, cats: ["lostfound"], words: ["失物招领", "失物", "丢了东西", "东西丢了", "捡到", "lost and found", "lost found", "lost item", "lost my", "found something"] },
  { id: "help", everyday: true, name: { zh: "服务台", en: "Help desk" }, cats: ["help"], words: ["服务台", "问讯处", "咨询台", "help desk", "service desk", "information desk", "it help", "askme"] },
  { id: "outlets", everyday: true, name: { zh: "插座", en: "Outlets" }, cats: ["outlets"], hint: "outlets", words: ["插座", "充电", "outlet", "charging", "charge my", "plug"] },
  { id: "lactation", everyday: true, name: { zh: "哺乳室", en: "Lactation rooms" }, cats: ["lactation"], words: ["哺乳", "喂奶", "吸奶", "哺乳室", "lactation", "breastfeeding", "breastfeed", "chestfeeding", "nursing room", "infant feeding", "pumping"] },
  // From the university's own campus map (src/seeya/campus/uni.js): safety things, and the kinds of washroom it lists.
  // `overUrgent`: a name that holds a word of the safety list ("emergency phone") is this thing, not the safety card.
  { id: "aed", everyday: true, name: { zh: "AED（自动体外除颤器）", en: "AED (defibrillator)" }, cats: ["aed"], words: ["aed", "aeds", "defibrillator", "defib", "除颤器", "除颤仪", "心脏除颤", "除顫器", "除顫儀", "défibrillateur", "डिफिब्रिलेटर", "ਡੀਫਿਬ੍ਰਿਲੇਟਰ", "제세동기", "除細動器"] },
  { id: "ephone", everyday: true, overUrgent: true, name: { zh: "紧急电话", en: "Emergency phones" }, cats: ["ephone"], words: ["emergency phone", "emergency telephone", "blue light phone", "blue phone", "code blue", "紧急电话", "緊急電話", "téléphone durgence", "आपातकालीन फ़ोन", "ਐਮਰਜੈਂਸੀ ਫ਼ੋਨ", "비상전화", "비상 전화", "非常電話"] },
  { id: "shelter", everyday: true, overUrgent: true, name: { zh: "紧急避难点", en: "Emergency shelter points" }, cats: ["shelter"], words: ["shelter", "shelter point", "emergency shelter", "避难", "避难点", "避難", "避難點", "abri", "आश्रय", "ਆਸਰਾ", "대피", "대피소", "避難所"] },
  { id: "babychange", everyday: true, name: { zh: "换尿布台", en: "Baby change stations" }, cats: ["babychange"], words: ["baby change", "babychange", "changing table", "change table", "diaper", "nappy", "换尿布", "尿布台", "尿布", "換尿布", "table à langer", "डायपर", "ਡਾਇਪਰ", "기저귀", "おむつ"] },
  { id: "washroomacc", everyday: true, name: { zh: "无障碍洗手间", en: "Accessible washrooms" }, cats: ["washroom-acc"], words: ["accessible washroom", "accessible toilet", "accessible bathroom", "accessible restroom", "wheelchair washroom", "wheelchair toilet", "无障碍洗手间", "无障碍厕所", "无障碍卫生间", "無障礙洗手間", "無障礙廁所", "toilettes accessibles", "장애인 화장실", "多目的トイレ"] },
  { id: "washroomag", everyday: true, name: { zh: "性别友好 · 单人洗手间", en: "Gender-neutral and single-user washrooms" }, cats: ["washroom-ag"], words: ["性别友好", "性别中立", "单人洗手间", "单人厕所", "性別友善", "單人洗手間", "all gender", "allgender", "gender neutral", "genderneutral", "single user", "singleuser", "single stall", "toilettes non genrées", "성중립", "オールジェンダー"] },
  { id: "photo", icon: "📷", name: { zh: "拍照的地方", en: "Photo spots" }, cat: "photo", words: ["拍照", "照相", "合影", "photo", "picture", "pictures"] },
  { id: "ceremony", icon: "🎓", link: "ceremony", words: ["毕业典礼", "典礼", "convocation", "graduation", "collation des grades"] },
];

// What someone says they feel like eating, and the OpenStreetMap cuisine or diet tags that answer it.
export const TASTES = [
  { id: "near", words: ["最近", "近的", "近一点", "随便", "都行", "nearest", "closest", "near", "anything", "whatever", "le plus proche", "सबसे पास"] },
  { id: "popular", words: ["popular", "人气", "最火", "热门", "受欢迎", "best", "populaire", "लोकप्रिय"] },
  { id: "chinese", name: { zh: "中餐", en: "Chinese" }, cuisines: ["chinese", "sichuan", "cantonese", "noodle", "dumpling", "hot_pot", "asian"], words: ["中餐", "中国菜", "川菜", "辣", "麻辣", "火锅", "面", "饺子", "chinese", "sichuan", "spicy", "noodle", "dumpling", "hot pot"] },
  { id: "japanese", name: { zh: "日料", en: "Japanese" }, cuisines: ["japanese", "sushi", "ramen"], words: ["日料", "日本", "寿司", "拉面", "japanese", "sushi", "ramen"] },
  { id: "korean", name: { zh: "韩餐", en: "Korean" }, cuisines: ["korean", "kimbap"], words: ["韩餐", "韩国", "korean", "kimbap", "bibimbap", "한식"] },
  { id: "indian", name: { zh: "印度菜", en: "Indian" }, cuisines: ["indian", "curry"], words: ["印度", "咖喱", "indian", "curry", "biryani", "dosa", "भारतीय", "ਭਾਰਤੀ", "देसी"] },
  { id: "halal", name: { zh: "清真", en: "Halal" }, diet: "halal", cuisines: ["shawarma", "kebab", "middle_eastern", "lebanese"], words: ["清真", "halal", "हलाल", "حلال"] },
  { id: "vegetarian", name: { zh: "素的", en: "Vegetarian" }, diet: "vegetarian", altDiet: "vegan", words: ["素", "素食", "vegetarian", "vegan", "veggie", "végétarien", "शाकाहारी"] },
  // the university's map lists these three as layers of its own (src/seeya/campus/uni.js puts them on each place's diet)
  { id: "vegan", name: { zh: "纯素", en: "Vegan" }, diet: "vegan", words: ["纯素", "全素", "純素", "plant based", "plantbased"] },
  { id: "glutenfree", name: { zh: "无麸质", en: "Gluten-free" }, diet: "gluten_free", words: ["无麸质", "無麩質", "gluten free", "glutenfree", "gluten", "celiac", "coeliac", "sans gluten", "글루텐", "グルテン"] },
  { id: "kosher", name: { zh: "犹太洁食", en: "Kosher" }, diet: "kosher", words: ["犹太洁食", "洁食", "猶太潔食", "潔食", "kosher", "casher", "cachère", "코셔", "コーシャ"] },
  { id: "pizza", name: { zh: "披萨", en: "Pizza" }, cuisines: ["pizza", "italian"], words: ["披萨", "比萨", "意大利", "pizza", "italian", "pasta"] },
  { id: "burger", name: { zh: "汉堡 · 炸鸡", en: "Burgers · chicken" }, cuisines: ["burger", "chicken", "american"], words: ["汉堡", "炸鸡", "burger", "fried chicken", "chicken"] },
  { id: "sandwich", name: { zh: "三明治 · 轻食", en: "Sandwiches · light" }, cuisines: ["sandwich", "salad", "pita", "bakery"], words: ["三明治", "沙拉", "轻食", "sandwich", "salad", "light"] },
  { id: "bubbletea", name: { zh: "奶茶", en: "Bubble tea" }, cuisines: ["bubble_tea", "tea"], kinds: ["cafe"], words: ["奶茶", "bubble tea", "boba"] },
  { id: "coffee", name: { zh: "咖啡", en: "Coffee" }, cuisines: ["coffee_shop", "coffee"], kinds: ["cafe"], words: ["咖啡", "coffee", "café", "latte"] },
];

// The same kinds of place, as people type them in the page's other languages. These are only
// listened for, never shown, so a word missing here costs one failed search and nothing worse.
// The safety list is kept to words that can hardly mean anything else.
const MORE_WORDS = {
  safety: [
    "奇怪的人", "可疑", "怪人", "举报", "害怕", "有人跟", "警察", "strange person", "strange man", "suspicious", "creepy", "weird guy", "weird person", "stalker", "stalking", "stalked",
    "harassed", "harassing", "harassment", "assault", "assaulted", "attacked", "threatened", "police", "campus safety", "report someone", "report a person",
    "危險", "跟蹤", "跟著我", "尾隨", "報警", "騷擾", "舉報",
    "on me suit", "me suit", "au secours", "aidez moi", "aidezmoi", "harcèlement", "urgence",
    "बचाओ", "पुलिस", "ਖ਼ਤਰਾ", "ਖਤਰਾ", "ਬਚਾਓ", "ਪੁਲਿਸ", "ਪਿੱਛਾ",
    "따라와", "쫓아", "도와", "살려", "신고", "경찰", "こわい", "危険", "危ない", "つけられ", "助けて", "たすけて", "ストーカー",
  ],
  food: ["餓", "飯", "餐廳", "午飯", "晚飯", "食堂", "déjeuner", "dîner", "repas", "nourriture", "भूखा", "भूखी", "लंच", "डिनर", "khana", "ਖਾਣ", "ਰੋਟੀ", "ਲੰਚ", "식당", "맛집", "점심", "저녁", "ごはん", "レストラン", "ランチ", "夕食", "おなか", "腹減"],
  bubbletea: ["밀크티", "thé aux perles", "बबल टी", "ਬਬਲ ਟੀ"],
  coffee: ["thé", "कॉफ़ी", "chai", "ਕੌਫੀ", "ਕਾਫੀ", "ਚਾਹ", "ਕੈਫੇ", "카페", "カフェ", "喫茶"],
  library: ["圖書館", "自習", "溫習", "étudier", "ਲਾਇਬਰੇਰੀ", "공부", "열람실", "勉強"],
  books: ["書店", "課本", "manuel", "किताबें", "किताबों", "ਕਿਤਾਬ", "ਕਿਤਾਬਾਂ", "서점", "교재", "교과서", "本屋", "教科書"],
  tcard: ["學生卡", "學生證", "टीकार्ड", "स्टूडेंट कार्ड", "ਟੀਕਾਰਡ", "ਸਟੂਡੈਂਟ ਕਾਰਡ", "학생증", "티카드", "学生証"],
  registrar: ["教務", "註冊", "रजिस्ट्रार", "ਰਜਿਸਟਰਾਰ", "학사", "レジストラ"],
  timetable: ["教室", "課表", "我的課", "哪間教室", "時間表", "課室", "ma classe", "mon cours", "salle de classe", "salle de cours", "टाइमटेबल", "क्लास", "कक्षा", "क्लासरूम", "ਟਾਈਮਟੇਬਲ", "ਕਲਾਸ", "ਜਮਾਤ", "시간표", "강의실", "수업", "時間割", "授業"],
  pharmacy: ["药房", "藥店", "藥房", "買藥", "मेडिकल", "ਫਾਰਮੇਸੀ", "ਦਵਾਈ", "약국", "薬局", "ドラッグストア"],
  bank: ["銀行", "取錢", "取現", "提款", "guichet", "ਏਟੀਐਮ", "은행", "현금", "現金"],
  print: ["列印", "影印", "複印", "impression", "photocopie", "प्रिंट", "फोटोकॉपी", "ਪ੍ਰਿੰਟ", "프린트", "인쇄", "복사", "印刷", "コピー", "プリント"],
  subway: ["地鐵", "捷運", "駅"],
  gym: ["gymnase", "ਜਿਮ", "헬스", "체육관", "ジム", "体育館"],
  residence: ["dortoir", "होस्टल", "ਹੋਸਟਲ"],
  washroom: ["廁所", "洗手間", "衛生間", "化妝室", "toilette", "salle de bain", "wc", "ਬਾਥਰੂਮ", "お手洗い", "化粧室"],
  flowers: ["領花", "買花", "鮮花", "fleur", "फूल", "ਫੁੱਲ", "꽃", "花束", "お花"],
  gifts: ["紀念品", "禮物", "攤", "cadeau", "cadeaux", "गिफ्ट", "उपहार", "ਤੋਹਫ਼ਾ", "ਗਿਫਟ", "기념품", "선물", "お土産", "おみやげ", "ギフト", "プレゼント", "記念品"],
  photo: ["影相", "合照", "फोटो", "तस्वीर", "ਫੋਟੋ", "ਤਸਵੀਰ", "사진", "写真", "撮影"],
  ceremony: ["畢業典禮", "典禮", "remise des diplômes", "cérémonie", "दीक्षांत", "कन्वोकेशन", "ग्रेजुएशन", "ਕਨਵੋਕੇਸ਼ਨ", "ਗ੍ਰੈਜੂਏਸ਼ਨ", "졸업식", "학위수여식", "卒業式", "学位授与式"],
};
const MORE_TASTE_WORDS = {
  near: ["近一點", "隨便", "proche", "près", "nimporte", "पास", "नज़दीक", "कुछ भी", "ਨੇੜੇ", "ਕੁਝ ਵੀ", "가까운", "아무거나", "近い", "近く", "なんでも", "何でも"],
  popular: ["人氣", "熱門", "受歡迎", "मशहूर", "पॉपुलर", "ਮਸ਼ਹੂਰ", "ਪਾਪੂਲਰ", "인기", "人気", "おすすめ"],
  chinese: ["中國菜", "火鍋", "麵", "餃子", "中華", "chinois", "épicé", "nouille", "चाइनीज़", "चाइनीज", "तीखा", "नूडल्स", "मोमो", "ਚਾਈਨੀਜ਼", "ਤਿੱਖਾ", "중식", "중국", "매운", "마라", "만두", "辛い", "四川", "麺"],
  japanese: ["壽司", "拉麵", "japonais", "जापानी", "सुशी", "ਜਾਪਾਨੀ", "ਸੁਸ਼ੀ", "일식", "초밥", "스시", "라멘", "和食", "すし", "ラーメン"],
  korean: ["韓餐", "韓國", "coréen", "कोरियन", "कोरियाई", "ਕੋਰੀਅਨ", "한국", "김밥", "비빔밥", "韓国"],
  indian: ["咖哩", "indien", "इंडियन", "बिरयानी", "करी", "डोसा", "ਇੰਡੀਅਨ", "ਦੇਸੀ", "ਬਿਰਯਾਨੀ", "인도", "카레", "インド", "カレー"],
  halal: ["ਹਲਾਲ", "할랄", "ハラル", "ハラール"],
  vegetarian: ["végane", "végétalien", "वेज", "veg", "ਸ਼ਾਕਾਹਾਰੀ", "ਵੈਜ", "채식", "비건", "ベジタリアン", "ヴィーガン", "ビーガン", "菜食"],
  pizza: ["披薩", "比薩", "義大利", "薄餅", "italien", "pâtes", "पिज़्ज़ा", "पिज्जा", "पास्ता", "ਪੀਜ਼ਾ", "피자", "파스타", "ピザ", "イタリアン", "パスタ"],
  burger: ["漢堡", "炸雞", "poulet", "बर्गर", "चिकन", "ਬਰਗਰ", "ਚਿਕਨ", "버거", "치킨", "バーガー", "チキン"],
  sandwich: ["三文治", "沙律", "輕食", "salade", "सैंडविच", "सलाद", "ਸੈਂਡਵਿਚ", "ਸਲਾਦ", "샌드위치", "샐러드", "サンドイッチ", "サラダ"],
  bubbletea: ["밀크티", "버블티", "タピオカ", "thé aux perles", "बबल टी", "ਬਬਲ ਟੀ", "珍珠"],
  coffee: ["कॉफी", "कॉफ़ी", "चाय", "ਕੌਫੀ", "ਚਾਹ", "커피", "카페", "라떼", "コーヒー", "カフェ", "ラテ"],
};
for (const it of INTENTS) if (MORE_WORDS[it.id]) it.words.push(...MORE_WORDS[it.id].filter((w) => !it.words.includes(w)));
for (const it of TASTES) if (MORE_TASTE_WORDS[it.id]) it.words.push(...MORE_TASTE_WORDS[it.id].filter((w) => !it.words.includes(w)));

// Two teaching buildings the 2019-20 map does not list, taken from the university's classroom site
// (read 2026-12-07), which gives a code, a name and a street address for each. Each was found on the
// open map by that name or that address; neither has a second, independent check, so both say "name_only".
export const CODES_FROM_CLASSROOM_LIST = [
  { code: "FE", official_name: "371 Bloor Street West", osm: "w10334996", name: null, status: "name_only" },
  { code: "TL", official_name: "Lawson Centre", osm: "w1545519650", name: "Lawson Centre for Sustainability", status: "name_only" },
];
