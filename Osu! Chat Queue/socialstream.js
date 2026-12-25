"use strict";

// Read routing details from a copied Dock link. Never load the supplied URL
// or forward its other parameters, including any unrelated control settings.
function parseDockLink(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== "https:" || !/(^|\.)socialstream\.ninja$/.test(url.hostname) ||
      !/\/dock(?:\.html)?\/?$/i.test(url.pathname)) return null;
  const params = url.searchParams;
  const session = params.get("session") || params.get("s") || params.get("id");
  if (!session || !/^[\w-]{2,80}$/.test(session)) return null;

  if (params.has("server2")) {
    const route = params.get("server2");
    if (route && !/^(?:1|true|wss:\/\/io\.socialstream\.ninja(?::443)?\/?)$/i.test(route)) return null;
    if (params.has("localserver")) {
      const port = Number(params.get("localserverport") || 3000);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
      return { session, socket: "ws://127.0.0.1:" + port };
    }
    return { session, socket: "wss://io.socialstream.ninja" };
  }
  if (params.has("localserver")) return null;
  return { session, password: params.get("password") || "false", lan: params.has("lanonly") };
}

function dockText(text) {
  // Read only the text of formatted messages. Emote URLs and element
  // attributes often contain numbers that look like beatmap IDs.
  if (!/[<&]/.test(text)) return text;
  const fragment = document.createElement("template");
  fragment.innerHTML = text;
  fragment.content.querySelectorAll("img, br, script, style, svg, [hidden]").forEach(el => el.replaceWith(" "));
  return fragment.content.textContent;
}

function connectSocialStream(link, channel, receive, status) {
  const dock = parseDockLink(link);
  if (!dock) {
    status("error", "Check Dock link");
    return null;
  }
  function chat(data) {
    // A Dock can also contain Twitch, gifts, likes and moderation events.
    // Only the direct Twitch connection can authenticate broadcaster commands.
    if (data?.type !== "tiktok" || (data.event && data.event !== "chat") ||
        data.hasDonation || data.delete || data.action || typeof data.chatmessage !== "string") return;
    const stream = data.meta?.streamUsername;
    if (channel && stream && String(stream).trim().replace(/^@/, "").toLowerCase() !== channel) return;
    const text = data.textonly ? data.chatmessage : dockText(data.chatmessage);
    if (!text.trim()) return;
    const name = data.username || data.chatname;
    status("ok", "SSN");
    receive("tiktok", name, text, { viewer: viewerKey(data.userid, name) });
  }

  status("wait", "SSN waiting");
  if (dock.socket) {
    // Channel 4 carries captured chat. Subscribe without any control messages.
    return connectSocket(dock.socket, {
      retry: 5000,
      open(ws) {
        ws.send(JSON.stringify({ join: dock.session, in: 4 }));
        status("wait", "SSN ready");
      },
      message(frame) {
        const data = readJSON(frame);
        chat(data?.overlayNinja ?? data);
      },
      closed() { status("wait", "SSN retrying"); }
    });
  }

  // The standard Dock connection is a data-only VDO.Ninja viewer.
  const origin = "https://vdo.socialstream.ninja";
  const url = new URL("/?ln&salt=vdo.ninja&label=dock&notmobile&vd=0&ad=0&novideo&noaudio&autostart&cleanoutput", origin);
  url.searchParams.set("view", dock.session);
  url.searchParams.set("room", dock.session);
  url.searchParams.set("password", dock.password);
  if (dock.lan) url.searchParams.set("lanonly", "");
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.title = "Social Stream Ninja chat";
  frame.sandbox = "allow-scripts allow-same-origin";
  frame.allow = "camera 'none'; microphone 'none'; display-capture 'none'";
  frame.referrerPolicy = "no-referrer";
  frame.src = url.href;
  function onMessage(event) {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (data?.action === "view-connection" && data.value === false) status("wait", "SSN waiting");
    if (data?.action === "view-connection-info" && data.value?.label === "SocialStream") {
      status("wait", "SSN ready");
    }
    chat(data?.dataReceived?.overlayNinja);
  }
  window.addEventListener("message", onMessage);
  document.body.append(frame);
  return () => {
    window.removeEventListener("message", onMessage);
    frame.remove();
  };
}
