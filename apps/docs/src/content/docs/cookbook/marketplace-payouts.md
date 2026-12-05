---
title: Model marketplace payouts
description: Record buyer payments split into seller payables and commission, sweep the card processor's payout into the bank, refund a sale, pay a seller with a Settlement, and reconcile seller payables to cash with a Category.
---

A marketplace collects a buyer's payment and owes most of it to a seller. The card processor holds the money first and pays the marketplace later, in batches. The marketplace keeps a commission and pays the seller the rest. Until the payout, the marketplace holds money that belongs to its sellers. The Ledger records who is owed what and where the cash is. This page builds the chart of Accounts, records a sale, a refund, the processor's payout and a seller payout as Transactions and Settlements, and reconciles the seller balances to the bank.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page reassigns `LEDGER_ID`, `CASH_ID` and other variables that the Quickstart and the guides also use. Before you return to a guide, rerun the Quickstart from [Create a Ledger](/quickstart/#create-a-ledger). If you already cleaned up, rerun the whole Quickstart.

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

One Category groups the seller Accounts. **Seller Payables** is credit-normal, like its members, and its USD total is what the marketplace owes all its sellers. See [Categories](/concepts/categories/). Link each seller's Account to the Category when you create it.

The names above are for readability. In production, name each seller Account by a stable seller ID, because Account names are unique per Ledger. Account creation has no idempotency key, so a unique name turns a retried create into a `409` rather than a duplicate. Also store that ID as an External Reference in the Account's `metadata`. See [Accounts](/concepts/accounts/) and [External Reference](/api/conventions/#external-reference).

Each event posts the same Entries every time. This table is the posting summary to copy.

| Event                    | Status                   | Debit                              | Credit                             |
| ------------------------ | ------------------------ | ---------------------------------- | ---------------------------------- |
| Sale                     | `posted`                 | Processor Clearing                 | Seller Payable, Commission Revenue |
| Refund                   | `posted`                 | Seller Payable, Commission Refunds | Processor Clearing                 |
| Processor payout (sweep) | `posted`                 | Platform Cash at Bank              | Processor Clearing                 |
| Seller payout            | `pending`, then `posted` | Seller Payable                     | Platform Cash at Bank              |

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Marketplace Ledger"}' | tee /dev/stderr | jq -r .id)
```

The response is the new Ledger. Define a helper that creates a USD Account and prints its ID, then create the six Accounts. Each response is a new Account with all Balances at zero.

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

Create the Category, then link each seller Account. Linking has no request body and answers `200` with no response body. The Category response is the new Category.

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

Link each later seller the same way, and a new seller's Account joins the total at once, because a Category reads its members' current balances. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Set the paths. Each Transaction below is a [Transaction](/concepts/transactions/) whose Debits and Credits balance. The Ledger records the Entries. Your own system decides the commission and which seller a sale belongs to.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"
SETTLEMENTS="$API/ledgers/$LEDGER_ID/settlements"
```

Define `sale`, which posts one sale from the order, the seller Account and the three Amounts. Each sale carries the order number in [`metadata`](/api/conventions/#metadata), so you can find it later.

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
    }"
}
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
  printf '%-28s%s\n' "cash:" "$CASH"
  printf '%-28s%s\n' "processor:" "$PROC"
  printf '%-28s%s\n' "payables:" "$PAY"
  printf '%-28s%s\n' "revenue:" "$REV"
  printf '%-28s%s\n' "refunds:" "$REF"
  printf '%-28s%s\n' "assets:" "$((CASH + PROC))"
  printf '%-28s%s\n' "payables + net commission:" "$((PAY + REV - REF))"
}
```

### 1. Capture a buyer payment and split it

A buyer pays 100.00 USD for a sale by Ana, and the marketplace takes 10.00 USD commission. The processor has captured the payment but has not paid the marketplace, so the money sits in Processor Clearing. One Transaction with three Entries records the whole split: the full payment, Ana's 90.00 USD and the 10.00 USD commission. Post it at once, because the processor reports the capture as final.

```bash
sale order-1001 $ANA_ID 10000 9000 1000 | jq '{status, metadata, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount}]}'
```

```json
{
	"status": "posted",
	"metadata": { "order": "order-1001" },
	"ledgerEntries": [
		{ "accountId": "<processor_account_id>", "direction": "debit", "amount": "10000" },
		{ "accountId": "<ana_account_id>", "direction": "credit", "amount": "9000" },
		{ "accountId": "<commission_account_id>", "direction": "credit", "amount": "1000" }
	]
}
```

Two more sales use the same helper. `order-1002` is a 50.00 USD sale by Bo, with `"4500"` to `$BO_ID` and `"500"` commission. `order-1003` is a 40.00 USD sale by Ana, with `"3600"` to `$ANA_ID` and `"400"` commission. Later balances include them, so create them now.

```bash
sale order-1002 $BO_ID 5000 4500 500 | jq -c '{status, description}'
sale order-1003 $ANA_ID 4000 3600 400 | jq -c '{status, description}'
```

```json
{"status":"posted","description":"Sale order-1002"}
{"status":"posted","description":"Sale order-1003"}
```

### 2. Refund part of a sale

The buyer returns half of `order-1003`, which is 20.00 USD. The processor takes the 20.00 USD back out of what it owes the marketplace. Ana's share of the refund is 18.00 USD, and the marketplace gives back its 2.00 USD commission. A pro rata split is a business rule of this example. Who bears a refund is your decision, and the Ledger only records the Entries you send.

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
  }" | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "Partial refund of order-1003" }
```

