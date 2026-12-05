---
title: Model prepaid Usage Credits
description: Record purchased and promotional Usage Credits, usage drawdown, expiry and revenue recognition on the Ledger, and read each customer's remaining Usage Credits and the total outstanding through a Category.
---

A SaaS or API company sells prepaid Usage Credits. A customer pays up front, spends the Usage Credits as it uses the product, and loses any that expire. Until the Usage Credits are spent, the company has been paid for service it has not yet delivered. The Ledger records both the Usage Credits the customer holds and the money the company has earned from them. This page builds the chart of Accounts, records the common Usage Credit events as Transactions, and reads the balances the business needs.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created, and adds a second Asset for the Usage Credits. Every Transaction needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## Usage Credits as an Asset, not as money

You can record a customer's Usage Credits as US dollars, or as an Asset of their own. This page uses an Asset, because the Usage Credit is the unit the customer spends and the unit your metering reports. A price change, a volume discount or a bonus rate changes what a Usage Credit is worth in dollars. It does not change how many Usage Credits the customer holds. An Asset keeps the Usage Credit count exact, and the dollar value stays in a separate set of Accounts. The cost is that each event touches two Assets, so each Transaction below has Entries in both. The Debits and Credits must balance for each Asset. If one Usage Credit is always worth a fixed amount of money, you can skip the second Asset and record everything in USD.

The Asset Code and Minor Unit Exponent rules are in [Ledgers and Assets](/concepts/ledgers-and-assets/#assets). A Usage Credit is a whole number, so it uses `0`, and the Amount `"10000"` means 10000 Usage Credits.

Create the Asset.

```bash
curl -s -X POST "$API/assets/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"code": "CREDIT", "name": "Usage Credit", "minorUnitExponent": 0}'
```

```json
{
	"id": "<credit_asset_id>",
	"code": "CREDIT",
	"name": "Usage Credit",
	"minorUnitExponent": 0,
	"created": "2026-12-05T08:00:28.360Z",
	"updated": "2026-12-05T08:00:28.360Z"
}
```

Asset codes are unique per Organization. If you run this again, even with `credit` in lower case, the request answers `409` with `Asset code already exists`. That means the Asset exists, and it is harmless.

## Chart of Accounts

Normal Balances are from the company's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account                      | Asset    | Normal Balance | Purpose                                                                                           |
| ---------------------------- | -------- | -------------- | ------------------------------------------------------------------------------------------------- |
| Operating Cash               | `USD`    | `debit`        | Money received for Usage Credits. An asset.                                                       |
| Unearned Revenue             | `USD`    | `credit`       | Money received or granted for Usage Credits not yet used. A liability. Revenue is not earned yet. |
| Usage Revenue                | `USD`    | `credit`       | Revenue recognized as Usage Credits are spent.                                                    |
| Breakage Revenue             | `USD`    | `credit`       | Revenue recognized when Usage Credits expire unused.                                              |
| Promotional Expense          | `USD`    | `debit`        | The cost of promotional Usage Credits at the value you give them. A cost Account, not revenue.    |
| Purchased Credits Issued     | `CREDIT` | `debit`        | The balancing side when Usage Credits are created for a purchase. An Issuance Account.            |
| Promotional Credits Issued   | `CREDIT` | `debit`        | The balancing side when promotional Usage Credits are created. An Issuance Account.               |
| Credits Acme, Credits Globex | `CREDIT` | `credit`       | One Account per customer. The Usage Credits the customer can still spend.                         |
| Credits Consumed             | `CREDIT` | `credit`       | Usage Credits spent on usage.                                                                     |
| Credits Expired              | `CREDIT` | `credit`       | Usage Credits that expired unused.                                                                |

The two Issuance Accounts are ordinary Accounts. Creating Usage Credits debits them, and nothing limits how far they go. Their Debit total is every Usage Credit you have ever issued, and splitting it into purchased and promotional Usage Credits tells you what the promotions cost in Usage Credits. Promotional Expense is the same cost in dollars. Because the Usage Credit Accounts sit in a different Asset from the dollar Accounts, the Issuance Accounts, Credits Consumed and Credits Expired are what let each Transaction balance in Usage Credits.

Unearned Revenue holds the dollar value of all Usage Credits outstanding. Moving an Amount from Unearned Revenue to Usage Revenue is what recognizes revenue.

A Category named Outstanding Usage Credits groups the customer Accounts. It is credit-normal, like its members, so its `amount` reads as the Usage Credits customers can still spend. See [Categories](/concepts/categories/).

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Usage Credits Ledger"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<ledger_id>",
	"name": "Usage Credits Ledger",
	"created": "2026-12-05T08:00:28.397Z",
	"updated": "2026-12-05T08:00:28.397Z"
}
```

Define a helper that creates an Account in a given Asset and prints its ID, then create the eleven Accounts.

```bash
create_account() {
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"$3\"}" | tee /dev/stderr | jq -r .id
}

