"use strict";

function readJSON(text) {
  try { return JSON.parse(text); } catch { return null; }
}

// Keep the account separate from the display name. Large numeric TikTok IDs
// can lose precision during JSON parsing, so prefer a string ID or handle.
function viewerKey(id, handle) {
  if (id && id !== "0" && (typeof id === "string" || Number.isSafeInteger(id))) return "id/" + id;
  return handle ? "name/" + cleanName(handle).toLowerCase() : null;
}

// A saved settings change must also cancel any retries for the old channel.
function connectSocket(url, { open, message, closed, retry = 2500 }) {
  let socket, timer, stopped = false;
  let delay = retry;
  function connect() {
    if (stopped) return;
    socket = new WebSocket(url);
    socket.onopen = () => { if (!stopped) open?.(socket); };
    socket.onmessage = event => {
      if (stopped) return;
      delay = retry;
      message(event.data, socket);
    };
    socket.onclose = event => {
      if (stopped) return;
      const wait = closed?.(event.code) ?? delay;
      if (wait > 0) timer = setTimeout(connect, wait);
      delay = Math.min(60000, delay * 2);
    };
  }
  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket.close();
  };
}

function connectTwitch(channel, receive, status) {
  status("wait", "Connecting");
  return connectSocket("wss://irc-ws.chat.twitch.tv:443", {
    retry: 5000,
    open(ws) {
      const number = 10000 + Math.floor(Math.random() * 90000);
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands\r\n");
      ws.send("NICK justinfan" + number + "\r\n");
    },
    message(frame, ws) {
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith("PING ")) {
          ws.send("PONG " + line.slice(5) + "\r\n");
          continue;
        }
        const parts = /^(?:@(\S+) )?:(\S+) (\w+)(?: (.*))?$/.exec(line);
        if (!parts) continue;
        const [, tags, sender, command, args = ""] = parts;
        if (command === "001") ws.send("JOIN #" + channel + "\r\n");
        if (command === "RECONNECT") ws.close();
        if (command === "NOTICE") status("error", "Check channel");
        if ((command === "366" || command === "ROOMSTATE") && args.split(" ").includes("#" + channel)) {
          status("ok", "Connected");
        }
        const prefix = "#" + channel + " :";
        if (command !== "PRIVMSG" || !args.startsWith(prefix)) continue;
        const display = /(?:^|;)display-name=([^;]+)/.exec(tags || "")?.[1];
        // Only the IRC login from Twitch identifies the broadcaster. A display name can differ.
        const login = sender.split("!")[0];
        const name = display?.replace(/\\s/g, " ") || login;
        const owner = login === channel;
        const messageId = owner && /(?:^|;)id=([^;]+)/.exec(tags || "")?.[1];
        const userId = /(?:^|;)user-id=(\d+)/.exec(tags || "")?.[1];
        receive("twitch", name, args.slice(prefix.length), {
          owner, messageId, viewer: viewerKey(userId, login)
        });
      }
    },
    closed() { status("wait", "Retrying"); }
  });
}

function connectTikTok(channel, key, receive, status) {
  if (!key) {
    status("error", "Key needed");
    return null;
  }
  status("wait", "Connecting");
  const options = new URLSearchParams({
    uniqueId: channel, apiKey: key, "features.schemaVersion": "v3"
  });
  return connectSocket("wss://ws.eulerstream.com/?" + options, {
    retry: 15000,
    message(frame) {
      const packet = readJSON(frame);
      if (!packet) return;
      const events = Array.isArray(packet.messages) ? packet.messages : [packet];
      for (const event of events) {
        if (event?.type === "room.status") {
          const state = event.data?.state;
          if (state === "connected") status("ok", "Connected");
          else if (state === "offline" || state === "ended") status("wait", "Offline");
          else status("wait", "Connecting");
        }
        if (event?.type === "roomInfo" || event?.type === "tiktok.connect") status("ok", "Connected");
        if (event?.type === "tiktok.disconnect") status("wait", "Disconnected");
        if (event?.type !== "WebcastChatMessage" && event?.type !== "chat") continue;
        status("ok", "Connected");
        const data = event.data;
        const user = data?.user;
        const name = user?.displayId || user?.uniqueId || user?.nickname;
        const viewer = viewerKey(user?.idStr || user?.userId || user?.id, user?.uniqueId || name);
        receive("tiktok", name, data?.content ?? data?.comment, { viewer });
      }
    },
    closed(code) {
      if ([4400, 4401, 4403].includes(code)) {
        status("error", code === 4400 ? "Check settings" : "Check key");
        return 0;
      }
      if (code === 4404 || code === 4005) {
        status("wait", "Offline");
        return 60000;
      }
      status("wait", code === 4429 ? "Rate limited" : "Retrying");
      if (code === 4429) return 120000;
    }
  });
}

function connectTosu(settings, gameplay, status) {
  const folder = window.COUNTER_PATH || decodeURIComponent(location.pathname.split("/")[1]);
  const name = encodeURIComponent(folder);
  const host = (location.protocol === "https:" ? "wss://" : "ws://") + location.host;
  const query = "?l=" + name;
  let settingsTimer, lastSettings;
  connectSocket(host + "/websocket/commands" + query, {
    open(ws) {
      const refresh = () => {
        if (ws.readyState === WebSocket.OPEN) ws.send("getSettings:" + name);
      };
      refresh();
      // Some tosu builds miss settings notifications for names with spaces.
      if (name.includes("%20")) settingsTimer = setInterval(refresh, 5000);
    },
    message(frame) {
      if (lastSettings === frame) return;
      const packet = readJSON(frame);
      if (!["getSettings", "updateSettings"].includes(packet?.command)) return;
      const values = packet.message;
      if (!values || values.error) return;
      lastSettings = frame;
      settings(Array.isArray(values)
        ? Object.fromEntries(values.map(s => [s.uniqueID, s.value]))
        : values);
    },
    closed() { clearInterval(settingsTimer); return 2500; }
  });
  // tosu keeps the socket open but stops sending frames when osu! exits.
  let lastFrame = 0;
  function reset(text) {
    lastFrame = 0;
    status("wait", text);
    gameplay(null);
  }
  setInterval(() => {
    if (lastFrame && Date.now() - lastFrame > 5000) reset("Waiting for osu!");
  }, 2000);
  status("wait", "Connecting");
  connectSocket(host + "/websocket/v2" + query, {
    open(ws) {
      reset("Waiting for osu!");
      ws.send("applyFilters:" + JSON.stringify([
        "state", { field: "beatmap", keys: [
          "id", "set", "setId", "title", "artist", "version", "mapper",
          { field: "stats", keys: [{ field: "stars", keys: ["total"] }] }
        ] }
      ]));
    },
    message(frame) {
      const packet = readJSON(frame);
      if (!packet) return;
      if (packet.error || !packet.state) return reset("Waiting for osu!");
      lastFrame = Date.now();
      status("ok", packet.state.number === 2 ? "Playing" : "Connected");
      gameplay(packet);
    },
    closed() {
      reset("Retrying");
      return 2500;
    }
  });
}
