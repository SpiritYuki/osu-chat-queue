"use strict";

// Keep the two osu! ID namespaces distinct for explicit links.
const validId = /^[1-9]\d{4,6}$/;
const limit = 100;

// A parent set can be older than the 5–7 digit IDs accepted in chat.
function setNumber(value) {
  const id = String(value ?? "");
  return /^[1-9]\d{0,9}$/.test(id) ? id : "";
}

function parseRequest(text, idType) {
  if (typeof text !== "string") return null;
  // Consume complete URLs, including unrelated ones, before looking for plain numbers.
  const tokens = /(?:https?:\/\/|www\.|(?<![\w.])osu\.ppy\.sh\/)[^\s<>]+|(?<![\w@/])([1-9]\d{4,6})(?![\w/])/gi;
  for (const [token, number] of text.matchAll(tokens)) {
    if (number) {
      const type = idType === "Beatmap only" ? "map" : idType === "Set only" ? "set" : "either";
      return { id: number, type };
    }
    const link = /^(?:https?:\/\/)?osu\.ppy\.sh\/(beatmapsets|beatmaps|b|s)\/(\d+)(?:\/?#(?:osu|taiko|fruits|catch|mania)\/(\d+))?(?!\w)/i.exec(token);
    if (!link) continue;
    const id = link[3] || link[2];
    if (validId.test(id)) {
      const set = !link[3] && /^(beatmapsets|s)$/i.test(link[1]);
      if (link[3] && /^beatmapsets$/i.test(link[1]) && setNumber(link[2])) {
        return { id, type: "map", setId: link[2] };
      }
      return { id, type: set ? "set" : "map" };
    }
  }
  return null;
}

function cleanName(name) {
  return String(name || "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 40) || "Viewer";
}

function validRequest(item) {
  return item && typeof item.id === "string" && validId.test(item.id) &&
    ["map", "set", "either"].includes(item.type) &&
    ["twitch", "tiktok", "host"].includes(item.source) && typeof item.name === "string";
}

function sameRequest(a, b) {
  return a.id === b.id && (a.type === b.type || a.type === "either" || b.type === "either");
}

class RequestQueue {
  constructor(storageKey, render) {
    this.storageKey = storageKey;
    this.render = render;
    this.items = [];
    this.pending = [];
    this.map = "";
    this.set = "";
    this.matchSet = true;
    this.cooldownMs = 0;
    this.lastRequests = new Map();
    this.sync = null;
    this.received = 0;
    this.restore();
  }

  restore() {
    if (!this.storageKey) return;
    try {
      const data = JSON.parse(localStorage.getItem(this.storageKey) || "[]");
      if (!Array.isArray(data)) return;
      this.items = data.filter(validRequest).slice(0, limit);
    } catch {
      // Some browser sources disallow storage. The in-memory queue still works.
    }
    try {
      this.lastRequests = new Map(JSON.parse(localStorage.getItem(this.storageKey + "/cooldowns") || "[]"));
    } catch { /* A malformed timer list must not affect the queue. */ }
  }

  setCooldown(seconds) {
    const previous = this.cooldownMs;
    const ms = Math.trunc(Number(seconds)) * 1000;
    this.cooldownMs = Number.isSafeInteger(ms) && ms > 0 ? ms : 0;
    // Increasing the duration should not revive timers that have already ended.
    this.saveCooldowns(previous ? Math.min(previous, this.cooldownMs) : this.cooldownMs);
  }

  // Timers outlive the map that started them, including after a skip or refresh.
  // Keep them separate so existing saved queues retain their original format.
  saveCooldowns(duration = this.cooldownMs) {
    if (!this.lastRequests.size) return;
    const now = Date.now();
    for (const [viewer, start] of this.lastRequests) {
      if (!Number.isFinite(start) || start > now || now - start >= duration) {
        this.lastRequests.delete(viewer);
      }
    }
    if (!this.storageKey) return;
    const key = this.storageKey + "/cooldowns";
    try {
      if (this.lastRequests.size) localStorage.setItem(key, JSON.stringify([...this.lastRequests]));
      else localStorage.removeItem(key);
    } catch { /* The in-memory timers still work. */ }
  }

  saveItems(publish = true) {
    if (this.storageKey) {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(this.items));
      } catch { /* Storage is optional. */ }
    }
    if (publish) this.sync?.changed();
  }

  commit() {
    this.saveItems();
    this.render();
  }

  playing(item) {
    return (item.type !== "set" && item.id === this.map) ||
           (item.type !== "map" && item.id === this.set) ||
           (this.matchSet && !!this.set && item.setId === this.set);
  }

  rememberSet(item, value, playedSet = "") {
    const setId = setNumber(value);
    if (!setId || !this.items.includes(item)) return;
    // Only the original entry was waiting when the play started. A slow
    // lookup must never remove a later request for the same map.
    if (this.matchSet && (setId === this.set || setId === playedSet)) {
      this.removeWhere(entry => entry === item);
    } else if (item.setId !== setId) {
      item.setId = setId;
      this.saveItems();
    }
  }

  rejection(item, key) {
    const { id } = item;
    if (this.playing(item)) return { id, skipped: "Already playing" };
    if (this.items.some(other => sameRequest(other, item))) {
      return { id, skipped: "Already queued" };
    }
    if (this.items.length >= limit) return { id, skipped: "Queue full" };
    if (this.cooldownMs && key) {
      const start = this.lastRequests.get(key);
      const now = Date.now();
      if (Number.isFinite(start) && start <= now && now - start < this.cooldownMs) {
        return { id, skipped: "Cooldown", retryAt: start + this.cooldownMs };
      }
    }
    return null;
  }

  accept(item, key) {
    if (this.cooldownMs && key) {
      this.lastRequests.set(key, Date.now());
      this.saveCooldowns();
    }
    this.items.push(item);
    this.commit();
    return { id: item.id };
  }

  receive(source, name, text, idType, paused = false, viewer, verify) {
    const item = parseRequest(text, idType);
    if (!item) return null;
    const { id } = item;
    if (paused) return { id, skipped: "Requests paused" };
    item.source = source;
    item.name = cleanName(name);
    // Stamp arrival before the async lookup, so a skip can also cancel a
    // copy of the same request that is still being checked in another view.
    item.added = this.received = Math.max(Date.now(), this.received + 0.001);
    const key = source !== "host" && (viewer || name)
      ? source + "/" + (viewer || item.name.toLowerCase()) : null;
    const blocked = this.rejection(item, key);
    if (blocked) return blocked;
    if (!verify && !this.pending.length) return this.accept(item, key);
    if (this.pending.some(p => p.item.id === id && p.item.type === item.type)) {
      return { id, skipped: "Already queued" };
    }
    if (this.items.length + this.pending.length >= limit) return { id, skipped: "Queue full" };

    // Lookups run concurrently. Commit in chat order, only after verification,
    // so a bad ID never appears in the overlay, storage or cooldown history.
    const previous = this.pending[this.pending.length - 1];
    const check = { item, playedSets: new Set() };
    if (this.matchSet && this.set) check.playedSets.add(this.set);
    check.done = Promise.all([verify?.(item), previous?.done]).then(([info]) => {
      if (!this.pending.includes(check)) return null;
      this.pending.shift();
      if (info?.notFound) return { id, skipped: "Map not found" };
      if (info) {
        item.verified = true;
        if (info.isSet && item.type === "either") item.resolvedAsSet = true;
        if (info.setId && !info.isSet) item.setId = info.setId;
      }
      if (check.playedSets.has(item.setId)) return { id, skipped: "Already played" };
      // Other requests may have been accepted while this one was waiting.
      return this.rejection(item, key) || this.accept(item, key);
    });
    this.pending.push(check);
    return check.done;
  }

  skip(target) {
    // A map and a set can share an ID. Only skip the first matching request.
    const item = target === "next" ? this.items[0] : this.items.find(row => row.id === target);
    if (item) {
      this.removeWhere(row => row === item);
      return item.id;
    }
    const index = this.pending.findIndex(p => target === "next" || p.item.id === target);
    return index < 0 ? null : this.pending.splice(index, 1)[0].item.id;
  }

  updatePlay(packet) {
    // State 2 is gameplay. Selecting a map, scrolling and results must never pop a request.
    const active = packet?.state?.number === 2 ? packet.beatmap : null;
    const map = String(active?.id ?? "");
    const set = setNumber(active?.set) || setNumber(active?.setId);
    if (map === this.map && set === this.set) return;
    this.map = map;
    this.set = set;
    if (map || set) {
      // A short play can finish before the lookup identifies a sibling difficulty.
      this.pending = this.pending.filter(check => {
        if (this.matchSet && set) check.playedSets.add(set);
        return !this.playing(check.item);
      });
      this.removeWhere(item => this.playing(item));
    }
  }

  removeWhere(predicate) {
    const next = this.items.filter(item => !predicate(item));
    if (next.length === this.items.length) return;
    if (this.sync) this.sync.removed(this.items.filter(item => !next.includes(item)));
    this.items = next;
    this.commit();
  }
}
