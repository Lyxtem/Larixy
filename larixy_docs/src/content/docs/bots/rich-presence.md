---
# SPDX-License-Identifier: AGPL-3.0-or-later
title: Rich Presence
description: Publish a bot activity — playing, listening, watching or competing — with details, state and timestamps, and handle PRESENCE_ERROR.
---

Rich Presence lets a **bot** publish one activity on its session presence: "Playing Valorant", "Listening to Spotify", with optional details, state and a timer. It shows in the member list (as the secondary line under the bot's name) and as a card on the bot's profile.

In V1 only bot sessions can publish an activity; user accounts cannot. The activity is per session and ephemeral: it is not stored, disconnecting removes it, and reconnecting does not restore it — publish it again after connecting. Going offline clears it, and invisible hides it like the rest of presence.

:::caution[Compatibility note]
Before Rich Presence V1, the gateway silently discarded the `activities` field: a bot could send it and nothing was published, with no error. It is now validated, broadcast and shown. If your bot already sent `activities`, it starts working — check that the text is what you want users to see.
:::

## Publish an activity

Send `activities` inside a presence update (`PRESENCE_UPDATE`, opcode 3, or the `presence` field of Identify). With the official SDKs:

**TypeScript** ([SDK reference](/bots/sdk/)):

```ts
import {ActivityBuilder, Client} from '@larixy/sdk';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN!});

client.on('presenceError', (error) => {
	console.warn('Presence error:', error.code, error.message);
});

client.on('ready', () => {
	client.setPresence({
		status: 'online',
		activities: [
			ActivityBuilder.playing('Valorant')
				.setDetails('En partida competitiva')
				.setState('En grupo de 3')
				.setStartTimestamp(Date.now())
				.setEndTimestamp(null)
				.toJSON(),
		],
	});
});

await client.login();
```

**Python** ([SDK reference](/bots/sdk-python/)):

```python
import os
import time

from larixy import ActivityBuilder, Client

client = Client(token=os.environ["LARIXY_BOT_TOKEN"])

@client.on("presence_error")
async def on_presence_error(error: dict) -> None:
    print(f"Presence error: {error.get('code')} {error.get('message')}")

@client.on("ready")
async def on_ready(c: Client) -> None:
    c.set_presence({
        "status": "online",
        "activities": [
            ActivityBuilder.playing("Valorant")
            .set_details("En partida competitiva")
            .set_state("En grupo de 3")
            .set_start_timestamp(int(time.time() * 1000))
            .set_end_timestamp(None)
        ],
    })

await client.start()
```

**JavaScript** ([SDK reference](/bots/sdk-javascript/)):

```js
import {ActivityBuilder, Client} from 'larixy';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN});

client.on('presenceError', (error) => {
	console.warn('Presence error:', error.code, error.message);
});

client.on('ready', () => {
	client.setPresence({
		status: 'online',
		activities: [
			ActivityBuilder.playing('Valorant')
				.setDetails('En partida competitiva')
				.setState('En grupo de 3')
				.setStartTimestamp(Date.now())
				.setEndTimestamp(null),
		],
	});
});

await client.login();
```

The builder is optional: plain objects/dicts with the same fields work everywhere. On the wire, the example above is:

```json
{
	"op": 3,
	"d": {
		"status": "online",
		"activities": [
			{
				"type": 0,
				"name": "Valorant",
				"details": "En partida competitiva",
				"state": "En grupo de 3",
				"timestamps": {"start": 1797206400000, "end": null}
			}
		]
	}
}
```

`1797206400000` is 2026-12-14T00:00:00Z in Unix milliseconds; in real code, send the moment the activity actually started (`Date.now()`, `int(time.time() * 1000)`).

## Activity types

| `type` | Meaning | Shown as |
| --- | --- | --- |
| `0` | Playing | "Playing {name}" |
| `2` | Listening | "Listening to {name}" |
| `3` | Watching | "Watching {name}" |
| `5` | Competing | "Competing in {name}" |

There is no "streaming" type (`1`) in V1: it will arrive together with a stream-link field. There is also no custom-status type (`4`): Larixy already has `custom_status` as a separate system (see [Activity vs. custom status](#activity-vs-custom-status)).

## Fields and limits

`activities` is a list with **at most 1 activity** in V1.

| Field | Required | Limits |
| --- | --- | --- |
| `type` | yes | One of `0`, `2`, `3`, `5` |
| `name` | yes | 1–64 characters |
| `details` | no | Up to 128 characters |
| `state` | no | Up to 128 characters |
| `timestamps.start` | no | Unix milliseconds; up to 1 year in the past, up to 5 minutes in the future (clock skew) |
| `timestamps.end` | no | Unix milliseconds or `null` (no end); up to 1 year in the future; must be after `start` when both are set |

Text is plain text: no Markdown, mentions, links or HTML are interpreted, and the app always renders it as text. Leading/trailing spaces are trimmed. **Control characters — including newlines — are rejected**, not silently removed; so are over-long texts (never truncated silently).

### Timestamps and the counter

`timestamps.start` drives the elapsed counter on the profile ("12:34 elapsed"); `timestamps.end` drives the remaining counter. `end: null` means the activity has no known end. An `end` that has already passed is accepted: the activity still publishes and the remaining counter simply stops. A `start` up to 5 minutes in the future is accepted for clock skew, and the counter never shows negative time. Outside the 1-year window, the activity is rejected (see [Errors](#errors)) — a bot showing "active for 10 days" is fine, one showing a start from three years ago is not.

## Updating and clearing

- **Omitting `activities`** in a presence update leaves the session's activity unchanged. Updating only `status` does not clear it.
- **`activities: []` or `activities: null`** clears the activity.
- Publishing again replaces the activity; there is no need to clear first.
- `status` is still required in every `PRESENCE_UPDATE`.

```ts
// Change only the status; the activity stays.
client.setPresence({status: 'idle'});

// Clear the activity.
client.setPresence({status: 'online', activities: []});
```

## Errors

A bad activity never closes the connection and is never dropped silently. The gateway sends a non-fatal dispatch event, `PRESENCE_ERROR`, with this payload:

```json
{"code": "invalid_activity", "message": "...", "applied": true}
```

| `code` | Meaning | `applied` |
| --- | --- | --- |
| `invalid_activity` | `activities` failed validation (type, text, count or timestamps). Only `activities` is rejected; the rest of the update (`status`, `afk`, `custom_status`) is applied. | `true` |
| `not_allowed` | This session cannot publish activities: a user account in V1, or the instance switch is off (see [Self-hosting](#self-hosting)). Only `activities` is rejected; the rest is applied. | `true` |
| `rate_limited` | Presence rate limit exceeded (below). **Nothing** from that update was applied — not the activity, not `status`, not `custom_status`. The payload adds `retry_after` (seconds, float). | `false` |

In the SDKs this arrives as `presenceError` (TypeScript/JavaScript) or `presence_error` (Python) on the client, and as the raw `PRESENCE_ERROR` dispatch on the gateway client. Clients without a handler for it ignore it and keep working.

### Rate limit

Presence updates are limited to **5 `PRESENCE_UPDATE` per 20 seconds per connection**. Exceeding it discards the whole update. If the discarded update included `activities`, you get one `PRESENCE_ERROR` with `code: "rate_limited"` and `retry_after` — at most one such error per window, so a bot in a loop does not amplify traffic. Updates without `activities` that exceed the limit are still discarded silently, as before.

The official SDKs handle this for you: on `rate_limited` they wait `retry_after` and then send **only the latest presence you requested**; intermediate requests made during the wait are dropped inside the SDK, because presence is state, not a message queue. If you use the raw gateway, do the same: do not retry immediately, and do not replay every intermediate activity.

## Sharding

A sharded bot has one session per shard, and each session can publish its own activity — but the bot shows **one single activity, the most recently published one, the same in every guild**. There is no per-guild activity in V1. If the winning session clears its activity or disconnects, the next most recent one is promoted.

So publish **the same activity on every shard, with the same `timestamps.start`**. If each shard uses a different `start`, or one shard reconnects and republishes, the visible counter can jump when the winning session changes.

## Unknown fields are ignored

Fields V1 does not know — `application_id`, `assets`, `buttons`, and anything else — are **ignored**: they do not cause an error, and they are not stored or broadcast. A bot already sending V2-shaped activities works in V1 showing its text activity. V1 has no `application_id`, no images and no buttons; those arrive in V2 together with application assets in the developer portal.

## Activity vs. custom status

They are separate systems and can coexist:

- In the **member list** there is one secondary line: the activity wins; without an activity, `custom_status` shows.
- On the **profile**, both show: `custom_status` near the name and the activity card below it, with `details`, `state` and the counter.

Use `custom_status` for a persistent personal line and the activity for what the bot is doing right now.

## Self-hosting

Instance operators can disable activity publishing with the gateway switch `LARIXY_GATEWAY_RICH_PRESENCE_ENABLED`. It is **enabled by default**; set it to `false` to reject publishing (bots then receive `PRESENCE_ERROR` with `code: "not_allowed"` and the rest of their presence keeps working). The app needs no change either way: with the switch off it simply receives no activities.
