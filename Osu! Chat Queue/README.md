# osu! Chat Queue

A transparent map request queue for osu! streams. osu! Chat Queue runs in a browser source served by [tosu](https://github.com/tosuapp/tosu). The static folder needs no build step.

## Setup

1. Extract **both folders** from the ZIP directly into tosu's `static` directory. Check for `static/Osu! Chat Queue/index.html` and `static/OsuChatQueueSync/settings.json`. Keep the two folders side by side. Only the first one appears on the dashboard.
2. Start tosu and open its [dashboard](http://127.0.0.1:24050/). Find **osu! Chat Queue by SpiritYuki** in the local overlays and open **Settings**.
3. Set up the chats you want to use and click **Update settings**. Leave unused fields blank.
   - **Twitch** reads public chat with just your channel name.
   - **TikTok with Social Stream Ninja** uses the private Streaming Chat link from your existing session. See the steps below. osu! Chat Queue needs no Euler key for this option.
   - **TikTok with Euler Stream** uses your **TikTok LIVE username** and **Euler Stream API key**. Leave the Dock link blank. Get your own key at [Euler Stream](https://www.eulerstream.com/). The channel must be live and [service limits](https://www.eulerstream.com/docs/api/websockets) apply.
4. In OBS, add a **Browser** source. Leave **Local file** unchecked, use [the overlay URL](http://127.0.0.1:24050/Osu!%20Chat%20Queue/), and set the size to **480 × 500**. If tosu uses a different host or port, copy the URL from its dashboard.
5. Leave **Shutdown source when not visible** and **Refresh browser when scene becomes active** off to keep chat connected between scenes. Reuse the same browser source when adding the overlay to another scene.

Keep tosu on localhost. Its saved settings can be read by local browser sources. Share the original ZIP and keep your personal tosu settings, Dock link and API key private.

## Sync OBS and the dashboard

Use the same tosu installation and channels for both views. After upgrading, select the browser source in OBS and click **Refresh**, then reload the [tosu dashboard](http://127.0.0.1:24050/). Each view imports its existing requests the first time it connects. Opening an empty dashboard keeps pending OBS requests intact.

Requests, skips, cooldowns and gameplay removals sync automatically. You can close the dashboard while streaming. When you reopen it, tosu supplies the current queue. The number in the queue header is shared. The small numbers beside the chat connections count messages received by that particular browser since it connected.

The data folder lets tosu store the queue locally in `settings/OsuChatQueueSync.values.json`. This includes request IDs, requester names, active cooldowns and recent removal and command history. Keep that file private. If the data folder is missing, the overlay falls back to a local queue. Restore the folder and refresh both views to reconnect. The sample preview stays separate.

## TikTok with Social Stream Ninja

1. In [Social Stream Ninja](https://socialstream.ninja/docs/ssapp), activate your TikTok source. Start with **Auto**. Confirm a viewer's comment appears in the chat dock. If messages are missing there, try **Compatibility** or **Standard** in the [TikTok connection menu](https://socialstream.ninja/docs/tiktok-guide).
2. Copy the **Streaming chat (dock & overlay)** link. In the browser extension, use **Main chat overlay & control dock**.
3. Paste that link into **Social Stream Ninja Chat Dock link** in [osu! Chat Queue settings](http://127.0.0.1:24050/settings?overlay=Osu!%20Chat%20Queue) and click **Update settings**. Keep Social Stream Ninja running while you stream. Your OBS source still uses the osu! Chat Queue URL.

The Dock link takes priority over Euler. You can keep your saved username and key. Clear the Dock link and save to switch back. osu! Chat Queue reads TikTok comments from the Dock and connects to Twitch separately. For one TikTok stream, the username is optional. If you have multiple TikTok sources, a saved username filters messages that include the stream handle. Use a single TikTok source when the handle is missing.

The link contains your private session details. Standard links connect to Social Stream Ninja through its [data-only viewer](https://github.com/steveseguin/social_stream/blob/main/docs/customoverlays.md). Links with `server2` use Social Stream Ninja's [hosted or local chat relay](https://socialstream.ninja/docs/local-websocket-server-guide). Copy a fresh link after changing your session or transport. osu! Chat Queue does not send chat replies or forward your Euler key to Social Stream Ninja.

## Open a request

On the [tosu dashboard](http://127.0.0.1:24050/) or in the [queue](http://127.0.0.1:24050/Osu!%20Chat%20Queue/), click a request’s **#ID** or **song title**. You can also press Tab to focus an ID and Enter to open it. By default, the osu! website opens in a new tab.

If you have osu!supporter, enable **Open requests in osu!direct** in [osu! Chat Queue settings](http://127.0.0.1:24050/settings?overlay=Osu!%20Chat%20Queue) and click **Update settings**. Allow your browser to open osu! if prompted. The [osu!direct links](https://github.com/ppy/osu-api/wiki#osu-url-schema) open the requested difficulty or the full set for a set request. Turn the setting off to return to website links.

Changing this setting updates existing requests too. Opening a link leaves the request in the queue until you play or skip it.

## While streaming

- The top row marks the next request with a thin accent line. The number beside **osu! Chat Queue** counts the entire queue. The header reads **Send a map ID/link in chat** while requests are open.
- Viewers can send `6030520`, `!r 927516`, `please play 4360218`, or an osu! beatmap link. The queue checks the first 5–7 digit request in each message. Duplicate requests and IDs already playing are ignored.
- **Skip invalid IDs** is on by default for Twitch, TikTok and host requests. A plain number is checked as a difficulty first, then as a set if the difficulty is missing. Links and single-type settings use only the specified type. A missing ID stays out of the queue and costs no cooldown. **Show connection status** briefly displays **Map not found** for these requests.
- Requests appear in chat order, even when some checks take longer. If the lookup service times out or returns an error, the queue keeps the request and can check it again when you start a map or reload the overlay.
- To add a map yourself, open [osu! Chat Queue settings](http://127.0.0.1:24050/settings?overlay=Osu!%20Chat%20Queue), enter an ID or link in **Host request**, then click **Update settings**. The request appears as **Host**, even if new chat requests are paused. Clear the field and save before submitting the same map again.
- Each visible request shows the song title, artist, star rating, requested difficulty and beatmap set creator beneath its ID. Set requests show the difficulty count and star range when available. Turn off **Show beatmap information** for compact rows.
- **Clear on any difficulty** is on by default. Starting any difficulty in the requested beatmap set removes all requests for that set, including ones below the visible rows. Another mapper's set of the same song stays queued. Selecting a song keeps the queue intact. A failed or abandoned play still counts.
- For example, a request for `6030520` still shows that difficulty. Playing `6030521` also clears it because both belong to set `2662195`. Turn off **Clear on any difficulty** to require the requested difficulty again. Explicit set requests always accept any difficulty in their set.
- Plain numbers match a difficulty ID or a beatmap set ID by default. Those ranges overlap. If both IDs exist, the displayed information favors the difficulty. Use **Match plain numbers to** in tosu to restrict future requests to one type. Links identify the requested ID type directly.
- osu! Chat Queue learns set IDs from full osu! links and tosu. It uses the [hinai public beatmap API](https://mirror.hinamizawa.ai/docs/beatmap-info) to verify IDs, look up their sets and show song details. Only the requested ID and lookup type are sent to the mirror. If the set is unknown and the lookup fails, the exact difficulty still works. To disable external beatmap lookups, turn off **Skip invalid IDs**, **Clear on any difficulty** and **Show beatmap information**.
- The queue holds up to 100 distinct requests. Five rows are visible by default.
- In [osu! Chat Queue settings](http://127.0.0.1:24050/settings?overlay=Osu!%20Chat%20Queue), set **Request cooldown (seconds)** to a whole number such as `60` and click **Update settings**. Each viewer can then add one map per minute. Set it to `0` (the default) to disable the cooldown and clear active timers.
- A cooldown starts when a chat request enters the queue. Rejected requests leave the timer unchanged. Twitch and TikTok accounts have independent timers. Playing or skipping a map keeps the timer running. **Host request** and skip controls always bypass it.
- With **Show connection status** enabled, the status strip briefly shows the remaining wait when someone tries again too soon. The browser stores active timers locally with the channel pair so refreshing the overlay preserves them.
- **Pause new requests** stops new additions while played maps keep leaving. You can also change the accent, display one to six rows, hide names, or hide the empty queue in Settings.
- Each open view listens to chat and shares accepted requests with the others. Duplicate IDs appear once. Close extra previews to reduce chat connections.

## Skip a request

You can skip a map from either chat without starting it in osu!. This removes one request and keeps the others in order, even when new requests are paused.

On the [tosu dashboard](http://127.0.0.1:24050/), in the standalone queue or in **OBS → Interact**, hover over a request and click the small gray **skip icon** (▶|) beside its ID. For keyboard control, focus the map ID, press Tab, then press Enter or Space. Touchscreens show the icon without hovering.

Skipping from the dashboard removes the same request in OBS. You can also skip directly from the browser source, Twitch chat or tosu settings.

| Where | Skip the first request | Skip a specific request |
| --- | --- | --- |
| Twitch chat, from the channel owner's account | `!skip` | `!skip 927516` |
| [osu! Chat Queue settings](http://127.0.0.1:24050/settings?overlay=Osu!%20Chat%20Queue) | Enter `next` in **Skip request** | Enter `927516` in **Skip request** |
| OBS browser source | Open **Interact**, hover over the first row and click the skip icon | Hover over the request and click its skip icon |

In tosu, click **Update settings** to apply the skip. To repeat the same entry, clear the field, save, then enter it again and save. A refresh or unrelated settings change won't repeat the skip.

Replace `927516` with the requested ID. An ID works even below the visible rows. If two requests share the same number, the first match is removed. The Twitch command checks the channel owner's login. Viewer commands are ignored. For a TikTok-only stream, use tosu or OBS.

Click the requester name or difficulty to copy the ID where your browser permits clipboard access. **Shift-click** anywhere on a row, including a link, to skip that request without opening it.

## Check the overlay

Open the [sample preview](http://127.0.0.1:24050/Osu!%20Chat%20Queue/?preview) to see four example requests. It opens no chats and never changes your live queue.

For a live check, turn on **Show connection status** in tosu. The number beside each connected chat counts comments received since connecting, including comments without a map ID. Send an ID from a viewer account while the overlay is open. The count should increase and the map should appear. Selecting the map keeps it in the queue. Starting gameplay removes it.

If a valid ID is skipped, the status strip shows the source, ID and reason for six seconds. Twitch and TikTok share one queue. A map already requested on either platform or currently playing in osu! won't be added again. You can request it again after gameplay ends.

If a comment appears in the TikTok host window but the counter stays at zero, the public feed hasn't delivered it to this browser. Try a viewer account or use **Host request**. The overlay only reads new comments. Reopening a closed browser source won't fetch missed chat history.

With **Show connection status** enabled, **SSN waiting** means the overlay is waiting for Social Stream Ninja. **SSN ready** means the connection is open. The first TikTok comment changes the label to **SSN** with a message count. For **Check Dock link**, copy the full private Dock URL again.

In Euler mode, if TikTok shows **Key needed** or **Check key**, update the Euler Stream key. If it shows **Offline**, the overlay retries once a minute. For **Waiting for osu!**, check that tosu is receiving game data at [the v2 endpoint](http://127.0.0.1:24050/json/v2).

## Credits

The local [Manrope](https://fonts.google.com/specimen/Manrope) font includes its [SIL Open Font License](Manrope-OFL.txt).
