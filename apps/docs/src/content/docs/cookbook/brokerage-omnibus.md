---
title: Model a brokerage omnibus account
description: Record client cash and one security against a single omnibus bank account, record a trade from execution to External Settlement through a clearing Account, and reconcile client balances to the omnibus with a Category.
---

A broker holds its clients' cash in one omnibus account at a bank, so the bank sees one balance while the broker owes each client their own share. The Ledger records both views. The omnibus is an asset of the broker, and each client's cash is a liability. The broker must be able to show that the client balances add up to the omnibus. This page builds the chart of Accounts, records deposits, a trade from execution to External Settlement, a dividend and a withdrawal as Transactions and a Settlement, and reconciles the clients to the omnibus.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page reassigns `LEDGER_ID` and other variables that the Quickstart and the guides also use. Before you return to a guide, rerun the Quickstart from [Create a Ledger](/quickstart/#create-a-ledger). If you already cleaned up, rerun the whole Quickstart.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created, and adds a second Asset for one security. Amounts are Minor Units, so `"100000"` is 1000.00 USD. Every Transaction and Settlement needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## A security as an Asset

A ticker such as `ACME` is a valid Asset Code. The rules are in [Ledgers and Assets](/concepts/ledgers-and-assets/#assets). Shares are whole numbers, so the Minor Unit Exponent is `0` and the Amount `"10"` means 10 shares.

```bash
curl -s -X POST "$API/assets/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"code": "ACME", "name": "Acme Corp common stock", "minorUnitExponent": 0}'
```

Asset codes are unique per Organization. If you run this again, even with `acme` in lower case, the request answers `409` with `Asset code already exists`. That means the Asset exists, and it is harmless. A broker with many instruments creates one Asset per instrument. The Ledger records quantities. It does not store prices or value one Asset in another.

## Chart of Accounts

Normal Balances are from the broker's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account                                                      | Asset  | Normal Balance | Purpose                                                                                                               |
| ------------------------------------------------------------ | ------ | -------------- | --------------------------------------------------------------------------------------------------------------------- |
| Omnibus Cash at Bank                                         | `USD`  | `debit`        | The pooled bank account. An [Omnibus Account](/concepts/accounts/), and an asset of the broker.                       |
| Client Cash cus_3001, Client Cash cus_3002                   | `USD`  | `credit`       | One Account per client. What the broker owes each client in cash.                                                     |
| Unallocated Dividends                                        | `USD`  | `credit`       | Dividend cash received and not yet allocated to clients. Optional.                                                    |
| Trade Clearing                                               | `USD`  | `credit`       | Cash owed to the clearing house for trades that have reached External Settlement, until the bank payment is recorded. |
| Custody Holdings ACME                                        | `ACME` | `debit`        | The location side of the stock record: the shares held at the custodian for clients. It is not a broker asset.        |
| Client Holdings cus_3001 ACME, Client Holdings cus_3002 ACME | `ACME` | `credit`       | One Account per client. The shares the broker holds for each client.                                                  |

Two Categories group the client Accounts. Both are credit-normal, like their members.

- **Client Cash** holds the per-client cash Accounts and Unallocated Dividends. Its USD total is what the broker owes all its clients.
- **Client Securities** holds the per-client ACME Accounts. Its ACME total is the shares owed to clients, and it must equal Custody Holdings ACME.

A Category reports one total per Asset and never adds different Assets together, so the cash and share totals never mix. See [Categories](/concepts/categories/).

The client names above use a customer ID for readability. In production, name each client Account by a stable customer ID, because Account names are unique per Ledger. Account creation has no idempotency key, so a unique name turns a retried create into a `409` rather than a duplicate. Also store that ID as an External Reference in the Account's `metadata`, as the requests below do. See [Accounts](/concepts/accounts/) and [External Reference](/api/conventions/#external-reference). The lookup from a person to their Accounts stays in your system, while each Account carries the customer ID.

Each event posts the same Entries every time. This table is the posting summary to copy.

| Event                 | Status                   | Debit                              | Credit                               |
| --------------------- | ------------------------ | ---------------------------------- | ------------------------------------ |
| Cash deposit          | `posted`                 | Omnibus Cash at Bank               | Client Cash                          |
| Shares transferred in | `posted`                 | Custody Holdings ACME              | Client Holdings ACME                 |
| Trade, buy            | `pending`, then `posted` | Client Cash, Custody Holdings ACME | Trade Clearing, Client Holdings ACME |
| Settlement            | `posted`                 | Trade Clearing                     | Omnibus Cash at Bank                 |
| Dividend received     | `posted`                 | Omnibus Cash at Bank               | Unallocated Dividends                |
| Dividend allocated    | `posted`                 | Unallocated Dividends              | Client Cash                          |
| Withdrawal            | `posted`                 | Client Cash                        | Omnibus Cash at Bank                 |

Create the Ledger and keep its ID. Then define a helper that creates an Account and prints its ID, and create the eight Accounts. The client Accounts carry the customer ID in `metadata`.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Brokerage Ledger"}' | tee /dev/stderr | jq -r .id)

create_account() {
  META=${4:-'{}'}
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"$3\", \"metadata\": $META}" | tee /dev/stderr | jq -r .id
}

OMNIBUS_ID=$(create_account "Omnibus Cash at Bank" debit USD)
CLEARING_ID=$(create_account "Trade Clearing" credit USD)
UNALLOC_ID=$(create_account "Unallocated Dividends" credit USD)
CUSTODY_ID=$(create_account "Custody Holdings ACME" debit ACME)
ALICE_ID=$(create_account "Client Cash cus_3001" credit USD '{"customerId": "cus_3001"}')
BOB_ID=$(create_account "Client Cash cus_3002" credit USD '{"customerId": "cus_3002"}')
ALICE_SEC_ID=$(create_account "Client Holdings cus_3001 ACME" credit ACME '{"customerId": "cus_3001"}')
BOB_SEC_ID=$(create_account "Client Holdings cus_3002 ACME" credit ACME '{"customerId": "cus_3002"}')
```

Each new Account starts with every Balance at zero. Repeating `create_account "Client Cash cus_3001" ...` answers `409` with the detail `Account name already exists in Ledger: Client Cash cus_3001`.

Create the two Categories, then link the Accounts. Linking has no request body and answers `200`.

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

for ID in $ALICE_ID $BOB_ID $UNALLOC_ID; do
  curl -s -X PATCH "$CATEGORIES/$CASH_CAT_ID/accounts/$ID" -H "authorization: Bearer $TOKEN"
done

for ID in $ALICE_SEC_ID $BOB_SEC_ID; do
  curl -s -X PATCH "$CATEGORIES/$SEC_CAT_ID/accounts/$ID" -H "authorization: Bearer $TOKEN"
done
```

Link each later client the same way, and a new client's Account joins the total at once, because a Category reads its members' current balances. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Each step below creates one [Transaction](/concepts/transactions/) whose Debits and Credits balance. The Ledger records the Entries. Your own system decides when a movement happens and which client it concerns. Every Transaction carries a business reference in `metadata`, such as the deposit or trade ID. If a write ends with an unknown outcome, that reference lets you recognise whether it was recorded before you retry. See [Idempotency](/api/conventions/#idempotency).

Set the paths and define the helpers used below. `acct` reads a Posted Balance, `available` reads an Available Balance, and `category` reads a Category's Posted total.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"

acct() { curl -s "$API/ledgers/$LEDGER_ID/accounts/$1" -H "authorization: Bearer $TOKEN" | jq -r '.balances[] | select(.balanceType == "posted") | .amount'; }
available() { curl -s "$API/ledgers/$LEDGER_ID/accounts/$1" -H "authorization: Bearer $TOKEN" | jq -r '.balances[] | select(.balanceType == "availableBalance") | .amount'; }
category() { curl -s "$CATEGORIES/$1/balances" -H "authorization: Bearer $TOKEN" | jq -r '.assets[].balances[] | select(.balanceType == "posted") | .amount'; }
```

### 1. Record a client deposit

Alice (`cus_3001`) wires 1000.00 USD to the broker's omnibus account, and Bob (`cus_3002`) wires 500.00 USD. Post each at once, because the money has already arrived. This is Alice's deposit.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Deposit from cus_3001\",
    \"metadata\": {\"deposit\": \"dp_1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"debit\", \"amount\": \"100000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"credit\", \"amount\": \"100000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, description, metadata, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount}]}'
```

```json
{
	"status": "posted",
	"description": "Deposit from cus_3001",
	"metadata": {
		"deposit": "dp_1001"
	},
	"ledgerEntries": [
		{
			"accountId": "<omnibus_account_id>",
			"direction": "debit",
			"amount": "100000"
		},
		{
			"accountId": "<alice_cash_account_id>",
			"direction": "credit",
			"amount": "100000"
		}
	]
}
```

Create Bob's deposit now, because later balances include it.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Deposit from cus_3002\",
    \"metadata\": {\"deposit\": \"dp_1002\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"debit\", \"amount\": \"50000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BOB_ID\", \"direction\": \"credit\", \"amount\": \"50000\", \"assetCode\": \"USD\"}
    ]
  }" | jq -c '{status, description}'
```

```text
{"status":"posted","description":"Deposit from cus_3002"}
```

The bank statement for the omnibus account is the source of truth for what arrived. Create the Transaction when your bank feed reports the deposit, and decide in your own system which client it belongs to.

### 2. Transfer shares in

Bob moves 20 shares of ACME from another broker. The shares now sit with the custodian, and the broker holds them for Bob. Post the Transaction at once, with `{"transferIn": "ti_1001"}` as its `metadata`.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Transfer in of 20 ACME for cus_3002\",
    \"metadata\": {\"transferIn\": \"ti_1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$CUSTODY_ID\", \"direction\": \"debit\", \"amount\": \"20\", \"assetCode\": \"ACME\"},
      {\"accountId\": \"$BOB_SEC_ID\", \"direction\": \"credit\", \"amount\": \"20\", \"assetCode\": \"ACME\"}
    ]
  }" | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "Transfer in of 20 ACME for cus_3002" }
```

### 3. Record a trade at execution, Pending

Alice buys 10 shares of ACME at 50.00 USD, which is 500.00 USD. The trade is executed today, and under delivery-versus-payment the cash and the shares both move when the trade reaches External Settlement, which is the market's or clearing house's completion of the trade, not a Ledger state. Until then, record it as one Pending Transaction with four Entries, two in each Asset, so the cash and the shares are held together or not at all. The Debits equal the Credits for each Asset. Keep the Transaction ID.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
TRADE_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"cus_3001 buys 10 ACME at 50.00\",
    \"metadata\": {\"trade\": \"T-1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"50000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CLEARING_ID\", \"direction\": \"credit\", \"amount\": \"50000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$CUSTODY_ID\", \"direction\": \"debit\", \"amount\": \"10\", \"assetCode\": \"ACME\"},
      {\"accountId\": \"$ALICE_SEC_ID\", \"direction\": \"credit\", \"amount\": \"10\", \"assetCode\": \"ACME\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

Read Alice's cash and her shares while the trade is open.

```bash
for ID in $ALICE_ID $ALICE_SEC_ID; do
  curl -s "$API/ledgers/$LEDGER_ID/accounts/$ID" \
    -H "authorization: Bearer $TOKEN" | jq -c '[.balances[] | {balanceType, amount}]'
done
```

```json
[{"balanceType":"pending","amount":"50000"},{"balanceType":"posted","amount":"100000"},{"balanceType":"availableBalance","amount":"50000"}]
[{"balanceType":"pending","amount":"10"},{"balanceType":"posted","amount":"0"},{"balanceType":"availableBalance","amount":"0"}]
```

Her Available Balance is `50000`, so a check against it excludes the 500.00 USD that the trade reserved, while her Posted Balance is still `100000`. The shares show as Pending `10`, and stay at `0` Available until the trade reaches External Settlement, because a credit-normal Account does not make an incoming Pending Credit available. See [Balances](/concepts/balances/) for how each Balance counts a Pending Transaction.

### 4. Post the trade on External Settlement

On settlement date, when the market or clearing house reports the trade has reached External Settlement, post the Transaction. Posting makes the Entries immutable and moves both Assets at once.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/$TRADE_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | jq -c '{status}'
```

```json
{ "status": "posted" }
```

Alice's Posted Balance is now `50000` and her Posted ACME is `10`. The Ledger has not yet recorded the cash leaving the omnibus. Until it does, the cash sits in Trade Clearing as a liability to the clearing house, and the omnibus is higher than the client total by that amount. If your bank feed reports the payment later than the clearing house reports External Settlement, the difference stays in Trade Clearing until it does, and the reconciliation below shows it.

If the trade fails, void the Pending Transaction instead, with an `org_admin` token. See [Post Transactions](/guides/post-transactions/) for voiding and for the errors of each step.

### 5. Move the cash with a Settlement

The cash leaves the omnibus once your bank feed reports the payment to the clearing house, so run the Ledger Account Settlement then. A [Settlement](/concepts/settlements/) is a Ledger resource and is not the External Settlement of the trade. It nets the Posted Entries on Trade Clearing against a contra Account in the same Ledger and Asset, and creates the netting Transaction. Use the omnibus as the contra Account. Trade Clearing is credit-normal and holds a Posted Credit of 50000, so the Settlement debits Trade Clearing and credits the omnibus.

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
  }" | jq -c '{status, amount, settlementEntryDirection}'
```

```json
{ "status": "posted", "amount": "50000", "settlementEntryDirection": "debit" }
```

Trade Clearing returns to zero, and the omnibus falls by the amount paid. Creating the Settlement as `posted` posts the netting Transaction in one step. For a pending Settlement that you review first, and for the selection and void rules, see [Settle accounts](/guides/settle-accounts/).

Only Posted Entries are swept, so run the Settlement after the trade is posted. A Settlement over Entries that net to zero is refused. A net against the Normal Balance is refused too, unless the request sets `allowEitherDirection`. That can happen here: after client sells, Trade Clearing can hold a receivable, which is a net Debit on a credit-normal Account. See [Errors and limits](/guides/settle-accounts/#errors-and-limits).

### 6. Allocate a dividend

ACME pays 0.50 USD per share. Entitlement uses each client's Posted share count at the record date. The Ledger reads current balances only: an Account read has no as-of date, and the Transaction list has no Account or time filter. So your system must capture the counts on the record date. Read each client's Posted ACME and save the result, here to a file standing in for your database.

```bash
RECORD_DATE=$(date -u +%F)
for CLIENT in cus_3001:$ALICE_SEC_ID cus_3002:$BOB_SEC_ID; do
  SHARES=$(acct ${CLIENT##*:})
  echo "{\"recordDate\": \"$RECORD_DATE\", \"customerId\": \"${CLIENT%%:*}\", \"shares\": $SHARES}"
done | jq -c . > record-date.json

cat record-date.json
```

```json
{"recordDate":"2026-12-05","customerId":"cus_3001","shares":10}
{"recordDate":"2026-12-05","customerId":"cus_3002","shares":20}
```

When the custodian pays 15.00 USD into the omnibus, you can Credit Unallocated Dividends first, which keeps the cash visible until you allocate it. Skip this account if you allocate directly.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"ACME dividend received, 0.50 per share\",
    \"metadata\": {\"dividend\": \"ACME-2026-Q4\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"debit\", \"amount\": \"1500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$UNALLOC_ID\", \"direction\": \"credit\", \"amount\": \"1500\", \"assetCode\": \"USD\"}
    ]
  }" | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "ACME dividend received, 0.50 per share" }
```

Then allocate it to the clients in one Transaction, using the saved counts. Each share earns 50 Minor Units. The Debit on Unallocated Dividends equals the total of the client Credits.

```bash
ENTRIES=""; TOTAL=0
while read -r LINE; do
  CUSTOMER=$(echo "$LINE" | jq -r .customerId); SHARES=$(echo "$LINE" | jq -r .shares)
  if [ "$CUSTOMER" = cus_3001 ]; then ACCOUNT=$ALICE_ID; else ACCOUNT=$BOB_ID; fi
  AMOUNT=$((SHARES * 50)); TOTAL=$((TOTAL + AMOUNT))
  ENTRIES="$ENTRIES,{\"accountId\": \"$ACCOUNT\", \"direction\": \"credit\", \"amount\": \"$AMOUNT\", \"assetCode\": \"USD\"}"
done < record-date.json

IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"ACME dividend allocated, 0.50 per share\",
    \"metadata\": {\"dividend\": \"ACME-2026-Q4\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$UNALLOC_ID\", \"direction\": \"debit\", \"amount\": \"$TOTAL\", \"assetCode\": \"USD\"}$ENTRIES
    ]
  }" | jq -c '[.ledgerEntries[] | {direction, amount}]'
