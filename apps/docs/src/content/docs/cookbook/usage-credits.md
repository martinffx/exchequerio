---
title: Model prepaid Usage Credits
description: Record purchased and promotional Usage Credits, usage drawdown, expiry and revenue recognition on the Ledger, with one Unearned Revenue Account per customer, and reconcile cash, revenue and outstanding Usage Credits.
---

A SaaS or API company sells prepaid Usage Credits. A customer pays up front, spends the Usage Credits as it uses the product, and loses any that expire. Until the Usage Credits are spent, the company has been paid for service it has not yet delivered. The Ledger records both the Usage Credits each customer holds and the money the company has earned from them. This page builds the chart of Accounts, records the common Usage Credit events as Transactions, and reconciles the totals.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It reassigns `LEDGER_ID`, `CASH_ID`, `CATEGORIES` and `TRANSACTIONS`, which the guides also use, so before you return to a guide, rerun the Quickstart from [Create a Ledger](/quickstart/#create-a-ledger). If you already cleaned up, rerun the whole Quickstart.

It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created, and adds a second Asset for the Usage Credits. Every Transaction needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## Usage Credits as an Asset, not as money

You can record a customer's Usage Credits as US dollars, or as an Asset of their own. This page uses an Asset, because the Usage Credit is the unit the customer spends and the unit your metering reports. A price change, a volume discount or a bonus rate changes what a Usage Credit is worth in dollars. It does not change how many Usage Credits the customer holds. An Asset keeps the Usage Credit count exact, and the dollar value stays in a separate set of Accounts. The cost is that a paid event touches two Assets, so its Transaction has Entries in both. The Debits and Credits must balance for each Asset. If one Usage Credit is always worth a fixed amount of money, you can skip the second Asset and record everything in USD.

The Asset Code and Minor Unit Exponent rules are in [Ledgers and Assets](/concepts/ledgers-and-assets/#assets). A Usage Credit is a whole number, so it uses `0`, and the Amount `"10000"` means 10000 Usage Credits.

```bash
curl -s -X POST "$API/assets/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"code": "CREDIT", "name": "Usage Credit", "minorUnitExponent": 0}'
```

Asset codes are unique per Organization. If you run this again, even with `credit` in lower case, the request answers `409` with `Asset code already exists`. That means the Asset exists, and it is harmless.

## Chart of Accounts

Normal Balances are from the company's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account                       | Asset    | Normal Balance | Purpose                                                                                 |
| ----------------------------- | -------- | -------------- | --------------------------------------------------------------------------------------- |
| Operating Cash                | `USD`    | `debit`        | Money received for Usage Credits. An asset.                                             |
| Unearned Revenue `<customer>` | `USD`    | `credit`       | One Account per paying customer. What the customer paid for Usage Credits not yet used. |
| Usage Revenue                 | `USD`    | `credit`       | Revenue recognized as Usage Credits are spent.                                          |
| Breakage Revenue              | `USD`    | `credit`       | Revenue recognized when paid Usage Credits expire unused.                               |
| Purchased Credits Issued      | `CREDIT` | `debit`        | The balancing side when Usage Credits are created for a purchase. An Issuance Account.  |
| Promotional Credits Issued    | `CREDIT` | `debit`        | The balancing side when promotional Usage Credits are created. An Issuance Account.     |
| Credits `<customer>`          | `CREDIT` | `credit`       | One Account per customer. The Usage Credits the customer can still spend.               |
| Credits Consumed              | `CREDIT` | `credit`       | Usage Credits spent on usage.                                                           |
| Credits Expired               | `CREDIT` | `credit`       | Usage Credits that expired unused.                                                      |

Two Categories group the per-customer Accounts. Both are credit-normal, like their members. See [Categories](/concepts/categories/).

- **Outstanding Usage Credits** holds every customer's Credits Account. Its `CREDIT` total is the Usage Credits customers can still spend.
- **Customer Unearned Revenue** holds every customer's Unearned Revenue Account. Its `USD` total is the paid value not yet earned.

The two Issuance Accounts are ordinary Accounts. Creating Usage Credits debits them, and nothing limits how far they go. Splitting their total into purchased and promotional Usage Credits tells you what the promotions cost in Usage Credits.

Promotional Usage Credits carry no dollars. A promotion moves the `CREDIT` Asset only: no cash arrives, and no Unearned Revenue or expense is recorded. The customer's price is spread over every Usage Credit it holds, promotional ones included, as the drawdown step shows.

Name each per-customer Account by a stable customer ID, here `cus_1001`, `cus_1002` and `cus_1003`. Account names are unique per Ledger, and Account creation has no idempotency key. A unique name therefore turns a retried create into a `409` instead of a duplicate. Store the same ID as an External Reference in the Account's `metadata`, as [Accounts](/concepts/accounts/) describes. The lookup from a customer to its Accounts stays in your system, and the Account carries the customer ID back. This page calls `cus_1001` Acme, `cus_1002` Globex and `cus_1003` Initech for readability only.

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Usage Credits Ledger"}' | tee /dev/stderr | jq -r .id)
```

Define a helper that creates an Account and prints its ID, then create the Accounts. Acme and Globex pay, so each gets a Credits Account and an Unearned Revenue Account. Initech only receives a promotion, so it gets a Credits Account alone.

```bash
create_account() {
  META=${4:-'{}'}
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"$3\", \"metadata\": $META}" | tee /dev/stderr | jq -r .id
}

CASH_ID=$(create_account "Operating Cash" debit USD)
USAGE_REV_ID=$(create_account "Usage Revenue" credit USD)
BREAKAGE_ID=$(create_account "Breakage Revenue" credit USD)
PURCHASED_ISSUED_ID=$(create_account "Purchased Credits Issued" debit CREDIT)
PROMO_ISSUED_ID=$(create_account "Promotional Credits Issued" debit CREDIT)
CONSUMED_ID=$(create_account "Credits Consumed" credit CREDIT)
EXPIRED_ID=$(create_account "Credits Expired" credit CREDIT)
ACME_ID=$(create_account "Credits cus_1001" credit CREDIT '{"customerId": "cus_1001"}')
GLOBEX_ID=$(create_account "Credits cus_1002" credit CREDIT '{"customerId": "cus_1002"}')
INITECH_ID=$(create_account "Credits cus_1003" credit CREDIT '{"customerId": "cus_1003"}')
ACME_UNEARNED_ID=$(create_account "Unearned Revenue cus_1001" credit USD '{"customerId": "cus_1001"}')
GLOBEX_UNEARNED_ID=$(create_account "Unearned Revenue cus_1002" credit USD '{"customerId": "cus_1002"}')
```

Each new Account starts with every Balance at zero. Repeating `create_account "Credits cus_1001" ...` answers `409` with the detail `Account name already exists in Ledger: Credits cus_1001`.

Create both Categories, then link the Accounts. Linking has no request body and answers `200`.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"

OUTSTANDING_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Outstanding Usage Credits", "description": "Usage Credits customers can still spend", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

UNEARNED_CAT_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Customer Unearned Revenue", "description": "Prepaid value not yet earned", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

for ID in $ACME_ID $GLOBEX_ID $INITECH_ID; do
  curl -s -X PATCH "$CATEGORIES/$OUTSTANDING_ID/accounts/$ID" -H "authorization: Bearer $TOKEN"
done
for ID in $ACME_UNEARNED_ID $GLOBEX_UNEARNED_ID; do
  curl -s -X PATCH "$CATEGORIES/$UNEARNED_CAT_ID/accounts/$ID" -H "authorization: Bearer $TOKEN"
done
```

Link each later customer's Accounts the same way. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Each step below creates one [Transaction](/concepts/transactions/) whose Debits and Credits balance for each Asset. The Ledger records the Entries. Your own system decides when an event happens and how many Usage Credits it involves. Every Transaction carries a business reference in `metadata`, such as the customer and the order or period. If a write ends with an unknown outcome, that reference lets you recognise whether it was recorded before you retry. See [Idempotency](/api/conventions/#idempotency).

Set the path and define the helpers used below. `acct` and `category` read a Posted Balance, and `reconcile` prints the two checks that [Reconcile cash, revenue and Usage Credits](#reconcile-cash-revenue-and-usage-credits) explains.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"

posted_amount() {
  jq -r '.. | objects | select(.balanceType? == "posted") | .amount'
}
acct() { curl -s "$API/ledgers/$LEDGER_ID/accounts/$1" -H "authorization: Bearer $TOKEN" | posted_amount; }
category() { curl -s "$CATEGORIES/$1/balances" -H "authorization: Bearer $TOKEN" | posted_amount; }
reconcile() {
  CASH=$(acct $CASH_ID); UNEARNED=$(category $UNEARNED_CAT_ID); USAGE=$(acct $USAGE_REV_ID); BREAKAGE=$(acct $BREAKAGE_ID)
  ISSUED=$(( $(acct $PURCHASED_ISSUED_ID) + $(acct $PROMO_ISSUED_ID) ))
  OUTSTANDING=$(category $OUTSTANDING_ID); CONSUMED=$(acct $CONSUMED_ID); EXPIRED=$(acct $EXPIRED_ID)
  echo "USD    cash $CASH = unearned $UNEARNED + usage $USAGE + breakage $BREAKAGE ($((UNEARNED + USAGE + BREAKAGE)))"
  echo "CREDIT issued $ISSUED = outstanding $OUTSTANDING + consumed $CONSUMED + expired $EXPIRED ($((OUTSTANDING + CONSUMED + EXPIRED)))"
}
```

The posting summary shows each event's Entries. The customer Accounts are the ones you pick for that event.

| Event                              | Status    | Debit                                    | Credit                            |
| ---------------------------------- | --------- | ---------------------------------------- | --------------------------------- |
| Purchase                           | `posted`  | Operating Cash, Purchased Credits Issued | Unearned Revenue, Credits         |
| Promotional grant                  | `posted`  | Promotional Credits Issued               | Credits                           |
| Drawdown                           | `posted`  | Credits, Unearned Revenue                | Credits Consumed, Usage Revenue   |
| Hold for a job                     | `pending` | Credits, Unearned Revenue                | Credits Consumed, Usage Revenue   |
| Expiry with paid value remaining   | `posted`  | Credits, Unearned Revenue                | Credits Expired, Breakage Revenue |
| Expiry of promotional-only Credits | `posted`  | Credits                                  | Credits Expired                   |

### 1. Buy Usage Credits

Acme pays 100.00 USD for 10000 Usage Credits, and the payment has cleared, so post it at once. The cash arrives, which is a Debit to Operating Cash. The company now owes Acme service it has not delivered, which is a Credit to Acme's Unearned Revenue Account. A Debit to Purchased Credits Issued creates the Usage Credits, and a Credit to Acme's Credits Account gives them to the customer. No revenue is recognized yet.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Purchase of 10000 credits\",
    \"metadata\": {\"customer\": \"cus_1001\", \"order\": \"ord_5001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ACME_UNEARNED_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$PURCHASED_ISSUED_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$ACME_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"CREDIT\"}
    ]
  }" | jq '{status, description, metadata, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"description": "Purchase of 10000 credits",
	"metadata": {
		"customer": "cus_1001",
		"order": "ord_5001"
	},
	"ledgerEntries": [
		{
			"accountId": "<cash_account_id>",
			"direction": "debit",
			"amount": "10000",
			"assetCode": "USD"
		},
		{
			"accountId": "<acme_unearned_account_id>",
			"direction": "credit",
			"amount": "10000",
			"assetCode": "USD"
		},
		{
			"accountId": "<purchased_issued_account_id>",
			"direction": "debit",
			"amount": "10000",
			"assetCode": "CREDIT"
		},
		{
			"accountId": "<acme_account_id>",
			"direction": "credit",
			"amount": "10000",
			"assetCode": "CREDIT"
		}
	]
}
```

The later Transactions use two small helpers. `entry` builds one Entry, and `post_tx` creates a Transaction from a status, a description, `metadata` and Entries. It reads `IDEMPOTENCY_KEY`, so set a new key on its own line before each call and keep it for any retry.

```bash
entry() { echo "{\"accountId\": \"$1\", \"direction\": \"$2\", \"amount\": \"$3\", \"assetCode\": \"$4\"}"; }
post_tx() {
  curl -s -X POST "$TRANSACTIONS/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -H "idempotency-key: $IDEMPOTENCY_KEY" \
    -d "{\"status\": \"$1\", \"description\": \"$2\", \"metadata\": $3, \"ledgerEntries\": [$4]}"
}
```

Globex buys 5000 Usage Credits for 60.00 USD, so Globex pays a different price per Usage Credit. Later balances include it, so run it now.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Purchase of 5000 credits" '{"customer": "cus_1002", "order": "ord_5002"}' \
  "$(entry $CASH_ID debit 6000 USD), $(entry $GLOBEX_UNEARNED_ID credit 6000 USD), $(entry $PURCHASED_ISSUED_ID debit 5000 CREDIT), $(entry $GLOBEX_ID credit 5000 CREDIT)" \
  | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "Purchase of 5000 credits" }
```

### 2. Grant promotional Usage Credits

Acme receives 2500 promotional Usage Credits, and Initech receives 1000. No cash arrives and no dollars move, so the grant touches the `CREDIT` Asset only. Debit Promotional Credits Issued, and Credit the customer's Credits Account.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Promotional grant of 2500 credits" '{"customer": "cus_1001", "promotion": "welcome-2026"}' \
  "$(entry $PROMO_ISSUED_ID debit 2500 CREDIT), $(entry $ACME_ID credit 2500 CREDIT)" \
  | jq -c '{status, description}'

IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Promotional grant of 1000 credits" '{"customer": "cus_1003", "promotion": "welcome-2026"}' \
  "$(entry $PROMO_ISSUED_ID debit 1000 CREDIT), $(entry $INITECH_ID credit 1000 CREDIT)" \
  | jq -c '{status, description}'
```

```json
{"status":"posted","description":"Promotional grant of 2500 credits"}
{"status":"posted","description":"Promotional grant of 1000 credits"}
```

Acme now holds 12500 Usage Credits, of which 10000 were paid for. Acme's paid price is spread over all 12500, so each Usage Credit carries 0.8 cents of Unearned Revenue. Define `rate` to read the two numbers behind a customer's rate.

```bash
rate() { echo "$(acct $2) USD for $(acct $1) credits"; }

rate $ACME_ID $ACME_UNEARNED_ID
```

```text
10000 USD for 12500 credits
```

### 3. Draw down usage for a metering period

Your metering system totals Acme's usage for 4 December and rates it at 2500 Usage Credits. Record the result as one Transaction per customer and period. Debit Acme's Credits Account and Credit Credits Consumed to spend the Usage Credits.

In USD, relieve Acme's Unearned Revenue at Acme's paid rate: its remaining USD divided by the Usage Credits it holds, promotional ones included. Your system computes the amount, because the Ledger only records Entries. For Acme the arithmetic is 10000 × 2500 ÷ 12500 = 2000. Define `relief` and let it compute the amount in Minor Units.

```bash
relief() { echo $(( $(acct $2) * $3 / $(acct $1) )); }

RELIEF=$(relief $ACME_ID $ACME_UNEARNED_ID 2500)
echo $RELIEF
```

```text
2000
```

Debit Unearned Revenue and Credit Usage Revenue for that Amount. That is the moment the revenue is earned.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Usage drawdown, cus_1001, 2026-12-04" '{"customer": "cus_1001", "period": "2026-12-04"}' \
  "$(entry $ACME_ID debit 2500 CREDIT), $(entry $CONSUMED_ID credit 2500 CREDIT), $(entry $ACME_UNEARNED_ID debit $RELIEF USD), $(entry $USAGE_REV_ID credit $RELIEF USD)" \
  | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "Usage drawdown, cus_1001, 2026-12-04" }
```

Globex's rate is different, so its drawdown relieves a different amount. Globex used 1000 Usage Credits, and 6000 × 1000 ÷ 5000 = 1200.

```bash
RELIEF=$(relief $GLOBEX_ID $GLOBEX_UNEARNED_ID 1000)
echo $RELIEF
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Usage drawdown, cus_1002, 2026-12-04" '{"customer": "cus_1002", "period": "2026-12-04"}' \
  "$(entry $GLOBEX_ID debit 1000 CREDIT), $(entry $CONSUMED_ID credit 1000 CREDIT), $(entry $GLOBEX_UNEARNED_ID debit $RELIEF USD), $(entry $USAGE_REV_ID credit $RELIEF USD)" \
  | jq -c '{status, description}'
```

```text
1200
{"status":"posted","description":"Usage drawdown, cus_1002, 2026-12-04"}
```

The examples divide evenly. If a rate is fractional, round in your system, and relieve the customer's entire remaining Unearned Revenue when its Usage Credits reach zero, so no residue stays behind. The Ledger does not round for you.

A drawdown job that retries after a failure must not spend the same period twice. A key is only remembered for a limited window, so also record in your own system which customer and period you have already posted. See [Idempotency](/api/conventions/#idempotency) for the window. Drawing down per event instead of per period is the same Transaction with a smaller Amount.

### 4. Hold Usage Credits for a long-running job

A batch job runs for an hour and its final usage is not known until it ends. Reserve its worst case as a Pending Transaction, so a check against the Available Balance excludes the Usage Credits in the meantime. The Ledger does not block a spend that ignores that check. See [Negative Balances](/concepts/balances/#negative-balances). Acme reserves 500 Usage Credits for job 4711. The Entries are the same as a drawdown, with `status` set to `pending`. At Acme's rate of 8000 ÷ 10000, the relief is 500 × 8000 ÷ 10000 = 400.

```bash
RELIEF=$(relief $ACME_ID $ACME_UNEARNED_ID 500)
echo $RELIEF
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
HOLD_ID=$(post_tx pending "Hold for batch job 4711" '{"customer": "cus_1001", "job": "job-4711"}' \
  "$(entry $ACME_ID debit 500 CREDIT), $(entry $CONSUMED_ID credit 500 CREDIT), $(entry $ACME_UNEARNED_ID debit $RELIEF USD), $(entry $USAGE_REV_ID credit $RELIEF USD)" \
  | jq -r .id)
```

```text
400
```

Read Acme's Credits Account while the job runs. Its Posted Balance is `10000` and its Available Balance is `9500`. No revenue has been recognized, and Acme's Unearned Revenue is `8000` Posted and `7600` Available. See [Balances](/concepts/balances/) for how each Balance counts a Pending Transaction.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ACME_ID" \
  -H "authorization: Bearer $TOKEN" | jq -c '[.balances[] | {balanceType, amount}]'
```

```text
[{"balanceType":"pending","amount":"9500"},{"balanceType":"posted","amount":"10000"},{"balanceType":"availableBalance","amount":"9500"}]
```

When the job ends and used exactly what it reserved, post the Transaction. If it used less, update the Pending Transaction to the real Amounts before you post it, or void it and record a drawdown. Voiding needs an `org_admin` token. See [Post Transactions](/guides/post-transactions/) for updating, posting and voiding.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/$HOLD_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | jq -c '{status}'
```

```json
{ "status": "posted" }
```

### 5. Expire unused Usage Credits

Usage Credits that a customer has not spent by their expiry date are no longer owed. Your system decides which Usage Credits have expired and how many.

Acme has 1000 Usage Credits past their date. Acme holds 9500 Usage Credits backed by 7600 USD, which is still 0.8 cents each, so the paid value remaining is part of what expires. Debit Acme's Credits Account and Credit Credits Expired to remove them. In USD, the company no longer owes that service, so Debit Acme's Unearned Revenue and recognize the amount as Breakage Revenue. The amount is 7600 × 1000 ÷ 9500 = 800. While a customer has paid value left, any expiry relieves paid value at that customer's rate, including one named for a promotion.

```bash
RELIEF=$(relief $ACME_ID $ACME_UNEARNED_ID 1000)
echo $RELIEF
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Expiry of 1000 credits, cus_1001" '{"customer": "cus_1001", "expiry": "welcome-2026"}' \
  "$(entry $ACME_ID debit 1000 CREDIT), $(entry $EXPIRED_ID credit 1000 CREDIT), $(entry $ACME_UNEARNED_ID debit $RELIEF USD), $(entry $BREAKAGE_ID credit $RELIEF USD)" \
  | jq -c '{status, description}'
```

```text
800
{"status":"posted","description":"Expiry of 1000 credits, cus_1001"}
```

Breakage arises only from paid value remaining. Initech holds only promotional Usage Credits and has no Unearned Revenue Account, so expiring its 1000 Usage Credits moves the `CREDIT` Asset only.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
post_tx posted "Expiry of 1000 credits, cus_1003" '{"customer": "cus_1003", "expiry": "welcome-2026"}' \
  "$(entry $INITECH_ID debit 1000 CREDIT), $(entry $EXPIRED_ID credit 1000 CREDIT)" \
  | jq -c '{status, assets: ([.ledgerEntries[].assetCode] | unique)}'
```

```text
{"status":"posted","assets":["CREDIT"]}
```

Whether to recognize breakage at all, and when, is an accounting decision for you and your auditors, not one the Ledger makes. The same goes for how you treat promotional Usage Credits, which this page records as a count with no dollar value.

## Reconcile cash, revenue and Usage Credits

For each Asset, the debit-normal totals equal the credit-normal totals. Run `reconcile` at any point. After the five steps it prints this.

```bash
reconcile
```

```text
USD    cash 16000 = unearned 11600 + usage 3600 + breakage 800 (16000)
CREDIT issued 18500 = outstanding 12500 + consumed 4000 + expired 2000 (18500)
```

The `unearned` and `outstanding` figures come from one read of each Category, which adds every linked Account once. See [Category balances](/guides/category-balances/). The table shows what `reconcile` printed after each stage.

| Stage                    | Cash  | Unearned | Usage | Breakage | Issued | Outstanding | Consumed | Expired |
| ------------------------ | ----- | -------- | ----- | -------- | ------ | ----------- | -------- | ------- |
| After the purchases      | 16000 | 16000    | 0     | 0        | 15000  | 15000       | 0        | 0       |
| After the promotions     | 16000 | 16000    | 0     | 0        | 18500  | 18500       | 0        | 0       |
| After the drawdowns      | 16000 | 12800    | 3200  | 0        | 18500  | 15000       | 3500     | 0       |
| After the hold is posted | 16000 | 12400    | 3600  | 0        | 18500  | 14500       | 4000     | 0       |
| After the expiries       | 16000 | 11600    | 3600  | 800      | 18500  | 12500       | 4000     | 2000    |

The promotions raise `Issued` and `Outstanding` and leave every dollar column alone, as the second row shows.

The same check works for one customer. Remaining Unearned Revenue USD corresponds to remaining Usage Credits at that customer's rate. This assumes a rate per customer, not one global rate.

```bash
rate $ACME_ID $ACME_UNEARNED_ID
rate $GLOBEX_ID $GLOBEX_UNEARNED_ID
```

```text
6800 USD for 8500 credits
4800 USD for 4000 credits
```

Acme still holds 0.8 cents per Usage Credit and Globex 1.2 cents.

Before you accept a request, read the customer's Available Balance, as step 4 does. The Ledger does not reject a Transaction that spends more Usage Credits than a customer holds, and reading a balance and then creating a Transaction is not atomic. Two concurrent requests can both pass your check, so serialize writes for each customer in your own system.

## What lives outside the Ledger

- **Pricing and plans.** The price of a Usage Credit, bundle discounts and the Usage Credits a plan includes. The Ledger records the Amounts you send. It does not choose them.
- **Rates and rounding.** Each customer's paid rate, the relief Amount of every drawdown and its rounding. Compute them from Ledger reads, as step 3 shows.
- **Metering and rating.** Capturing usage events, aggregating them over a period or a job, and rating the total into Usage Credits. The aggregation decides the drawdown Amount. The Ledger records the resulting Transaction.
- **Expiry rules.** Which Usage Credits expire, when, and in what order Usage Credits are spent. If expiry matters per grant, keep that schedule in your own system, or give each expiry group its own Account.
- **Invoices and receipts.** Build them from Ledger reads and your own billing data.
- **Customers and payment rails.** Who owns which Account, and the card or bank payment that triggers a purchase. Create the Transaction when your payment system reports that it cleared.
- **Spending limits.** Check the balance and block a request before you create the Transaction. A [Balance Monitor](/concepts/balance-monitors/) can alert you to a negative balance, and it never blocks a Transaction.

## Related

- Concepts: [Ledgers and Assets](/concepts/ledgers-and-assets/), [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/) and [Categories](/concepts/categories/)
- Guides: [Post Transactions](/guides/post-transactions/) and [Category balances](/guides/category-balances/)
- Reference: [Assets](/reference#tag/assets), [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories) and [Ledger Transactions](/reference#tag/ledger-transactions)
