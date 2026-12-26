# Exchequer documentation website

## Problem
- Engineers integrating a self-hosted Exchequer (Organization engineers and the pricing and invoicing system team) have no usable documentation. `apps/docs` is a Docusaurus shell with a placeholder intro and one orphaned page (`docs/category-balances.md`, not in the sidebar).
- Today they read `CONTEXT.md`, internal product notes in `apps/api/docs/product/`, the runtime Swagger UI at `/docs`, and source code.
- The runtime OpenAPI document is thin: most schemas are inlined without names, there are no examples, errors are typed `application/json`, and the only server is `http://localhost:3000`.

## Scope
**In scope**
- Rebuild `apps/docs` on Astro Starlight; render the API reference with Scalar.
- Concepts, Quickstart (self-hosted setup and JWT minting), API authentication/conventions/errors, four guides (Transactions, Categories and balances, Settlements, Balance Monitors), four Cookbook use cases (digital wallet, brokerage omnibus, marketplace payouts, usage credits).
- OpenAPI contract improvements in `apps/api`: schema identifiers, descriptions, request/response/error examples on every operation, `application/problem+json` errors, `{baseUrl}` server variable.
- Committed `apps/api/openapi.json`, generator script, and tests guarding staleness, example coverage and example validity.
- Cloudflare Pages deployment via GitHub Actions (production on `main`, previews on pull requests).
- Repository tooling and standards updated from Docusaurus to Starlight.

**Out of scope**
- Ledger Account Statements (removed from the API by `exchequerio-lws`).
- Point-in-time balances and entry-range reads (`exchequerio-ieh`, not built).
- Closed Accounts (defined in CONTEXT.md, not implemented).
- Self-hosting operations guide (configuration reference, worker operations, monitor job CLI, observability, production deployment).
- Versioned docs, `llms.txt`, a blog, publishing `docs/blog/*` posts.
- Pricing, invoicing, statements, identity providers (outside the Ledger).
- Automated execution of guide or Cookbook examples.

## User Stories
"Integrator" = an engineer building on a self-hosted Exchequer, including the pricing and invoicing system team.

**US-1 Understand the model — must.** As an integrator, I want concept pages in the Ledger's terms, so that I model my use case correctly before calling the API.
- Given CONTEXT.md, when I read Concepts, then I find pages for Ledgers and Assets (Amounts, Minor Units), Accounts and Normal Balance, Transactions and Entries, Balances (Posted, Pending, Available), Categories and Positions, Settlements, and Balance Monitors, using CONTEXT.md terms and capitalization.
- Given a concept with an API, when I finish the page, then it links to the matching guide and reference section.

**US-2 Quickstart — must.** As an integrator, I want to go from a fresh clone to a balance read, so that I see the Ledger work end to end.
- Given Docker and the repository, when I follow the Quickstart, then I start the stack with Docker Compose, run migrations, set a strong `JWT_SECRET`, mint a `super_admin` JWT and create an Organization, mint an `org_admin` JWT for that Organization, create an Asset, a Ledger and two Accounts, post a Transaction, and read both Account balances.
- Every command and request has been run against the current code; responses shown are real output with identifiers replaced by placeholders.

**US-3 API conventions and errors — must.** As an integrator, I want one place for the rules that apply to every request, so that my client handles them consistently.
- Authentication page: JWT claims (`sub` = Organization TypeID, `scope[0]` = role), roles, permission string format, 401/403 behavior.
- Conventions page: TypeID prefixes, Amounts as signed decimal Minor Unit strings, RFC 3339 timestamps with a timezone, string-valued metadata, offset pagination returning bare arrays, `idempotency-key` on Transaction and Settlement writes (15-minute window; replays return current state; request body is not compared), rate-limit headers and 429, 503 load shedding, 201 with `location`.
- Errors page: every `type` code with status, `retryable`, and how to handle retryable vs non-retryable 409.

**US-4 Guides — must.** As an integrator, I want task guides per area, so that I can carry out real workflows.
- Transactions: create Pending or Posted, replace, post, void; multi-Asset balancing; no reversal of Posted Transactions (corrections are new Transactions).
- Categories and balances: create, link Accounts, nest Categories, read balances, cycle and retry behavior. Replaces the current Category balances page.
- Settlements: automatic vs drafting selection, netting, `allowEitherDirection`, lifecycle, voiding.
- Balance Monitors: alert conditions, crossing semantics and baselines, webhook payload, Standard Webhooks signature verification, retries.
- Each guide uses real request and response bodies and links to the reference.

