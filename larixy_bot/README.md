# Larixy community bot (TypeScript)

The official Larixy community bot, rewritten in TypeScript on top of
[`@larixy/sdk`](../packages/sdk). It is a 1:1 port of the Python v2
bot (welcomes, autorole, moderation with warnings, event logs,
reaction roles, polls, suggestions, levels/XP with level roles,
custom commands and automod), with per-guild configuration and
Spanish/English strings. The hand-rolled gateway/REST client of the
Python bot is gone: the SDK's client, entity cache, permission
bitfield and rate-limit-aware REST replace it.

The SQLite schema is byte-compatible with the Python bot's, so a
database file can move between the two implementations.

## Configuration

Environment variables (a simple `.env` next to `src/main.ts` is also
read, like the Python bot's):

| Variable | Meaning |
| --- | --- |
| `LARIXY_BOT_TOKEN` | The bot token (required). |
| `LARIXY_INSTANCE_URL` | Instance origin (default `https://larixy.xyz`). |
| `LARIXY_BOT_DB` | SQLite path (default `bot-ts.db` next to the entry point). |
| `LARIXY_BOT_SHADOW` | `1` (default): shadow mode — every outbound effect is logged instead of executed. `0`: run live. |

## Running

```sh
pnpm --filter larixy_bot start   # tsx src/main.ts, like larixy_api
pnpm --filter larixy_bot test
pnpm --filter larixy_bot typecheck
```

Requires Node ≥ 22 (global `WebSocket` for the gateway and the
built-in `node:sqlite` driver; no native dependencies).

## Shadow (canary) deployment

The TypeScript bot deploys next to the Python bot, never instead of
it, until a later release promotes it:

- Its own PM2 process and its own database file (`bot-ts.db`), so
  the Python bot's state is untouched.
- Shadow mode is the default: it connects, processes every event
  with the full logic and logs each effect it *would* perform
  (`[shadow] would sendMessage …`), while reads (guilds, members,
  roles) run for real against the instance.
- Flipping `LARIXY_BOT_SHADOW=0` is the only step that makes it
  live; do that only once the Python bot is stopped for the same
  account, or both will answer every command.
