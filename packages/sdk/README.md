# @larixy/sdk

The official TypeScript SDK for the Larixy API and gateway — one package
for building bots and integrations, with submodules by import path:

| Import               | Contents                                        |
| -------------------- | ----------------------------------------------- |
| `@larixy/sdk`        | The high-level client                            |
| `@larixy/sdk/rest`   | The rate-limit-aware REST client                 |
| `@larixy/sdk/gateway`| The gateway client (events, resume, heartbeat)   |
| `@larixy/sdk/types`  | API and gateway types                            |
| `@larixy/sdk/builders` | Payload builders and permission helpers        |

Runtime: Node.js >= 20. Versioning is SemVer, independent of the
instance version; compatibility is declared against the API and
gateway versions, not against instance release dates.

The gateway client uses the runtime's global WebSocket when there is
one (Node >= 21, browsers, Bun, Deno). On Node 20, pass any compliant
implementation — the `ws` package is the usual choice:

```ts
import WebSocket from 'ws';
import {GatewayClient} from '@larixy/sdk/gateway';

const gateway = new GatewayClient({
	token,
	webSocket: (url) => new WebSocket(url),
});
```

## Status

Under construction, in phases:

0. **Scaffold** — this package in the workspace, dual ESM/CJS build,
   lint/knip/typecheck wired. (done)
1. **Types** — REST types generated from the served OpenAPI document;
   gateway types handwritten from the gateway docs, with a catalog
   conformance test. (done)
2. **REST** — fetch transport, per-bucket rate-limit queue, typed
   errors, per-resource methods, attachment uploads. (done)
3. **Gateway** — connection state machine, heartbeat/resume/reconnect,
   typed dispatcher, optional cache. (done)
4. **Bot surface** — entities with convenience methods, embed builder,
   permissions bit field, OAuth2 invite helper. (done)
5. **Validation** — the official community bot rewritten on the SDK.
6. **Docs** — a "your first bot" guide and the SDK reference.

## License

Apache-2.0 — a deliberate exception to the repository's AGPL-3.0: an
SDK under the AGPL would force every bot built on it to open its own
source, which would defeat the purpose of an SDK. The exception covers
this package only; everything else in the repository stays AGPL-3.0.
See [LICENSE](./LICENSE).

The package is marked `private` until its first validated release;
publishing starts on GitHub Packages.

## Rich Presence

Bots can publish one activity (V1: playing/listening/watching/
competing, text only) on their session presence. Omitting
`activities` leaves it unchanged; `activities: []` clears it.
Non-fatal rejections arrive as the `presenceError` client event
(`PRESENCE_ERROR` on the gateway client); on `rate_limited` the SDK
waits `retry_after` and sends only the latest requested presence.

```ts
import {ActivityBuilder, Client} from '@larixy/sdk';

const client = new Client({token});
client.on('presenceError', (error) => console.warn(error.code, error.message));
await client.login();
client.setPresence({
	status: 'online',
	activities: [
		ActivityBuilder.playing('Valorant')
			.setDetails('En partida competitiva')
			.setState('En grupo de 3')
			.setStartTimestamp(Date.now())
			.toJSON(),
	],
});
// Later, to clear it: client.setPresence({status: 'online', activities: []});
```