A posted Transaction is immutable, so the refund is a new Transaction and the original sale stays as it was. A chargeback has the same shape, with the amount and the split decided by the dispute outcome.

### 3. Sweep the processor's settlement into the bank

The processor pays the marketplace what it owes, net of refunds: 100.00 + 50.00 + 40.00 - 20.00, which is 170.00 USD. A [Settlement](/concepts/settlements/) nets the Posted Entries on Processor Clearing against a contra Account, here Platform Cash at Bank. Only Posted Entries are swept, so run it after the sales and refunds are posted. For the selection and void rules, and for the errors of each step, see [Settle accounts](/guides/settle-accounts/).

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
  }" | jq -c '{status, amount, settlementEntryDirection}'
```

```json
{ "status": "posted", "amount": "17000", "settlementEntryDirection": "credit" }
```

Creating the Settlement as `posted` posts the netting Transaction in one step, which suits money that has already arrived. Processor Clearing returns to zero and the bank Account rises by the amount received.

Compare the amount to the processor's report and the bank statement before you create the Settlement. The Ledger nets what you recorded, and a difference means a sale or a refund is missing from the Ledger. If the processor deducts fees, record them first. Debit a Processor Fees Account and Credit Processor Clearing, then add that Account to the cash side of `reconcile`.

### 4. Pay a seller, Pending then Posted

Ana is owed 90.00 + 36.00 - 18.00, which is 108.00 USD. Pay her with a Settlement over her payable Account, using Platform Cash at Bank as the contra Account. The Settlement also records which Entries it covered.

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

The response is a Settlement in the shape shown in [Settle accounts](/guides/settle-accounts/#settle-automatically). It is `pending`, with `amount` `"10800"` and `settlementEntryDirection` `debit`. Read the Balances while the transfer is in flight. Read a seller's Available Balance before you start a payout, because it excludes money already reserved by a Pending payout.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ANA_ID" -H "authorization: Bearer $TOKEN" | jq -c '.balances | map({(.balanceType): .amount}) | add'
curl -s "$API/ledgers/$LEDGER_ID/accounts/$CASH_ID" -H "authorization: Bearer $TOKEN" | jq -c '.balances | map({(.balanceType): .amount}) | add'
```

```json
{"pending":"0","posted":"10800","availableBalance":"0"}
{"pending":"6200","posted":"17000","availableBalance":"6200"}
```

Ana's Available Balance is `0`, so a check against it in your system refuses another payout of the 108.00 USD. The Ledger does not block it. A second Settlement fails because the first already holds her Entries. Her Posted Balance still shows `10800` until the bank confirms, and the bank Account's Posted Balance is still `17000`. See [Balances](/concepts/balances/).

When the bank confirms the transfer, post the Settlement.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X PATCH "$SETTLEMENTS/$PAYOUT_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d '{"status": "posted"}' | jq -c '{status, amount}'
```

```json
{ "status": "posted", "amount": "10800" }
```

Ana's Posted Balance is now `0` and the bank Account's Posted Balance is `6200`. If the bank rejects the transfer, void the Settlement instead. Voiding releases its Entries so a later payout can select them again, and it needs an `org_admin` token. See [Void a Settlement](/guides/settle-accounts/#void-a-settlement).

A payout made as one Settlement covers every unsettled Posted Entry on the seller's Account at that moment. To pay only some of the sales, for example to hold back a disputed one, create the Settlement as `drafting` and attach the Entries you want. See [Select the Entries yourself](/guides/settle-accounts/#select-the-entries-yourself).

## Reconcile the payout to the sales

Read the Entries the Settlement netted. Lists are paginated, as [Pagination](/api/conventions/#pagination) describes.

```bash
curl -s "$SETTLEMENTS/$PAYOUT_ID/entries" -H "authorization: Bearer $TOKEN" | jq -c '.[] | {transactionId, direction, amount}'
```

```json
{"transactionId":"<refund_transaction_id>","direction":"debit","amount":"1800"}
{"transactionId":"<sale_1003_transaction_id>","direction":"credit","amount":"3600"}
{"transactionId":"<sale_1001_transaction_id>","direction":"credit","amount":"9000"}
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

