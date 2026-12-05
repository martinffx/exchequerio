---
title: Model marketplace payouts
description: Record buyer payments split into seller payables and commission, sweep the card processor's payout into the bank, refund a sale, pay a seller with a Settlement, and reconcile seller payables to cash with a Category.
---

A marketplace collects a buyer's payment and owes most of it to a seller. The card processor holds the money first and pays the marketplace later, in batches. The marketplace keeps a commission and pays the seller the rest. Until the payout, the marketplace holds money that belongs to its sellers. The Ledger records who is owed what and where the cash is. This page builds the chart of Accounts, records a sale, a refund, the processor's payout and a seller payout as Transactions and Settlements, and reconciles the seller balances to the bank.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created. Amounts are Minor Units, so `"10000"` is 100.00 USD. Every Transaction and Settlement needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## Chart of Accounts

Normal Balances are from the marketplace's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account               | Normal Balance | Purpose                                                                                     |
| --------------------- | -------------- | ------------------------------------------------------------------------------------------- |
| Processor Clearing    | `debit`        | Card funds the processor has captured and not yet paid to the bank. An asset.               |
| Platform Cash at Bank | `debit`        | The marketplace's bank account. An asset.                                                   |
| Seller Payable Ana    | `credit`       | One Account per seller, here Ana and Bo. What the marketplace owes the seller. A liability. |
| Seller Payable Bo     | `credit`       | The same, for Bo.                                                                           |
| Commission Revenue    | `credit`       | The marketplace's commission on sales.                                                      |
| Commission Refunds    | `debit`        | Commission given back when a sale is refunded. It offsets Commission Revenue.               |

One Category groups the seller Accounts.

- **Seller Payables** is credit-normal, like its members. Its USD total is what the marketplace owes all its sellers.

See [Categories](/concepts/categories/). Link each seller's Account to the Category when you create it.

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Marketplace Ledger"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<ledger_id>",
	"name": "Marketplace Ledger",
	"created": "2026-12-05T08:11:24.716Z",
	"updated": "2026-12-05T08:11:24.716Z"
}
```

Define a helper that creates a USD Account and prints its ID, then create the six Accounts.

```bash
create_account() {
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"USD\"}" | tee /dev/stderr | jq -r .id
}

PROCESSOR_ID=$(create_account "Processor Clearing" debit)
CASH_ID=$(create_account "Platform Cash at Bank" debit)
COMMISSION_ID=$(create_account "Commission Revenue" credit)
REFUNDS_ID=$(create_account "Commission Refunds" debit)
ANA_ID=$(create_account "Seller Payable Ana" credit)
BO_ID=$(create_account "Seller Payable Bo" credit)
```

Each response is a new Account with all Balances at zero. This is Processor Clearing.

```json
{
	"id": "<processor_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Processor Clearing",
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
	"created": "2026-12-05T08:11:24.745Z",
	"updated": "2026-12-05T08:11:24.745Z"
}
```

Create the Category, then link each seller Account. Linking has no request body and answers `200` with no response body.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"

PAYABLES_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Seller Payables", "description": "What the marketplace owes all its sellers", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

for ID in $ANA_ID $BO_ID; do
  curl -s -i -X PATCH "$CATEGORIES/$PAYABLES_ID/accounts/$ID" -H "authorization: Bearer $TOKEN" | head -1
done
```

```json
{
	"id": "<payables_category_id>",
	"ledgerId": "<ledger_id>",
	"name": "Seller Payables",
	"description": "What the marketplace owes all its sellers",
	"normalBalance": "credit",
	"created": "2026-12-05T08:11:24.890Z",
	"updated": "2026-12-05T08:11:24.889Z"
}
```

```http
HTTP/1.1 200 OK
HTTP/1.1 200 OK
```

