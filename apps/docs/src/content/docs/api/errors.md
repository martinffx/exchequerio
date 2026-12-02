---
title: Errors
description: The problem types the Ledger API returns, which of them are retryable, and how to handle a 409 Conflict.
---

Failures are RFC 9457 problem details, served with the content type `application/problem+json`. Branch on `type` and `status`, not on the text of `detail`, which can change. A request with an unsupported content type is answered with a 415 that is not a problem detail, so check the content type of an error response before you parse it. Send JSON.

## Problem body

| Field       | Meaning                                                                               |
| ----------- | ------------------------------------------------------------------------------------- |
| `type`      | The problem type, listed below.                                                       |
| `status`    | The HTTP status code.                                                                 |
| `title`     | A short summary of the problem type.                                                  |
| `detail`    | A human-readable explanation of this occurrence.                                      |
| `instance`  | A URI reference that identifies this occurrence.                                      |
| `traceId`   | The trace ID to quote when you contact support.                                       |
| `retryable` | Optional. `true` when repeating the request may succeed. `false` or absent otherwise. |

When a problem has a recommended delay, the response also carries a `retry-after` header in whole seconds.

```http
HTTP/1.1 404 Not Found
content-type: application/problem+json
```

```json
{
	"type": "NOT_FOUND",
	"status": 404,
	"title": "Not Found",
	"detail": "The requested resource was not found.",
	"instance": "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
	"traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

## Problem types

| `type`                  | Status | `retryable`               | When                                                                                                             |
| ----------------------- | ------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `BAD_REQUEST`           | 400    | absent                    | A path, query, header or body value is invalid, or a rule is violated.                                           |
| `UNAUTHORIZED`          | 401    | absent                    | The bearer token is missing or invalid.                                                                          |
| `FORBIDDEN`             | 403    | absent                    | The token's role lacks a required permission.                                                                    |
| `NOT_FOUND`             | 404    | absent                    | The resource does not exist in your Organization.                                                                |
| `CONFLICT`              | 409    | `true`, `false` or absent | The request conflicts with current state. See below.                                                             |
| `CONTENT_TOO_LARGE`     | 413    | absent                    | The body is over 1 MiB.                                                                                          |
| `TOO_MANY_REQUESTS`     | 429    | `true`                    | The Organization is over its rate limit. See [Request conventions](/api/conventions/#rate-limits).               |
| `INTERNAL_SERVER_ERROR` | 500    | absent                    | An unexpected failure.                                                                                           |
| `SERVICE_UNAVAILABLE`   | 503    | `true` or `false`         | A dependency is unavailable, or the server is shedding load. Creating a Ledger or an Account can answer `false`. |

For authentication and permission errors, see [Authentication](/api/authentication/). For which operations can return each status, see the [API reference](/reference).

## Handle a 409 Conflict

A 409 means the request is valid but cannot apply to the current state. Read `retryable` to decide what to do.

### Retryable: `retryable` is `true`

Nothing is wrong with your request. Another operation held a resource at the same moment. Wait, then send the same request again. If there is a `retry-after` header, wait that many seconds first. Otherwise back off briefly and add jitter. Examples are:

- A Transaction or Account that another operation modified at the same time.
- A Category link that waits on a busy Category graph.
- An `idempotency-key` whose first request is still running. It answers with `retry-after: 1`.

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Idempotent operation is still in progress",
	"instance": "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
	"traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
	"retryable": true
}
```

Reuse the same `idempotency-key` when you retry a Transaction or Settlement write after this 409. See [Request conventions](/api/conventions/#idempotency).

### Not retryable: `retryable` is `false` or absent

The request contradicts the state of the Ledger, and repeating it fails the same way. Read `detail`, change the request or the state, and send a new action. Examples are:

- Updating or voiding a Posted Transaction, or changing a Settlement's Transaction through the Transaction endpoints. See [Transactions](/concepts/transactions/).
- Creating a Settlement when no Entries are eligible, or their net is zero. See [Settlements](/concepts/settlements/).
- A change that a rule on the resource forbids, or a result that exceeds the signed 64-bit range.

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "The request conflicts with the current state of the resource",
	"instance": "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
	"traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
	"retryable": false
}
```

## Retry rules

- **Retry** a 429, a load-shedding 503 (it carries `retry-after: 50`), and a 409 only when `retryable` is `true`. Honor `retry-after`, and add jitter to your backoff.
- **Do not retry** other 4xx responses without changing the request.
- **After a 5xx on a write, the outcome is unknown.** A 500 is not marked retryable. For a Transaction or Settlement write, a 5xx can leave the `idempotency-key` claimed, so read the resource or list first. This applies to every other 5xx, including a 503 with `retryable: true`. A retry with the same key may answer 409 until the 15-minute window ends, and after that the write runs again. A 4xx normally releases the key. See [Request conventions](/api/conventions/#idempotency).
