# NOTES — design decisions, unverified details, parity gaps

This file records what was decided while building the Python SDK, which
API details could not be verified from a primary source, and what remains
to reach full parity with `@larixy/sdk` v1 (TypeScript).

## Sources used

- Public docs, fetched 2026-12-09: `https://docs.larixy.xyz/bots/sdk/`
  and `https://docs.larixy.xyz/bots/your-first-bot/`.
- The TypeScript SDK source in the local repo snapshot
  (`packages/sdk/src`, 43 files: client, cache, entities, rest transport /
  rate-limit / uploads / resources, gateway client, builders, errors,
  generated types).
- The internal Components V2 design analysis (`components-v2/ANALYSIS.md`,
  2026-12-02), which is the design the shipped implementation
  (PRs #115–#122, modal fix PR #126) was built from.
- The verified documentation pass of 2026-12-09 (`docs-update-components/`),
  whose component/interaction/modal facts were traced to the
  implementation at `main` (`a1257cc`). Where the design analysis and
  the implementation disagreed, the implementation won; the
  reconciliation is recorded under "Corrected against the implementation"
  below.

## Design decisions

- **Package shape mirrors the TS subpath exports**: `larixy`,
  `larixy.rest`, `larixy.gateway`, `larixy.types`, `larixy.builders`.
  The top-level package re-exports the common surface so the guide bot
  needs a single import line.
- **Async-first, asyncio only.** No sync facade; the TS SDK is
  promise-based throughout, so an async Python API is the faithful
  mirror. Handlers registered with `@client.on(...)` may be plain
  functions or coroutines; coroutine handlers are awaited by the
  dispatcher.
- **httpx + websockets** (see README for the justification; aiohttp was
  considered and rejected).
- **Snowflakes are `str`, never `int`** — the API treats ids as strings
  and they exceed float precision.
- **REST transport mirrors the TS one**: discovery via
  `GET {origin}/.well-known/larixy` with fallback to `{origin}/api/v1`;
  `Authorization: Bot <token>`; per-bucket request queues keyed like the
  TS `bucket_key()`; 429s absorbed up to 5 retries using the body's
  `retry_after`; global limits pause all queues; 5xx/network retries
  only for idempotent methods (max 2, jittered backoff); non-idempotent
  requests are never retried blindly; `204` maps to `None`.
- **Slowmode is surfaced as a 400** with code `SLOWMODE_RATE_LIMITED`
  and a `retry_after` in the body (`LarixyAPIError.is_slowmode` /
  `.slowmode_retry_after`), not as a 429 — matching the TS SDK and the
  docs.
- **Uploads mirror the TS flow**: plan via
  `POST /channels/{id}/attachments`, PUT single-part or multipart parts
  to presigned URLs, complete via `POST /channels/{id}/attachments/complete`;
  if the plan or send raises `FEATURE_TEMPORARILY_DISABLED`, fall back to
  a direct multipart send (`payload_json` + `files[i]`).
- **Gateway mirrors the TS state machine**: HELLO starts heartbeats;
  resume when a session and sequence exist, otherwise identify; missed
  heartbeat ACK = zombie connection, closed to force a resume; op 7 and
  resumable op 9 restart with resume, non-resumable op 9 clears the
  session; reconnect backoff 1 s base, 30 s cap, small jitter; `connect()`
  resolves on the first READY/RESUMED; the 60 s resume window is honored.
  Identify sends the token **raw** (no `Bot ` prefix) and has **no
  intents field** — Larixy has no gateway intents; event filtering is
  done with `ignored_events`.
- **Permissions**: flag bits copied from the TS `PermissionFlags`,
  including the high bits (USE_EXTERNAL_STICKERS 1<<37,
  MODERATE_MEMBERS 1<<40, CREATE_EXPRESSIONS 1<<43, PIN_MESSAGES 1<<51,
  BYPASS_SLOWMODE 1<<52, UPDATE_RTC_REGION 1<<53,
  VIEW_CHANNEL_MEMBERS 1<<54). `PermissionsBitField` resolves ints,
  decimal strings, flag names, iterables, and other bitfields;
  `serialize()` returns the decimal string, as the API expects.
  Guild/channel permission computation (owner and ADMINISTRATOR
  short-circuits; channel overwrites applied @everyone → roles combined
  → member; overwrite type 0 = role, 1 = member) mirrors the TS logic.
- **Interactions are a first-class entity**, not a raw dict: one-shot
  initial answers (`reply`, `defer`, `defer_update`, `update`,
  `show_modal`/`open_modal`) raise `AlreadyRespondedError` on a second
  call; modal submits expose flattened values via `modal_value()` /
  `modal_values()`; `modal_submit` is emitted both as its own client
  event and through `interaction_create`.
- **Modal layout**: `ModalBuilder.add_text_input()` wraps each text
  input in its own action row, which is the only layout the API
  accepts: a modal's components are 1–5 action rows, each holding
  exactly one text input, and the input itself carries its `label`.
  Builders validate the documented limits locally and raise `ValueError`
  (custom_id 1–100, button label ≤ 80, select 1–25 options with
  label/value/description ≤ 100, select placeholder ≤ 150, modal title
  ≤ 45, text-input label ≤ 45, 1–5 top-level modal components,
  text-input length bounds, placeholder ≤ 100).

## Corrected against the implementation (2026-12-09)

The interaction layer was first built from the internal Components V2
design analysis, because no primary source documented it. The
documentation pass of 2026-12-09 traced every fact to the
implementation at `main` (`a1257cc`); the assumptions that did not
survive that check were corrected as follows:

1. **Component catalog**: the design's Discord-shaped catalog (types
   1–18) is not what the API implements. The real catalog is
   ACTION_ROW 1, BUTTON 2, STRING_SELECT 3, TEXT_INPUT 4,
   TEXT_DISPLAY 10, SEPARATOR 14, CONTAINER 17 — nothing else. The
   entity selects (5–8), `Section` (9), `Thumbnail` (11),
   `MediaGallery` (12), `File` (13) and `Label` (18) entries were
   removed from `ComponentType`, and the `Section`, `Thumbnail` and
   `Label` builders were deleted.
