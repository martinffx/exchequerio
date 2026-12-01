# Load Testing with k6

A k6 suite that does not depend on any infrastructure provider. It measures how many Posted Transactions per second a deployed Ledger API sustains, finds the right PostgreSQL pool size per process, and proves the Ledger stayed correct under load.

## Problem

- The existing benchmarks (`apps/api/test/bench/*.bench.ts`) run autocannon against an in-process server and a Testcontainers PostgreSQL on localhost. They show contention behaviour, not what a deployment sustains.
- An operator deploying the Ledger has no repeatable way to find (a) the sustained Posted Transactions/sec within an SLO, (b) the per-process `DATABASE_POOL_MAX` past which throughput stops rising, or (c) whether the Ledger is still correct after heavy load.
- This repository is public. Hostnames, provider choices, secrets and results for any real deployment must stay outside it.

## Scope

- **In scope:**
  - A new `apps/loadtest` workspace: token bootstrap, k6 workload scenarios, run profiles, SLO thresholds, a run summary and an invariant check run after k6 finishes.
  - Vitest unit tests for the suite's pure modules.
  - Lint, format and type checks in `pnpm run check`.
- **Out of scope:**
  - Sweep orchestration and reconfiguring the target. Changing `DATABASE_POOL_MAX` or instance counts between runs belongs to whoever operates the deployment.
  - Running the suite against a target in CI.
  - Multiple Organizations, and testing the rate limiter or tenant isolation.
  - Direct database checks.
  - Load on the worker. No Balance Monitors are created, so no jobs are published.
  - Any Ledger API change. The prerequisites below are separate Inline Plans.

## User Stories

- **US-1 (must):** As an operator, I want to point the suite at any deployment using only environment variables, so that nothing about my infrastructure lives in this repository.
  - Given `LOADTEST_TARGET_URL` and `JWT_SECRET`, when I run `token`, then an Organization is created and a gitignored `run.json` holds the target URL, the Organization id and an Organization-scoped token.
  - Given an empty `JWT_SECRET`, when I run `token`, then it exits non-zero without signing anything.
- **US-2 (must):** As an operator, I want a mixed workload at a controlled arrival rate, so that I can find sustained Posted Transactions/sec.
  - Given `LOADTEST_PROFILE` of `smoke`, `sweep` or `autoscale`, when k6 runs:
    - `setup()` first creates a fresh Asset, a Ledger, N cold Ledger Accounts and 2 hot Ledger Accounts.
    - Traffic is then about 80% Ledger Transactions created with `status: "posted"` between two random distinct cold accounts, and about 20% reads.
    - The arrival rate steps up through the profile's levels, holding each for 5 minutes.
- **US-3 (must):** As an operator, I want a run to fail when it misses the SLO, so that "sustained" has a clear definition.
  - Given a run, when create p99 is ≥ 500 ms, or the unexpected-error rate is ≥ 0.1%, or any 5xx response occurs, then k6 exits non-zero.
  - Expected replay 409s and optimistic-lock 409s are counted separately, not as unexpected errors.
- **US-4 (must):** As an operator, I want proof that the Ledger stayed correct under load, so that a throughput number never hides corruption.
  - Given a completed k6 run, when `verify` reads back every Ledger Transaction in the run's Ledger through the API, then all of these hold:
    - each Ledger Account's Posted Balance debits and credits equal the sum of its Ledger Entries;
    - Σ debits = Σ credits across the Ledger;
    - no idempotency key appears on more than one Ledger Transaction;
    - every Ledger Transaction in the run's Ledger carries `metadata.loadtestKey`;
    - the number of Ledger Transactions is at least k6's confirmed creates and at most confirmed plus uncertain creates.
  - Any violation is printed, and `verify` exits non-zero.
- **US-5 (must):** As an operator, I want idempotent retries exercised under load, so that client retries are proven safe.
  - About 2% of creates replay a recent key.
    - A sequential replay (after the original completed) returns 201 with the same body.
    - A concurrent replay returns the same body or a 409 `IdempotencyPending`.
- **US-6 (should):** As an operator, I want a hot-account scenario, so that I know the optimistic-lock ceiling.
  - Given `LOADTEST_SCENARIO=hot`, then every created Ledger Transaction touches a hot Ledger Account, and the run reports the 409 rate left after the API's internal retries.
