---
title: Request conventions
description: IDs, Amounts, timestamps, pagination, idempotency keys, rate limits and load shedding in the Ledger API.
---

These conventions apply to every operation in the [API reference](/reference). Failures use the format described in [Errors](/api/errors/).

## IDs

Every resource ID is a TypeID: a lowercase prefix, an underscore and 26 characters of base32. For example, `ltr_01h2xcejqtf2nbrexx3vqjhp47`. A malformed ID in a path or body is rejected with a 400.

| Resource        | Prefix |
| --------------- | ------ |
| Organization    | `org_` |
| Asset           | `ast_` |
| Ledger          | `lgr_` |
| Account         | `lat_` |
| Category        | `lac_` |
| Transaction     | `ltr_` |
| Entry           | `lte_` |
| Settlement      | `las_` |
| Balance Monitor | `lbm_` |

## Amounts

An Amount is a signed 64-bit integer count of the Asset's Minor Units, sent and returned as a decimal string, such as `"10000"` or `"-2500"`. Write it without a decimal point, a plus sign or leading zeros. A Transaction Entry takes only a positive Amount, and its Direction carries the sign. See [Ledgers and Assets](/concepts/ledgers-and-assets/).

## Timestamps

Timestamps are RFC 3339 date-times and must include a timezone, for example `2026-12-02T09:30:00Z` or `2026-12-02T10:30:00+01:00`. A request timestamp without a timezone, or with a space instead of `T`, is rejected with a 400.

## Metadata

Metadata is a set of key-value pairs in which both the key and the value are strings. A number or a nested object is rejected, so convert it to a string first.

## External Reference

An External Reference is an identifier that links a Ledger resource to another system. Store it in metadata on any resource; Settlements also have a dedicated `externalReference` field. See [Settlements](/concepts/settlements/).

## Pagination

List operations take two query parameters and return a bare JSON array, with no envelope and no total count.

| Parameter | Default | Allowed range |
| --------- | ------- | ------------- |
| `offset`  | `0`     | 0 to 10,000   |
| `limit`   | `20`    | 1 to 100      |

The ranges apply to the Asset, Ledger, Account, Transaction and Settlement lists, and a request outside them is rejected with a 400. The Organization list caps `limit` at 100 but sets no maximum `offset`. The Category and Balance Monitor lists document the same defaults but enforce no bounds, so keep `limit` between 1 and 100 and `offset` at 0 or more.

To read a list, increase `offset` by `limit` until a page returns fewer than `limit` items. Where the offset is capped, the last page you can reach starts at 10,000, so a list read this way stops at 10,100 items. Stop the loop when the next `offset` would exceed 10,000, because a larger one returns a 400. A capped list cannot be read past that point; only the Assets list offers a filter (`code`) to narrow it.

```http
GET /api/ledgers/{ledgerId}/transactions/?offset=40&limit=20
```

## Idempotency

Every write to a Transaction or a Settlement requires an `idempotency-key` header, and a request without it is rejected with a 400. The header is a string of 1 to 255 characters. Generate a fresh UUID for each intended write, and reuse it only to retry that same write.

The writes that take the header are:

- **Transactions**: create, update, post and void.
- **Settlements**: create, update, and attach or remove Entries.

No other operation takes it. Organizations, Assets, Ledgers, Accounts, Categories and Balance Monitors have no idempotency key.

A key is remembered for 15 minutes. It is scoped to your Organization and to the operation, such as creating a Transaction or posting a Transaction. The path and the target resource are not part of the scope, so the same key on a different operation is a different action, but the same key on the same operation for a different Transaction returns the first result. Use a unique key for every intended write.

- **A retry with the same key** within the window returns the resource's current state, not the response the first request received. If you changed the resource in between, the retry shows the change. Replaying an attach or remove of Settlement Entries answers 204 with no body.
- **The request body is not compared.** A retry with the same key and a different body does not fail and does not apply the new body. Use a new key for a new write.
- **A retry while the key is still claimed by an earlier attempt** answers 409 with `retryable` set to `true` and a `retry-after` header of 1 second. Retry it for a few seconds at most. The claim completes only after the write commits, so it can stay pending for the full 15 minutes even when the write succeeded. If the 409 persists, treat the outcome as unknown.
- **A 4xx response normally releases the key**, so you can correct the request and send it again with the same key.
- **A 5xx response may keep the key claimed.** A timeout or a lost connection with no response leaves the same uncertainty. The outcome of the write is unknown: it may have been applied. This holds for every 5xx, including a 503 with `retryable: true`. Only the load-shedding 503 described below is known to have had no effect.

**Reconcile an unknown outcome** before you write again. Store your own reference in the Transaction's `metadata` when you create it, so you can recognise the write later. List the Transactions, which come newest first, and look for that reference. A retry with the same key can answer 409 until the 15-minute window ends, and after that the write runs again. Creating generates a new ID each time, so a repeated create after the window can produce a duplicate.

## Creation responses

Creating an Organization, Asset, Ledger, Account, Transaction or Settlement answers 201 and returns the new resource. The `location` header holds its path, for example `/api/ledgers/lgr_01h2xcejqtf2nbrexx3vqjhp47/transactions/ltr_01h2xcejqtf2nbrexx3vqjhp48`. Creating a Category or a Balance Monitor answers 200 and sends no `location` header.

## Rate limits

Each Organization has a request budget. The default is 500 requests per second, and the operator of the deployment can change it. Successful responses carry the budget state in three headers:

| Header                  | Meaning                                           |
| ----------------------- | ------------------------------------------------- |
| `x-ratelimit-limit`     | The maximum number of requests in the window.     |
| `x-ratelimit-remaining` | The requests left in the budget.                  |
| `x-ratelimit-reset`     | The whole seconds until the budget is full again. |

The budget refills continuously and does not reset at fixed times. When it is empty, the API answers 429 with the `retry-after` header in whole seconds, and the body below. It carries `retryable: true`. Wait for `retry-after` before you retry.

```http
HTTP/1.1 429 Too Many Requests
content-type: application/problem+json
retry-after: 1
```

```json
{
	"type": "TOO_MANY_REQUESTS",
	"status": 429,
	"title": "Too Many Requests",
	"detail": "Rate limit exceeded",
	"instance": "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
	"traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
	"retryable": true
}
```

If the rate-limit store is unavailable, the API lets requests through and omits the rate-limit headers.

## Load shedding

When a server is overloaded, it answers 503 before it handles the request, and the request has no effect. The response carries `retry-after: 50` and `retryable: true`. Retry after that delay, and reuse the same `idempotency-key` for a Transaction or Settlement write. Only this load-shedding 503 is known to have had no effect. Any other 5xx on a write follows the unknown-outcome rule under [Idempotency](#idempotency), even when it carries `retryable: true`.

## Request size

A request body may be at most 1 MiB. A larger body is rejected with a 413.