2. **Button styles** are 1–5; there is no premium style 6 (and no
   `sku_id`). `ButtonStyle.PREMIUM` was removed; passing style 6 now
   fails in the enum itself.
3. **Modal wire format**: no `Label` wrapper exists. A modal's
   components are action rows holding exactly one text input each,
   and the input carries its own `label` (≤ 45 chars, now validated).
   Modal submits arrive in the same action-row shape and carry text
   inputs only, so `modal_values()` no longer flattens label wrappers
   or select values.
4. **No 3-second deadline.** The design's ~3 s first-answer rule does
   not exist in the implementation: the only deadline is the
   interaction token's 15-minute lifetime. The docstrings and README
   that repeated the 3 s figure were corrected.
5. **Callback types** are exactly 4 (message), 5 (deferred message),
   6 (deferred update), 7 (update) and 9 (modal). The design's
   PONG (1), autocomplete result (8) and launch activity (12) were
   removed from `InteractionCallbackType`. Interaction types 1, 2
   and 4 are defined but never dispatched (no bot application
   commands yet); only 3 and 5 arrive.
6. **A deferred response (type 5) carries no payload** and cannot
   start out ephemeral. `defer()` no longer accepts an `ephemeral`
   argument and sends no `data` at all.
7. **Interaction routes** are exactly: `POST .../callback`,
   `PATCH .../messages/@original` and `POST .../followups`. The
   design-extrapolated `GET`/`DELETE` on `@original` were removed
   from the resource and the entity (`get_original`/`delete_original`
   are gone). The token remains the only credential on these routes
   (no `Authorization` header), as verified.
8. **Gateway events**: `MODAL_CREATE` and
   `INTERACTION_EPHEMERAL_MESSAGE` were added to the event catalog
   next to `INTERACTION_CREATE`. Both are delivered only to the
   interacting user's own sessions, so a bot sees them through `raw`
   only for its own account.
9. **Interaction errors are string codes**, as the rest of the API:
   `UNKNOWN_INTERACTION` (404), `INTERACTION_ALREADY_RESPONDED`,
   `INTERACTION_NOT_RESPONDED`, `INTERACTION_COMPONENT_NOT_FOUND`,
   `INTERACTION_MODAL_*`, etc. There is no numeric error code;
   `LarixyAPIError.code` already models codes as strings, so no
   change was needed there.
10. **The `larixy:` custom_id prefix** is confirmed server-side: a
    bot or webhook component using it fails with
    `MESSAGE_COMPONENT_CUSTOM_ID_PREFIX_RESERVED`. The SDK documents
    this but still does not hard-block the prefix locally.
11. **Action row rule** now enforced locally, per the verified
    schema: at most 5 components per row, and a string select must
    be the row's only component.

## Remaining gaps vs. the TS SDK

- No OpenAPI-generated types: the TS SDK generates its API types from
  the instance OpenAPI document. The Python package uses hand-written
  resource methods and `dict` payloads with typed wrappers at the entity
  layer. A codegen pass (e.g. from the same OpenAPI document) is the
  main remaining parity item.
- No sharding helpers beyond passing `shard` through identify.
- No voice/WebRTC surface (the TS SDK v1 does not expose one either;
  listed for completeness).
- The gateway and REST layers are covered by offline tests only; they
  have not been run against a live instance from Python yet. First live
  check should be: the ping example, then the components example
  end-to-end (button → modal → submit).
- Not published anywhere: no PyPI release, no GitHub PR. Version is
  0.1.0, matching the TS SDK's `VERSION`.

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
  digging in `raw`. Added `GuildFeature` (the 36 documented feature
  strings, in `larixy.types`, re-exported at top level) and
  `Guild.features` / `has_feature()` / `verified` / `partnered` /
  `discoverable` / `vanity_url_code` / `badge_ids`. Read-only:
  granting features is admin work and applying for verification is a
  user-account flow. Unknown future features pass through as strings.