Now compare the two sides, using the `reconcile` helper you defined before the money movements. The general rule is that, for each Asset, the debit-normal totals equal the credit-normal totals. Here the cash side is the bank plus the processor. The other side is what the marketplace owes its sellers plus the commission it has kept, less any commission refunded. Commission Refunds is debit-normal, so it is subtracted on the payables side rather than added to the cash side. Once you record processor fees in a Debit Processor Fees Account, add it to the cash side.

The Category read adds every linked seller Account once, so the payables total needs no work from you. After the three sales, the processor holds all the money and the two sides agree.

```text
cash:                       0
processor:                  19000
payables:                   17100
revenue:                    1900
refunds:                    0
assets:                     19000
payables + net commission:  19000
```

Run `reconcile` at each stage. The numbers below are Posted Balances in Minor Units.

| Stage                 | cash  | processor | payables | revenue | refunds | assets | payables + net commission |
| --------------------- | ----- | --------- | -------- | ------- | ------- | ------ | ------------------------- |
| After the three sales | 0     | 19000     | 17100    | 1900    | 0       | 19000  | 19000                     |
| After the refund      | 0     | 17000     | 15300    | 1900    | 200     | 17000  | 17000                     |
| After the sweep       | 17000 | 0         | 15300    | 1900    | 200     | 17000  | 17000                     |
| After Ana's payout    | 6200  | 0         | 4500     | 1900    | 200     | 6200   | 6200                      |

The refund lowers both sides by 20.00 USD. The sweep moves money from the processor to the bank, so the totals are unchanged. Ana's payout lowers the bank and the seller payables together. While it was Pending, the Category's Pending and Available totals read `4500` and its Posted total read `15300`. The difference was the 108.00 USD in flight.

At the end the bank holds 62.00 USD. Of that, 45.00 USD is Bo's and 17.00 USD is the marketplace's own, which is Commission Revenue of `1900` less Commission Refunds of `200`.

A difference you cannot explain is a break. The Ledger keeps the Entries behind every Account, so investigate by listing them. Do not adjust a seller Account to hide it. Then compare Platform Cash at Bank to the bank statement, and Processor Clearing to the processor's report. Those statements live outside the Ledger, so the comparison is yours to run.

:::caution
The Ledger does not block a spend, so a refund larger than the seller's payable leaves the Account negative. See [Negative Balances](/concepts/balances/#negative-balances). A Settlement over a net that runs against the Normal Balance is refused unless you set `allowEitherDirection`. Reading a balance and then creating a Transaction is not atomic, so serialize writes for each seller in your own system.
:::

A [Balance Monitor](/concepts/balance-monitors/) compares one Account's balance to a fixed value, so it can alert you when a seller Account goes negative or the bank Account falls below a fixed floor. Comparing the bank to the total owed to sellers is built from Ledger reads, as `reconcile` does. A Monitor never blocks a Transaction. See [Monitor balances](/guides/monitor-balances/).

## What lives outside the Ledger

- **Commission pricing.** The rate, tiers, minimums and any promotions. Your system works out the 90.00 and 10.00 USD split before it creates the Transaction.
- **Invoices and statements to sellers.** Build them from Ledger reads, such as a seller's Entries and the payouts that covered them.
- **KYC and seller onboarding.** Identity checks, which seller owns which Account, and whether a seller is allowed to be paid. Keep that mapping in your own system. The Account can carry the seller ID in `metadata`, but the lookup stays in your system.
- **Payout scheduling.** When to pay, the minimum payout, reserves and holds on a seller. Your system decides when to create the Settlement.
- **The processor and the bank.** Treat each as an External Party. Their reports and statements are the external record you reconcile against. Processor fees, reserves and the payment rails stay with them, and you record their effect on the Ledger as Transactions when they appear in the reports.
- **Tax.** Sales tax, VAT, withholding and seller tax reporting. The Ledger records the Amounts you send and has no tax logic.

## Related

- Concepts: [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/), [Categories](/concepts/categories/) and [Settlements](/concepts/settlements/)
- Guides: [Post Transactions](/guides/post-transactions/), [Category balances](/guides/category-balances/), [Settle accounts](/guides/settle-accounts/) and [Monitor balances](/guides/monitor-balances/)
- Reference: [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories), [Ledger Transactions](/reference#tag/ledger-transactions) and [Ledger Account Settlements](/reference#tag/ledger-account-settlements)
