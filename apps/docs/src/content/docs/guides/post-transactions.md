---
title: Post Transactions
description: Create a Transaction as Pending or Posted, update, post and void it, balance several Assets and correct a Posted Transaction, with the errors and retries of each step.
---

This guide moves money between the Accounts from the [Quickstart](/quickstart/). For the model, including Entries, balancing and statuses, see [Transactions and Entries](/concepts/transactions/). For the operations, see [Ledger Transactions](/reference#tag/ledger-transactions) in the API reference.

This guide continues from the Quickstart. Keep the Quickstart's API, PostgreSQL and Valkey running, skip its "Stop and clean up" step, and use the same shell, because it holds the variables, `mint_jwt` and `JWT_SECRET`. If you already cleaned up, rerun the Quickstart. If you ran another guide first, rerun the Quickstart from [Create a Ledger](/quickstart/#create-a-ledger) to get a fresh Ledger with Operating Cash at 100.00 USD. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again, and `ADMIN_TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_admin)` for the void step.

After the Quickstart you have the shell variables `API`, `TOKEN`, `ORGANIZATION_ID`, `LEDGER_ID` and `mint_jwt`, the Operating Cash Account (`CASH_ID`) and the Customer Funds Account (`FUNDS_ID`). Operating Cash holds 100.00 USD from the Quickstart deposit. An `org_user` token has the `ledger:transaction:read` and `ledger:transaction:write` permissions that create, update and post need. Voiding needs `ledger:transaction:delete`, which only `org_admin` and `super_admin` have, so mint an admin token for that step. The Ledger and the Transaction must belong to the Organization in the token, or the request answers `404`. The amounts below assume this guide runs right after the Quickstart.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"
ADMIN_TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_admin)
```

Every write below needs an `idempotency-key` header. Use a fresh UUID for each new action, as in the Quickstart, and reuse it only to retry that action.

## Create a Pending Transaction

Record a 25.00 USD customer withdrawal that you want to hold open. The Debit reduces the credit-normal Customer Funds Account, and the Credit reduces the debit-normal Operating Cash Account. Create it with `status` set to `pending`.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
```

```bash
BODY="{
  \"status\": \"pending\",
  \"description\": \"Customer withdrawal\",
  \"metadata\": {\"requestId\": \"wd-1042\"},
  \"ledgerEntries\": [
    {\"accountId\": \"$FUNDS_ID\", \"direction\": \"debit\", \"amount\": \"2500\", \"assetCode\": \"USD\"},
    {\"accountId\": \"$CASH_ID\", \"direction\": \"credit\", \"amount\": \"2500\", \"assetCode\": \"USD\"}
  ]
}"

PENDING_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "$BODY" | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<transaction_id>",
	"ledgerId": "<ledger_id>",
	"description": "Customer withdrawal",
	"status": "pending",
	"metadata": { "requestId": "wd-1042" },
	"effectiveAt": "2026-12-03T06:46:12.042Z",
	"created": "2026-12-03T06:46:12.042Z",
	"updated": "2026-12-03T06:46:12.042Z",
	"ledgerEntries": [
		{
			"id": "<entry_id>",
			"accountId": "<funds_account_id>",
			"direction": "debit",
			"amount": "2500",
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2
		},
		{
			"id": "<entry_id>",
			"accountId": "<cash_account_id>",
			"direction": "credit",
			"amount": "2500",
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2
		}
	]
}
```

Creating answers `201` and a `location` header with the path of the new Transaction. A Pending Transaction has no `postedAt`. `effectiveAt` is the accounting time, and it defaults to the time of the request. You can send an RFC 3339 `effectiveAt` that precedes or follows the created time. Select each Entry's Asset with exactly one of `assetCode` or `assetId`, as the Quickstart does.

