# sdk-codegen

Generates the REST types of `@larixy/sdk` from a pinned OpenAPI
document — the one the Larixy API serves at `GET /v1/openapi.json`.

```sh
# Refresh the pinned snapshot from a running instance, then regenerate:
curl https://larixy.xyz/api/v1/openapi.json > tools/sdk-codegen/openapi.snapshot.json
node tools/sdk-codegen/generate.mjs
```

Outputs (committed, never edited by hand):

- `packages/sdk/src/types/api.generated.ts` — one exported type per
  component schema. Schemas named `SnowflakeType` /
  `SnowflakeStringType` collapse onto the SDK's branded `Snowflake`:
  identifiers are always handled as strings.
- `packages/sdk/src/types/operations.generated.ts` — per-operation
  `PathParams` / `QueryParams` / `Request` / `Response` types keyed by
  operationId, referencing the component types through the `Api`
  namespace.

The gateway types are NOT generated — no schema package defines
gateway payloads. They are handwritten in
`packages/sdk/src/types/gateway.ts` from the gateway documentation,
and `gateway.test.ts` pins the event catalog to the documented one.

Generator simplifications, on purpose:

- `additionalProperties` next to named properties is ignored; the
  named contract is what SDK users program against.
- Multipart request bodies are typed as `FormData`; the upload flow
  is special-cased by the REST client.