**US-5 API reference — must.** As an integrator, I want a complete reference, so that I can look up any endpoint.
- Given the site, when I open `/reference`, then Scalar renders `openapi.json`, and every operation has a description, a request example where it has a body, and success and error response examples.
- Error responses are declared and served as `application/problem+json`.
- The server is `{baseUrl}`, defaulting to `http://localhost:3000`, shown in the reference. The reference is read-only: Try it is hidden until the API supports CORS.

**US-6 Spec stays accurate — must.** As a maintainer, I want CI to catch reference drift, so that the published reference matches the code.
- Given an API change without `pnpm --filter=@exchequerio/api openapi:gen`, when `pnpm run ci` runs, then a test fails and names that command.
- Given an operation without a description or required examples, when tests run, then a test fails.
- Given an example that no longer decodes against its schema, when tests run, then a test fails.

**US-7 Cookbook — should.** As an integrator, I want worked use cases, so that I can adapt a proven chart of Accounts.
- Digital wallet, brokerage omnibus, marketplace payouts, usage credits. Each shows Accounts with Normal Balances, Categories, each money movement as a Transaction with Entries, and balance reads, using Ledger primitives only.
- Each states what lives outside the Ledger (pricing, invoicing, External Parties).

**US-8 Published site — must (previews: should).** As an integrator, I want the docs at docs.exchequer.io, so that I can read them without building them.
- A merge to `main` that passes CI deploys to Cloudflare Pages; pull requests get a preview URL.
- The site has search (Pagefind, built into Starlight) and the build fails on broken internal links.

## Constraints
- Delivered as stacked pull requests: (1) API contract, (2) site platform, (3) concepts, Quickstart, authentication, conventions, errors, (4) guides, (5) Cookbook.
- Exchequer is self-hosted; there is no hosted API URL and no token-issuing endpoint.
- Exactly two API behavior changes are permitted (see API Design). Any other change discovered during implementation stops the work for a split.
- Documentation uses CONTEXT.md terms and capitalization and documents public behavior only (`exchequer-standards` documentation reference).
- Node 24, pnpm 11.18.0, Turborepo, oxlint/oxfmt; Effect `4.0.0-rc.112` in `apps/api`.
- Cloudflare project creation and DNS for docs.exchequer.io are manual steps performed by the maintainer.

## Context
| Concern | Existing solution | Decision | Current requirement |
|---|---|---|---|
| Site framework | Docusaurus 3.10 shell in `apps/docs` (~5 files, missing favicon) | delete → new Starlight app in `apps/docs` | US-1–US-8 site |
| OpenAPI document | `OpenApi.fromApi(LedgerApi)`; served at `/docs/json` (`server.ts:295-298`); `api.ts` imports are side-effect free | reuse; new `openApiDocument()` + `openapi:gen` | US-5, US-6 |
| Staleness check | Route tests call `fromApi`; no whole-document test; CI runs `pnpm run ci` | new Vitest test in `apps/api` | US-6 |
| Reference rendering | Runtime `HttpApiSwagger` only; no renderer dependency | new Scalar page | US-5 |
| Schema annotations | Summaries and operationIds via `operation()` (`ApiContract.ts:157-160`); group tags; bearer security; 3 schema identifiers; no examples | modify | US-5 |
| Error media type | Problem schemas in `ApiContract.ts:23-35,127-155` default to `application/json`; `HttpApiSchema.asJson({ contentType })` available | modify | US-5 |
| Server entry | `api.ts:78-84` localhost only; server `variables` supported | modify | US-5 |
| Auth facts | `auth.ts`: HS256 secret, `sub` Organization TypeID, `scope[0]` role, permissions `resource[:sub]:action` | reuse as source | US-2, US-3 |
| Conventions facts | `lib/errors.ts`, `lib/ListQuery.ts`, `lib/ids.ts`, `lib/amounts.ts`, `lib/schema.ts`, `lib/IdempotencyService.ts`, `lib/RateLimit.ts`, `lib/LoadShedding.ts` | reuse as source | US-3 |
| Transactions, Settlements, Monitors facts | Domain modules under `apps/api/src/domains/ledgers/` | reuse as source | US-4 |
| Category balances page | `apps/docs/docs/category-balances.md` (public quality) | modify (port) | US-4 |
| Monitor docs | `apps/api/docs/product/balance-monitors.md` API and webhook sections | reuse (port public sections) | US-4 |
| Concepts | `CONTEXT.md`, `apps/api/docs/product/erd.md` | reuse as source | US-1, US-7 |
| Local stack | `docker-compose.yml` (`infra`, `api` profiles), `apps/api/Dockerfile`, `.env.example` | reuse | US-2 |
| Deploy | One `.github/workflows/ci.yml`, no deploy, no Wrangler config | new | US-8 |
| Standards | `exchequer-standards` SKILL.md and `references/documentation.md`, AGENTS.md map name Docusaurus | modify | Keep standards accurate |