A Pending Transaction already moves Operating Cash. Read the Account to see the three Balances.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$CASH_ID" -H "authorization: Bearer $TOKEN" | jq .balances
```

```json
[
	{ "balanceType": "pending", "credits": "2500", "debits": "10000", "amount": "7500" },
	{ "balanceType": "posted", "credits": "0", "debits": "10000", "amount": "10000" },
	{ "balanceType": "availableBalance", "credits": "2500", "debits": "10000", "amount": "7500" }
]
```

The Pending Balance counts the Pending Credit, and the Posted Balance does not. The Available Balance counts it too, because a Pending decrease reduces what you can spend. See [Balances](/concepts/balances/).

### Retry the same request

If the response is lost, send the same request again with the same `idempotency-key`. Within the 15-minute window, a retry of a create that completed answers `201` with the same Transaction, not a second one, and writes nothing again. If the retry answers `409` with `retryable: true`, or the window has passed, the outcome is unknown. Reconcile first, using the `requestId` in the metadata as the reference described in [Idempotency](/api/conventions/#idempotency), before you create again.

```bash
curl -s -i -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "$BODY"
```

After you post the Transaction in a later step, the same retry returns it with `status` set to `posted`. Use a new key for each update, post or void.

## Update a Pending Transaction

The customer withdraws 30.00 USD instead. Update the Pending Transaction with `PUT`. The request replaces the Entries, so send all of them, and they must balance. It does not take `status`.

```bash
curl -s -X PUT "$TRANSACTIONS/$PENDING_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d "{
    \"description\": \"Customer withdrawal, corrected\",
    \"metadata\": {\"requestId\": \"wd-1042\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"debit\", \"amount\": \"3000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CASH_ID\", \"direction\": \"credit\", \"amount\": \"3000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{description, status, updated, ledgerEntries: [.ledgerEntries[] | {direction, amount}]}'
```

```json
{
	"description": "Customer withdrawal, corrected",
	"status": "pending",
	"updated": "2026-12-03T06:46:17.226Z",
	"ledgerEntries": [
		{ "direction": "debit", "amount": "3000" },
		{ "direction": "credit", "amount": "3000" }
	]
}
```

The response is the Transaction in the same shape as above, filtered here to the fields that changed. The Transaction keeps its ID and its created time. The Entries are new, so they have new IDs. An omitted `effectiveAt` keeps the current value, and an omitted `description` is cleared. Send `description` and `metadata` again whenever you update, so that your request states everything you want to keep.

## Post the Transaction

Posting makes the Transaction immutable. The request has no body.

```bash
curl -s -X POST "$TRANSACTIONS/$PENDING_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')" | jq '{status, postedAt, effectiveAt, updated}'
```

```json
{
	"status": "posted",
	"postedAt": "2026-12-03T06:46:21.685Z",
	"effectiveAt": "2026-12-03T06:46:12.042Z",
	"updated": "2026-12-03T06:46:21.685Z"
}
```

Posting answers `200`. `postedAt` records the time, and `effectiveAt` does not change. Operating Cash now shows `7000` in all three Balances: the Pending Credit became Posted. Posting an already Posted Transaction answers `200` with the Transaction unchanged, even with a new key.

## Create a Posted Transaction

When nothing needs to stay open, skip the Pending step. Send `status` set to `posted`, as the Quickstart does. The Transaction is Posted at once, and its `postedAt` equals its `created` time. It cannot be updated or voided afterwards. Use this form when you record an event that has already happened.

## Void a Pending Transaction

Void a Pending Transaction that you no longer want. It is retained with no effect on any Balance. Void is a `DELETE`, it needs an `org_admin` token, and it takes an `idempotency-key` like the other writes.

Create a second Pending Transaction the same way as the first one, with the description `Withdrawal to cancel` and a 5.00 USD withdrawal, and keep its ID.

```bash
VOID_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"Withdrawal to cancel\",
    \"ledgerEntries\": [
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"debit\", \"amount\": \"500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CASH_ID\", \"direction\": \"credit\", \"amount\": \"500\", \"assetCode\": \"USD\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

Then void it.

```bash
curl -s -i -X DELETE "$TRANSACTIONS/$VOID_ID" \
  -H "authorization: Bearer $ADMIN_TOKEN" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')"
```

```http
HTTP/1.1 204 No Content
```

The response has no body. Read the Transaction to see its status.

```bash
curl -s "$TRANSACTIONS/$VOID_ID" -H "authorization: Bearer $TOKEN" | jq '{description, status, updated}'
```

```json
{
	"description": "Withdrawal to cancel",
	"status": "voided",
	"updated": "2026-12-03T06:46:40.391Z"
}
```

Voiding an already Voided Transaction also answers `204`. A Voided Transaction cannot be updated or posted, and a Posted Transaction cannot be voided.

## Post several Assets in one Transaction

A Transaction can use more than one Asset. Each Account keeps its own Asset, and the Entries must balance for every Asset on its own. This exchange takes 100.00 USD out of Customer Funds and Operating Cash, and puts 92.00 EUR into Euro Cash and Euro Funds. Operating Cash holds less than 100.00 USD by now, so this Transaction leaves it with a negative Balance. The Ledger allows that, see [Balances](/concepts/balances/). It needs a EUR Asset and two EUR Accounts, which you create the same way as in the Quickstart. If you run this step again, creating the EUR Asset answers `409`, because Asset codes are unique per Organization. That is harmless: the existing EUR Asset is used. `EURCASH_ID` is a debit-normal Account and `EURFUNDS_ID` is a credit-normal one.

```bash
curl -s -X POST "$API/assets/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"code": "EUR", "name": "Euro", "minorUnitExponent": 2}'

EURCASH_ID=$(curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Euro Cash", "normalBalance": "debit", "assetCode": "EUR"}' | tee /dev/stderr | jq -r .id)

EURFUNDS_ID=$(curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Euro Funds", "normalBalance": "credit", "assetCode": "EUR"}' | tee /dev/stderr | jq -r .id)
```

Each Account answers in the same shape as the Quickstart responses. Now post the exchange.

```bash
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Currency exchange\",
    \"ledgerEntries\": [
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CASH_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$EURCASH_ID\", \"direction\": \"debit\", \"amount\": \"9200\", \"assetCode\": \"EUR\"},
      {\"accountId\": \"$EURFUNDS_ID\", \"direction\": \"credit\", \"amount\": \"9200\", \"assetCode\": \"EUR\"}
    ]
  }" | jq '{status, ledgerEntries: [.ledgerEntries[] | {direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"ledgerEntries": [
		{ "direction": "debit", "amount": "10000", "assetCode": "USD" },
		{ "direction": "credit", "amount": "10000", "assetCode": "USD" },
		{ "direction": "debit", "amount": "9200", "assetCode": "EUR" },
		{ "direction": "credit", "amount": "9200", "assetCode": "EUR" }
	]
}
```

Amounts of different Assets never offset each other. Change the USD Credit to `"10200"` and the EUR Credit to `"9000"`. Debits and Credits are 19200 each across both Assets, but they differ within USD and within EUR, so the request fails. The body below is derived from the Ledger source, not from a captured run of this request.

```json
{
	"type": "BAD_REQUEST",
	"status": 400,
	"title": "Bad Request",
	"detail": "Transaction Entries must balance by Asset",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

## Correct a Posted Transaction

A Posted Transaction cannot be edited, and the API has no reverse operation. To correct it, post a reversing Transaction that offsets the original and leave the original in place. To undo the 30.00 USD withdrawal, post the opposite Entries.

```bash
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Reverse customer withdrawal wd-1042\",
    \"metadata\": {\"corrects\": \"$PENDING_ID\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"3000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"credit\", \"amount\": \"3000\", \"assetCode\": \"USD\"}
    ]
  }"
