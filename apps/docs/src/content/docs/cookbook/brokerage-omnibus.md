---
title: Model a brokerage omnibus account
description: Record client cash and one security against a single omnibus bank account, record a trade from execution to External Settlement through a clearing Account, and reconcile client balances to the omnibus with a Category.
---

A broker holds its clients' cash in one omnibus account at a bank, so the bank sees one balance while the broker owes each client their own share. The Ledger records both views. The omnibus is an asset of the broker, and each client's cash is a liability. The broker must be able to show that the client balances add up to the omnibus. This page builds the chart of Accounts, records deposits, a trade from execution to External Settlement, a dividend and a withdrawal as Transactions and a Settlement, and reconciles the clients to the omnibus.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created, and adds a second Asset for one security. Amounts are Minor Units, so `"100000"` is 1000.00 USD. Every Transaction and Settlement needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## A security as an Asset

A ticker such as `ACME` is a valid Asset Code. The rules are in [Ledgers and Assets](/concepts/ledgers-and-assets/#assets). Shares are whole numbers, so the Minor Unit Exponent is `0` and the Amount `"10"` means 10 shares.

```bash
curl -s -X POST "$API/assets/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"code": "ACME", "name": "Acme Corp common stock", "minorUnitExponent": 0}'
```

```json
{
	"id": "<acme_asset_id>",
	"code": "ACME",
	"name": "Acme Corp common stock",
	"minorUnitExponent": 0,
	"created": "2026-12-05T08:07:08.566Z",
	"updated": "2026-12-05T08:07:08.566Z"
}
```

Asset codes are unique per Organization. If you run this again, even with `acme` in lower case, the request answers `409` with `Asset code already exists`. That means the Asset exists, and it is harmless. A broker with many instruments creates one Asset per instrument. The Ledger records quantities. It does not store prices or value one Asset in another.

## Chart of Accounts

Normal Balances are from the broker's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account                                              | Asset  | Normal Balance | Purpose                                                                                                               |
| ---------------------------------------------------- | ------ | -------------- | --------------------------------------------------------------------------------------------------------------------- |
| Omnibus Cash at Bank                                 | `USD`  | `debit`        | The broker's [Omnibus Account](/concepts/accounts/#normal-balance). An asset.                                         |
| Client Cash Alice, Client Cash Bob                   | `USD`  | `credit`       | One credit-normal Account per client. What the broker owes each client in cash.                                       |
| Trade Clearing                                       | `USD`  | `credit`       | Cash owed to the clearing house for trades that have reached External Settlement, until the bank payment is recorded. |
| Custody Holdings ACME                                | `ACME` | `debit`        | Shares the broker holds at its custodian. An asset.                                                                   |
| Client Holdings Alice ACME, Client Holdings Bob ACME | `ACME` | `credit`       | One Account per client. The shares the broker holds for each client.                                                  |

Two Categories group the client Accounts. Both are credit-normal, like their members.

- **Client Cash** holds the per-client cash Accounts. Its USD total is what the broker owes all its clients, and it must equal the omnibus Account's balance.
- **Client Securities** holds the per-client ACME Accounts. Its ACME total is the shares owed to clients, and it must equal Custody Holdings ACME.

A Category reports one total per Asset and never adds different Assets together, so the cash and share totals never mix. See [Categories](/concepts/categories/). Create one Account per client and link it to its Category when you create it.

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Brokerage Ledger"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<ledger_id>",
	"name": "Brokerage Ledger",
	"created": "2026-12-05T08:07:08.597Z",
	"updated": "2026-12-05T08:07:08.597Z"
}
```

Define a helper that creates an Account in a given Asset and prints its ID, then create the seven Accounts.

```bash
create_account() {
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"$3\"}" | tee /dev/stderr | jq -r .id
}

