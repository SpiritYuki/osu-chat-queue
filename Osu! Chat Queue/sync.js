"use strict";

// The OBS browser and the dashboard have separate storage. tosu broadcasts a
// getSettings packet to every subscriber after a successful local settings POST.
// Use a data-only folder, so queue writes never touch the overlay's credentials.
function shareQueue(queue, onAction) {
  const channel = "OsuChatQueueSync";
  const room = queue.storageKey;
  const marker = room + "/shared";
  const endpoint = "/api/counters/settings/" + channel;
  const host = (location.protocol === "https:" ? "wss://" : "ws://") + location.host;
  const key = item => item.type + "/" + item.id;
  let removed = new Map();
  const actions = {};
  let stopped = false, online = false, first = true, writing = false, dirty = false;
  let timer, lastServer = "", retryDelay = 0;
  const hint = document.querySelector(".dashboard #hint");
  const normalHint = hint?.textContent;
  function showPending(pending) {
    if (hint) hint.textContent = pending ? "Sync pending · Retrying" : normalHint;
  }
  let ready;
  const initialized = new Promise(resolve => { ready = resolve; });
  const fallback = setTimeout(ready, 1800);

  function snapshot() {
    const now = Date.now();
    return {
      room,
      items: queue.items,
      removed: [...removed],
      cooldown: queue.cooldownMs,
      timers: [...queue.lastRequests].filter(([, start]) => now - start < queue.cooldownMs)
        .sort(([a], [b]) => a.localeCompare(b)),
      actions: Object.keys(actions).sort().map(name => [name, ...actions[name]])
    };
  }

  function schedule(delay = 45) {
    clearTimeout(timer);
    if (!online || stopped || writing) return;
    timer = setTimeout(send, delay);
  }

  async function send(event) {
    if (!online || stopped || writing || !dirty) return;
    const state = snapshot();
    if (JSON.stringify(state) === lastServer) {
      dirty = false;
      showPending(false);
      return;
    }
    writing = true;
    dirty = false;
    try {
      // Firefox sends Origin: null on a no-referrer POST. Give tosu the
      // local origin only, without the overlay path or any query parameters.
      const response = await fetch(endpoint, {
        method: "POST", mode: "same-origin", referrerPolicy: "origin", redirect: "error",
        keepalive: event?.type === "pagehide",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([{ uniqueID: "queue", value: state }])
      });
      if (!response.ok || (await response.json()).result !== "success") throw new Error();
      retryDelay = 0;
      if (!stopped) showPending(false);
    } catch {
      dirty = true;
      if (!stopped) showPending(true);
      retryDelay = Math.min(30000, retryDelay ? retryDelay * 2 : 1500);
    } finally {
      writing = false;
      if (dirty) schedule(retryDelay || 45);
    }
  }

  function merge(state, restore) {
    // A removal must win over an older snapshot, including a slow lookup.
    // A later request for that same ID has a new arrival time and is allowed.
    for (const [id, time] of state.removed) {
      if (/^(map|set|either)\/[1-9]\d{4,6}$/.test(id) && Number.isFinite(time)) {
        removed.set(id, Math.max(removed.get(id) || 0, time));
      }
    }
    trimRemovals();
    const active = item => (removed.get(key(item)) || 0) < item.added;
    const items = [];
    const candidates = [...(restore ? [] : queue.items), ...state.items.filter(validRequest)]
      .filter(item => Number.isFinite(item.added) && active(item))
      .sort((a, b) => a.added - b.added || key(a).localeCompare(key(b)) ||
        a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
    for (const item of candidates) {
      const existing = items.find(other => sameRequest(other, item));
      if (!existing) {
        if (items.length < limit) items.push({ ...item });
      } else {
        if (item.verified) existing.verified = true;
        if (item.resolvedAsSet) existing.resolvedAsSet = true;
        if (!existing.setId && setNumber(item.setId)) existing.setId = item.setId;
      }
    }
    queue.pending = queue.pending.filter(check =>
      active(check.item) && !items.some(item => sameRequest(item, check.item)));

    if (restore) {
      queue.lastRequests.clear();
      try { localStorage.removeItem(room + "/cooldowns"); } catch { /* Optional. */ }
    }
    if (state.cooldown === queue.cooldownMs) {
      for (const [viewer, start] of state.timers) {
        if (typeof viewer === "string" && Number.isFinite(start) && start <= Date.now()) {
          queue.lastRequests.set(viewer, Math.max(queue.lastRequests.get(viewer) || 0, start));
        }
      }
      queue.saveCooldowns();
    }
    for (const [name, time, token] of state.actions) {
      if (!["host", "skip", "twitchSkip"].includes(name) ||
          !Number.isFinite(time) || typeof token !== "string") continue;
      if (time > (actions[name]?.[0] || 0)) {
        actions[name] = [time, token];
        onAction(name, token);
      }
    }
    if (JSON.stringify(items) === JSON.stringify(queue.items)) return;
    queue.items = items;
    queue.saveItems(false);
    queue.removeWhere(item => queue.playing(item));
    queue.render();
  }

  function trimRemovals() {
    removed = new Map([...removed].sort(([a, x], [b, y]) =>
      y - x || a.localeCompare(b)).slice(0, limit * 2));
  }

  function receive(packet) {
    if (packet?.command !== "getSettings" || stopped) return;
    const value = packet.message?.queue;
    if (value == null) {
      ready(); // Older installs without the data folder still work locally.
      return;
    }
    const state = value.room === room && Array.isArray(value.items) &&
      [value.removed, value.timers, value.actions].every(list =>
        Array.isArray(list) && list.every(Array.isArray)) ? value : null;
    online = true;
    let restore = false;
    if (first) {
      first = false;
      // Import pre-sync browser queues once. On later starts the shared copy
      // takes precedence, even if another browser has emptied it while away.
      try {
        restore = !!(state && !dirty && localStorage.getItem(marker));
        localStorage.setItem(marker, "1");
      } catch { /* A browser without storage can still use the live queue. */ }
      queue.items.forEach((item, i) => { if (!item.added) item.added = i + 1; });
      if (!state && queue.items.length) dirty = true;
    }
    if (state) {
      lastServer = JSON.stringify(state);
      merge(state, restore);
      const merged = snapshot();
      // During a live settings edit one browser can receive the new cooldown
      // first. Don't let the other browser keep rewriting its timer list.
      if (state.cooldown !== queue.cooldownMs) {
        merged.cooldown = state.cooldown;
        merged.timers = state.timers;
      }
      dirty = JSON.stringify(merged) !== lastServer;
    }
    clearTimeout(fallback);
    ready();
    if (dirty) schedule();
    else showPending(false);
  }

  const disconnect = connectSocket(host + "/websocket/commands?l=" + channel, {
    open(ws) { ws.send("getSettings:" + channel); },
    message(data) { receive(readJSON(data)); },
    closed() { online = false; if (dirty) showPending(true); return 2500; }
  });
  window.addEventListener("pagehide", send);
  return {
    initialized,
    get connected() { return online; },
    changed() { dirty = true; if (!online && !first) showPending(true); schedule(); },
    removed(items) {
      for (const item of items) removed.set(key(item), Math.max(Date.now(), item.added || 0));
      trimRemovals();
    },
    action(name, token) {
      actions[name] = [Date.now(), token];
      this.changed();
    },
    close() {
      stopped = true;
      showPending(false);
      window.removeEventListener("pagehide", send);
      clearTimeout(fallback);
      clearTimeout(timer);
      disconnect();
      ready();
    }
  };
}