CASH_ID=$(create_account "Operating Cash" debit USD)
UNEARNED_ID=$(create_account "Unearned Revenue" credit USD)
USAGE_REV_ID=$(create_account "Usage Revenue" credit USD)
BREAKAGE_ID=$(create_account "Breakage Revenue" credit USD)
PROMO_EXP_ID=$(create_account "Promotional Expense" debit USD)
PURCHASED_ISSUED_ID=$(create_account "Purchased Credits Issued" debit CREDIT)
PROMO_ISSUED_ID=$(create_account "Promotional Credits Issued" debit CREDIT)
CONSUMED_ID=$(create_account "Credits Consumed" credit CREDIT)
EXPIRED_ID=$(create_account "Credits Expired" credit CREDIT)
ACME_ID=$(create_account "Credits Acme" credit CREDIT)
GLOBEX_ID=$(create_account "Credits Globex" credit CREDIT)
```

Each response is a new Account with all Balances at zero. This is the Acme Account.

```json
{
	"id": "<acme_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Credits Acme",
	"normalBalance": "credit",
	"assetId": "<credit_asset_id>",
	"assetCode": "CREDIT",
	"minorUnitExponent": 0,
	"balances": [
		{ "balanceType": "pending", "credits": "0", "debits": "0", "amount": "0" },
		{ "balanceType": "posted", "credits": "0", "debits": "0", "amount": "0" },
		{ "balanceType": "availableBalance", "credits": "0", "debits": "0", "amount": "0" }
	],
	"lockVersion": 1,
	"created": "2026-12-05T08:00:28.648Z",
	"updated": "2026-12-05T08:00:28.648Z"
}
```

Create the Category, then link both customer Accounts. Linking has no request body and answers `200` with no response body.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"

OUTSTANDING_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Outstanding Usage Credits", "description": "Credits customers can still spend", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

for ID in $ACME_ID $GLOBEX_ID; do
  curl -s -i -X PATCH "$CATEGORIES/$OUTSTANDING_ID/accounts/$ID" -H "authorization: Bearer $TOKEN" | head -1
done
```

```json
{
	"id": "<outstanding_category_id>",
	"ledgerId": "<ledger_id>",
	"name": "Outstanding Usage Credits",
	"description": "Credits customers can still spend",
	"normalBalance": "credit",
	"created": "2026-12-05T08:00:28.690Z",
	"updated": "2026-12-05T08:00:28.689Z"
}
```

```http
HTTP/1.1 200 OK
HTTP/1.1 200 OK
```

Link each later customer the same way. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Set the Transactions path. Each step below creates one [Transaction](/concepts/transactions/) whose Debits and Credits balance for each Asset. The Ledger records the Entries. Your own system decides when an event happens and how many Usage Credits it involves. The examples value one Usage Credit at one cent, so 10000 Usage Credits are 100.00 USD. That rate is your decision, and it lives outside the Ledger.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"
```

### 1. Buy Usage Credits

Acme pays 100.00 USD for 10000 Usage Credits, and the payment has cleared, so post it at once. The cash arrives, which is a Debit to Operating Cash. The company now owes Acme service it has not delivered, which is a Credit to Unearned Revenue. In Usage Credits, a Debit to Purchased Credits Issued creates the Usage Credits, and a Credit to the Credits Acme Account gives them to the customer.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Purchase of 10000 credits\",
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$UNEARNED_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$PURCHASED_ISSUED_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$ACME_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"CREDIT\"}
    ]
  }" | jq '{status, description, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"description": "Purchase of 10000 credits",
	"ledgerEntries": [
		{
			"accountId": "<cash_account_id>",
			"direction": "debit",
			"amount": "10000",
			"assetCode": "USD"
		},
		{
			"accountId": "<unearned_account_id>",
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

In USD, Debit Operating Cash and Credit Unearned Revenue. In Usage Credits, Debit Purchased Credits Issued and Credit the Credits Acme Account. No revenue is recognized yet.

Globex buys 5000 Usage Credits for 50.00 USD the same way, with `GLOBEX_ID` as the credited customer Account and `5000` as the Amount on all four Entries. Later balances include it, so run it now.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Purchase of 5000 credits\",
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"5000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$UNEARNED_ID\", \"direction\": \"credit\", \"amount\": \"5000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$PURCHASED_ISSUED_ID\", \"direction\": \"debit\", \"amount\": \"5000\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$GLOBEX_ID\", \"direction\": \"credit\", \"amount\": \"5000\", \"assetCode\": \"CREDIT\"}
    ]
  }" | jq '{status, description}'
```