Link each later seller the same way, and a new seller's Account joins the total at once, because a Category reads its members' current balances. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Set the paths. Each Transaction below is a [Transaction](/concepts/transactions/) whose Debits and Credits balance. The Ledger records the Entries. Your own system decides the commission and which seller a sale belongs to.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"
SETTLEMENTS="$API/ledgers/$LEDGER_ID/settlements"
```

Define `reconcile` now, so that you can run it after any step. It prints the Posted Balances that [Reconcile the payout to the sales](#reconcile-the-payout-to-the-sales) compares.

```bash
posted_amount() {
  jq -r '.. | objects | select(.balanceType? == "posted") | .amount'
}
acct() { curl -s "$API/ledgers/$LEDGER_ID/accounts/$1" -H "authorization: Bearer $TOKEN" | posted_amount; }
reconcile() {
  CASH=$(acct $CASH_ID); PROC=$(acct $PROCESSOR_ID); REV=$(acct $COMMISSION_ID); REF=$(acct $REFUNDS_ID)
  PAY=$(curl -s "$CATEGORIES/$PAYABLES_ID/balances" -H "authorization: Bearer $TOKEN" | posted_amount)
  echo "cash:      $CASH"
  echo "processor: $PROC"
  echo "payables:  $PAY"
  echo "revenue:   $REV"
  echo "refunds:   $REF"
  echo "assets:      $((CASH + PROC))"
  echo "liabilities: $((PAY + REV - REF))"
}
```

### 1. Capture a buyer payment and split it

A buyer pays 100.00 USD for a sale by Ana, and the marketplace takes 10.00 USD commission. The processor has captured the payment but has not paid the marketplace, so the money sits in Processor Clearing. One Transaction with three Entries records the whole split. It Debits Processor Clearing for the full payment, and Credits Ana's payable for her 90.00 USD and Commission Revenue for the 10.00 USD. Post it at once, because the processor reports the capture as final.

The Transaction carries the order number in [`metadata`](/api/conventions/#metadata), so you can find the sale later.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Sale order-1001\",
    \"metadata\": {\"order\": \"order-1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$PROCESSOR_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ANA_ID\", \"direction\": \"credit\", \"amount\": \"9000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$COMMISSION_ID\", \"direction\": \"credit\", \"amount\": \"1000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, metadata, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"metadata": { "order": "order-1001" },
	"ledgerEntries": [
		{
			"accountId": "<processor_account_id>",
			"direction": "debit",
			"amount": "10000",
			"assetCode": "USD"
		},
		{
			"accountId": "<ana_account_id>",
			"direction": "credit",
			"amount": "9000",
			"assetCode": "USD"
		},
		{
			"accountId": "<commission_account_id>",
			"direction": "credit",
			"amount": "1000",
			"assetCode": "USD"
		}
	]
}
```

Debit Processor Clearing, Credit Seller Payable Ana and Commission Revenue. Two more sales follow the same request with a different order number, amounts and seller. `order-1002` is a 50.00 USD sale by Bo, with `"5000"` Debited, `"4500"` Credited to `$BO_ID` and `"500"` commission. `order-1003` is a 40.00 USD sale by Ana, with `"4000"`, `"3600"` to `$ANA_ID` and `"400"` commission. Later balances include them, so create them now with a helper that takes the order, the seller Account and the three Amounts.

```bash
sale() {
  IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
  curl -s -X POST "$TRANSACTIONS/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -H "idempotency-key: $IDEMPOTENCY_KEY" \
    -d "{
      \"status\": \"posted\",
      \"description\": \"Sale $1\",
      \"metadata\": {\"order\": \"$1\"},
      \"ledgerEntries\": [
        {\"accountId\": \"$PROCESSOR_ID\", \"direction\": \"debit\", \"amount\": \"$3\", \"assetCode\": \"USD\"},
        {\"accountId\": \"$2\", \"direction\": \"credit\", \"amount\": \"$4\", \"assetCode\": \"USD\"},
        {\"accountId\": \"$COMMISSION_ID\", \"direction\": \"credit\", \"amount\": \"$5\", \"assetCode\": \"USD\"}
      ]
    }" | jq -c '{status, description}'
}

sale order-1002 $BO_ID 5000 4500 500
sale order-1003 $ANA_ID 4000 3600 400
```

### 2. Refund part of a sale

The buyer returns half of `order-1003`, which is 20.00 USD. The processor takes the 20.00 USD back out of what it owes the marketplace, so Processor Clearing is Credited. Ana's share of the refund is 18.00 USD, which Debits her payable, and the marketplace gives back its 2.00 USD commission, which Debits Commission Refunds. A pro rata split is a business rule of this example. Who bears a refund is your decision, and the Ledger only records the Entries you send.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Partial refund of order-1003\",
    \"metadata\": {\"order\": \"order-1003\", \"refund\": \"refund-1\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$ANA_ID\", \"direction\": \"debit\", \"amount\": \"1800\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$REFUNDS_ID\", \"direction\": \"debit\", \"amount\": \"200\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$PROCESSOR_ID\", \"direction\": \"credit\", \"amount\": \"2000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, metadata, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount, assetCode}]}'
