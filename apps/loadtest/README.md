# Exchequer load test

A k6 suite that measures how many Posted Transactions/sec a Ledger API deployment sustains within its SLO, then checks that the Ledger is still correct.

- **SLO:** Ledger Transaction create p99 < 500 ms, unexpected response rate < 0.1%, and no 5xx responses.
- **Correctness:** after the run, `verify` reads the Ledger back and checks that Ledger Entries and Ledger Account balances agree with what the run confirmed.

## Requirements

- Node 26 and pnpm, from this repository checkout.
- [k6](https://k6.io) v1 or later (tested with v2.4.0), on your `PATH`.
- A reachable Ledger API and its `JWT_SECRET`.

## Quick start

```bash
export LOADTEST_TARGET_URL=http://localhost:3000
read -rs JWT_SECRET && export JWT_SECRET

pnpm --filter @exchequerio/loadtest run token    # create an Organization, write run.json
pnpm --filter @exchequerio/loadtest run smoke    # k6 run (honours LOADTEST_PROFILE)
pnpm --filter @exchequerio/loadtest run verify   # check the newest results file
pnpm --filter @exchequerio/loadtest run run      # token, k6, then verify
```

Only `token` (and `run`, which calls it) needs the secret. Run `token` where the secret lives and copy `run.json` (mode 0600) to the load box.

`token`, k6 and `verify` send bearer tokens on every request. Use https for a remote target unless it is loopback or on a trusted private network.

Use `run` explicitly: `pnpm token` without it hits pnpm's built-in command of that name.

`run` stops if `token` fails. Otherwise it always runs `verify` after k6, including after a threshold failure (k6 exit 99), and exits non-zero if either k6 or `verify` failed. If k6 wrote no results file, `verify` fails as stale.

## Environment variables

| Variable                      | Used by | Default                                                        |
| ----------------------------- | ------- | -------------------------------------------------------------- |
| `LOADTEST_TARGET_URL`         | token   | required                                                       |
| `JWT_SECRET`                  | token   | required; empty exits 1                                        |
| `LOADTEST_PROFILE`            | k6      | `smoke` (`smoke`, `sweep` or `autoscale`)                      |
| `LOADTEST_SCENARIO`           | k6      | `mixed` (`mixed` or `hot`)                                     |
| `LOADTEST_ACCOUNTS`           | k6      | `200` cold Ledger Accounts, plus 2 hot                         |
| `LOADTEST_RATES`              | k6      | per-profile levels; comma-separated transactions/sec overrides |
| `LOADTEST_LABEL`              | k6      | free text recorded in the results                              |
| `LOADTEST_VERIFY_CONCURRENCY` | verify  | `32`; anything but a positive integer exits 1                  |

## Profiles

Each level is held for 5 minutes, and the next starts after a 30 s graceful stop. The smoke profile holds its single level for 30 s.

| Profile     | Default levels (transactions/sec) |
| ----------- | --------------------------------- |
| `smoke`     | 5                                 |
| `sweep`     | 25, 50, 100, 200, 400             |
| `autoscale` | 100, 200, 400, 800, 1600          |

Traffic is about 80% Ledger Transactions created as `posted` between two random distinct cold accounts and about 20% reads. The `hot` scenario pairs one of 2 hot accounts with a cold one on every write to exercise optimistic-lock contention. It has no latency threshold. The unexpected-rate and 5xx thresholds still apply, and lock 409s are counted separately. A 409 without `retry-after` is a lock 409 only for creates and concurrent replay pairs. For sequential replays and reads it is unexpected.

About 2% of creates are idempotent replays, split between concurrent pairs and sequential re-sends of a recent key.

A sweep is expected to exit non-zero once it passes capacity. Read the per-level tps and create p99 in the summary to find the sustained Posted Transactions/sec.

## Configuring the target

- Set `RATE_LIMIT_MAX` very high on the target. The rate limiter and Valkey stay in the request path, so the limit would otherwise cap throughput before the Ledger does.
- Record the pool size (`DATABASE_POOL_MAX`, which needs prerequisite 1 because the API does not read it yet), instance count, API commit and baseline round-trip time in `LOADTEST_LABEL`. Time the round trip from the load box, for example with `GET /health`. Network latency is part of every measured p99, and the number is meaningless without it.

## Files

- `run.json` holds the target URL, the Organization id and an Organization-scoped token. It is written with mode 0600 and gitignored. Treat it as a secret.
- `results/<timestamp>-<profile>-<scenario>.json` includes the Organization id. It is written by k6 and read by `verify`, with a `.txt` summary next to it. Both are gitignored. Keep results in your own private repository.
- `verify` reads the newest results file by default. `verify <results-file>` takes an explicit file and skips the stale-results check.
- Do not run `token` between a k6 run and `verify`: `verify` rejects results older than `run.json`.
- Each run seeds a new Asset, Ledger and Ledger Accounts. Nothing is cleaned up.

## What verify checks

- Total debits equal total credits across the Ledger Entries read back.
- Each Ledger Account's posted debits and credits equal the sum of its Ledger Entries.
- Each idempotency key produced at most one Ledger Transaction.
- The Ledger Transaction count is within range: `confirmed <= actual <= confirmed + uncertain`. Uncertain creates are keys with no 201 that saw a transport error or timeout, a 5xx, or a pending 409, so the original may still have committed.
- Every Ledger Transaction in the run's Ledger carries `metadata.loadtestKey`.

## Reading the result

- `verify` prints a counts line, one JSON line per Violation, then `verify: clean` or `verify: N violations`.
- A read-back it could not finish prints an error on stderr naming the URL and phase (and the underlying cause for transport errors), with no verdict line. It retries transport errors and 429, 502, 503 and 504 first, up to 10 times. Each request times out after 30 s, which counts as a transport error. It waits for the `retry-after` seconds, capped at 60 s, or 1 s without one.
- Progress goes to stderr: a line for each phase, a count about every 1,000 Ledger Transactions while listing and fetching them, and a line for each retry. stdout carries only the counts line, the Violations and the verdict.
- If any run account's Posted Balance changed while `verify` was reading, it exits non-zero with `Ledger still changing during verify` and no verdict. A create k6 timed out on can still commit after k6 exits; re-run `verify` once the target is idle.
- On sweep and autoscale runs, `run` exits non-zero once load passes capacity, so read `verify`'s verdict line, or re-run `verify` alone for its own exit code.
- `verify` only reads, so it can be re-run as long as `token` has not run since and the token in `run.json` has not expired (24 hours after `token`). If it has, plain `verify` reports stale results, and `verify <results-file>` reports that the results belong to a different Organization.
- On autoscale-sized runs `verify` can take a long time, because it pages the Ledger Transaction list by offset.

Reading back more than about 10,100 Ledger Transactions pages past an offset of 10,000, which needs prerequisite 2 below.

## Prerequisites

None are needed for a smoke run against a local API. Sweep and autoscale runs depend on these Ledger API changes, which are not part of this suite:

1. **`DATABASE_POOL_MAX`:** the database pool size must be configurable per process so it can be tuned per node.
2. **Offset maximum removed:** the list endpoint's `offset` limit of 10,000 must go, or `verify` cannot read back runs over about 10,100 Ledger Transactions. This matters for any sweep or autoscale run, local or deployed: the first sweep level alone creates about 6,000 Ledger Transactions.
3. **Idempotency Valkey client reconnects:** otherwise the client stays dead after any connection drop and creates start failing.
4. **Published image and migrations:** a container image of the API and a migration entrypoint, so a deployment can be stood up from a commit.
5. **`PORT`:** the API must read its listening port from configuration instead of hard-coding it.

## Runbook

- Sweep and autoscale each take about 27.5 minutes before `verify` starts (5 levels x (300 s + 30 s)).
- Run long profiles under tmux or nohup.
- Watch the load box's CPU and memory, and discard runs where k6 is saturated.

## Notes

- The `outcome` tag is on the suite's custom metrics. It is not on k6's built-in `http_req_*` samples, so filter on the custom metrics.
- The p99 SLO applies to Ledger Transaction create only, not to reads.