- **US-7 (should):** As an operator, I want a JSON and text summary for each run, so that I can file results in my own private repository.
  - `handleSummary` writes both to `results/` (gitignored). Each summary is tagged with the profile, the scenario and a free-text `LOADTEST_LABEL` (e.g. `pool=20`).

## Constraints

- **Open repository.** No hostnames, provider or product names, secrets or deployment results anywhere in `apps/loadtest`. The target comes only from environment variables and gitignored files.
- **Domain language** (CONTEXT.md):
  - The units are Ledger Transaction, Ledger Entry, Ledger Account, Organization, Asset and Normal Balance.
  - A Ledger Transaction created with `status: "posted"` is a Posted Transaction.
  - Never call entries "postings". The headline metric is **Posted Transactions/sec**.
- **k6 runtime.** k6 runs JavaScript in its own engine (goja), not Node. Scripts under `src/k6` may import only k6 modules and `src/core`; they cannot use Node APIs or npm runtime dependencies. k6 runs TypeScript directly.
- **Load box.** It needs Node 24, pnpm, a checkout of this repository and the k6 binary. `token` and `verify` run in Node through tsx.
- **Target configuration.** For the measurement to reflect the Ledger rather than the limiter, the operator sets `RATE_LIMIT_MAX` very high on the target. The limiter and Valkey stay in the request path.
- **Measure first.** Performance changes suggested by this work stay candidates until a run measures them as a bottleneck. For example, batching the per-account UPDATEs in a create, which takes about 7 PostgreSQL round trips plus 1–3 Valkey calls today. Offset pagination performance is not revisited unless a measured list-endpoint p99 exceeds 500 ms.

## Context

### Prerequisites (separate Inline Plans, not designed here)

