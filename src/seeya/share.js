// A small shared helper of the campus map.

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/i;

export function encodeShare({ at, t, code }) {
  if (!ID.test(at ?? "")) throw new Error("bad place id");
  const params = new URLSearchParams();
  params.set("at", at);
  params.set("t", String(Math.floor(t)));
  if (code) params.set("c", code);
  return params.toString();
}

export function decodeShare(query, { now, maxAgeHours = 48 } = {}) {
  const params = new URLSearchParams(String(query ?? "").replace(/^[#?/]*/, "").replace(/^see\?/, ""));
  const at = params.get("at");
  const t = Number(params.get("t"));
  if (!ID.test(at ?? "") || !Number.isFinite(t) || t <= 0) return null;
  const out = { at, t };
  const code = parseCode(params.get("c"));
  if (code) out.code = code;
  if (typeof now === "number") {
    out.ageMinutes = Math.round((now - t) / 60);
    out.stale = out.ageMinutes > maxAgeHours * 60 || out.ageMinutes < -10;
  }
  return out;
}

export function newCode(random = Math.random) {
  return String(10000000 + Math.floor(random() * 90000000));
}

export function parseCode(text) {
  const digits = String(text ?? "").normalize("NFKC").replace(/\D/g, "");
  return /^[1-9](?:\d{5}|\d{7})$/.test(digits) ? digits : null;
}

export function formatCode(code) {
  if (!code) return "";
  const half = code.length === 8 ? 4 : 3;
  return `${code.slice(0, half)} ${code.slice(half)}`;
}

export function clock(t, locale = "zh-CN") {
  return new Date(t * 1000).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function ago(t, now, lang = "zh") {
  const m = Math.max(0, Math.round((now - t) / 60));
  if (lang === "zh") {
    if (m < 1) return "刚刚";
    if (m < 60) return `${m} 分钟前`;
    const h = Math.floor(m / 60);
    return h < 24 ? `${h} 小时 ${m % 60} 分钟前` : `${Math.floor(h / 24)} 天前`;
  }
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min ago` : `${Math.floor(h / 24)} d ago`;
}

export const SHARE_WORDS = {
  zh: { frame: "我在{terminal}：{name}{tail}。{time}", inside: "还在海关里面", air: "安检里面的候机区", near: "{g} 登机口附近", between: "{a} 门和 {b} 门之间", by: "{a} 门旁边", tail: "（{bits}）", sep: "，" },
  en: { frame: "I am at {terminal}: {name}{tail}. {time}", inside: "still on the controlled side", air: "past security, departures area", near: "near Gate {g}", between: "between Doors {a} and {b}", by: "by Door {a}", tail: " ({bits})", sep: ", " },
};
const put = (s, vars) => Object.entries(vars).reduce((out, [k, v]) => out.replaceAll(`{${k}}`, v), s);

export function shareSentence(lib, id, t, lang = "zh", { words = SHARE_WORDS[lang] ?? SHARE_WORDS.en, name, level, locale } = {}) {
  const where = lib.locate(id, lang);
  if (!where) return null;
  const names = lib.notes?.WORDS?.shareTerminal;
  const terminal = words.terminal ?? names?.[lang] ?? names?.en ?? "";
  const place = where.place;
  const label = name ? name(place) : place.names[lang] ?? place.names.en ?? place.names.zh;
  const bits = [];
  const floor = level ? level(where) : where.levelName?.replace(/\s*[（(].*?[)）]/g, "");
  if (floor && place.kind !== "door") bits.push(floor);
  if (place.airside) bits.push(words.air, put(words.near, { g: place.gate }));
  else if (where.inside) bits.push(words.inside);
  else if (where.betweenDoors?.length === 2) bits.push(put(words.between, { a: where.betweenDoors[0], b: where.betweenDoors[1] }));
  else if (where.betweenDoors?.length === 1 && place.kind !== "door") bits.push(put(words.by, { a: where.betweenDoors[0] }));
  const tail = bits.length ? put(words.tail, { bits: bits.join(words.sep) }) : "";
  return put(words.frame, { terminal, name: label, tail, time: clock(t, locale ?? (lang === "zh" ? "zh-CN" : "en-CA")) });
}