```

```json
{
	"status": "posted",
	"metadata": { "order": "order-1003", "refund": "refund-1" },
	"ledgerEntries": [
		{
			"accountId": "<ana_account_id>",
			"direction": "debit",
			"amount": "1800",
			"assetCode": "USD"
		},
		{
			"accountId": "<refunds_account_id>",
			"direction": "debit",
			"amount": "200",
			"assetCode": "USD"
		},
		{
			"accountId": "<processor_account_id>",
			"direction": "credit",
			"amount": "2000",
			"assetCode": "USD"
		}
	]
}
```

A posted Transaction is immutable, so the refund is a new Transaction and the original sale stays as it was. A chargeback has the same shape, with the amount and the split decided by the dispute outcome.

### 3. Sweep the processor's settlement into the bank

The processor pays the marketplace what it owes, net of refunds: 100.00 + 50.00 + 40.00 - 20.00, which is 170.00 USD. A [Settlement](/concepts/settlements/) nets the Posted Entries on Processor Clearing against a contra Account in the same Ledger and Asset, and creates the netting Transaction. Use Platform Cash at Bank as the contra Account. Processor Clearing is debit-normal and holds a net Debit of 17000, so the Settlement Credits Processor Clearing and Debits the bank Account.

The `externalReference` field ties the Settlement to the processor's batch ID, so you can find it again from the processor's report. See [External Reference](/api/conventions/#external-reference).

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"settledAccountId\": \"$PROCESSOR_ID\",
    \"contraAccountId\": \"$CASH_ID\",
    \"status\": \"posted\",
    \"description\": \"Processor payout received\",
    \"externalReference\": \"processor-batch-2026-12-05\"
  }" | jq '{status, amount, settlementEntryDirection, settledAccountId, contraAccountId, externalReference}'
```

```json
{
	"status": "posted",
	"amount": "17000",
	"settlementEntryDirection": "credit",
	"settledAccountId": "<processor_account_id>",
	"contraAccountId": "<cash_account_id>",
	"externalReference": "processor-batch-2026-12-05"
}
```

The `amount` is `"17000"`. `settlementEntryDirection` is `credit`, the Entry the Settlement adds to Processor Clearing, and its contra Entry is a Debit on Platform Cash at Bank. Processor Clearing returns to zero and the bank Account rises by the amount received. Creating the Settlement as `posted` posts the netting Transaction in one step, which suits money that has already arrived. Only Posted Entries are swept, so run it after the sales and refunds are posted. For the selection and void rules, and for the errors of each step, see [Settle accounts](/guides/settle-accounts/).

Compare the amount to the processor's report and the bank statement before you create the Settlement. The Ledger nets what you recorded, and a difference means a sale, a refund or a processor fee is missing from the Ledger.

### 4. Pay a seller, Pending then Posted

Ana is owed 90.00 + 36.00 - 18.00, which is 108.00 USD. Pay her with a Settlement over her payable Account, using Platform Cash at Bank as the contra Account. Ana's payable is credit-normal and holds a net Credit of 10800, so the Settlement Debits her payable and Credits the bank Account. That is the payout, and the Settlement also records which Entries it covered.

Create it without a `status`. The Settlement defaults to `pending` and selects every unsettled Posted Entry on Ana's Account, so the payout is held while the bank transfer is in flight. Keep its ID.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
PAYOUT_ID=$(curl -s -X POST "$SETTLEMENTS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"settledAccountId\": \"$ANA_ID\",
    \"contraAccountId\": \"$CASH_ID\",
    \"description\": \"Payout to Ana\",
    \"externalReference\": \"payout-ana-1\"
  }" | tee /dev/stderr | jq -r .id)
```

The response is a Settlement in the shape shown in [Settle accounts](/guides/settle-accounts/#settle-automatically). These are the fields that matter here.

```json
{
	"status": "pending",
	"amount": "10800",
	"settlementEntryDirection": "debit",
	"settledAccountId": "<ana_account_id>",
	"contraAccountId": "<cash_account_id>",
	"externalReference": "payout-ana-1"
}
```

Read Ana's Balances while the transfer is in flight.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ANA_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Seller Payable Ana",
	"normalBalance": "credit",
	"balances": [
		{ "balanceType": "pending", "credits": "12600", "debits": "12600", "amount": "0" },
		{ "balanceType": "posted", "credits": "12600", "debits": "1800", "amount": "10800" },
		{ "balanceType": "availableBalance", "credits": "12600", "debits": "12600", "amount": "0" }
	]
}
```