OMNIBUS_ID=$(create_account "Omnibus Cash at Bank" debit USD)
CLEARING_ID=$(create_account "Trade Clearing" credit USD)
ALICE_ID=$(create_account "Client Cash Alice" credit USD)
BOB_ID=$(create_account "Client Cash Bob" credit USD)
CUSTODY_ID=$(create_account "Custody Holdings ACME" debit ACME)
ALICE_SEC_ID=$(create_account "Client Holdings Alice ACME" credit ACME)
BOB_SEC_ID=$(create_account "Client Holdings Bob ACME" credit ACME)
```

Each response is a new Account with all Balances at zero. This is the omnibus.

```json
{
	"id": "<omnibus_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Omnibus Cash at Bank",
	"normalBalance": "debit",
	"assetId": "<usd_asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"balances": [
		{ "balanceType": "pending", "credits": "0", "debits": "0", "amount": "0" },
		{ "balanceType": "posted", "credits": "0", "debits": "0", "amount": "0" },
		{ "balanceType": "availableBalance", "credits": "0", "debits": "0", "amount": "0" }
	],
	"lockVersion": 1,
	"created": "2026-12-05T08:07:08.618Z",
	"updated": "2026-12-05T08:07:08.618Z"
}
```

Create the two Categories, then link each client Account. Linking has no request body and answers `200` with no response body.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"

CASH_CAT_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Client Cash", "description": "Cash the broker owes its clients", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

SEC_CAT_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Client Securities", "description": "Securities the broker holds for its clients", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

for ID in $ALICE_ID $BOB_ID; do
  curl -s -i -X PATCH "$CATEGORIES/$CASH_CAT_ID/accounts/$ID" -H "authorization: Bearer $TOKEN" | head -1
done

for ID in $ALICE_SEC_ID $BOB_SEC_ID; do
  curl -s -i -X PATCH "$CATEGORIES/$SEC_CAT_ID/accounts/$ID" -H "authorization: Bearer $TOKEN" | head -1
done
```

The first Category is shown here. Each of the four links answers like this.

```json
{
	"id": "<cash_category_id>",
	"ledgerId": "<ledger_id>",
	"name": "Client Cash",
	"description": "Cash the broker owes its clients",
	"normalBalance": "credit",
	"created": "2026-12-05T08:07:08.783Z",
	"updated": "2026-12-05T08:07:08.783Z"
}
```

```http
HTTP/1.1 200 OK
HTTP/1.1 200 OK
```

Link each later client the same way, and a new client's Account joins the total at once, because a Category reads its members' current balances. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Set the Transactions path. Each step below creates one [Transaction](/concepts/transactions/) whose Debits and Credits balance. The Ledger records the Entries. Your own system decides when a movement happens and which client it concerns.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"
```

Define `reconcile` now, so that you can run it after any step. It prints the Posted Balances that [Reconcile the clients to the omnibus](#reconcile-the-clients-to-the-omnibus) compares.

```bash
posted_amount() {
  jq -r '.. | objects | select(.balanceType? == "posted") | .amount'
}
reconcile() {
  echo "omnibus:  $(curl -s "$API/ledgers/$LEDGER_ID/accounts/$OMNIBUS_ID" -H "authorization: Bearer $TOKEN" | posted_amount)"
  echo "clients:  $(curl -s "$CATEGORIES/$CASH_CAT_ID/balances" -H "authorization: Bearer $TOKEN" | posted_amount)"
  echo "clearing: $(curl -s "$API/ledgers/$LEDGER_ID/accounts/$CLEARING_ID" -H "authorization: Bearer $TOKEN" | posted_amount)"
}
```

### 1. Record a client deposit

Alice wires 1000.00 USD to the broker's omnibus account, and Bob wires 500.00 USD. The omnibus cash increases with a Debit, and what the broker owes the client increases with a Credit. Post each at once, because the money has already arrived. This is Alice's deposit.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Deposit from Alice\",
    \"ledgerEntries\": [
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"debit\", \"amount\": \"100000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"credit\", \"amount\": \"100000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"ledgerEntries": [
		{
			"accountId": "<omnibus_account_id>",
			"direction": "debit",
			"amount": "100000",
			"assetCode": "USD"
		},
		{
			"accountId": "<alice_cash_account_id>",
			"direction": "credit",
			"amount": "100000",
			"assetCode": "USD"
		}
	]
}
```

Debit Omnibus Cash at Bank, Credit Client Cash Alice. Bob's deposit is the same request with `"50000"` and `$BOB_ID`. Later balances include it, so create it now.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Deposit from Bob\",
    \"ledgerEntries\": [
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"debit\", \"amount\": \"50000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BOB_ID\", \"direction\": \"credit\", \"amount\": \"50000\", \"assetCode\": \"USD\"}
    ]
  }" | jq -c '{status, description}'
