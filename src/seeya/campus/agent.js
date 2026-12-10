// Seeya campus map: the assistant's side of the conversation, without a model.
//
// The reply has one fixed shape (lines, chips, cards, trace) so a page can draw any answer the same way
// talk alike: what someone types is matched to a small set of moves over the
// place library, and every reply carries a `trace` of how it was found, so
// anyone can see that no fact was made up. A language model, if a university
// ever connects one, would phrase these same rows more freely. It would not
// get to add rows.
//
// The module knows no language. A reply is keys and values; the page turns
// keys into sentences (ui/seeya-campus/go-strings.js, keys starting with "ag").
//
//   reply(session, text, ctx) → { lines, chips?, cards?, link?, action?, trace, topic? }
//     lines   [{ k, v }] sentences by key, or [{ fact }] a sourced fact to print as it is
//     chips   [{ k, v?, send }] answers the person can tap instead of typing
//     cards   [{ id, metres }] places, nearest first
//     link    { type: "ceremony" } | { type: "url", url }
//     action  { type: "safety" }
//     topic   what the next message is expected to answer ("taste"), kept in the session by the page

import { SAFETY, TASTES } from "./utsg-notes.js";
// the phone numbers on the safety card are the campus's own; St. George's are the fallback for a library built without a pack
import { normalize, hasWord } from "./find.js";