```json
{
	"status": "posted",
	"description": "Purchase of 5000 credits"
}
```

### 2. Grant promotional Usage Credits

Acme receives 1000 promotional Usage Credits. No cash arrives, but the Usage Credits are a real obligation to deliver service, so they count as Unearned Revenue at the value you give them. Here that is 10.00 USD. The other side of that liability is a cost, so Debit Promotional Expense. The Usage Credits come from the promotional Issuance Account.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Promotional grant of 1000 credits\",
    \"ledgerEntries\": [
      {\"accountId\": \"$PROMO_EXP_ID\", \"direction\": \"debit\", \"amount\": \"1000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$UNEARNED_ID\", \"direction\": \"credit\", \"amount\": \"1000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$PROMO_ISSUED_ID\", \"direction\": \"debit\", \"amount\": \"1000\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$ACME_ID\", \"direction\": \"credit\", \"amount\": \"1000\", \"assetCode\": \"CREDIT\"}
    ]
  }" | jq '{status, description, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"description": "Promotional grant of 1000 credits",
	"ledgerEntries": [
		{
			"accountId": "<promo_expense_account_id>",
			"direction": "debit",
			"amount": "1000",
			"assetCode": "USD"
		},
		{
			"accountId": "<unearned_account_id>",
			"direction": "credit",
			"amount": "1000",
			"assetCode": "USD"
		},
		{
			"accountId": "<promo_issued_account_id>",
			"direction": "debit",
			"amount": "1000",
			"assetCode": "CREDIT"
		},
		{
			"accountId": "<acme_account_id>",
			"direction": "credit",
			"amount": "1000",
			"assetCode": "CREDIT"
		}
	]
}
```

In USD, Debit Promotional Expense and Credit Unearned Revenue. In Usage Credits, Debit Promotional Credits Issued and Credit the Credits Acme Account. Acme now holds `11000` Usage Credits.

If you would rather not value promotional Usage Credits in dollars, leave out the two USD Entries. Then the promotional Usage Credits carry no Unearned Revenue, and spending them recognizes no revenue.

### 3. Draw down usage for a metering period

Your metering system totals Acme's usage for 4 December and rates it at 2350 Usage Credits. Record the result as one Transaction per customer and period. Debit the Credits Acme Account and Credit the Credits Consumed Account to spend the Usage Credits. In USD, move the same value out of Unearned Revenue and into Usage Revenue. That is the moment the revenue is earned.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Usage drawdown, Acme, 2026-12-04\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ACME_ID\", \"direction\": \"debit\", \"amount\": \"2350\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$CONSUMED_ID\", \"direction\": \"credit\", \"amount\": \"2350\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$UNEARNED_ID\", \"direction\": \"debit\", \"amount\": \"2350\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$USAGE_REV_ID\", \"direction\": \"credit\", \"amount\": \"2350\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, description, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"description": "Usage drawdown, Acme, 2026-12-04",
	"ledgerEntries": [
		{
			"accountId": "<acme_account_id>",
			"direction": "debit",
			"amount": "2350",
			"assetCode": "CREDIT"
		},
		{
			"accountId": "<consumed_account_id>",
			"direction": "credit",
			"amount": "2350",
			"assetCode": "CREDIT"
		},
		{
			"accountId": "<unearned_account_id>",
			"direction": "debit",
			"amount": "2350",
			"assetCode": "USD"
		},
		{
			"accountId": "<usage_revenue_account_id>",
			"direction": "credit",
			"amount": "2350",
			"assetCode": "USD"
		}
	]
}
```

In Usage Credits, Debit the Credits Acme Account and Credit the Credits Consumed Account. In USD, Debit Unearned Revenue and Credit Usage Revenue.