```

The bank statement for the omnibus account is the source of truth for what arrived. Create the Transaction when your bank feed reports the deposit, and decide in your own system which client it belongs to.

### 2. Record a trade at execution, Pending

Alice buys 10 shares of ACME at 50.00 USD, which is 500.00 USD. The trade is executed today, and under delivery-versus-payment the cash and the shares both move when the trade reaches External Settlement, which is the market's or clearing house's completion of the trade, not a Ledger state. Until then, record it as one Pending Transaction with four Entries, two in each Asset, so the cash and the shares are held together or not at all. The Debits equal the Credits for each Asset.

- Debit Client Cash Alice and Credit Trade Clearing, 50000 USD. The client's cash is reserved, and the broker now owes the clearing house.
- Debit Custody Holdings ACME and Credit Client Holdings Alice ACME, 10 ACME. The broker's custody position grows by the shares it holds for Alice.

Keep the Transaction ID.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
TRADE_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"Alice buys 10 ACME at 50.00\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"50000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CLEARING_ID\", \"direction\": \"credit\", \"amount\": \"50000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CUSTODY_ID\", \"direction\": \"debit\", \"amount\": \"10\", \"assetCode\": \"ACME\"},
      {\"accountId\": \"$ALICE_SEC_ID\", \"direction\": \"credit\", \"amount\": \"10\", \"assetCode\": \"ACME\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

The response is a Transaction with `status` set to `pending` and the four Entries. Read Alice's cash while the trade is open.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ALICE_ID" \
  -H "authorization: Bearer $TOKEN" | jq .balances
```

```json
[
	{ "balanceType": "pending", "credits": "100000", "debits": "50000", "amount": "50000" },
	{ "balanceType": "posted", "credits": "100000", "debits": "0", "amount": "100000" },
	{ "balanceType": "availableBalance", "credits": "100000", "debits": "50000", "amount": "50000" }
]
```

The Available Balance is `50000`, so a check against the Available Balance excludes the 500.00 USD that the trade reserved. The Ledger does not block the spend itself. Her Posted Balance is still `100000`. Her shares are not yet available either.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ALICE_SEC_ID" \
  -H "authorization: Bearer $TOKEN" | jq .balances
```

```json
[
	{ "balanceType": "pending", "credits": "10", "debits": "0", "amount": "10" },
	{ "balanceType": "posted", "credits": "0", "debits": "0", "amount": "0" },
	{ "balanceType": "availableBalance", "credits": "0", "debits": "0", "amount": "0" }
]
```

The Pending Balance shows the 10 shares on their way in, and the Available Balance stays at `0` until the trade reaches External Settlement. A credit-normal Account does not make an incoming Pending Credit available. See [Balances](/concepts/balances/) for how each Balance counts a Pending Transaction.

### 3. Post the trade on External Settlement

On settlement date, when the market or clearing house reports the trade has reached External Settlement, post the Transaction. Posting makes the Entries immutable and moves both Assets at once.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/$TRADE_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | jq '{status, postedAt}'
```

```json
{
	"status": "posted",
	"postedAt": "2026-12-05T08:07:09.280Z"
}
```

Alice's Posted Balance is now `50000` and her Posted ACME is `10`. The Ledger has not yet recorded the cash leaving the omnibus. Until it does, the cash sits in Trade Clearing as a liability to the clearing house, and the omnibus is higher than the client total by that amount. The next step records the cash movement. If your bank feed reports the debit later than the clearing house reports External Settlement, the difference stays in Trade Clearing until it does, and the reconciliation below shows it.

If the trade fails, void the Pending Transaction instead, with an `org_admin` token. See [Post Transactions](/guides/post-transactions/) for voiding and for the errors of each step.

### 4. Move the cash with a Settlement

The cash leaves the omnibus when the trade reaches External Settlement, so run the Ledger Account Settlement on settlement date, once your bank feed reports the payment to the clearing house. A [Settlement](/concepts/settlements/) is a Ledger resource and is not the External Settlement of the trade. It nets the Posted Entries on Trade Clearing against a contra Account in the same Ledger and Asset, and creates the netting Transaction. Use the omnibus as the contra Account. Trade Clearing is credit-normal and holds a Posted Credit of 50000, so the Settlement debits Trade Clearing and credits the omnibus.

```bash
SETTLEMENTS="$API/ledgers/$LEDGER_ID/settlements"
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"settledAccountId\": \"$CLEARING_ID\",
    \"contraAccountId\": \"$OMNIBUS_ID\",
    \"status\": \"posted\",
    \"description\": \"Pay clearing house for trades\"
  }" | jq '{status, amount, settlementEntryDirection, settledAccountId, contraAccountId}'
```

```json
{
	"status": "posted",
	"amount": "50000",
	"settlementEntryDirection": "debit",
	"settledAccountId": "<clearing_account_id>",
	"contraAccountId": "<omnibus_account_id>"
}
```

