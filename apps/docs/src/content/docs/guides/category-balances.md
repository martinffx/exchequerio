---
title: Category balances
description: Create a Category, link Accounts, nest Categories and read the Position by Asset, with the errors and retry behavior of each step.
---

This guide builds a Category over the Accounts from the [Quickstart](/quickstart/) and reads its balances. For the model, including how a Category aggregates and orients balances, see [Categories](/concepts/categories/). For the operations, see [Ledger Account Categories](/reference#tag/ledger-account-categories) in the API reference.

After the Quickstart you have the shell variables `API`, `TOKEN` and `LEDGER_ID`, and the Operating Cash Account (`CASH_ID`) that holds 100.00 USD. An `org_user` token has the `ledger:account:category:read` and `ledger:account:category:write` permissions that every step here needs. The Ledger and the Category must belong to the Organization in the token, or the request answers `404`. The amounts below assume this guide runs right after the Quickstart.

Define the base path for the Categories of the Ledger.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"
```

## Create a Category

Create a debit-normal Category for your cash. Its Normal Balance orients every balance it reports.

```bash
CASH_POSITION_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Cash Position", "description": "Cash held across settlement banks", "normalBalance": "debit", "metadata": {"purpose": "treasury"}}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<cash_position_category_id>",
	"ledgerId": "<ledger_id>",
	"name": "Cash Position",
	"description": "Cash held across settlement banks",
	"normalBalance": "debit",
	"metadata": { "purpose": "treasury" },
	"created": "2026-12-03T06:43:21.362Z",
	"updated": "2026-12-03T06:43:21.361Z"
}
```

Creating a Category answers `200`, not `201`, and sends no `location` header. `name` and `normalBalance` are required. `description` and `metadata` are optional, and metadata values must be strings.

Create a second Category to nest the first one in later.

```bash
TREASURY_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Treasury Assets", "normalBalance": "debit"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<treasury_category_id>",
	"ledgerId": "<ledger_id>",
	"name": "Treasury Assets",
	"normalBalance": "debit",
	"created": "2026-12-03T06:43:21.385Z",
	"updated": "2026-12-03T06:43:21.384Z"
}
```

A new Category is empty. Reading its balances returns no Assets.

```bash
curl -s "$CATEGORIES/$CASH_POSITION_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<cash_position_category_id>",
	"normalBalance": "debit",
	"assets": []
}
```

## Link an Account

Link Operating Cash to the Cash Position Category. The Category and Account IDs go in the path, and there is no request body.

```bash
curl -s -i -X PATCH "$CATEGORIES/$CASH_POSITION_ID/accounts/$CASH_ID" \
  -H "authorization: Bearer $TOKEN"
```

```http
HTTP/1.1 200 OK
```

The response has no body. Linking an Account that is already linked also answers `200` and has no further effect, so you can repeat the request safely. Both the Account and the Category must be in the Ledger in the path, and an Account that is not found answers `404`. An Account can be linked to any number of Categories.

To remove the Account later, send `DELETE` to the same path. It removes only the link. Unlinking an Account that is not linked answers `404`.

```http
DELETE /api/ledgers/:ledgerId/accounts/categories/:categoryId/accounts/:accountId
```

## Read the balances

Read the Category. The Account's existing balance is included at once, including the Transaction you posted before the link existed.

```bash
curl -s "$CATEGORIES/$CASH_POSITION_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<cash_position_category_id>",
	"normalBalance": "debit",
	"assets": [
		{
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2,
			"balances": [
				{ "balanceType": "pending", "credits": "0", "debits": "10000", "amount": "10000" },
				{ "balanceType": "posted", "credits": "0", "debits": "10000", "amount": "10000" },
				{ "balanceType": "availableBalance", "credits": "0", "debits": "10000", "amount": "10000" }
			]
		}
	]
}
```

`amount` is `"10000"`, which is 100.00 USD. Amounts and counters are signed 64-bit integer Minor Units encoded as decimal strings. The Category reports one entry per Asset, ordered by immutable Asset ID. The `assetCode` is the Asset's current label, so renaming it does not change which balances belong together.

The three views are:

- **Posted Balance** includes Posted Transactions.
- **Pending Balance** includes Posted and Pending Transactions.
- **Available Balance** includes Posted increases and both Posted and Pending decreases, excluding Pending increases.

All three use the queried Category's Normal Balance. A debit-normal Category calculates Debits minus Credits, and a credit-normal Category calculates Credits minus Debits. Available Balance follows that same orientation, even when the descendant Accounts have different orientations. See [Balances](/concepts/balances/).

An Asset stays in the response when its Accounts have zero balances. Category list and detail responses contain metadata only, so read this endpoint when you need balances.

## Nest a Category

Nest Cash Position in Treasury Assets. The path names the child Category first, then the parent.

```bash
curl -s -i -X PATCH "$CATEGORIES/$CASH_POSITION_ID/categories/$TREASURY_ID" \
  -H "authorization: Bearer $TOKEN"
