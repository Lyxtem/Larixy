# NOTES — design decisions and assumptions

This package is a plain-JavaScript port of the TypeScript SDK (`@larixy/sdk` v1), built from the public developer docs (https://docs.larixy.xyz/bots/sdk/ and /bots/your-first-bot/) and the TS SDK's behavior. Where the docs do not cover something, the choice is recorded here rather than silently invented.

## Design decisions

- **Plain ESM, zero dependencies, zero build step.** Modules mirror the TS SDK's layout (`client`, `rest/`, `gateway/`, `entities/`, `builders/`, `types/`) so the two SDKs stay easy to compare. Types are JSDoc only.
- **Package name `larixy`** (the TS package is `@larixy/sdk`). Subpaths mirror the TS exports map: `.`, `./rest`, `./gateway`, `./builders`, `./types`.
- **User-Agent and gateway identity strings use `larixy-js/0.1.0`** where the TS SDK uses `@larixy/sdk/0.1.0` (`larixy-js 0.1.0` as the identify browser/device). Cosmetic only; servers must not branch on it.
- **Rate limiting, retries, discovery, and gateway session handling are behavior-identical to the TS SDK**: per-bucket serialized queues, 429 absorbed up to 5 times using the body's `retry_after`, global-scope pauses, 5xx/network retries only for idempotent methods (a message send is never blindly retried), gateway URL resolution via `/gateway/bot` with discovery fallback, `?v=1&encoding=json` appended to the gateway URL, resume within 60 s, heartbeat zombie detection, fatal close 4004, session-clearing closes 4007/4009.
- **Interactions are a first-class entity** (`Interaction`, `ModalSubmitInteraction`) with the ergonomic `ephemeral: true` option translated to the EPHEMERAL message flag (1 << 6), a responded/deferred state guard, and value readers (`getTextInputValue`, `textValues`) that flatten the action rows of a modal submit.
- **The client emits `raw` for every gateway dispatch**, including event names the entity layer does not wrap (calls, voice, presence updates, ...). `INTERACTION_CREATE`, `MODAL_CREATE` and `INTERACTION_EPHEMERAL_MESSAGE` are in the local event catalog so `raw` covers them too.

## Corrected against the implementation (2026-12-09)

This package was first built from the internal Components V2 design
analysis (`components-v2/ANALYSIS.md`, 2026-12-02), because the public
docs did not yet document components, modals, or interactions. The
documentation pass of 2026-12-09 traced every fact to the
implementation at `main` (`a1257cc`); the assumptions that did not
survive that check were corrected as follows:

1. **Interaction endpoint paths** are exactly `POST /interactions/{interaction_id}/{interaction_token}/callback`, `PATCH /interactions/{id}/{token}/messages/@original` and `POST /interactions/{id}/{token}/followups`. The design-extrapolated `GET`/`DELETE` on `@original` and the per-follow-up routes (`GET|PATCH|DELETE .../followups/{message_id}`) were removed from the REST resource, along with the entity helpers built on them (`fetchReply`, `deleteReply`).
2. **Callback types** are exactly 4 (message), 5 (deferred message), 6 (deferred update), 7 (update) and 9 (modal). The design's PONG (1) and autocomplete result (8) were removed from `InteractionCallbackTypes`. Interaction types 1, 2 and 4 are defined but never dispatched (no bot application commands yet); only 3 and 5 arrive.
3. **Modal wire format**: there is no Label component (type 18). A modal's components are action rows (type 1), each holding exactly one text input, and the input itself carries its `label` (≤ 45 chars); there is no `description` field on a text input. `TextInputBuilder.setDescription` and `toModalJSON` were removed, `ModalBuilder` now wraps each input in its own action row, and modal submits are read from the same row shape.
4. **Interaction token semantics** verified: valid 15 minutes, and the token alone authenticates the response routes (no `Bot` header) — `rest.interactions` therefore sends `auth: false`, like webhook execution.
5. **No 3-second deadline exists.** The design discussed Discord's 3 s rule; the implementation has none — the only deadline is the 15-minute token lifetime. Nothing in this package raced a timer, and the comments now say so plainly.
6. **Component catalog** is exactly ACTION_ROW 1, BUTTON 2, STRING_SELECT 3, TEXT_INPUT 4, TEXT_DISPLAY 10, SEPARATOR 14, CONTAINER 17. The design's entity selects (5–8), Section (9), Thumbnail (11), MediaGallery (12), File (13) and Label (18) were removed from `ComponentTypes`; there are no entity selects, so the `Interaction.resolved` getter was removed too, and `isSelectMenu()` now matches type 3 only (`isStringSelect()` added as the alias the TS SDK documents). **Button styles** are 1–5: Premium (6) and `setSKUId` were removed. Verified limits the builders enforce: button label ≤ 80, options ≤ 25, placeholder ≤ 150, custom_id 1–100, classic mode ≤ 5 top-level action rows, ≤ 40 components total, and a string select alone in its action row. The server remains authoritative.
7. **A deferred response (type 5) carries no payload** and cannot start out ephemeral: `deferReply()` no longer accepts an `ephemeral` option and sends `{type: 5}` only.
8. **Gateway events**: `MODAL_CREATE` and `INTERACTION_EPHEMERAL_MESSAGE` were added to the catalog next to `INTERACTION_CREATE`. Both are delivered only to the interacting user's own sessions, so a bot sees them through `raw` only for its own account.
9. **Interaction errors are string codes** (`UNKNOWN_INTERACTION` 404, `INTERACTION_ALREADY_RESPONDED`, `INTERACTION_NOT_RESPONDED`, `INTERACTION_MODAL_*`, ...), like the rest of the API; there is no numeric error code. `LarixyAPIError.code` already models codes as strings, so no change was needed there.
10. **`larixy:` custom_id prefix** is confirmed server-side: a bot or webhook component using it fails with `MESSAGE_COMPONENT_CUSTOM_ID_PREFIX_RESERVED`. The builders do not reject it locally, but bot code must not use it.

## Known gaps vs the TS SDK

- No generated OpenAPI types (by design — JSDoc only) and no typed event payloads.
- Voice, calls, and presence-rich events are delivered through `raw` only; there are no voice helpers in either SDK.
- Application commands (interaction type 2) and autocomplete (type 4) are defined by the API but never dispatched, so there is no command framework or autocomplete helper; if one ever arrives it surfaces through `raw`.

## Re-verified against main d564a6a (2026-12-11)

Commits since the `a1257cc` reconciliation are only PR #130 (docs for
components/interactions/modals), PR #131 (llms.txt generation) and
PR #132 (creator codes). Verify, Partner and components/modals were
already in `a1257cc`. The TypeScript SDK (`packages/sdk`) did not
change in any of the three PRs, and this package's REST route set
still covers every route the TS resources expose; gateway events,
component catalog, callback types and error-code shape are unchanged.

- **Creator codes are not bot surface, deliberately not added.**
  `GET /users/@me/creator-code` and the `creator_code` field of
  `POST /users/@me/premium/polar/checkout` sit behind
  `LoginRequired` + `DefaultUserOnly`, which rejects bot accounts
  (`user.isBot` → access denied). Managing codes is
  `POST /admin/creator-codes*` behind an admin API key + the
  `GIFT_CODES_GENERATE` ACL. An unknown/inactive code at checkout is
  silently ignored, so no new error code reaches bots either.
- **Guild features are now surfaced.** The guild object always
  carries `features`, `badge_ids` and `vanity_url_code`, but neither
  this SDK nor the TS one exposed them, so a bot could not tell a
  verified/partnered/discoverable guild from a plain one without
  digging in `raw`. Added `GuildFeatures` (the 36 documented feature
  strings, in `larixy/types`, re-exported at top level) and
  `guild.features` / `hasFeature()` / `verified` / `partnered` /
  `discoverable` / `vanityUrlCode` / `badgeIds`. Read-only: granting
  features is admin work and applying for verification is a
  user-account flow. Unknown future features pass through as strings.