The `amount` is `"50000"`. `settlementEntryDirection` is `debit`, the Entry the Settlement adds to Trade Clearing, and its contra Entry is a Credit on the omnibus. Trade Clearing returns to zero, and the omnibus falls by the amount paid. Creating the Settlement as `posted` posts the netting Transaction in one step. For a pending Settlement that you review first, and for the selection and void rules, see [Settle accounts](/guides/settle-accounts/).

Only Posted Entries are swept, so run the Settlement after the trade is posted. A Settlement over Entries that net to zero, or to the opposite of the Normal Balance, is refused. See [Errors and limits](/guides/settle-accounts/#errors-and-limits).

### 5. Allocate a dividend

ACME pays 0.50 USD per share, and Alice holds 10 shares, so she is owed 5.00 USD. The custodian pays the cash into the omnibus, and your system works out each client's share from the share counts you read from the Ledger. Record the allocation to Alice as one Transaction.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"ACME dividend, 0.50 per share\",
    \"ledgerEntries\": [
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"debit\", \"amount\": \"500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"credit\", \"amount\": \"500\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"ledgerEntries": [
		{
			"accountId": "<omnibus_account_id>",
			"direction": "debit",
			"amount": "500",
			"assetCode": "USD"
		},
		{
			"accountId": "<alice_cash_account_id>",
			"direction": "credit",
			"amount": "500",
			"assetCode": "USD"
		}
	]
}
```

Debit Omnibus Cash at Bank, Credit Client Cash Alice. The same shape records interest. With many holders, send one Transaction per client. A Transaction holds 2 to 200 Entries, so one Transaction can debit the omnibus once and credit up to 199 clients, which keeps that allocation atomic. A larger allocation must be split across Transactions, and each Transaction is then atomic on its own, but the allocation as a whole is not.

### 6. Pay out a client withdrawal

Alice withdraws 100.00 USD to her own bank. Check her Available Balance first, as [Reading balances](#reading-balances) shows, then record the payout. The omnibus cash decreases with a Credit, and the broker's liability to Alice decreases with a Debit.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Withdrawal to Alice's bank\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"ledgerEntries": [
		{
			"accountId": "<alice_cash_account_id>",
			"direction": "debit",
			"amount": "10000",
			"assetCode": "USD"
		},
		{
			"accountId": "<omnibus_account_id>",
			"direction": "credit",
			"amount": "10000",
			"assetCode": "USD"
		}
	]
}
```

Debit Client Cash Alice, Credit Omnibus Cash at Bank. This posts at once. To hold the cash while the bank pays out, create the Transaction as `pending` and post it when the payout is final, exactly as step 2 does for the trade.

## Reconcile the clients to the omnibus

The omnibus is one balance, and the client Accounts are the split of that balance. The rule is that the omnibus equals the Client Cash total, plus any cash still held in Trade Clearing. Compare the Posted Balances of the three with the `reconcile` helper you defined before the money movements.

The Category read adds every linked client Account once, so the sum needs no work from you. Run `reconcile` at each stage. After the two deposits, the omnibus and the clients agree.

```text
omnibus:  150000
clients:  150000
clearing: 0
```

After step 3, the trade has posted and nothing has been swept. The omnibus is `50000` higher than the clients, and that difference is exactly Trade Clearing, the cash the broker owes the clearing house.

```text
omnibus:  150000
clients:  100000
clearing: 50000
```

After the Settlement in step 4, Trade Clearing is empty and the omnibus has fallen to meet the clients.

```text
omnibus:  100000
clients:  100000
clearing: 0
```

After the dividend and the withdrawal, they still agree.

```text
omnibus:  90500
clients:  90500
clearing: 0
```

A difference you cannot explain is a break. The Ledger keeps the Entries behind every Account, so investigate by listing them. Do not adjust a client Account to hide it.

Then compare the omnibus Account to the bank statement for the real account. The statement lives outside the Ledger, so the comparison is yours to run. A difference means a deposit or payout is missing from the Ledger, or the statement shows an item you have not recorded.

The securities reconcile the same way. Read the Client Securities Category and Custody Holdings ACME, and the two ACME totals must agree.

