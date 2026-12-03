---
title: Authentication
description: How the Ledger API reads a bearer JWT, which roles and permissions it grants, and when it answers 401 or 403.
---

Every request to the Ledger API carries a bearer JWT in the `Authorization` header. The token names the Organization the request acts on, and its role decides which operations the request may perform.

```http
Authorization: Bearer <token>
```

Exchequer verifies tokens but does not issue them. Your own identity system, or a script you run yourself, signs them. To mint a token for a local run, follow the [Quickstart](/quickstart/).

## Token claims

The token needs two claims.

| Claim   | Meaning                                                                                                                           |
| ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `sub`   | The ID of the Organization the request acts on, for example `org_01hxk3v9q2m7n4p8r5t6w0yzab`.                                     |
| `scope` | A JSON array of role names, such as `["org_user"]`. Only the first item, `scope[0]`, counts as the role. Later items are ignored. |

The `sub` must be a well-formed Organization ID. A token with any other `sub` is rejected with a 401. Every Organization-scoped request acts on the Organization in `sub`, so one token never reaches another Organization's Ledgers, Accounts or Transactions.

A `scope` whose first item is not a known role grants no permissions. The token is accepted, and every operation answers 403. A space-separated string such as `"org_user org_admin"` is not an array, so its first character is read as the role and every operation answers 403. A token with no `scope` claim is rejected with a 401.

## Roles

The four roles are cumulative. Each one has every permission of the role before it.

| Role           | Can do                                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `org_readonly` | Read Assets, Ledgers, Accounts, Categories, Transactions, Settlements and Balance Monitors.                                            |
| `org_user`     | Everything `org_readonly` can, plus create and update those resources and post Transactions.                                           |
| `org_admin`    | Everything `org_user` can, plus delete those resources. Voiding a Transaction or a Settlement counts as a delete and needs this role.  |
| `super_admin`  | Everything `org_admin` can, plus list, create, read, update and delete Organizations. Only a `super_admin` can create an Organization. |

The Organization endpoints are not scoped to the token's Organization. A `super_admin` token reads and changes any Organization by its ID.

## Permission format

A permission is a colon-separated string: the resource path, then an action of `read`, `write` or `delete`. Nested resources extend the path.

| Permission                         | Operations it allows                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `asset:read`                       | List and get Assets.                                                          |
| `ledger:write`                     | Create and update Ledgers.                                                    |
| `ledger:account:delete`            | Delete Accounts.                                                              |
| `ledger:account:category:write`    | Create and update Categories, and manage their Accounts and child Categories. |
| `ledger:transaction:write`         | Create, update and post Transactions.                                         |
| `ledger:transaction:delete`        | Void a Transaction.                                                           |
| `ledger:account:settlement:delete` | Void a Settlement.                                                            |
| `organization:read`                | List and get Organizations.                                                   |

Each operation in the [API reference](/reference) requires a permission, and the token's role must include it. Voiding a Settlement needs both `ledger:account:settlement:write` and `ledger:account:settlement:delete`. You cannot grant a single permission on its own. Choose the role that includes it.

## When the API answers 401

The API answers `401 Unauthorized` when it cannot accept the token at all:

- The `Authorization` header is missing or empty.
- The signature does not verify against the API's `JWT_SECRET`, or the token is not HMAC-signed. The API accepts `HS256`, `HS384` and `HS512`.
- The token is malformed, or has expired where it carries an `exp` claim.
- The `sub` claim is not a well-formed Organization ID.

The response is `application/problem+json`. The `detail` is `Invalid token` however the token failed.

```json
{
	"type": "UNAUTHORIZED",
	"status": 401,
	"title": "Unauthorized",
	"detail": "Invalid token",
	"instance": "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
	"traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

## When the API answers 403

The API answers `403 Forbidden` when it accepts the token but the role lacks the permission the operation needs. The `detail` names the required permission.

```json
{
	"type": "FORBIDDEN",
	"status": 403,
	"title": "Forbidden",
	"detail": "One of: ledger:write; permissions is required",
	"instance": "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
	"traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

A 403 does not go away on retry. Send a token with a role that includes the permission. Use the `traceId` to find the request in your logs or traces.

## Signing keys and expiry

The API checks every token against one HMAC secret, `JWT_SECRET`. It does not use a JWKS endpoint or a per-issuer key, and it does not check `iss` or `aud`. Sign tokens with `HS256`, `HS384` or `HS512` and that secret. The [Quickstart](/quickstart/) shows how to mint one.

- **Expiry**: a token without an `exp` claim never expires. Give every production token a short `exp`.
- **Revocation**: there is no per-token revocation. Rotating `JWT_SECRET` invalidates every token at once.
- **`super_admin`**: this role is a cross-tenant operator credential. Give it only to operators, with a short `exp`.

:::caution
Set a strong `JWT_SECRET`, and never leave it empty or unset. Generate one with `openssl rand -base64 32`, and never deploy the value in `.env.example`. Use a secret dedicated to the Ledger, because `iss` and `aud` are not checked and a token from another system signed with the same secret would be accepted. Anyone who holds the secret can mint a token for any Organization and role, so keep it out of source control and rotate it if it leaks.
:::