1. **`DATABASE_POOL_MAX`:** read per process and applied as `pg` `Pool({ max })`, default 10 (today's `pg` default). Pool size is tuned per node.
2. **Remove the `offset` maximum** (`maximum: 10_000`) in `apps/api/src/lib/ListQuery.ts`. `verify` depends on it to read back runs larger than ~10,100 Ledger Transactions.
3. **The idempotency Valkey client reconnects.** Today `apps/api/src/db/valkey.ts:42` sets `retryStrategy: () => undefined`, so the client stays dead after any connection drop.
4. **Published image and migrations.**
   - CI publishes a public `linux/amd64` image of `apps/api/Dockerfile` to GHCR, tagged by commit SHA. The worker uses the same image with `node dist/worker.mjs`.
   - A `dist/migrate.mjs` entrypoint applies `apps/api/migrations` using drizzle-orm's runtime migrator, with the migrations shipped in the image. (`drizzle-kit` is a devDependency and is not in the image.)
5. **The API reads `PORT`** (default 3000) through `Config`. Today `apps/api/src/index.ts:14` hard-codes `port: 3000`. The worker starts no HTTP server, so a deployment that requires a listening port must account for it.

### Research

| Concern                   | Existing solution                                                                                                                                                                                                                                   | Decision                                    | Current requirement  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------- |
| Base path                 | All routes under `/api` (`apps/api/src/api.ts`, `.prefix("/api")`); `GET /health` outside it, no auth                                                                                                                                               | reuse                                       | One target URL       |
| Token claims              | `{ sub: "org_…", scope: [role] }`; only `scope[0]` is used; fast-jwt `createSigner({ key: JWT_SECRET })`; no `exp` required (`apps/api/src/auth.ts:104-132`)                                                                                        | reuse (claims replicated in `token`)        | US-1                 |
| Organization bootstrap    | `POST /api/organizations/` needs `organization:write`, which only `super_admin` has (`OrganizationRoutes.ts:42`)                                                                                                                                    | reuse                                       | US-1                 |
| Seeding                   | Asset (`code`, `name`, `minorUnitExponent`), Ledger (`name`), Account (`name`, `normalBalance`, `assetId`) creatable with `org_user` or higher                                                                                                      | reuse                                       | US-2                 |
| Create Ledger Transaction | `POST /api/ledgers/{id}/transactions/`; `status: "pending" \| "posted"`; `ledgerEntries` 2–200; `amount` a positive decimal string; `metadata` `Record<string,string>`; `idempotency-key` header required; 201 (`LedgerTransactionSchema.ts:21-47`) | reuse                                       | US-2, US-5           |
| Idempotency replay        | Completed key → 201 with the same body. In flight → polls 125 ms × 3, then 409 `IdempotencyPending`, `retryable`, `retry-after: 1`, and the pending 409 does not release the claim (`IdempotencyService.ts:14-60`)                                  | reuse                                       | US-5                 |
| Optimistic lock           | Version conflicts are retried inside the service (exponential backoff with jitter starting at 50 ms, ≤ 40 retries, 2 s budget), then a `retryable` 409 (`LedgerTransactionService.ts:57-117`)                                                       | reuse                                       | US-3, US-6           |
| Account balances          | `balances[]` of `{ balanceType: pending \| posted \| availableBalance, debits, credits, amount }`, all signed int64 decimal strings (`AccountSchema.ts:35-40`)                                                                                      | reuse                                       | US-4                 |
| Transaction read-back     | `GET …/transactions/{id}` includes `ledgerEntries`. The list omits them and is offset-paged, `limit` ≤ 100, ordered `created DESC, id DESC`                                                                                                         | reuse (prerequisite 2)                      | US-4                 |
| Errors                    | Problem details: `type`, `status`, `detail`, `retryable`, `traceId` (`lib/ApiContract.ts:76-156`)                                                                                                                                                   | reuse                                       | US-3                 |
| Load shedding             | 503 `SERVICE_UNAVAILABLE` with `retry-after: 50` (`lib/LoadShedding.ts`)                                                                                                                                                                            | reuse                                       | US-3 (counts as 5xx) |
| Lint boundaries           | `.oxlintrc.json` sets `boundaries/no-unknown-files` to error; only `apps/docs/**` is overridden                                                                                                                                                     | modify (add an `apps/loadtest/**` override) | `pnpm run check`     |
| Load tool                 | autocannon benches in `apps/api/test/bench` (kept as the local, infrastructure-free signal)                                                                                                                                                         | new (`apps/loadtest`)                       | Deployed capacity    |

### Known API gap (out of scope)

Reusing an idempotency key with a different body is not detected. The API returns the original Ledger Transaction and ignores the new body. The suite never sends that case. It is a separate bug.

## Architecture

```
apps/loadtest/
  src/core/        pure TypeScript, no k6 or Node imports; unit-tested with Vitest
    profiles.ts    profile name + env → k6 scenarios and thresholds
    files.ts       RunFile and ResultsFile shapes, parsers and serializers shared by token, k6 and verify
    workload.ts    random source → next action (create | read | replay-seq | replay-pair) + account pair or target
    classify.ts    (status, has retry-after, context) → ok | replay-409 | lock-409 | transport | unexpected | 5xx; settleKey → confirmed | uncertain | none
    invariants.ts  folded totals (balances, entry sums, keys, counts) → Violation[]
  src/k6/
    main.ts        options from profiles; setup() seeds a fresh Ledger; default function drives workload; handleSummary
    client.ts      k6/http calls, idempotency headers, tags and metrics per classify outcome
  src/node/
    token.ts       JWT_SECRET + target → super_admin → Organization → org_admin token → run.json
    verify.ts      run.json + results JSON → read back the run's Ledger through the API → invariants → exit code
```

- **Run flow:** `token`, then `k6 run src/k6/main.ts`, then `verify`. A `run` script chains the three, and the run fails if any step exits non-zero.
- **Where logic lives:** all decisions (mix, classification, thresholds, invariants) sit in `src/core`, which does no I/O. `src/k6` and `src/node` are thin edges that do HTTP calls and file reads and writes.
- **Why the check is not in `teardown()`:**
  - k6 does not reliably fail the exit code on teardown errors, and older releases ignored teardown metrics for thresholds.
  - `teardown()` cannot read metrics, so it could not compare against the count of distinct creates.
  - A separate Node step gives a reliable exit code, has no teardown timeout and can read the summary counters.
- **External seam:** API responses are untrusted input, parsed at the edges (`client.ts`, `verify.ts`) for only the fields used: status, `id`, `balances[]` and `ledgerEntries[]`. Amounts are parsed into `bigint`.
- **Test seams:**
  - Vitest tests cover `invariants`, `classify`, `profiles` and `workload` through their function interfaces. The `test` script is safe for CI because nothing in it needs a target.
  - The edges are proven by a local smoke run (`token` → `smoke` → `verify`) against `pnpm run dev:api`.
- **Tooling:**
  - `package.json` scripts: `token`, `smoke`, `run`, `verify`, `test`, `lint`, `format`, `format:check` and `types`.
  - Lint and format mirror `apps/api` (`oxlint -c ../../.oxlintrc.json`, `oxfmt`).
  - Dependencies: `fast-jwt` and `tsx` for the Node edge, `@types/k6` for type-checking, `vitest` for tests.

## API Design

There are no Ledger API changes in this spec. The contracts below belong to the suite.

### Environment variables

| Variable              | Used by    | Default                                                                    |
| --------------------- | ---------- | -------------------------------------------------------------------------- |
| `LOADTEST_TARGET_URL` | token      | required                                                                   |
| `JWT_SECRET`          | token      | required; empty → exit 1                                                   |
| `LOADTEST_PROFILE`    | k6         | `smoke` (`smoke` \| `sweep` \| `autoscale`)                                |
| `LOADTEST_SCENARIO`   | k6         | `mixed` (`mixed` \| `hot`)                                                 |
| `LOADTEST_ACCOUNTS`   | k6 setup   | `200` cold accounts (plus 2 hot)                                           |
| `LOADTEST_RATES`      | k6         | per-profile steps; comma-separated list of transactions/sec overrides them |
| `LOADTEST_LABEL`      | k6 summary | free text recorded in results                                              |

### Files

- **`run.json`** (gitignored, written by `token`): `{ targetUrl, orgId, token }`.
- **`results/<timestamp>-<profile>-<scenario>.json`** (gitignored, written by `handleSummary`, read by `verify`):

  ```
  { label, profile, scenario, orgId, ledgerId, accountIds: string[],
    confirmedCreates: number,          // keys that got a 201
    uncertainCreates: number,          // keys with no 201 but a transport error, 5xx or pending 409
    levels: { rate, tps, createP99Ms, dropped }[],   // tps counts confirmed creates per level
    unexpectedRate, count5xx, replay409, lock409,
    thresholdsPassed: boolean }
  ```

  `setup()` returns `ledgerId` and `accountIds`, which pass through to `handleSummary`. A matching `.txt` summary is written next to the JSON.

### Request conventions (`client.ts`)

- Every create sends `idempotency-key: <uuid>`, with the same value in `metadata.loadtestKey`.
- Each Ledger Entry has `amount: "1"`. Amounts aren't significant, and 1 keeps the sums trivial. The Asset is referenced by `assetId`.
- Requests are tagged `op` (`create` \| `read` \| `replay`). The `outcome` tag (from `classify`) is on the suite's custom metrics, because k6 cannot tag built-in `http_req_*` samples after the response.
- Thresholds:
  - `http_req_duration{op:create,scenario:<level>}` p(99) < 500 per level (mixed only; hot keeps tracking-only thresholds)
  - `unexpected` rate < 0.001
  - `server_errors` count == 0

### Invariant results (`src/core/invariants.ts`)

```
type Violation =
  | { kind: "account-mismatch"; accountId: string; balanceType: "posted"; field: "debits" | "credits"; expected: bigint; actual: bigint }
  | { kind: "unbalanced-ledger"; debits: bigint; credits: bigint }
  | { kind: "duplicate-key"; key: string; transactionIds: string[] }
  | { kind: "missing-key"; count: number }
  | { kind: "count-mismatch"; min: number; max: number; actual: number };   // confirmed ≤ actual ≤ confirmed + uncertain
```

`verify` prints every Violation, then a final `verify: clean` or `verify: N violations` line, and exits 1 if there is at least one Violation.

## Data Model

None. The suite stores nothing beyond the gitignored `run.json` and `results/` files. Each run seeds a fresh Ledger through the public API.

## Trade-offs

- **Fixed 1-unit amounts** keep the sums trivial. They don't exercise large or varied amounts.
- **A Node `verify` step instead of k6 `teardown()`** adds a step to the run, but gives a reliable exit code and access to the summary counters.
- **One Organization with the limiter raised** measures the Ledger, not tenant isolation.
- **Latency includes the round trip from the load box to the target.** The README tells operators to record the baseline round-trip time and note it in `LOADTEST_LABEL`.
- **Each run seeds a new Ledger, and nothing is cleaned up.** Seeded data accumulates in the target database, which is acceptable for a load-test environment. It also keeps each read-back scoped to one run.
- **Plain k6 rather than a sweep orchestrator or a custom xk6 build.**
  - An orchestrator would drag target reconfiguration into this repository.
  - A custom build would need database credentials on the box and a binary to ship.

## Open Questions

- **Worker load:** should a share of accounts get Balance Monitors so the worker is under load? Not in v1; revisit after the API baseline exists.
- **Idempotency gap:** reusing a key with a different body is not detected. To be filed as a separate bug.