const EATS = new Set(["restaurant", "fast_food", "food_court"]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function createCampusAgent({ lib, finder }) {
  const tastes = TASTES.map((t) => ({ ...t, keys: t.words.map(normalize) }));
  const tasteOf = (text) => {
    if (text.startsWith("#")) return tastes.find((t) => t.id === text.slice(1)) ?? null;
    const q = normalize(text);
    let best = null;
    for (const t of tastes) for (const key of t.keys) if (hasWord(q, key) && (!best || key.length > best.len)) best = { t, len: key.length };
    return best?.t ?? null;
  };

  function eateries(taste, ctx) {
    const kinds = taste?.kinds ? new Set(taste.kinds) : EATS;
    const pool = lib.list().filter((p) => p.kind === "poi" && (kinds.has(p.poi) || (!taste?.kinds && p.poi === "cafe" && taste?.cuisines?.some((c) => p.cuisine.includes(c)))));
    const origin = ctx.from ?? lib.centre;
    return pool.map((place) => ({ place, metres: Math.round(dist(origin, place.at)) })).sort((a, b) => a.metres - b.metres);
  }
  // where the places shown come from: all from the open map, or some from the university's own map (src/seeya/campus/uni.js)
  const srcNote = (rows) => (rows.some((r) => r.place.unis?.length) ? { k: "agUniNote" } : { k: "agOsmNote" });
  const fits = (place, taste) =>
    Boolean(taste.cuisines?.some((c) => place.cuisine.includes(c)) || (taste.diet && place.diet.includes(taste.diet)) || (taste.altDiet && place.diet.includes(taste.altDiet)));
  const cards = (rows, skip = 0, n = 3) => rows.slice(skip, skip + n).map((r) => ({ id: r.place.id, metres: r.metres }));
  const whereKey = (ctx) => (ctx.from ? "agFromYou" : "agFromCentre");
  const foodChips = [
    { k: "agChipNear", send: "#near" }, { k: "agChipPopular", send: "#popular" },
    ...["chinese", "indian", "halal", "vegetarian", "japanese", "korean", "bubbletea"].map((id) => ({ k: `agTaste_${id}`, send: `#${id}` })),
  ];

  function recommend(taste, session, ctx) {
    const skip = session.skip ?? 0;
    const trace = [];
    if (!taste || taste.id === "near") {
      const rows = eateries(null, ctx);
      trace.push({ k: "agTraceRows", v: { n: rows.length } }, { k: "agTraceNearest", v: { where: whereKey(ctx) } });
      return { lines: [{ k: "agNearest", v: { where: whereKey(ctx) } }, srcNote(rows.slice(skip, skip + 3))], cards: cards(rows, skip), chips: [{ k: "agChipMore", send: "#more" }, { k: "agChipTaste", send: "#taste" }], trace, topic: "more", last: "near" };
    }
    if (taste.id === "popular") {
      // Stars first, when this page has them: what people who ate there said, from places at least five people have
      // rated (the server shows nothing below five). The reply says that is what it used.
      const stars = (id) => ctx.ratings?.[id];
      const rated = lib.list().filter((p) => p.kind === "poi" && (EATS.has(p.poi) || p.poi === "cafe") && stars(p.id)?.enough)
        .map((place) => ({ place, metres: Math.round(dist(ctx.from ?? lib.centre, place.at)), s: stars(place.id) }))
        .sort((a, b) => b.s.stars - a.s.stars || b.s.n - a.s.n || a.metres - b.metres);
      if (rated.length >= 3) {
        trace.push({ k: "agTraceStars", v: { n: rated.length } });
        return { lines: [{ k: "agPopularStars", v: { n: rated.length } }], cards: cards(rated, skip), chips: [...(rated.length > skip + 3 ? [{ k: "agChipMore", send: "#more" }] : []), { k: "agChipTaste", send: "#taste" }], trace, topic: "more", last: "popular" };
      }
      // Otherwise the only honest basis for "popular" is what people here have opened. Until enough have, say so.
      const popular = (ctx.popular ?? []).map((id) => lib.get(id)).filter((p) => p?.kind === "poi" && (EATS.has(p.poi) || p.poi === "cafe"));
      trace.push({ k: "agTracePopular", v: { n: ctx.popularTotal ?? 0 } });
      if (popular.length < 3) {
        const rows = eateries(null, ctx);
        trace.push({ k: "agTraceNearest", v: { where: whereKey(ctx) } });
        return { lines: [{ k: "agNoPopular" }, { k: "agNearest", v: { where: whereKey(ctx) } }], cards: cards(rows, skip), chips: [{ k: "agChipMore", send: "#more" }, { k: "agChipTaste", send: "#taste" }], trace, topic: "more", last: "near" };
      }
      const origin = ctx.from ?? lib.centre;
      return { lines: [{ k: "agPopular" }], cards: popular.slice(0, 3).map((place) => ({ id: place.id, metres: Math.round(dist(origin, place.at)) })), trace, topic: null };
    }
    const all = eateries(taste, ctx);
    const match = taste.cuisines || taste.diet ? all.filter((r) => fits(r.place, taste)) : all;
    trace.push({ k: "agTraceRows", v: { n: all.length } }, { k: "agTraceTaste", v: { taste: `agTaste_${taste.id}`, n: match.length } });
    if (!match.length) {
      trace.push({ k: "agTraceNearest", v: { where: whereKey(ctx) } });
      return { lines: [{ k: "agNoTaste", v: { taste: `agTaste_${taste.id}` } }, { k: "agNearest", v: { where: whereKey(ctx) } }], cards: cards(all, skip), chips: [{ k: "agChipTaste", send: "#taste" }], trace, topic: "more", last: "near" };
    }
    return {
      lines: [{ k: "agTasteHit", v: { n: match.length, taste: `agTaste_${taste.id}`, where: whereKey(ctx) } }, srcNote(match.slice(skip, skip + 3))],
      cards: cards(match, skip), chips: [...(match.length > skip + 3 ? [{ k: "agChipMore", send: "#more" }] : []), { k: "agChipTaste", send: "#taste" }, { k: "agChipNear", send: "#near" }],
      trace, topic: "more", last: taste.id,
    };
  }

  /**
   * @param {object} session  { topic, last, skip } as returned last time (the page keeps it)
   * @param {string} text     what the person typed, or a chip's `send`
   * @param {object} ctx      { from: [x, y] | null, popular: string[], popularTotal: number, ratings?: { [id]: { enough, stars, n } } }
   */
  function reply(session = {}, text = "", ctx = {}) {
    const raw = String(text).trim();
    const done = (r) => ({ trace: [], ...r, session: { topic: r.topic ?? null, last: r.last ?? session.last ?? null, skip: r.skip ?? 0 } });
    // the opening: "what is happening right now?" and the situations, which the page answers itself (a "#sit:" chip
    // never reaches here from the page; typed, it gets the same opening back)
    if (!raw || raw.startsWith("#sit:")) return done({ lines: [{ k: "agHello" }, { k: "sitTitle" }], chips: starters() });

    const found = finder.find(raw, { from: ctx.from });
    // Someone in trouble never gets a conversation.
    if (found.kind === "urgent") return done({ lines: [{ k: "agSafety" }, { fact: (lib.safety ?? SAFETY).say }, { fact: (lib.safety ?? SAFETY).walk }], action: { type: "safety" }, trace: [{ k: "agTraceIntent", v: { intent: "agIntent_safety" } }, { k: "agTraceSource" }] });

    if (raw === "#taste") return done({ lines: [{ k: "agAskTaste" }], chips: foodChips, topic: "taste", trace: [{ k: "agTraceIntent", v: { intent: "agIntent_food" } }] });
    if (raw === "#more" && session.last) {
      const taste = session.last === "near" ? null : tastes.find((t) => t.id === session.last);
      const next = recommend(taste, { ...session, skip: (session.skip ?? 0) + 3 }, ctx);
      if (!next.cards.length) return done({ lines: [{ k: "agNoMore" }], chips: [{ k: "agChipTaste", send: "#taste" }], topic: null });
      return done({ ...next, lines: [{ k: "agMore" }], skip: (session.skip ?? 0) + 3 });
    }
    const taste = tasteOf(raw);
    if (raw.startsWith("#") && taste) return done(recommend(taste, session, ctx));
    // Answering "what do you feel like": anything said is taken as a taste before it is taken as a new question.
    if (session.topic === "taste" && found.kind !== "room" && found.kind !== "code") {
      if (taste) return done(recommend(taste, session, ctx));
      return done({ lines: [{ k: "agTasteUnknown" }], chips: foodChips, topic: "taste", trace: [{ k: "agTraceTaste", v: { taste: null, n: 0 } }] });
    }

    if (found.kind === "room" || found.kind === "code") {
      const { room } = found;
      const place = found.results[0].place;
      const lines = [{ k: room.room ? "agRoom" : "agCode", v: { code: room.code, room: room.room ?? "", name: place.title, official: room.official ?? place.title } }];
      if (room.status === "position_only") lines.push({ k: "agCodeNamesDiffer", v: { official: room.official, name: place.title } });
      if (room.room && room.floor !== null && room.floor !== undefined) lines.push({ k: room.floor === "B" ? "agFloorB" : "agFloor", v: { n: String(room.floor) } }, { fact: room.rule });
      return done({ lines, cards: [{ id: place.id, metres: ctx.from ? Math.round(dist(ctx.from, place.at)) : null }], trace: [{ k: "agTraceCode", v: { code: room.code, status: room.status } }, { k: "agTraceCodeSource" }] });
    }
    if (found.kind === "unplaced") return done({ lines: [{ k: "agCodeUnplaced", v: { code: found.unplaced.code, official: found.unplaced.official_name } }], trace: [{ k: "agTraceCode", v: { code: found.unplaced.code, status: found.unplaced.status } }], miss: true });
    if (found.kind === "pointer") return done({ lines: [{ fact: found.pointer.say }], link: found.pointer.link ? { type: "url", url: found.pointer.link } : undefined, trace: [{ k: "agTraceIntent", v: { intent: `agIntent_${found.intent.id}` } }, { k: "agTraceSource" }] });
    if (found.kind === "link") return done({ lines: [{ k: "agCeremony" }], link: { type: "ceremony" }, trace: [{ k: "agTraceIntent", v: { intent: "agIntent_ceremony" } }] });
    if (found.kind === "category") {
      const id = found.intent.id;
      if (id === "food") {
        // "想吃辣的" already says what they feel like: do not ask again.
        if (taste) return done(recommend(taste, session, ctx));
        return done({ lines: [{ k: "agAskTaste" }], chips: foodChips, topic: "taste", trace: [{ k: "agTraceIntent", v: { intent: "agIntent_food" } }] });
      }
      if (id === "coffee" || id === "bubbletea") return done(recommend(tastes.find((t) => t.id === id), session, ctx));
      // an everyday thing the university's pages read for this campus do not place anywhere: say so, and where to look
      if (!found.results.length) return done({ lines: [{ k: "agEverydayNone", v: { kind: `agIntent_${id}` } }], trace: [{ k: "agTraceIntent", v: { intent: `agIntent_${id}` } }, { k: "agTraceRows", v: { n: 0 } }], miss: true });
      return done({
        lines: [{ k: "agKind", v: { kind: `agIntent_${id}`, where: whereKey(ctx) } }, ...(found.results.some((r) => r.place.kind === "poi") ? [srcNote(found.results.filter((r) => r.place.kind === "poi"))] : [])],
        cards: found.results.slice(0, 3).map((r) => ({ id: r.place.id, metres: ctx.from ? r.metres : null })),
        trace: [{ k: "agTraceIntent", v: { intent: `agIntent_${id}` } }, { k: "agTraceRows", v: { n: found.results.length } }, { k: "agTraceNearest", v: { where: whereKey(ctx) } }],
      });
    }
    if (found.kind === "name") {
      const top = found.results;
      const one = top.length === 1 || top[0].score - top[1].score > 0.25;
      return done({ lines: [{ k: one ? "agFoundOne" : "agFoundSome" }], cards: (one ? top.slice(0, 1) : top.slice(0, 3)).map((r) => ({ id: r.place.id, metres: ctx.from ? Math.round(dist(ctx.from, r.place.at)) : null })), trace: [{ k: "agTraceFind", v: { n: top.length } }] });
    }
    if (taste && taste.id !== "near" && taste.id !== "popular") return done(recommend(taste, session, ctx));
    return done({ lines: [{ k: "agNone" }], chips: starters(), miss: true, trace: [{ k: "agTraceNone" }] });
  }

  // The situations first (the page's own rows under "What is happening right now?"), then the asks that are not one of them
  const SITUATIONS = ["room", "ride", "food", "gift", "books", "conv", "leave"];
  const starters = () => [
    ...SITUATIONS.map((k) => ({ k: `sit_${k}`, send: `#sit:${k}` })),
    { k: "agStartClass", send: "BA 1160" }, { k: "agStartTcard", send: "tcard" }, { k: "agStartLibrary", send: "library" },
  ];

  return { reply, starters, tastes: tastes.map((t) => t.id) };
}