```

The response has the same shape as the Posted Transaction above. Both Transactions stay in the Ledger, and the metadata records the relationship. The API has no field that links Transactions, so store the ID of the original in metadata as shown.

## Errors and limits

| Status | When                                                                                                                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | The `idempotency-key` is missing, an ID or Amount is malformed, the request has fewer than 2 or more than 200 Entries, the Entries do not balance by Asset, or an Entry's Asset is not its Account's Asset. |
| `403`  | The token lacks the permission. `org_readonly` can only read, and only `org_admin` and `super_admin` can void.                                                                                              |
| `404`  | The Ledger, Transaction or an Account in the Entries is missing or belongs to another Organization.                                                                                                         |
| `409`  | The status transition is not allowed, a Settlement owns the Transaction, a Balance would exceed 64 bits, or another operation modified the same resources (`retryable: true`).                              |
| `503`  | The database is unavailable.                                                                                                                                                                                |

A Transaction has between 2 and 200 Entries. The Entries of one request may name several Accounts, and the same Account more than once. An Amount is a positive integer of at most 9223372036854775807, written as a decimal string.

```json
{
	"type": "BAD_REQUEST",
	"status": 400,
	"title": "Bad Request",
	"detail": "Entry Asset <asset_id> does not match Account Asset <account_asset_id>",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

The `400` above answers when an Entry names an Asset other than the Asset of its Account. Read `type` and `status` rather than `detail`, as described in [Errors](/api/errors/).

### Status transitions

Any transition that the status does not allow answers `409` with `retryable: false`. Sending the request again cannot succeed. For example, updating a Posted Transaction answers:

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Transaction cannot transition from posted to pending",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>",
	"retryable": false
}
```

Voiding a Posted Transaction answers with the detail `Transaction cannot transition from posted to voided`. Posting a Voided Transaction answers `Transaction cannot transition from voided to posted`, and updating one answers `Transaction cannot transition from voided to pending`.

### Transactions that a Settlement owns

A Ledger Account Settlement generates its own Transaction, and the Settlement controls it. You cannot update, post or void that Transaction. Each of the three requests answers `409` with `retryable: false`, before the status is considered.

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Use the Settlement resource to mutate Settlement-generated accounting",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>",
	"retryable": false
}
```

You can recognise the Transaction by the `settlementId` in its metadata. Change it through its Settlement instead. See [Settlements](/concepts/settlements/).

### Balances that exceed 64 bits

Account Balances are signed 64-bit integers. A Transaction whose Entries would push a Balance counter past 9223372036854775807 fails with a non-retryable `409`, and nothing is written. To see it, post one Entry pair of `"9223372036854775807"` between two new USD Accounts, then post another pair of `"1"` between the same two Accounts.

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Accounting projection exceeds the signed 64-bit range",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>",
	"retryable": false
}
```

An Entry whose own Amount is larger than 9223372036854775807 is a `400`, because the Amount is invalid.

### Concurrent writes and retries

A write that races another write on the same Transaction or Account is retried by the server for up to about 2 seconds. If it still conflicts, it answers `409` with `retryable: true`. Nothing is wrong with the request: send it again with the same `idempotency-key` after a short backoff. For the other retry rules, see [Idempotency](/api/conventions/#idempotency).

Reading a Transaction, and listing the Transactions of a Ledger newest first, take no `idempotency-key`. The list returns Transactions without their Entries, so read one Transaction to get its Entries.