Gotchas the docs must state as current behavior: offset pagination with bare arrays; idempotency only on Transactions and Settlements, 15-minute window, no body fingerprint; self-minted JWTs, only `scope[0]` counts; no reversal endpoint; External Reference only on Settlements (use metadata elsewhere); negative balances allowed; Balance Monitors are Account-only and webhook-only; `exchequerio-zkr` (unset `JWT_SECRET` may accept unsigned tokens) — the Quickstart sets a strong secret and warns.

## Architecture
Four units, each with one job.

### 1. OpenAPI contract (`apps/api`, modify)
Job: make `LedgerApi` produce a complete, accurate OpenAPI document, and guard it.
- Annotations: schema `identifier`s for request and response bodies; field descriptions; `examples` on every request body, success response and error response, written beside each `*Schema.ts` / `*Api.ts`; shared examples on TypeID, Amount, timestamp, Asset Code, metadata and problem schemas in `lib/`.
- Problem+json: error schemas in `lib/ApiContract.ts` use `HttpApiSchema.asJson({ contentType: "application/problem+json" })`; problem rendering in `lib/errors.ts` and the global router middleware emit the same header for every problem, including 500 defects, unknown-route 404s, 429 and load-shedding 503.
- Server: `api.ts` declares `{ url: "{baseUrl}", variables: { baseUrl: { default: "http://localhost:3000" } } }`.
- Generator: `src/openapi/document.ts` exports pure `openApiDocument(): string` — `OpenApi.fromApi(LedgerApi)` serialized deterministically (2-space indent, trailing newline). `scripts/openapi-gen.ts`, run by `tsx` as `openapi:gen`, writes committed `apps/api/openapi.json`. The file is excluded from oxfmt.
- Test seam `OpenApiDocument.test.ts`: (a) `openApiDocument()` equals the committed file, else fail with the regeneration command; (b) every operation has a description and examples for each body and response; (c) every annotated example decodes against its schema, found by reflecting over `LedgerApi` endpoints. `ServerRoutes.test.ts` asserts the problem+json `Content-Type` on representative errors.

### 2. Starlight site (`apps/docs`, delete and replace)
Job: render content and the reference as a static site.
- `astro.config.mjs` with Starlight and `starlight-links-validator` (build fails on broken internal links); sidebar groups Get started, Concepts, Guides, API, Cookbook.
- Content in `src/content/docs/**` as Markdown; MDX only where a component is needed.
- Reference: standalone `src/pages/reference.astro` outside the Starlight layout, using `@scalar/astro`, loading `/openapi.json`.
- Spec intake: `predev`/`prebuild` copies `../api/openapi.json` to `public/openapi.json` (gitignored; also a download). Turborepo `docs#build` lists `../api/openapi.json` as an input. No workspace dependency on the API package, so the docs build never compiles the API.
- Checks: `astro check` (types), `oxlint` on `src`, `oxfmt` on `src` and content.
- Test seam: `pnpm --filter=@exchequerio/docs build` (link validation and type checks); there is no runtime logic to unit test.