```

```http
HTTP/1.1 200 OK
```

The parent now reports every Account below it.

```bash
curl -s "$CATEGORIES/$TREASURY_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<treasury_category_id>",
	"normalBalance": "debit",
	"assets": [
		{
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2,
			"balances": [
				{ "balanceType": "pending", "credits": "0", "debits": "10000", "amount": "10000" },
				{ "balanceType": "posted", "credits": "0", "debits": "10000", "amount": "10000" },
				{ "balanceType": "availableBalance", "credits": "0", "debits": "10000", "amount": "10000" }
			]
		}
	]
}
```

A Category includes the full current balances of all its descendant Accounts. An Account contributes once even when several paths reach it, and a Category can have several parents. Unlinking removes an Account's contribution only when no other descendant path remains.

To remove the nesting, send `DELETE` to the same path. Unlinking removes only the link and keeps both Categories.

## Cycles and retries

Category linking prevents new cycles, including when links are added concurrently. A link that would make a Category its own parent or ancestor answers `409` with `retryable: false`. Sending the same request again cannot succeed.

```bash
curl -s -X PATCH "$CATEGORIES/$TREASURY_ID/categories/$CASH_POSITION_ID" \
  -H "authorization: Bearer $TOKEN"
```

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Category link would create a cycle",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>",
	"retryable": false
}
```

Linking a Category to itself answers the same way, with the detail `Category cannot be its own parent`.

Concurrent parent-link additions or Ledger changes can make a link answer `409` with `retryable: true`. Nothing is wrong with the request: the Category graph was busy. The server does not retry automatically, so retry the request after the competing operation finishes, with a short backoff. A duplicate link remains successful once contention clears. Linking and unlinking take no `idempotency-key`. Repeating a link is safe. Repeating an unlink that already succeeded answers `404`, because the link no longer exists, so treat that `404` as done. For the general retry rules, see [Request conventions](/api/conventions/) and [Errors](/api/errors/).

Existing cycles are preserved. Balance reads terminate safely on them and count every reachable Account once.

## Errors and limits

| Status | When                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | An ID in the path is malformed, or the body is invalid.                                                                         |
| `403`  | The token lacks the permission. `org_readonly` can read Categories but cannot create, link or unlink them.                      |
| `404`  | The Ledger, Category or Account is missing or belongs to another Organization, or an Account or Category link does not exist.   |
| `409`  | A link would create a cycle (`retryable: false`), the Category graph is busy (`retryable: true`), or a balance exceeds 64 bits. |
| `503`  | The database is unavailable.                                                                                                    |

A missing Category answers like this.

```json
{
	"type": "NOT_FOUND",
	"status": 404,
	"title": "Not Found",
	"detail": "Category not found: <category_id>",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

If any resulting amount or counter exceeds the signed 64-bit range, the balances endpoint returns a non-retryable `409` without a partial balance vector.

Each balance read returns a consistent snapshot. Membership and balance changes committed after that snapshot appear on the next read, and concurrent Account creation or linking does not invalidate a response. Effective Time does not delay live balance effects.

The endpoint provides current balances only, without historical queries, filtering or pagination. Query cost grows with Category membership, so measure the effect of frequent reads for large Categories. Category balance alerts are not supported.
