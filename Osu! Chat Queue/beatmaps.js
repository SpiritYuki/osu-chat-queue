"use strict";

const beatmaps = (() => {
  const cache = new Map();
  // Only an explicit 404 rules out an ID. Null means we couldn't verify it.
  const missing = Object.freeze({ notFound: true });
  const waiting = [];
  let active = 0;
  const base = "https://mirror.hinamizawa.ai/v3/osu/beatmaps/";

  function rating(value) {
    return Number.isFinite(value) && value > 0 ? value.toFixed(2) : "";
  }

  function selected(item, map) {
    if (!map?.title) return null;
    const song = { title: map.title, artist: map.artist, mapper: map.mapper };
    if (item.type !== "set" && item.id === String(map.id)) {
      return { ...song, setId: setNumber(map.set) || setNumber(map.setId),
        difficulty: map.version, stars: rating(map.stats?.stars?.total) };
    }
    if (item.type !== "map" && item.id === String(map.set ?? map.setId)) {
      return { ...song, isSet: true, difficulty: "Any difficulty" };
    }
    return null;
  }

  function describeSet(set) {
    const maps = (set.beatmaps || []).filter(map => !map.convert);
    const ratings = maps.map(map => map.difficulty_rating).filter(n => rating(n));
    const min = rating(Math.min(...ratings));
    const max = rating(Math.max(...ratings));
    return {
      isSet: true, setId: setNumber(set.id), title: set.title, artist: set.artist, mapper: set.creator,
      difficulty: maps.length > 1 ? maps.length + " difficulties" : "Any difficulty",
      stars: min === max ? min : min + "–" + max
    };
  }

  async function request(kind, id) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(base + kind + "/" + id, {
        credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal
      });
      if (response.status === 404) return missing;
      if (!response.ok) throw new Error("Beatmap lookup unavailable");
      const result = await response.json();
      if (String(result?.id) !== id) return null;
      if (kind === "s") return result.title ? describeSet(result) : null;
      const set = result.beatmapset;
      const setId = setNumber(result.beatmapset_id) || setNumber(set?.id);
      if (!set?.title) return setId ? { setId } : null;
      return {
        setId, title: set.title, artist: set.artist, mapper: set.creator,
        difficulty: result.version, stars: rating(result.difficulty_rating)
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function lookup(item) {
    // Restoring a long queue can require set IDs for the hidden rows too.
    if (active >= 4) await new Promise(resolve => waiting.push(resolve));
    else active++;
    try {
      return await lookupItem(item);
    } finally {
      if (waiting.length) waiting.shift()();
      else active--;
    }
  }

  async function lookupItem(item) {
    // The two ID ranges overlap. A plain number prefers a difficulty, whereas
    // explicit set links and requests made in set-only mode go straight to /s/.
    if (item.type !== "set") {
      const map = await request("b", item.id);
      if (map !== missing || item.type === "map") return map;
    }
    return request("s", item.id);
  }

  function get(item) {
    const key = item.type + "/" + item.id;
    if (cache.has(key)) return cache.get(key);
    const pending = lookup(item).catch(() => null);
    cache.set(key, pending);
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    pending.then(info => {
      if (info && info !== missing) return;
      // Reuse the result for the current render. Don't pin an outage or a
      // newly submitted map that's still being indexed in the cache.
      setTimeout(() => {
        if (cache.get(key) === pending) cache.delete(key);
      }, info === missing ? 60000 : 0);
    });
    return pending;
  }

  return { get, selected };
})();