Her Available Balance is `0`, so the 108.00 USD cannot be paid out a second time. Her Posted Balance still shows `10800` until the bank confirms. The bank Account behaves the same way. Its Posted Balance is still `17000`, and its Available Balance is `6200`. See [Balances](/concepts/balances/).

When the bank confirms the transfer, post the Settlement.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X PATCH "$SETTLEMENTS/$PAYOUT_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d '{"status": "posted"}' | jq '{status, amount}'
```

```json
{
	"status": "posted",
	"amount": "10800"
}
```

Ana's Posted Balance is now `0` and the bank Account's Posted Balance is `6200`. If the bank rejects the transfer, void the Settlement instead. Voiding releases its Entries so a later payout can select them again, and it needs an `org_admin` token. See [Void a Settlement](/guides/settle-accounts/#void-a-settlement).

A payout made as one Settlement covers every unsettled Posted Entry on the seller's Account at that moment. To pay only some of the sales, for example to hold back a disputed one, create the Settlement as `drafting` and attach the Entries you want. See [Select the Entries yourself](/guides/settle-accounts/#select-the-entries-yourself).

## Reconcile the payout to the sales

Read the Entries the Settlement netted. Lists are paginated, as [Pagination](/api/conventions/#pagination) describes.

```bash
curl -s "$SETTLEMENTS/$PAYOUT_ID/entries" -H "authorization: Bearer $TOKEN" | jq '[.[] | {transactionId, direction, amount}]'
```

```json
[
	{
		"transactionId": "<refund_transaction_id>",
		"direction": "debit",
		"amount": "1800"
	},
	{
		"transactionId": "<sale_1003_transaction_id>",
		"direction": "credit",
		"amount": "3600"
	},
	{
		"transactionId": "<sale_1001_transaction_id>",
		"direction": "credit",
		"amount": "9000"
	}
]
```

The three Entries net to 9000 + 3600 - 1800 = 10800. Each Entry names its Transaction, and the Transaction carries the order in its metadata. Read each one to see which sale or refund the payout covered.

```bash
for TX in $(curl -s "$SETTLEMENTS/$PAYOUT_ID/entries" -H "authorization: Bearer $TOKEN" | jq -r '.[].transactionId'); do
  curl -s "$TRANSACTIONS/$TX" -H "authorization: Bearer $TOKEN" | jq -c '{description, metadata}'
done
```

```text
{"description":"Partial refund of order-1003","metadata":{"order":"order-1003","refund":"refund-1"}}
{"description":"Sale order-1003","metadata":{"order":"order-1003"}}
{"description":"Sale order-1001","metadata":{"order":"order-1001"}}
```

Payout `payout-ana-1` covered `order-1001`, `order-1003` and the refund of part of `order-1003`. Bo's `order-1002` is not in it, because it is on Bo's Account. Those Entries cannot be selected by another Settlement while this one holds them, so no sale is paid twice. A second payout request for Ana, with nothing new to net, answers `409` with the detail `Settlement requires source Entries`.

Now compare the cash and the liabilities, using the `reconcile` helper you defined before the money movements. The rule is that the marketplace's assets, the bank and the processor, equal what it owes its sellers plus the commission it has kept, less any commission refunded.

The Category read adds every linked seller Account once, so the payables total needs no work from you. Run `reconcile` at each stage. After the three sales, the processor holds all the money and the two sides agree.

```text
cash:      0
processor: 19000
payables:  17100
revenue:   1900
refunds:   0
assets:      19000
liabilities: 19000
```

After the refund they still agree, and the processor owes 20.00 USD less.

```text
cash:      0
processor: 17000
payables:  15300
revenue:   1900
refunds:   200
assets:      17000
liabilities: 17000
```

After the processor sweep the money has moved from the processor to the bank, and the totals are unchanged.

```text
cash:      17000
processor: 0
payables:  15300
revenue:   1900
refunds:   200
assets:      17000
liabilities: 17000
```

After Ana's payout the bank and the seller liabilities fall together. Only Bo's `4500` is still owed.

```text
cash:      6200
processor: 0
payables:  4500
revenue:   1900
refunds:   200
assets:      6200
liabilities: 6200
```

A difference you cannot explain is a break. The Ledger keeps the Entries behind every Account, so investigate by listing them. Do not adjust a seller Account to hide it. Then compare Platform Cash at Bank to the bank statement, and Processor Clearing to the processor's report. Those statements live outside the Ledger, so the comparison is yours to run.

## Reading balances

### One seller before a payout

Read the seller's Available Balance before you start a payout. It excludes money already reserved by a Pending payout. This is Bo, whose sale has not been paid out.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$BO_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Seller Payable Bo",
	"normalBalance": "credit",
	"balances": [
		{ "balanceType": "pending", "credits": "4500", "debits": "0", "amount": "4500" },
		{ "balanceType": "posted", "credits": "4500", "debits": "0", "amount": "4500" },
		{ "balanceType": "availableBalance", "credits": "4500", "debits": "0", "amount": "4500" }
	]
}
```