### 3. Deploy (`.github/workflows`, new)
Job: publish the built site.
- A step in the ci job runs after `pnpm run ci` passes and runs `wrangler pages deploy apps/docs/dist`: production for pushes to `main`, a preview branch for pull requests.
- Uses `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; skipped when secrets are unavailable (fork pull requests).

### 4. Tooling and standards (modify)
- `turbo.json` outputs `.docusaurus/**` → `dist/**`; `apps/docs` scripts and dependencies; lockfile drops Docusaurus.
- `exchequer-standards` `SKILL.md` and `references/documentation.md` (framework, content path, validation commands), and the AGENTS.md repository map, name Starlight.
- Site links to `https://github.com/martinffx/exchequerio`.

### Content accuracy
- Quickstart, guide and Cookbook requests are run by hand against `pnpm run dev:api`; each pull request records that they were.
- Quickstart JWT minting uses a `node -e` snippet with `node:crypto` HMAC-SHA256; no extra dependency.
- Domain logic stays in `apps/api`; the site has none. Untrusted input is not parsed by the site.

## API Design
Exactly two listed behavior changes:
1. **Error `Content-Type`**: `application/json` → `application/problem+json` for every problem body (400 decode errors, 401/403, 404 including unknown routes, 409, 429, 500 defects, 503 including load shedding). Bodies, status codes, `retry-after` and rate-limit headers are unchanged. Clients that check for exactly `application/json` observe the change.
2. **OpenAPI document** (served at `/docs/json`, identical to the committed file): named components, operation descriptions, request/response/error examples, problem+json error media type, `{baseUrl}` server variable. Swagger UI at `/docs` keeps working.

Unchanged: routes, request and response bodies, status codes, identifiers, authentication, rate limiting, idempotency, persistence, time handling.

## Data Model
No schema changes and no migrations.

Site information architecture (public URL contract):

| Section | Pages (slug) | Primary sources |
|---|---|---|
| Get started | `/` Overview · `/quickstart/` | CONTEXT.md, docker-compose.yml, auth.ts |
| Concepts | `/concepts/ledgers-and-assets/` · `/concepts/accounts/` · `/concepts/transactions/` · `/concepts/balances/` · `/concepts/categories/` · `/concepts/settlements/` · `/concepts/balance-monitors/` | CONTEXT.md, erd.md |
| Guides | `/guides/post-transactions/` · `/guides/category-balances/` · `/guides/settle-accounts/` · `/guides/monitor-balances/` | domain modules, product docs, existing Category balances page |
| API | `/api/authentication/` · `/api/conventions/` · `/api/errors/` · `/reference` · `/openapi.json` | auth.ts, lib/, ApiContract.ts |
| Cookbook | `/cookbook/digital-wallet/` · `/cookbook/brokerage-omnibus/` · `/cookbook/marketplace-payouts/` · `/cookbook/usage-credits/` | CONTEXT.md, docs/blog/scaling-psp-ledger.md |

Concept pages define terms and link to guides; guides show requests and link to `/reference` anchors; Cookbook pages link to concepts rather than repeating them.

## Trade-offs
- **Starlight + Scalar** over Docusaurus, Fumadocs or Mintlify: fast content-first static site for Cloudflare Pages, everything in the repository, avoids the Docusaurus 4 migration; the existing shell is small. Cost: Astro joins the monorepo, and Scalar's reference is a separate page outside the Starlight sidebar and Pagefind search (mitigated by guide links to `/reference` anchors). `starlight-openapi` per-operation pages were rejected in favor of Scalar's single-page reference.
- **Committed spec + test** over generating at build: API contract changes appear in pull request diffs. Cost: maintainers run `openapi:gen`; the failing test names the command.
- **Examples on every operation**: most useful reference, largest upkeep. The decode test proves shape, not meaning — a valid but wrong example (unbalanced Entries, mismatched Asset) needs review.
- **problem+json**: RFC 9457 error contract; the only runtime change in the stack; may affect clients that check `Content-Type` exactly.
- **Hand-verified guide and Cookbook examples**: can drift between releases; automated execution was rejected as too much coupling.
- **Documenting current gaps as-is**: pages on pagination, idempotency and balances need updates when `exchequerio-ieh` lands.
- **Four Cookbook pages**: the largest content cost; last in the stack so it blocks nothing.

## Open Questions
None blocking. Resolved:
- Cloudflare Pages project, account and docs.exchequer.io DNS are manual maintainer steps; the workflow reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Docs ship before `exchequerio-zkr` is fixed; the Quickstart sets a strong `JWT_SECRET` and warns about unset secrets.
- The site links to `github.com/martinffx/exchequerio`.