```bash
curl -s "$CATEGORIES/$SEC_CAT_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<securities_category_id>",
	"normalBalance": "credit",
	"assets": [
		{
			"assetId": "<acme_asset_id>",
			"assetCode": "ACME",
			"minorUnitExponent": 0,
			"balances": [
				{ "balanceType": "pending", "credits": "10", "debits": "0", "amount": "10" },
				{ "balanceType": "posted", "credits": "10", "debits": "0", "amount": "10" },
				{ "balanceType": "availableBalance", "credits": "10", "debits": "0", "amount": "10" }
			]
		}
	]
}
```

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$CUSTODY_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Custody Holdings ACME",
	"normalBalance": "debit",
	"balances": [
		{ "balanceType": "pending", "credits": "0", "debits": "10", "amount": "10" },
		{ "balanceType": "posted", "credits": "0", "debits": "10", "amount": "10" },
		{ "balanceType": "availableBalance", "credits": "0", "debits": "10", "amount": "10" }
	]
}
```

Both read 10 shares. The Ledger holds the quantity. The custodian's statement is the record that the shares exist, and you compare it to Custody Holdings ACME outside the Ledger.

## Reading balances

### One client before a spend or withdrawal

Before you accept a withdrawal or a purchase, read the client's Available Balance. It excludes cash reserved by a Pending trade or payout. This is Alice's cash account at the end of the steps above.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ALICE_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Client Cash Alice",
	"normalBalance": "credit",
	"balances": [
		{ "balanceType": "pending", "credits": "100500", "debits": "60000", "amount": "40500" },
		{ "balanceType": "posted", "credits": "100500", "debits": "60000", "amount": "40500" },
		{ "balanceType": "availableBalance", "credits": "100500", "debits": "60000", "amount": "40500" }
	]
}
```

Alice holds 405.00 USD: 1000.00 deposited, 500.00 spent on the trade, 5.00 of dividend and 100.00 withdrawn.

:::caution
The Ledger does not reject a Transaction that overdraws a client Account. Reading a balance and then creating a Transaction is not atomic, so two concurrent orders can both pass your check. Serialize writes for each client in your own system. See [Negative Balances](/concepts/balances/#negative-balances).
:::

### Total client cash and the omnibus

Read the Client Cash Category for what the broker owes all its clients.

```bash
curl -s "$CATEGORIES/$CASH_CAT_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<cash_category_id>",
	"normalBalance": "credit",
	"assets": [
		{
			"assetId": "<usd_asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2,
			"balances": [
				{ "balanceType": "pending", "credits": "150500", "debits": "60000", "amount": "90500" },
				{ "balanceType": "posted", "credits": "150500", "debits": "60000", "amount": "90500" },
				{ "balanceType": "availableBalance", "credits": "150500", "debits": "60000", "amount": "90500" }
			]
		}
	]
}
```

The broker owes its clients 905.00 USD: Alice's `40500` and Bob's `50000`. Read the omnibus the same way.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$OMNIBUS_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Omnibus Cash at Bank",
	"normalBalance": "debit",
	"balances": [
		{ "balanceType": "pending", "credits": "60000", "debits": "150500", "amount": "90500" },
		{ "balanceType": "posted", "credits": "60000", "debits": "150500", "amount": "90500" },
		{ "balanceType": "availableBalance", "credits": "60000", "debits": "150500", "amount": "90500" }
	]
}
```

The omnibus reads `90500`, the same as the clients. A Balance Monitor can alert you when a client Account goes negative or the omnibus drops below a floor, and it never blocks a Transaction. See [Monitor balances](/guides/monitor-balances/).

## What lives outside the Ledger

- **Market data and pricing.** The Ledger records share counts and cash. Prices, the value of a position and profit and loss come from your market data. Your system works out the 50.00 USD price and the 0.50 USD dividend rate before it creates a Transaction.
- **The bank statement.** The omnibus account's statement is the external record you reconcile against. Keep the statement and any matching to the Ledger's Entries in your own system, with the bank as an External Party.
- **Order routing and execution.** Orders, fills, partial fills and cancellations. The Ledger records the money and shares that result, and it does not model an order. Create the Pending Transaction when your system agrees a trade.
- **Custody and clearing records.** The custodian's and clearing house's statements. Compare them to Custody Holdings ACME and Trade Clearing.
- **Clients and identity.** KYC, which client owns which Account, and eligibility to trade. Keep that mapping in your own system. The Ledger only knows the Account.
- **Trading limits and margin.** Enforce them before you create the Transaction, as the caveat above explains.
- **Client statements and tax reporting.** Build them from Ledger reads.

## Related

- Concepts: [Ledgers and Assets](/concepts/ledgers-and-assets/), [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/), [Categories](/concepts/categories/) and [Settlements](/concepts/settlements/)
- Guides: [Post Transactions](/guides/post-transactions/), [Category balances](/guides/category-balances/), [Settle accounts](/guides/settle-accounts/) and [Monitor balances](/guides/monitor-balances/)
- Reference: [Assets](/reference#tag/assets), [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories), [Ledger Transactions](/reference#tag/ledger-transactions) and [Ledger Account Settlements](/reference#tag/ledger-account-settlements)
