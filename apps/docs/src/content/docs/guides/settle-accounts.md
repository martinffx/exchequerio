---
title: Settle Accounts
description: Net an Account's Posted Entries against a contra Account automatically or from Entries you attach, then post or void the Settlement, with the errors and retries of each step.
---

This guide settles Operating Cash from the [Quickstart](/quickstart/) into a clearing Account. For the model, including how the net is calculated and what each status means, see [Settlements](/concepts/settlements/). For the operations, see [Ledger Account Settlements](/reference#tag/ledger-account-settlements) in the API reference.

After the Quickstart you have the shell variables `API`, `TOKEN`, `ORGANIZATION_ID`, `LEDGER_ID` and `mint_jwt`, the Operating Cash Account (`CASH_ID`) and the Customer Funds Account (`FUNDS_ID`). Operating Cash holds one Posted Debit of 100.00 USD from the Quickstart deposit. An `org_user` token has the `ledger:account:settlement:read` and `ledger:account:settlement:write` permissions that create, update and attach need. Voiding needs `ledger:account:settlement:delete` as well, which only `org_admin` and `super_admin` have, because a void releases Entries and voids the netting Transaction. Mint an admin token for that step. The Ledger and the Settlement must belong to the Organization in the token, or the request answers `404`. The amounts below assume this guide runs right after the Quickstart.

```bash
SETTLEMENTS="$API/ledgers/$LEDGER_ID/settlements"
ADMIN_TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_admin)
```

Every Settlement write needs an `idempotency-key` header. Use a fresh UUID for each new action, as in the Quickstart, and reuse it only to retry that action. The helper below prints one. The examples call it inline.

```bash
idem() { node -e 'console.log(crypto.randomUUID())'; }
```

## Create the contra Account

A Settlement needs a contra Account in the same Ledger with the same Asset. Create a debit-normal clearing Account for the sweep.

```bash
CLEARING_ID=$(curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Settlement Clearing", "normalBalance": "debit", "assetCode": "USD"}' | jq -r .id)
```

Post two more Transactions so Operating Cash has Entries of both directions: a 50.00 USD deposit and a 15.00 USD withdrawal. The request bodies follow the Quickstart, and `$(idem)` gives each its own key.

```bash
curl -s -X POST "$API/ledgers/$LEDGER_ID/transactions/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Customer deposit\",
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"5000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"credit\", \"amount\": \"5000\", \"assetCode\": \"USD\"}
    ]
  }"

curl -s -X POST "$API/ledgers/$LEDGER_ID/transactions/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Customer withdrawal\",
    \"ledgerEntries\": [
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"debit\", \"amount\": \"1500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CASH_ID\", \"direction\": \"credit\", \"amount\": \"1500\", \"assetCode\": \"USD\"}
    ]
  }"
```

Operating Cash now has Posted Debits of `"15000"` and a Posted Credit of `"1500"`, a net of 135.00 USD.

## Settle automatically

Create a Settlement without a `status`. It defaults to `pending`, and the Ledger selects every unsettled Posted Entry of the settled Account and creates the netting Transaction.

```bash
SETTLEMENT_ID=$(curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{
    \"settledAccountId\": \"$CASH_ID\",
    \"contraAccountId\": \"$CLEARING_ID\",
    \"description\": \"Daily cash sweep\",
    \"externalReference\": \"bank-sweep-2026-12-03\",
    \"metadata\": {\"channel\": \"wire\"}
  }" | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<settlement_id>",
	"ledgerId": "<ledger_id>",
	"transactionId": "<netting_transaction_id>",
	"status": "pending",
	"settledAccountId": "<cash_account_id>",
	"contraAccountId": "<clearing_account_id>",
	"amount": "13500",
	"settlementEntryDirection": "credit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"allowEitherDirection": false,
	"effectiveAtUpperBound": "2026-12-03T06:51:13.471Z",
	"description": "Daily cash sweep",
	"metadata": { "channel": "wire" },
	"externalReference": "bank-sweep-2026-12-03",
	"created": "2026-12-03T06:51:13.471Z",
	"updated": "2026-12-03T06:51:13.586Z"
}
```

The request answers `201` and sends a `location` header with the Settlement's path. `settledAccountId` and `contraAccountId` are required. `description`, `metadata` and `externalReference` are optional, and metadata values must be strings.

The `amount` is `"13500"`, which is 135.00 USD. The Settlement adds a Credit of that amount to Operating Cash and a Debit to the clearing Account, so `settlementEntryDirection` is `credit`. The netting Transaction is Pending. Operating Cash's Pending and Available Balances fall to zero at once, and its Posted Balance stays at 135.00 USD until the Settlement posts.

`effectiveAtUpperBound` is optional. Only Entries whose Transaction is effective at or before it are selected, and it defaults to the time of the request. The response reports the bound that was applied. Send `status` as `posted` to create the Settlement with a Posted netting Transaction in one step.

Read the Entries that the Settlement netted. The list is paginated like every other list, see [Request conventions](/api/conventions/).

```bash
curl -s "$SETTLEMENTS/$SETTLEMENT_ID/entries" -H "authorization: Bearer $TOKEN"
```

```json
[
	{
		"id": "<entry_id>",
		"transactionId": "<transaction_id>",
		"effectiveAt": "2026-12-03T06:51:05.115Z",
		"accountId": "<cash_account_id>",
		"direction": "credit",
		"amount": "1500",
		"assetId": "<asset_id>",
		"assetCode": "USD",
		"minorUnitExponent": 2,
		"status": "posted",
		"created": "2026-12-03T06:51:05.115Z"
	},
	{
		"id": "<entry_id>",
		"transactionId": "<transaction_id>",
		"effectiveAt": "2026-12-03T06:51:05.037Z",
		"accountId": "<cash_account_id>",
		"direction": "debit",
		"amount": "5000",
		"assetId": "<asset_id>",
		"assetCode": "USD",
		"minorUnitExponent": 2,
		"status": "posted",
		"created": "2026-12-03T06:51:05.037Z"
	},
	{
		"id": "<entry_id>",
		"transactionId": "<transaction_id>",
		"effectiveAt": "2026-12-03T06:51:00.061Z",
		"accountId": "<cash_account_id>",
		"direction": "debit",
		"amount": "10000",
		"assetId": "<asset_id>",
		"assetCode": "USD",
		"minorUnitExponent": 2,
		"status": "posted",
		"created": "2026-12-03T06:51:00.061Z"
	}
]
```

The three Entries net to 10000 + 5000 - 1500 = 13500. A Settlement selects at most 10000 Entries, and a Settlement over more fails with a `409`.

## Post the Settlement

Move the Settlement to `posted`. This posts the netting Transaction.

```bash
curl -s -X PATCH "$SETTLEMENTS/$SETTLEMENT_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d '{"status": "posted"}'
```

```json
{
	"id": "<settlement_id>",
	"ledgerId": "<ledger_id>",
	"transactionId": "<netting_transaction_id>",
	"status": "posted",
	"settledAccountId": "<cash_account_id>",
	"contraAccountId": "<clearing_account_id>",
	"amount": "13500",
	"settlementEntryDirection": "credit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"allowEitherDirection": false,
	"effectiveAtUpperBound": "2026-12-03T06:51:13.471Z",
	"description": "Daily cash sweep",
	"metadata": { "channel": "wire" },
	"externalReference": "bank-sweep-2026-12-03",
	"created": "2026-12-03T06:51:13.471Z",
	"updated": "2026-12-03T06:51:18.344Z"
}
```

Operating Cash's Posted Balance is now `"0"`. A `posted` Settlement is final. It accepts only `metadata` edits, which replace the stored metadata. A request that includes a `description` answers `409`, even when the value is unchanged.

```bash
curl -s -X PATCH "$SETTLEMENTS/$SETTLEMENT_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d '{"description": "Changed"}'
```

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Terminal Settlements permit metadata edits only",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

Asking for the status the Settlement already has succeeds and keeps it. Asking a `posted` or `voided` Settlement for a different status answers `409` with the detail `Invalid Settlement transition`.

## Net against the Normal Balance

Post a 7.00 USD withdrawal, so the only unsettled Entry on Operating Cash is a Credit. Operating Cash is debit-normal, so the net runs against its Normal Balance. By default the Ledger refuses.

```bash
curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{\"settledAccountId\": \"$CASH_ID\", \"contraAccountId\": \"$CLEARING_ID\"}"
```

```json
{
	"type": "CONFLICT",
	"status": 409,
	"title": "Conflict",
	"detail": "Negative Settlement net requires allowEitherDirection",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

Set `allowEitherDirection` to `true` to accept a net in either direction. It defaults to `false`, and the Settlement keeps the value you set. This request also creates the Settlement as `posted`.

```bash
curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{\"settledAccountId\": \"$CASH_ID\", \"contraAccountId\": \"$CLEARING_ID\", \"status\": \"posted\", \"allowEitherDirection\": true, \"description\": \"Net withdrawals\"}"
```

```json
{
	"id": "<settlement_id>",
	"ledgerId": "<ledger_id>",
	"transactionId": "<netting_transaction_id>",
	"status": "posted",
	"settledAccountId": "<cash_account_id>",
	"contraAccountId": "<clearing_account_id>",
	"amount": "700",
	"settlementEntryDirection": "debit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"allowEitherDirection": true,
	"effectiveAtUpperBound": "2026-12-03T06:51:25.215Z",
	"description": "Net withdrawals",
	"created": "2026-12-03T06:51:25.215Z",
	"updated": "2026-12-03T06:51:25.251Z"
}
```

The `amount` is always positive. The net was a Credit of 700, so the Settlement's own Entry on Operating Cash is a Debit and `settlementEntryDirection` is `debit`.

## Select the Entries yourself

Use a `drafting` Settlement when you want to choose which Entries to net. Post three deposits first, and keep the ID of each Entry on Operating Cash (`E1`, `E2` and `E3`, for 20.00, 30.00 and 8.00 USD). Each Transaction response lists its Entries, so `jq` can pull the Entry on Operating Cash.

```bash
post_deposit() {
  curl -s -X POST "$API/ledgers/$LEDGER_ID/transactions/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -H "idempotency-key: $(idem)" \
    -d "{
      \"status\": \"posted\",
      \"description\": \"Customer deposit\",
      \"ledgerEntries\": [
        {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"$1\", \"assetCode\": \"USD\"},
        {\"accountId\": \"$FUNDS_ID\", \"direction\": \"credit\", \"amount\": \"$1\", \"assetCode\": \"USD\"}
      ]
    }" | jq -r --arg cash "$CASH_ID" '.ledgerEntries[] | select(.accountId == $cash) | .id'
}

E1=$(post_deposit 2000)
E2=$(post_deposit 3000)
E3=$(post_deposit 800)
```

Create the draft. No Entries are selected, `transactionId`, `amount` and `settlementEntryDirection` are `null`, and `effectiveAtUpperBound` is `null`.

```bash
DRAFT_ID=$(curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{\"settledAccountId\": \"$CASH_ID\", \"contraAccountId\": \"$CLEARING_ID\", \"status\": \"drafting\", \"description\": \"Manually selected sweep\"}" | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<draft_id>",
	"ledgerId": "<ledger_id>",
	"transactionId": null,
	"status": "drafting",
	"settledAccountId": "<cash_account_id>",
	"contraAccountId": "<clearing_account_id>",
	"amount": null,
	"settlementEntryDirection": null,
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"allowEitherDirection": false,
	"effectiveAtUpperBound": null,
	"description": "Manually selected sweep",
	"created": "2026-12-03T06:51:32.876Z",
	"updated": "2026-12-03T06:51:32.876Z"
}
```

A draft cannot take `effectiveAtUpperBound`, because it selects nothing automatically. Sending it with `status` set to `drafting` answers `400`.

```json
{
	"type": "BAD_REQUEST",
	"status": 400,
	"title": "Bad Request",
	"detail": "Drafting Settlements use manual source selection",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

Attach the three Entries. A request carries 1 to 500 distinct Entry IDs, and the response is `204` with no body. The Entries must be Posted Entries of the settled Account that no active or posted Settlement already holds.

```bash
curl -s -i -X PATCH "$SETTLEMENTS/$DRAFT_ID/entries" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{\"entries\": [\"$E1\", \"$E2\", \"$E3\"]}"
```

```http
HTTP/1.1 204 No Content
```

Remove the 8.00 USD Entry. It stays eligible for a later Settlement. Removing sends `DELETE` with the same body, and an Entry that is not in the draft is not an error.

```bash
curl -s -i -X DELETE "$SETTLEMENTS/$DRAFT_ID/entries" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d "{\"entries\": [\"$E3\"]}"
```

```http
HTTP/1.1 204 No Content
```

List the Entries to check the selection. Two Entries remain, a Debit of `"3000"` and a Debit of `"2000"`.

Move the draft to `pending`. The Ledger creates the netting Transaction from the attached Entries.

```bash
curl -s -X PATCH "$SETTLEMENTS/$DRAFT_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d '{"status": "pending"}'
```

```json
{
	"id": "<draft_id>",
	"ledgerId": "<ledger_id>",
	"transactionId": "<netting_transaction_id>",
	"status": "pending",
	"settledAccountId": "<cash_account_id>",
	"contraAccountId": "<clearing_account_id>",
	"amount": "5000",
	"settlementEntryDirection": "credit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"allowEitherDirection": false,
	"effectiveAtUpperBound": null,
	"description": "Manually selected sweep",
	"created": "2026-12-03T06:51:32.876Z",
	"updated": "2026-12-03T06:51:43.392Z"
}
```

`effectiveAtUpperBound` stays `null` because the Entries were selected by hand. From `drafting` you can also move straight to `posted` or `voided`. A `pending` Settlement can still change its `description` and `metadata`, and it can become `posted` or `voided`. Asking for `pending` again succeeds and changes nothing.

Only a `drafting` Settlement can have Entries attached or removed. Attaching to the `pending` Settlement answers `409` with the detail `Only drafting Settlement membership can change`. Attaching an Entry that is not eligible, or that another Settlement already holds, answers `409` with the detail `Entries must be eligible and unassigned`.

## Void a Settlement

Voiding a `drafting` or `pending` Settlement cancels it and releases its Entries, so later Settlements can select them. A void needs the `ledger:account:settlement:delete` permission in addition to write, so use the admin token. An `org_user` token answers `403`.

```bash
curl -s -X PATCH "$SETTLEMENTS/$DRAFT_ID" \
  -H "authorization: Bearer $ADMIN_TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(idem)" \
  -d '{"status": "voided", "description": "Manual sweep of two deposits"}'
```

```json
{
	"id": "<draft_id>",
	"ledgerId": "<ledger_id>",
	"transactionId": "<netting_transaction_id>",
	"status": "voided",
	"settledAccountId": "<cash_account_id>",
	"contraAccountId": "<clearing_account_id>",
	"amount": "5000",
	"settlementEntryDirection": "credit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"allowEitherDirection": false,
	"effectiveAtUpperBound": null,
	"description": "Manual sweep of two deposits",
	"created": "2026-12-03T06:51:32.876Z",
	"updated": "2026-12-03T06:51:43.773Z"
}
```

The request also renames the Settlement, which a `pending` Settlement allows, so the response carries the new `description`. The netting Transaction is voided with the Settlement, and the Settlement's Entry list is now empty. A `voided` Settlement is final and accepts only `metadata` edits. Voiding a `drafting` Settlement releases its Entries and creates no Transaction, so its `transactionId` and `amount` stay `null`. Voiding a `posted` Settlement is not allowed.

## Retries and resuming

A transition to `pending`, `posted` or `voided` commits in stages. While it is in flight the Settlement reports `processing`. This is not a target you can request. If a request is interrupted, send it again with the same `idempotency-key` and the same target. The Ledger resumes the transition and returns the Settlement in its final state. A request for a different target while one is processing answers `409` with the detail `Settlement is processing another transition`.

Repeating a void with the same key returns the `voided` Settlement with the same `updated` time. Attaching and removing Entries replay as `204`. For the retry window, scope and unknown-outcome rules, see [Idempotency](/api/conventions/#idempotency).

## Errors and limits

| Status | When                                                                                                                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | The `idempotency-key` is missing, an ID is malformed, `effectiveAtUpperBound` is sent with `drafting`, the Accounts use different Assets, or an Entry request does not hold 1 to 500 distinct IDs. |
| `403`  | The token lacks a permission. Voiding needs both write and delete, so only `org_admin` and `super_admin` can void. `org_readonly` can only read.                                                   |
| `404`  | The Ledger, Settlement or settled Account is missing or belongs to another Organization.                                                                                                           |
| `409`  | The request conflicts with the Settlement's state, as listed below.                                                                                                                                |
| `503`  | The database is unavailable.                                                                                                                                                                       |

A `409` answers when:

- No Entries are eligible, or a `drafting` Settlement has none attached when you move it on. The detail is `Settlement requires source Entries`, and the Settlement stays `drafting`.
- The net is zero, or does not fit in a signed 64-bit integer.
- The net runs against the Normal Balance and `allowEitherDirection` is `false`.
- More than 10000 Entries are selected, by automatic selection or by attaching.
- The settled and contra Accounts are not two distinct Accounts of the Ledger. Using the same Account for both answers `Settlement requires two distinct Accounts in its Ledger`.
- A `posted` or `voided` Settlement is asked for a different status. The detail is `Invalid Settlement transition`.
- Another transition is processing.
- A `posted` or `voided` Settlement receives a `description`.
- Entries are attached or removed while the Settlement is not `drafting`. The detail is `Only drafting Settlement membership can change`.
- An attached Entry is not eligible or is held by another Settlement. The detail is `Entries must be eligible and unassigned`.

An Entry is eligible when its Transaction is Posted and no active or posted Settlement holds it. Offsetting Entries that a Settlement created on its own settled Account are not eligible. Contra Entries are ordinary Entries and remain eligible.

Different Assets on the two Accounts answer like this.

```json
{
	"type": "BAD_REQUEST",
	"status": 400,
	"title": "Bad Request",
	"detail": "Settlement Accounts must use the same Asset",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

Read `type` and `status` rather than `detail`, as described in [Errors](/api/errors/).
