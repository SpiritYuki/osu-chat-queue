"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  const preview = query.has("preview");
  const appName = "Osu! Chat Queue";
  // tosu disables clicks on dashboard previews. Enable only our own frame.
  const frame = window.frameElement;
  if (frame?.matches(".ri-gallery > iframe")) {
    frame.style.pointerEvents = "auto";
    document.body.classList.add("dashboard");
  }
  const samples = {
    6030520: { title: "The World Stands Frozen", artist: "UNDEAD CORPORATION", difficulty: "captin & Riverism's Extreme", stars: "7.08", mapper: "Luscent" },
    927516: { title: "Vice Versa", artist: "Kingdom of Giants", difficulty: "Fatigue", stars: "5.10", mapper: "Raysian" },
    4360218: { title: "2003", artist: "Liaze, Equal", difficulty: "Normal", stars: "2.50", mapper: "salat404" },
    74285: { title: "BAKUROCK ~Mirai no Rinkakusen~ (TV Size)", artist: "YA-KYIM", difficulty: "caramel", stars: "3.47", mapper: "Qrool" }
  };
  const config = {
    twitchChannel: "", tiktokChannel: "", ssnDock: "", eulerKey: "",
    idType: "Beatmap or set", skipInvalid: true, matchSet: true, useOsuDirect: false,
    cooldownSeconds: 0, visibleRows: 5, accent: "#ff70a8",
    showInfo: true, showNames: true, hideEmpty: false, paused: false, showStatus: false
  };
  let queue;
  let lastGame = null;
  let stopTwitch, stopTikTok;
  const messages = { twitch: 0, tiktok: 0 };

  function indicator(element, label) {
    let last = "";
    return (state, text) => {
      if (last === state + text) return;
      last = state + text;
      element.dataset.state = state;
      element.textContent = label + " · " + text;
      const source = label.toLowerCase();
      if (source in messages && state !== "ok") {
        messages[source] = 0;
        element.dataset.messages = "0";
      }
    };
  }
  const twitchStatus = indicator($("twitchStatus"), "Twitch");
  const tiktokStatus = indicator($("tiktokStatus"), "TikTok");
  const tosuStatus = indicator($("tosuStatus"), "tosu");

  function linkRow(row, item) {
    // Build the destination from the validated numeric ID, never from chat HTML or URLs.
    const isSet = item.type === "set" || (item.type === "either" && item.resolvedAsSet);
    const direct = config.useOsuDirect === true;
    const url = direct
      ? "osu://" + (isSet ? "dl/" : "b/") + item.id
      : "https://osu.ppy.sh/" + (isSet ? "beatmapsets/" : "beatmaps/") + item.id;
    const map = row.querySelector(".map");
    if (map.getAttribute("href") === url) return;
    const label = "Open " + (isSet ? "beatmap set" : "beatmap") + " #" + item.id +
      (direct ? " in osu!direct" : " on osu! in a new tab");
    for (const link of row.querySelectorAll("a")) {
      link.href = url;
      link.target = direct ? "_self" : "_blank";
      link.title = label;
    }
    map.setAttribute("aria-label", label);
  }

  function markAsSet(item) {
    if (item.type !== "either" || item.resolvedAsSet) return;
    item.resolvedAsSet = true;
    const row = nodes.get(item);
    if (row) linkRow(row, item);
  }

  function showDetails(row, item, info) {
    row.dataset.info = info ? "ready" : "missing";
    if (!info) return;
    if (info.isSet) markAsSet(item);
    row.querySelector(".song").textContent = info.title;
    row.querySelector(".artist").textContent = info.artist || "";
    row.querySelector(".rating").textContent = info.stars || "";
    row.querySelector(".difficulty").textContent = info.difficulty || "";
    row.querySelector(".mapper").textContent = info.mapper || "";
    row.title = [info.title, info.artist, info.difficulty, info.mapper].filter(Boolean).join(" · ");
  }

  function loadDetails(row, item) {
    if (preview) return showDetails(row, item, samples[item.id]);
    const local = beatmaps.selected(item, lastGame?.beatmap);
    if (local && item.id === String(lastGame.beatmap.id) && item.type !== "set") {
      return showDetails(row, item, local);
    }
    row.dataset.info = "pending";
    // Bind the response to this row, never to a position that could be reused.
    beatmaps.get(item).then(info => {
      if (row.dataset.info === "pending") {
        showDetails(row, item, info?.title ? info : beatmaps.selected(item, lastGame?.beatmap) || local);
      }
    });
  }

  function makeRow(item) {
    const row = $("item").content.firstElementChild.cloneNode(true);
    row.dataset.source = item.source;
    row.querySelector(".id").textContent = item.id;
    row.querySelector(".name").textContent = item.name;
    const button = row.querySelector(".skip");
    button.title = "Skip request #" + item.id;
    button.setAttribute("aria-label", button.title);
    row.addEventListener("click", event => {
      if (event.shiftKey || button.contains(event.target)) {
        event.preventDefault();
        // A difficulty and a set can share a number. Skip just this row.
        const position = queue.items.indexOf(item);
        queue.removeWhere(entry => entry === item);
        if (event.detail === 0) {
          const rows = $("rows").children;
          rows[Math.min(position, rows.length - 1)]?.querySelector(".map").focus();
        }
      } else if (!event.target.closest("a")) {
        navigator.clipboard?.writeText(item.id).catch(() => {});
      }
    });
    return row;
  }

  async function verifyMap(item) {
    const local = beatmaps.selected(item, lastGame?.beatmap);
    if (local && (!local.isSet || item.type === "set")) return local;
    const info = await beatmaps.get(item);
    if (info && !info.notFound) return info;
    return beatmaps.selected(item, lastGame?.beatmap) || local || info;
  }

  // Validate older saved requests too, including compact and hidden rows.
  // Share one lookup with song details and matching by set.
  let checked = new WeakSet();
  function resolveSets(onPlay = false) {
    if (preview || (!queue.matchSet && !config.skipInvalid)) return;
    const current = queue;
    const playedSet = current.set;
    const selected = lastGame?.beatmap;
    const localSet = setNumber(selected?.set) || setNumber(selected?.setId);
    for (const item of current.items) {
      const needsCheck = config.skipInvalid && !item.verified;
      const needsSet = current.matchSet && item.type !== "set" && !item.setId;
      if (!needsCheck && !needsSet) continue;
      if (needsSet && localSet && item.id === String(selected.id)) {
        if (needsCheck) item.verified = true;
        current.rememberSet(item, localSet);
        continue;
      }
      if (!onPlay && checked.has(item)) continue;
      checked.add(item);
      const lookup = needsCheck ? verifyMap(item) : beatmaps.get(item);
      lookup.then(info => {
        if (queue !== current || !current.items.includes(item) || !info) return;
        if (info.notFound) {
          if (config.skipInvalid && !item.verified) {
            current.removeWhere(entry => entry === item);
            report(item.source, { id: item.id, skipped: "Map not found" });
          }
          return;
        }
        if (info.isSet) markAsSet(item);
        if (needsCheck) item.verified = true;
        if (info.setId && item.setId !== info.setId) current.rememberSet(item, info.setId, playedSet);
        else if (needsCheck) current.saveItems();
      });
    }
  }

  const nodes = new WeakMap();
  function render() {
    const total = queue.items.length;
    const visible = queue.items.slice(0, config.visibleRows);
    const list = $("rows");
    const keep = new Set();
    visible.forEach(item => {
      if (!nodes.has(item)) nodes.set(item, makeRow(item));
      const row = nodes.get(item);
      keep.add(row);
      linkRow(row, item);
      if (config.showInfo && !row.dataset.info) loadDetails(row, item);
      if (!row.parentElement) list.append(row);
    });
    for (const row of [...list.children]) if (!keep.has(row)) row.remove();

    list.classList.toggle("anonymous", !config.showNames);
    list.classList.toggle("information", config.showInfo);
    $("overlay").dataset.rows = config.showInfo ? visible.length : 0;
    $("count").textContent = "(" + total + ")";
    $("more").textContent = total > visible.length ? "+" + (total - visible.length) + " more" : "";
    $("hint").hidden = config.paused;
    $("paused").hidden = !config.paused;
    $("status").hidden = !(config.showStatus || query.has("status"));
    $("overlay").classList.toggle("with-status", !$("status").hidden);
    $("panel").hidden = config.hideEmpty && !total;
    $("overlay").hidden = false;
    resolveSets();
  }

  // Explain queue actions in the optional diagnostics strip without exposing chat text.
  let feedbackTimer;
  function report(source, result) {
    if (!result || $("status").hidden) return;
    const feedback = $("feedback");
    clearTimeout(feedbackTimer);
    feedback.hidden = !result.skipped;
    if (feedback.hidden) return;
    const label = { twitch: "Twitch", tiktok: "TikTok", host: "Host" }[source];
    const map = result.id ? " · #" + result.id : "";
    const message = label + map + " · " + result.skipped;
    const hide = () => { feedback.hidden = true; };
    if (!result.retryAt) {
      feedback.textContent = message;
      feedbackTimer = setTimeout(hide, 6000);
      return;
    }
    const until = Math.min(Date.now() + 6000, result.retryAt);
    function countdown() {
      const now = Date.now();
      if (now >= until) return hide();
      const remaining = result.retryAt - now;
      feedback.textContent = message + " · " + Math.ceil(remaining / 1000) + "s left";
      feedbackTimer = setTimeout(countdown, Math.min(until - now, remaining % 1000 || 1000));
    }
    countdown();
  }

  function skipTarget(text) {
    const target = text.trim().toLowerCase();
    if (target === "next") return target;
    const id = target.replace(/^#/, "");
    return validId.test(id) ? id : "";
  }

  function skip(target) {
    const id = queue.skip(target);
    if (id) report("host", { id, skipped: "Skipped" });
    else if (target === "next") report("host", { skipped: "Queue empty" });
    else report("host", { id: target, skipped: "Not queued" });
  }

  async function submit(source, name, message, viewer) {
    const current = queue;
    const verify = !preview && config.skipInvalid ? verifyMap : null;
    const result = await current.receive(source, name, message, config.idType,
      source !== "host" && config.paused, viewer, verify);
    if (queue === current) report(source, result);
  }

  function receive(source, name, message, { owner = false, messageId, viewer } = {}) {
    if (!preview && typeof message === "string" && message.trim()) {
      const count = ++messages[source];
      $(source + "Status").dataset.messages = count > 999 ? "999+" : String(count);
    }
    // Reserve the command even for viewers so its ID can't become a new request.
    const command = typeof message === "string" && /^\s*!skip\b(.*)$/is.exec(message);
    if (command) {
      if (!owner) return;
      const target = skipTarget(command[1].trim() || "next");
      if (target && (!messageId || consumeAction("twitchSkip", messageId))) skip(target);
      return;
    }
    submit(source, name, message, viewer);
  }

  // Preserve pending maps, cooldowns and already-consumed host actions across
  // the rename. An existing queue in the new folder always takes precedence.
  function migrateStorage(queueKey, folder) {
    const previous = "BeatQueue";
    function copyIfMissing(from, to) {
      if (localStorage.getItem(to) !== null) return;
      const value = localStorage.getItem(from);
      if (value !== null) localStorage.setItem(to, value);
    }
    try {
      if (localStorage.getItem(queueKey) === null) {
        const oldKey = previous + queueKey.slice(appName.length);
        copyIfMissing(oldKey, queueKey);
        copyIfMissing(oldKey + "/cooldowns", queueKey + "/cooldowns");
      }
      for (const action of ["host", "skip", "twitchSkip"]) {
        const path = "/" + action + "/v1/";
        copyIfMissing(previous + path + previous, appName + path + folder);
      }
    } catch { /* Storage is optional. */ }
  }

  // tosu re-sends the entire form on save and reconnect. Remember consumed
  // actions across reloads and tabs, including a skip on an empty queue.
  const lastAction = {};
  function rememberAction(action, token) {
    const key = appName + "/" + action + "/v1/" + (window.COUNTER_PATH || location.pathname);
    lastAction[action] = token;
    try { localStorage.setItem(key, token); } catch { /* Session only. */ }
  }
  function consumeAction(action, token) {
    const key = appName + "/" + action + "/v1/" + (window.COUNTER_PATH || location.pathname);
    let last = lastAction[action];
    try { last = localStorage.getItem(key) ?? last; } catch { /* Session only. */ }
    if ((last || "") === token) return false;
    rememberAction(action, token);
    queue.sync?.action(action, token);
    return true;
  }

  function hostRequest(text) {
    const request = parseRequest(text);
    if (text.trim() && !request) return;
    const token = request ? request.type + "/" + request.id : "";
    if (consumeAction("host", token) && request) {
      submit("host", "Host", text);
    }
  }

  function handle(value) {
    return String(value || "").trim().replace(/^@/, "").toLowerCase();
  }

  function configure(update, live = false) {
    const before = { ...config };
    for (const key of Object.keys(config)) {
      if (update[key] != null) config[key] = update[key];
    }
    const twitch = config.twitchChannel = handle(config.twitchChannel);
    const tiktok = config.tiktokChannel = handle(config.tiktokChannel);
    const dock = config.ssnDock = String(config.ssnDock).trim();
    config.eulerKey = String(config.eulerKey).trim();
    config.visibleRows = Math.min(6, Math.max(1, Math.trunc(Number(config.visibleRows) || 5)));
    const color = /^#[0-9a-f]{6}/i.exec(config.accent)?.[0] || "#ff70a8";
    document.body.style.setProperty("--accent", color);

    const changeTwitch = !queue || before.twitchChannel !== twitch;
    const changeTikTok = !queue || before.tiktokChannel !== tiktok;
    if (before.skipInvalid !== config.skipInvalid) checked = new WeakSet();
    if (changeTwitch || changeTikTok) {
      // Late responses from an old channel pair must not write to its saved queue.
      queue?.sync?.close();
      if (queue) queue.pending.length = 0;
      const storageKey = preview ? null : appName + "/v1/" + twitch + "/" + tiktok;
      if (storageKey) migrateStorage(storageKey, window.COUNTER_PATH || location.pathname);
      queue = new RequestQueue(storageKey, render);
      queue.matchSet = config.matchSet;
    }
    if (live && !queue.sync) queue.sync = shareQueue(queue, rememberAction);
    if (changeTwitch || changeTikTok) queue.updatePlay(lastGame);
    else if (before.matchSet !== config.matchSet) {
      queue.matchSet = config.matchSet;
      queue.removeWhere(item => queue.playing(item));
    }
    if (changeTwitch || changeTikTok || before.cooldownSeconds !== config.cooldownSeconds) {
      queue.setCooldown(config.cooldownSeconds);
      if (queue.sync?.connected) queue.sync.changed();
      clearTimeout(feedbackTimer);
      $("feedback").hidden = true;
    }
    render();
    if (preview) return;
    if (queue.sync) {
      const current = queue;
      current.sync.initialized.then(() => {
        if (current !== queue) return;
        if (!current.sync.connected) report("host", { skipped: "Local queue · Check OsuChatQueueSync" });
        if (typeof update.skipRequest === "string") {
          const target = skipTarget(update.skipRequest);
          if (consumeAction("skip", target) && target) skip(target);
        }
        if (typeof update.hostRequest === "string") hostRequest(update.hostRequest);
      });
    }
    if (changeTwitch) {
      stopTwitch?.();
      if (!twitch) twitchStatus("off", "Off");
      else if (!/^[a-z0-9_]{1,25}$/.test(twitch)) twitchStatus("error", "Invalid name");
      else stopTwitch = connectTwitch(twitch, receive, twitchStatus);
    }
    if (changeTikTok || dock !== before.ssnDock || (!dock && config.eulerKey !== before.eulerKey)) {
      stopTikTok?.();
      stopTikTok = null;
      if (dock) stopTikTok = connectSocialStream(dock, tiktok, receive, tiktokStatus);
      else if (!tiktok) tiktokStatus("off", "Off");
      else if (!/^[a-z0-9_.]{1,24}$/.test(tiktok)) tiktokStatus("error", "Invalid name");
      else stopTikTok = connectTikTok(tiktok, config.eulerKey, receive, tiktokStatus);
    }
  }

  if (preview) {
    // Isolated from live chat, local storage and the player's current game.
    document.body.classList.add("preview");
    configure({});
    receive("twitch", "lunabeat", "6030520");
    receive("tiktok", "sora.wav", "927516");
    receive("twitch", "mintaim", "4360218");
    receive("tiktok", "nekozo", "74285");
    return;
  }

  configure({});
  window.addEventListener("storage", event => {
    if (queue.sync?.connected || !queue.storageKey || event.key !== queue.storageKey) return;
    queue.restore();
    queue.removeWhere(item => queue.playing(item));
    render();
  });
  if (location.protocol === "http:" || location.protocol === "https:") {
    connectTosu(values => configure(values, true), packet => {
      const old = lastGame?.beatmap;
      lastGame = packet;
      const previousSet = queue.set;
      queue.updatePlay(packet);
      // Selecting a requested difficulty can identify its set offline.
      const map = packet?.beatmap;
      if (queue.set && previousSet !== queue.set) resolveSets(true);
      else if (map && (old?.id !== map.id || old?.set !== map.set || old?.setId !== map.setId)) {
        resolveSets();
      }
      if (!config.showInfo || !map?.title || (old?.id === map.id && old?.title === map.title)) return;
      for (const item of queue.items.slice(0, config.visibleRows)) {
        const row = nodes.get(item);
        if (!row || row.dataset.info === "ready") continue;
        const local = beatmaps.selected(item, map);
        if (local) showDetails(row, item, local);
      }
    }, tosuStatus);
  } else {
    tosuStatus("error", "Open in tosu");
  }
})();