```

```text
[{"direction":"debit","amount":"1500"},{"direction":"credit","amount":"500"},{"direction":"credit","amount":"1000"}]
```

Alice is credited 5.00 USD and Bob 10.00 USD, and Unallocated Dividends returns to `0`. The same shape records interest. A Transaction holds 2 to 200 Entries, so one Transaction can Debit Unallocated Dividends once and Credit up to 199 clients, and that allocation is atomic. For more clients, split the allocation into batches of up to 199, each with its own Debit. Each batch is atomic, but the allocation as a whole is not, so record a batch reference in `metadata` and check which batches exist before you retry.

### 7. Pay out a client withdrawal

Alice withdraws 100.00 USD to her own bank. Check her Available Balance first.

```bash
available $ALICE_ID
```

```text
50500
```

Then record the payout. This posts at once. To hold the cash while the bank pays out, create the Transaction as `pending` and post it when the payout is final, exactly as step 3 does for the trade.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Withdrawal to cus_3001's bank\",
    \"metadata\": {\"withdrawal\": \"wd_1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$OMNIBUS_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"}
    ]
  }" | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "Withdrawal to cus_3001's bank" }
```

:::caution
The Ledger does not reject a Transaction that overdraws a client Account. Reading a balance and then creating a Transaction is not atomic, so two concurrent orders can both pass your check. Serialize writes for each client in your own system. See [Negative Balances](/concepts/balances/#negative-balances).
:::

## Reconcile the clients to the omnibus

The omnibus is one balance, and the client Accounts are the split of that balance. The rule is that the omnibus equals the Client Cash total plus any cash still held in Trade Clearing. The Category read adds every linked Account once, so the sum needs no work from you. Define `reconcile` and run it.

```bash
reconcile() {
  OMNIBUS=$(acct $OMNIBUS_ID); CLIENTS=$(category $CASH_CAT_ID); CLEARING=$(acct $CLEARING_ID)
  echo "omnibus $OMNIBUS = clients $CLIENTS + clearing $CLEARING ($((CLIENTS + CLEARING)))"
}

reconcile
```

```text
omnibus 91500 = clients 91500 + clearing 0 (91500)
```

Running it after each step gives these Posted amounts, in Minor Units.

| Stage                          | Omnibus  | Clients  | Clearing |
| ------------------------------ | -------- | -------- | -------- |
| Deposits and share transfer in | `150000` | `150000` | `0`      |
| Trade posted                   | `150000` | `100000` | `50000`  |
| Settlement                     | `100000` | `100000` | `0`      |
| Dividend received, unallocated | `101500` | `101500` | `0`      |
| Dividend allocated             | `101500` | `101500` | `0`      |
| Withdrawal                     | `91500`  | `91500`  | `0`      |

After the trade posts and before the Settlement, the omnibus is `50000` higher than the clients, and that difference is exactly Trade Clearing, the cash the broker owes the clearing house. The dividend cash counts in Clients while it is unallocated, because Unallocated Dividends is in the Client Cash Category. At the end, the clients hold Alice `40500` and Bob `51000`. A difference you cannot explain is a break. The Ledger keeps the Entries behind every Account, so investigate by listing them. Do not adjust a client Account to hide it.

Then compare the omnibus Account to the bank statement for the real account. The statement lives outside the Ledger, so the comparison is yours to run. A difference means a deposit or payout is missing from the Ledger, or the statement shows an item you have not recorded. A [Balance Monitor](/concepts/balance-monitors/) can alert you when a client Account goes negative or the omnibus drops below a floor, and it never blocks a Transaction. See [Monitor balances](/guides/monitor-balances/).

The securities reconcile the same way. The Client Securities total and Custody Holdings ACME must agree.

```bash
echo "custody $(acct $CUSTODY_ID) = clients $(category $SEC_CAT_ID)"
```

```text
custody 30 = clients 30
```

Both read 30 shares. The Ledger holds the quantity. The custodian's statement is the record that the shares exist, and you compare it to Custody Holdings ACME outside the Ledger.

## What lives outside the Ledger

- **Market data and pricing.** The Ledger records share counts and cash. Prices, the value of a position and profit and loss come from your market data. Your system works out the 50.00 USD price and the 0.50 USD dividend rate before it creates a Transaction.
- **Record-date counts.** The Ledger has no as-of balance read. Capture the share counts on the record date and keep them, as step 6 does.
- **The bank statement.** The omnibus account's statement is the external record you reconcile against. Keep the statement and any matching to the Ledger's Entries in your own system, with the bank as an External Party.
- **Order routing and execution.** Orders, fills, partial fills and cancellations. The Ledger records the money and shares that result, and it does not model an order. Create the Pending Transaction when your system agrees a trade.
- **Custody and clearing records.** The custodian's and clearing house's statements. Compare them to Custody Holdings ACME and Trade Clearing.
- **Clients and identity.** KYC, which person owns which Account, and eligibility to trade. Keep that lookup in your own system. Each Account can carry the customer ID in `metadata`.
- **Trading limits and margin.** Enforce them before you create the Transaction, as the caveat above explains.
- **Client statements and tax reporting.** Build them from Ledger reads.

## Related

- Concepts: [Ledgers and Assets](/concepts/ledgers-and-assets/), [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/), [Categories](/concepts/categories/) and [Settlements](/concepts/settlements/)
- Guides: [Post Transactions](/guides/post-transactions/), [Category balances](/guides/category-balances/), [Settle accounts](/guides/settle-accounts/) and [Monitor balances](/guides/monitor-balances/)
- Reference: [Assets](/reference#tag/assets), [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories), [Ledger Transactions](/reference#tag/ledger-transactions) and [Ledger Account Settlements](/reference#tag/ledger-account-settlements)