A drawdown job that retries after a failure must not spend the same period twice. A key is only remembered for a limited window, so also record in your own system which customer and period you have already posted. See [Idempotency](/api/conventions/#idempotency) for the window.

Drawing down per event instead of per period is the same Transaction with a smaller Amount. Batching trades Ledger traffic against how up to date the balance is.

### 4. Hold Usage Credits for a long-running job

A batch job runs for an hour and its final usage is not known until it ends. Reserve its worst case as a Pending Transaction, so a check against the Available Balance excludes them in the meantime. The Ledger does not block the spend itself. Acme reserves 500 Usage Credits for job 4711. The Entries are the same as a drawdown, with `status` set to `pending`.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
HOLD_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"Hold for batch job 4711\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ACME_ID\", \"direction\": \"debit\", \"amount\": \"500\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$CONSUMED_ID\", \"direction\": \"credit\", \"amount\": \"500\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$UNEARNED_ID\", \"direction\": \"debit\", \"amount\": \"500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$USAGE_REV_ID\", \"direction\": \"credit\", \"amount\": \"500\", \"assetCode\": \"USD\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

The response is a Transaction in the same shape as the ones above, with `status` set to `pending`. Read Acme's Balances while the job runs.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ACME_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, balances}'
```

```json
{
	"name": "Credits Acme",
	"balances": [
		{ "balanceType": "pending", "credits": "11000", "debits": "2850", "amount": "8150" },
		{ "balanceType": "posted", "credits": "11000", "debits": "2350", "amount": "8650" },
		{ "balanceType": "availableBalance", "credits": "11000", "debits": "2850", "amount": "8150" }
	]
}
```

The Available Balance is `8150`, so a check against the Available Balance excludes the 500 reserved Usage Credits. The Ledger does not block a spend that ignores that check. The Posted Balance still shows `8650`, and no revenue has been recognized. See [Balances](/concepts/balances/) for how each Balance counts a Pending Transaction. When the job ends and used exactly what it reserved, post the Transaction.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/$HOLD_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | jq '{status, postedAt}'
```

```json
{
	"status": "posted",
	"postedAt": "2026-12-05T08:00:29.310Z"
}
```

Acme's Posted Balance now equals its Available Balance at `8150`. If the job used less, update the Pending Transaction to the real Amounts before you post it, or void it and record a drawdown. Voiding needs an `org_admin` token. See [Post Transactions](/guides/post-transactions/) for updating, posting and voiding Pending Transactions and for their errors.

### 5. Expire unused Usage Credits

Usage Credits that a customer has not spent by their expiry date are no longer owed. Your system decides which Usage Credits have expired and how many. Acme has 200 promotional Usage Credits left past their date. Debit the Credits Acme Account and Credit the Credits Expired Account to remove them. In USD, the company no longer owes that service, so Debit Unearned Revenue, and recognize the amount as Breakage Revenue.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Expiry of 200 unused promotional credits, Acme\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ACME_ID\", \"direction\": \"debit\", \"amount\": \"200\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$EXPIRED_ID\", \"direction\": \"credit\", \"amount\": \"200\", \"assetCode\": \"CREDIT\"},
      {\"accountId\": \"$UNEARNED_ID\", \"direction\": \"debit\", \"amount\": \"200\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BREAKAGE_ID\", \"direction\": \"credit\", \"amount\": \"200\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, description, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"description": "Expiry of 200 unused promotional credits, Acme",
	"ledgerEntries": [
		{
			"accountId": "<acme_account_id>",
			"direction": "debit",
			"amount": "200",
			"assetCode": "CREDIT"
		},
		{
			"accountId": "<expired_account_id>",
			"direction": "credit",
			"amount": "200",
			"assetCode": "CREDIT"
		},
		{
			"accountId": "<unearned_account_id>",
			"direction": "debit",
			"amount": "200",
			"assetCode": "USD"
		},
		{
			"accountId": "<breakage_account_id>",
			"direction": "credit",
			"amount": "200",
			"assetCode": "USD"
		}
	]
}
```

In Usage Credits, Debit the Credits Acme Account and Credit the Credits Expired Account. In USD, Debit Unearned Revenue and Credit Breakage Revenue. If you booked the expired Usage Credits as a promotional cost in step 2, the breakage offsets part of it. Whether to recognize breakage at all is an accounting decision for you and your auditors, not one the Ledger makes.

## Reading balances

### One customer's remaining Usage Credits

Before you accept a request, read the customer's Available Balance. It counts every Posted Entry and every Pending Entry that decreases the Account, so a Usage Credit hold is already excluded.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ACME_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, assetCode, balances}'
```

```json
{
	"name": "Credits Acme",
	"assetCode": "CREDIT",
	"balances": [
		{ "balanceType": "pending", "credits": "11000", "debits": "3050", "amount": "7950" },
		{ "balanceType": "posted", "credits": "11000", "debits": "3050", "amount": "7950" },
		{ "balanceType": "availableBalance", "credits": "11000", "debits": "3050", "amount": "7950" }
	]
}
```

Acme has `7950` Usage Credits left: 11000 granted, less 2850 consumed and 200 expired.

:::caution
The Ledger does not reject a Transaction that spends more Usage Credits than a customer holds. Reading a balance and then creating a Transaction is not atomic, so two concurrent requests can both pass your check. Serialize writes for each customer in your own system. See [Negative Balances](/concepts/balances/#negative-balances).
:::

### Total outstanding Usage Credits

Read the Category to see every Usage Credit customers can still spend. It adds every linked customer Account once.

```bash
curl -s "$CATEGORIES/$OUTSTANDING_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<outstanding_category_id>",
	"normalBalance": "credit",
	"assets": [
		{
			"assetId": "<credit_asset_id>",
			"assetCode": "CREDIT",
			"minorUnitExponent": 0,
			"balances": [
				{ "balanceType": "pending", "credits": "16000", "debits": "3050", "amount": "12950" },
				{ "balanceType": "posted", "credits": "16000", "debits": "3050", "amount": "12950" },
				{
					"balanceType": "availableBalance",
					"credits": "16000",
					"debits": "3050",
					"amount": "12950"
				}
			]
		}
	]
}
```

Customers hold 12950 Usage Credits: Acme's `7950` and Globex's `5000`.

### Reconciling Usage Credits with revenue

The dollar Accounts and the Usage Credit Accounts must tell the same story, and you can check it. Read Unearned Revenue.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$UNEARNED_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, assetCode, posted: (.balances[] | select(.balanceType=="posted"))}'
```

```json
{
	"name": "Unearned Revenue",
	"normalBalance": "credit",
	"assetCode": "USD",
	"posted": {
		"balanceType": "posted",
		"credits": "16000",
		"debits": "3050",
		"amount": "12950"
	}
}
```

Unearned Revenue is `12950`, which is 129.50 USD, and it equals the 12950 outstanding Usage Credits at one cent each. Usage Revenue reads `2850`, Breakage Revenue reads `200` and Promotional Expense reads `1000`, all in USD Minor Units. The Usage Credit side also adds up. Purchased Credits Issued has Debits of `15000` and Promotional Credits Issued has `1000`, which is 16000 Usage Credits issued. That equals 12950 outstanding, plus 2850 in Credits Consumed, plus 200 in Credits Expired.

This match holds because every grant above, including the promotional one, carries a USD value. If you leave out the USD Entries for promotional Usage Credits, as step 2 allows, Unearned Revenue is lower than the outstanding Usage Credits by the promotional ones, so compare only the purchased Usage Credits. Otherwise, a difference means a Transaction used a different rate from the others.

## What lives outside the Ledger

- **Pricing and plans.** The price of a Usage Credit, bundle discounts and the Usage Credits a plan includes. The Ledger records the Amounts you send. It does not choose them.
- **Metering and rating.** Capturing usage events, aggregating them over a period or a job, and rating the total into Usage Credits. The aggregation decides the drawdown Amount. The Ledger records the resulting Transaction.
- **Expiry rules.** Which Usage Credits expire, when, and in what order Usage Credits are spent. If expiry matters per grant, keep that schedule in your own system, or give each expiry group its own Account.
- **Invoices and receipts.** Build them from Ledger reads and your own billing data.
- **Customers and payment rails.** Who owns which Account, and the card or bank payment that triggers a purchase. Create the Transaction when your payment system reports that it cleared.
- **Spending limits.** Check the balance and block a request before you create the Transaction, as the caveat above explains. A [Balance Monitor](/concepts/balance-monitors/) can alert you to a negative balance, and it never blocks a Transaction.

## Related

- Concepts: [Ledgers and Assets](/concepts/ledgers-and-assets/), [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/) and [Categories](/concepts/categories/)
- Guides: [Post Transactions](/guides/post-transactions/) and [Category balances](/guides/category-balances/)
- Reference: [Assets](/reference#tag/assets), [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories) and [Ledger Transactions](/reference#tag/ledger-transactions)
