// A small shared helper of the campus map.

export const LANGS = [
  { code: "zh", name: "中文", tts: "zh-CN", status: "built-in", speaks: "Mandarin Chinese" },
  { code: "en", name: "English", tts: "en-CA", status: "built-in", speaks: "English" },
  { code: "fr", name: "Français", tts: "fr-CA", status: "checked", speaks: "French" },
  { code: "zh-Hant", name: "繁體中文", tts: "zh-HK", status: "draft", speaks: "Chinese" },
  { code: "ko", name: "한국어", tts: "ko-KR", status: "draft", speaks: "Korean" },
  { code: "ja", name: "日本語", tts: "ja-JP", status: "draft", speaks: "Japanese" },
  { code: "hi", name: "हिन्दी", tts: "hi-IN", status: "draft", speaks: "Hindi" },
  { code: "pa", name: "ਪੰਜਾਬੀ", tts: "pa-IN", status: "draft", speaks: "Punjabi" },
];

export const WANT = [
  ["ko", "한국어"], ["ja", "日本語"], ["hi", "हिन्दी"], ["pa", "ਪੰਜਾਬੀ"], ["yue", "粵語"], ["es", "Español"], ["pt", "Português"], ["ar", "العربية"],
  ["ur", "اردو"], ["fa", "فارسی"], ["tl", "Tagalog"], ["vi", "Tiếng Việt"], ["ta", "தமிழ்"], ["gu", "ગુજરાતી"], ["bn", "বাংলা"], ["ru", "Русский"],
  ["uk", "Українська"], ["it", "Italiano"], ["de", "Deutsch"], ["tr", "Türkçe"], ["other", "…"],
];

export const langInfo = (code) => LANGS.find((l) => l.code === code) ?? null;

export const offered = (showDrafts = false) => LANGS.filter((l) => showDrafts || l.status !== "draft");

export const hasWords = (s) => /\p{L}/u.test(s);

export function collectText(...roots) {
  const found = new Set();
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node.en === "string" && typeof node.zh === "string" && hasWords(node.en)) found.add(node.en);
    for (const value of Object.values(node)) walk(value);
  };
  roots.forEach(walk);
  return [...found].sort();
}

const holes = (s) => (String(s).match(/\{[^}]+\}/g) ?? []).sort().join(" ");

export function checkPack(pack, { ui, text }) {
  const problems = [];
  for (const [key, en] of Object.entries(ui)) {
    const got = pack.ui?.[key];
    if (got === undefined) problems.push(`ui.${key}: missing`);
    else if (Array.isArray(en) !== Array.isArray(got)) problems.push(`ui.${key}: should ${Array.isArray(en) ? "" : "not "}be a list`);
    else if (Array.isArray(en) && en.length !== got.length) problems.push(`ui.${key}: ${got.length} items, expected ${en.length}`);
    else if (!Array.isArray(en) && holes(en) !== holes(got)) problems.push(`ui.${key}: placeholders differ (${holes(got) || "none"} vs ${holes(en) || "none"})`);
    else if ((Array.isArray(got) ? got : [got]).some((s) => typeof s !== "string" || !s.trim())) problems.push(`ui.${key}: empty`);
  }
  for (const key of Object.keys(pack.ui ?? {})) if (!(key in ui)) problems.push(`ui.${key}: not a key the page uses`);
  for (const en of text) {
    const got = pack.text?.[en];
    if (typeof got !== "string" || !got.trim()) problems.push(`text: missing “${en.slice(0, 50)}”`);
    else if (holes(en) !== holes(got)) problems.push(`text: placeholders differ in “${en.slice(0, 50)}”`);
  }
  for (const en of Object.keys(pack.text ?? {})) if (!text.includes(en)) problems.push(`text: no longer used “${en.slice(0, 50)}”`);
  return problems;
}

export function makeTranslator({ getLang, STR, getPack }) {
  const fill = (s, vars) => {
    if (!vars || typeof s !== "string") return s;
    let out = s;
    for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, v);
    return out;
  };
  const t = (key, vars) => {
    const lang = getLang();
    const pack = getPack();
    const s = STR[lang]?.[key] ?? (pack?.code === lang ? pack.ui?.[key] : undefined) ?? STR.en[key] ?? key;
    return fill(s, vars);
  };
  const L = (pair) => {
    if (!pair) return "";
    const lang = getLang();
    if (typeof pair[lang] === "string") return pair[lang];
    const pack = getPack();
    return (pack?.code === lang ? pack.text?.[pair.en] : undefined) ?? pair.en ?? pair.zh ?? "";
  };
  return { t, L };
}
