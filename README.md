# osu! Chat Queue

Viewers on Twitch and TikTok LIVE can request an osu! beatmap by posting its ID or link in chat. The queue shows the song, difficulty and requester in OBS. When [tosu](https://github.com/tosuapp/tosu) detects that you’ve started playing, it clears requests for that beatmap set.

**[Download osu! Chat Queue for tosu](https://github.com/SpiritYuki/osu-chat-queue/releases/latest/download/osu-chat-queue.zip)** · [Full setup guide](Osu%21%20Chat%20Queue/README.md) · [Releases](https://github.com/SpiritYuki/osu-chat-queue/releases)

## Install

1. Extract the [release ZIP](https://github.com/SpiritYuki/osu-chat-queue/releases/latest/download/osu-chat-queue.zip) into tosu’s `static` directory. Keep `Osu! Chat Queue` and `OsuChatQueueSync` side by side. Only the first folder appears on the dashboard.
2. Start tosu. Open the [dashboard](http://127.0.0.1:24050/), find **osu! Chat Queue by SpiritYuki** and open **Settings**.
3. Connect one or both chats using the table below, then click **Update settings**.
4. Add a **Browser** source in OBS at **480 × 500**. Leave **Local file** unchecked and use the URL below. If you changed tosu’s port, copy the overlay URL from the dashboard.

```text
http://127.0.0.1:24050/Osu!%20Chat%20Queue/
```

| Chat | What to enter in tosu |
| --- | --- |
| Twitch | Your channel name |
| TikTok LIVE via Euler Stream | Your TikTok username and [Euler Stream](https://www.eulerstream.com/) API key |
| TikTok LIVE via Social Stream Ninja | Your private [Chat Dock link](Osu%21%20Chat%20Queue/README.md#tiktok-with-social-stream-ninja). Keep Social Stream Ninja running. |

The Chat Dock link takes priority over Euler. You only need a key for the Euler connection. Keep your key, Dock link and saved tosu settings private.

## Use the queue

Try the [sample preview](http://127.0.0.1:24050/Osu!%20Chat%20Queue/?preview) while tosu is running. It uses example requests and leaves your live queue alone.

- **Request a map** by posting a 5–7 digit ID such as `6030520` or an osu! beatmap link in chat.
- **Open a map** by clicking its ID or title in the dashboard. Supporters can enable osu!direct in Settings.
- **Skip a request** by hovering over it and clicking the small skip icon beside the ID. The Twitch broadcaster can also type `!skip` or `!skip 6030520`.
- **Manage requests** with per-viewer cooldowns, invalid ID checks and a pause switch. Skips and gameplay removals sync across the dashboard and OBS.

See the [overlay guide](Osu%21%20Chat%20Queue/README.md) for settings, troubleshooting and credits.