Bo is owed 45.00 USD, and all of it is available for a payout.

:::caution
The Ledger does not reject a Transaction that overdraws a seller Account. A refund larger than the seller's payable leaves it negative, and a Settlement over a net that runs against the Normal Balance is refused unless you set `allowEitherDirection`. Reading a balance and then creating a Transaction is not atomic, so serialize writes for each seller in your own system. See [Negative Balances](/concepts/balances/#negative-balances).
:::

### Total owed to sellers

Read the Seller Payables Category for what the marketplace owes all its sellers.

```bash
curl -s "$CATEGORIES/$PAYABLES_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<payables_category_id>",
	"normalBalance": "credit",
	"assets": [
		{
			"assetId": "<usd_asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2,
			"balances": [
				{ "balanceType": "pending", "credits": "17100", "debits": "12600", "amount": "4500" },
				{ "balanceType": "posted", "credits": "17100", "debits": "12600", "amount": "4500" },
				{ "balanceType": "availableBalance", "credits": "17100", "debits": "12600", "amount": "4500" }
			]
		}
	]
}
```

The marketplace owes its sellers 45.00 USD, which is Bo's `4500` and nothing for Ana. While Ana's payout was Pending, the Pending and Available totals read `4500` and the Posted total read `15300`. The difference was the 108.00 USD in flight.

### Cash and commission

Read Platform Cash at Bank for the bank balance.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$CASH_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Platform Cash at Bank",
	"normalBalance": "debit",
	"balances": [
		{ "balanceType": "pending", "credits": "10800", "debits": "17000", "amount": "6200" },
		{ "balanceType": "posted", "credits": "10800", "debits": "17000", "amount": "6200" },
		{ "balanceType": "availableBalance", "credits": "10800", "debits": "17000", "amount": "6200" }
	]
}
```

The bank holds 62.00 USD. Of that, 45.00 USD is Bo's and 17.00 USD is the marketplace's own, which is Commission Revenue of `1900` less Commission Refunds of `200`. A [Balance Monitor](/concepts/balance-monitors/) compares one Account's balance to a fixed value, so it can alert you when a seller Account goes negative or the bank Account falls below a fixed floor. Comparing the bank to the total owed to sellers is built from Ledger reads, as `reconcile` does. A Monitor never blocks a Transaction. See [Monitor balances](/guides/monitor-balances/).

## What lives outside the Ledger

- **Commission pricing.** The rate, tiers, minimums and any promotions. Your system works out the 90.00 and 10.00 USD split before it creates the Transaction.
- **Invoices and statements to sellers.** Build them from Ledger reads, such as a seller's Entries and the payouts that covered them.
- **KYC and seller onboarding.** Identity checks, which seller owns which Account, and whether a seller is allowed to be paid. Keep that mapping in your own system. The Ledger only knows the Account.
- **Payout scheduling.** When to pay, the minimum payout, reserves and holds on a seller. Your system decides when to create the Settlement.
- **The processor and the bank.** Treat each as an External Party. Their reports and statements are the external record you reconcile against. Processor fees, reserves and the payment rails stay with them, and you record their effect on the Ledger as Transactions when they appear in the reports.
- **Tax.** Sales tax, VAT, withholding and seller tax reporting. The Ledger records the Amounts you send and has no tax logic.

## Related

- Concepts: [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/), [Categories](/concepts/categories/) and [Settlements](/concepts/settlements/)
- Guides: [Post Transactions](/guides/post-transactions/), [Category balances](/guides/category-balances/), [Settle accounts](/guides/settle-accounts/) and [Monitor balances](/guides/monitor-balances/)
- Reference: [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories), [Ledger Transactions](/reference#tag/ledger-transactions) and [Ledger Account Settlements](/reference#tag/ledger-account-settlements)
