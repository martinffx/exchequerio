# Ledger API

The Ledger API lives in `apps/api`. It uses Effect (HttpApi and Schema), Drizzle, and PostgreSQL. Confirm
versions and available commands in `apps/api/package.json` before using framework APIs.

## Layer ownership

Dependencies flow from Routes to Services to Repositories and Entities to PostgreSQL.

| Concern                                                                      | Owner                    |
| ---------------------------------------------------------------------------- | ------------------------ |
| HTTP shape, validation, status, headers, authentication, and OpenAPI         | Routes and Effect Schema |
| Use cases, time, idempotency, retries, and dependencies                      | Services                 |
| SQL, missing rows, transactions, optimistic concurrency, and database errors | Repositories             |
| Representation conversion, domain invariants, and state transitions          | Entities                 |
| Row shape, relationships, and storage constraints                            | Drizzle and PostgreSQL   |

Each domain declares its HTTP contract as one `<X>Api.ts` `HttpApiGroup`, implements handlers in
`<X>Routes.ts` with `HttpApiBuilder.group`, and defines Effect Schema request and response schemas
in `<X>Schema.ts` with `type X = typeof X.Type` aliases. The `Authentication` middleware
authenticates requests, and handlers call `requirePermissions`. Problem errors are Schema error
classes in `lib/errors.ts`, encoded for HttpApi in `lib/ApiContract.ts`. Register every handler with
`runToCompletion` from `@/lib/utils`: a client abort or the drain cap never interrupts it, because
services release idempotency claims and publish after commit, and an interrupted read would cancel
its query through the shared pool. OpenAPI is generated from the API definition at `/docs/json`,
with the UI at `/docs`. The document is also committed as `apps/api/openapi.json` and regenerated
with `pnpm --filter=@exchequerio/api openapi:gen`.

Keep response schemas and response types in the slice's `*Schema.ts` file. Put the transformation on
the entity as `toResponse()` or a specifically named response method when a resource has more than
one representation. Routes call that method; do not create a parallel route-level mapper.

Treat Effect Schema and Drizzle schemas as the canonical transport and row types. Derive types from them;
do not add handwritten mirrors or intermediate option types that merely copy their fields. Entity
`fromRequest` methods receive Schema-valid data and enforce only additional domain invariants.
Entity `fromRow` methods convert real persistence representations, such as UUID strings, JSON,
timestamps, and nullable fields, and enforce only invariants not guaranteed by Drizzle or
PostgreSQL. Entity `toRow` and response methods own the inverse conversions. Resource IDs and their
references use native PostgreSQL `uuid` columns. Persist the existing TypeID UUID with the shared
`encodeUuid()` helper and reconstruct its resource prefix with `TypeID.fromUUID(prefix, value)`
when decoding rows. The helper preserves all 128 bits without imposing UUID-version validation
on canonical TypeIDs. Repository query parameters use UUID strings; domain objects and API
responses retain TypeIDs. Add only the methods a resource needs; the Organization entity is an ownership example, not a required method inventory.
Do not repeat the same validation in routes, entities, repositories, and services.

## Persistence and consistency

Derive row types from the Drizzle schema. Repositories must preserve Organization and Ledger scope
in their queries. Multi-row ledger mutations belong in one PostgreSQL transaction.

Do not weaken optimistic concurrency control. When an update relies on a lock version, include the
expected version in the write predicate, increment it as part of the write, and treat a missing
updated row as a conflict. Preserve existing retry and idempotency behavior when changing a write
path.

Generate migrations from schema changes, review the generated SQL, and keep migrations separate
unless broader scope is requested.

## Asynchronous work

Decide acceptable loss, request blocking, retries, and replay before choosing delivery
infrastructure. Neither an outbox nor best-effort publication is a universal default; choose
the mechanism that satisfies the agreed guarantees.

Capture the data needed to preserve agreed behavior across configuration changes. Keep delivery
retries from repeating committed accounting operations.

Test important failure boundaries early, at the narrowest useful layer: blocked or failed
publication, duplicate delivery, and graceful shutdown where applicable.

## Effect and errors

Use the installed Effect major and copy the nearest approved slice only where it solves the same
problem. Existing code is evidence, not permission to copy ceremony.

- Keep pure, total transformations synchronous. Use Effect-based entity codecs when decoding can
  fail, but do not turn every mapping into an Effect pipeline.
- Add a service only for a real dependency, and add a Layer only to construct that dependency or
  manage its lifetime. Resource repositories and use-case services may follow the established
  `Context.Service` pattern; pure helpers, codecs, mappers, and validators do not become services.
  Do not wrap a service in a parallel interface, tag, factory, or implementation class. Test doubles
  do not justify additional production abstractions.
- Add a tagged error only when a caller handles it differently through HTTP mapping, retry, cleanup,
  or orchestration and no existing error represents that handling. A different message or cause does
  not justify a new error type.
- Do not add decoders or defensive branches for states that Effect Schema, Drizzle, PostgreSQL, or an
  existing domain contract already excludes. Each decoder branch must correspond to a value a real
  producer can supply.

## Luxon timestamps

Enable `Settings.throwOnInvalid` in API startup, tests, and benchmarks, with the matching Luxon
`TSSettings` declaration. Treat domain `DateTime` values as valid. Catch construction failures at
decoding boundaries using `Effect.try` and the existing error types; serialize with `.toISO()`
without repeated validity checks, null guards, or empty-string fallbacks.

## Testing boundaries

Test application behavior at exactly three boundaries:

- **Repositories:** persistence, queries, transactions, concurrency, row decoding, and database
  errors. Use PostgreSQL for database coverage. Migration compatibility checks belong in the
  owning repository suite and may use isolated legacy databases.
- **Services:** business rules and orchestration, with repositories and external dependencies
  stubbed. Exercise entities and shared helpers through the service operations that use them.
- **Routes:** validation, authentication, permissions, serialization, HTTP errors, and request
  lifecycle behavior, with services stubbed, driven through `useTestWebHandlers` from `@/lib/testing`.

Use `*Repo.test.ts`, `*Service.test.ts`, and `*Routes.test.ts` suites. Fixtures may construct domain
objects directly; assertions must exercise the owning boundary. Do not create standalone entity,
helper, Job, migration, or full-stack journey suites, or duplicate the same contract across layers.
A filename change alone does not establish a testing boundary. The telemetry layer, the job-store
adapter and `src/openapi/OpenApiDocument.test.ts` (which guards the committed contract) may have
their own suites, because they are application-shell modules with no owning Repo, Service, or
Routes boundary.

Jobs are thin adapters that call services. Test handler delegation with a stubbed service and test
publication with mocked EffectMQ enqueue operations. Test our retry policy, captured payloads,
failure handling, webhook security, and shutdown draining through services. Do not retest EffectMQ's
queue machinery or introduce repository wrappers solely to test it.

## Validation

Docker must be running: API tests start their own PostgreSQL and Valkey containers.

```bash
pnpm --filter=@exchequerio/api test
pnpm --filter=@exchequerio/api build
pnpm --filter=@exchequerio/api types
```

Read the owning routes, schemas, services, and tests for current resource behavior, and the
[entity relationship diagram](../../../../apps/api/docs/product/erd.md) for persistence work.
