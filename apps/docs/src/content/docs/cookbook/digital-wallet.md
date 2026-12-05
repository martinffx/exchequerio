---
title: Model a digital wallet
description: Record customer wallets, top-ups, peer-to-peer transfers with fees and withdrawals on the Ledger, and read total customer liabilities through a Category.
---

A wallet operator holds money for its customers. Each customer sees a wallet balance, and the operator holds the matching cash at a bank. The Ledger records both sides. A customer's wallet is a liability of the operator, so a top-up increases the operator's cash and what it owes the customer by the same amount. This page builds the chart of Accounts, records the common wallet events as Transactions, and reconciles the wallets to the bank.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page reassigns `LEDGER_ID`, `CASH_ID` and other variables that the Quickstart and the guides also use. Before you return to a guide, rerun the Quickstart from [Create a Ledger](/quickstart/#create-a-ledger). If you already cleaned up, rerun the whole Quickstart.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created. Amounts are Minor Units, so `"10000"` is 100.00 USD. Every Transaction needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## Chart of Accounts

Normal Balances are from the operator's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account                          | Normal Balance | Purpose                                                                                    |
| -------------------------------- | -------------- | ------------------------------------------------------------------------------------------ |
| Customer Funds at Bank           | `debit`        | The pooled bank account that holds all customers' money. An Omnibus Account, and an asset. |
| Wallet cus_2001, Wallet cus_2002 | `credit`       | One Account per customer wallet, here Alice and Bob. What the operator owes them.          |
| Fees Revenue                     | `credit`       | Fees the operator has earned. Revenue.                                                     |

Customer Funds at Bank is an [Omnibus Account](/concepts/accounts/): it holds pooled customer money, not the operator's own cash. Fees the operator earns sit in it until you sweep them to a separate operating Account with a Transaction.

A Category named Customer Wallets groups the wallet Accounts. It is credit-normal, like its members, so its `amount` reads as what the operator owes all its customers. Link each wallet Account to the Category when you create it. See [Categories](/concepts/categories/).

The wallet names above use a customer ID for readability. In production, name each wallet Account by a stable customer ID, because Account names are unique per Ledger. Account creation has no idempotency key, so a unique name turns a retried create into a `409` rather than a duplicate. Also store that ID as an External Reference in the Account's `metadata`, as the requests below do. See [Accounts](/concepts/accounts/) and [External Reference](/api/conventions/#external-reference). The lookup from a person to their Account stays in your system, while the Account carries the customer ID.

Each event posts the same Entries every time. This table is the posting summary to copy.

| Event               | Status                   | Debit                  | Credit                          |
| ------------------- | ------------------------ | ---------------------- | ------------------------------- |
| Top-up              | `posted`                 | Customer Funds at Bank | Wallet                          |
| Transfer with a fee | `posted`                 | Wallet (sender)        | Wallet (receiver), Fees Revenue |
| Withdrawal          | `pending`, then `posted` | Wallet                 | Customer Funds at Bank          |

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Wallet Ledger"}' | tee /dev/stderr | jq -r .id)
```

Define a helper that creates a USD Account and prints its ID, then create the four Accounts. The wallet Accounts carry the customer ID in `metadata`.

```bash
create_account() {
  META=${3:-'{}'}
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"USD\", \"metadata\": $META}" | tee /dev/stderr | jq -r .id
}

BANK_ID=$(create_account "Customer Funds at Bank" debit)
FEES_ID=$(create_account "Fees Revenue" credit)
ALICE_ID=$(create_account "Wallet cus_2001" credit '{"customerId": "cus_2001"}')
BOB_ID=$(create_account "Wallet cus_2002" credit '{"customerId": "cus_2002"}')
```

Each new Account starts with every Balance at zero. Repeating `create_account "Wallet cus_2001" ...` answers `409` with the detail `Account name already exists in Ledger: Wallet cus_2001`.

Create the Category, then link both wallet Accounts. Linking has no request body and answers `200`.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"

WALLETS_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Customer Wallets", "description": "Liabilities to wallet holders", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

for ID in $ALICE_ID $BOB_ID; do
  curl -s -X PATCH "$CATEGORIES/$WALLETS_ID/accounts/$ID" -H "authorization: Bearer $TOKEN"
done
```

Link each later wallet the same way. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Each step below creates one [Transaction](/concepts/transactions/) whose Debits and Credits balance. The Ledger records the Entries. Your own system decides when a movement happens and which wallet it concerns. Every Transaction carries a business reference in `metadata`, such as the top-up or withdrawal ID. If a write ends with an unknown outcome, that reference lets you recognise whether it was recorded before you retry. See [Idempotency](/api/conventions/#idempotency).

Set the path and define the helpers used below. `acct` reads a Posted Balance, and `available` reads an Available Balance.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"

acct() { curl -s "$API/ledgers/$LEDGER_ID/accounts/$1" -H "authorization: Bearer $TOKEN" | jq -r '.balances[] | select(.balanceType == "posted") | .amount'; }
available() { curl -s "$API/ledgers/$LEDGER_ID/accounts/$1" -H "authorization: Bearer $TOKEN" | jq -r '.balances[] | select(.balanceType == "availableBalance") | .amount'; }
```

### 1. Top up a wallet from the bank

Alice sends 100.00 USD to the operator's bank account, and the operator credits her wallet. Customer Funds at Bank increases with a Debit, and its liability to Alice increases with a Credit. Post it at once, because the money has already arrived.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Top-up from bank transfer\",
    \"metadata\": {\"topup\": \"tp_1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$BANK_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, description, metadata, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount}]}'
```

```json
{
	"status": "posted",
	"description": "Top-up from bank transfer",
	"metadata": {
		"topup": "tp_1001"
	},
	"ledgerEntries": [
		{
			"accountId": "<bank_account_id>",
			"direction": "debit",
			"amount": "10000"
		},
		{
			"accountId": "<alice_account_id>",
			"direction": "credit",
			"amount": "10000"
		}
	]
}
```

### 2. Transfer between wallets, with a fee

Alice sends Bob 25.00 USD and pays a 1.00 USD fee. Record it as one Transaction with three Entries, so the transfer and the fee either both exist or neither does. Alice's wallet is debited 26.00 USD. Bob's wallet and Fees Revenue are credited 25.00 and 1.00 USD, and the Debits equal the Credits. The operator's liability moved from Alice to Bob, and the fee turned part of it into revenue. No cash moved, so Customer Funds at Bank is unchanged.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Transfer to cus_2002 with 1.00 fee\",
    \"metadata\": {\"transfer\": \"tr_1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"2600\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BOB_ID\", \"direction\": \"credit\", \"amount\": \"2500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$FEES_ID\", \"direction\": \"credit\", \"amount\": \"100\", \"assetCode\": \"USD\"}
    ]
  }" | jq -c '{status, description}'
```

```json
{ "status": "posted", "description": "Transfer to cus_2002 with 1.00 fee" }
```

### 3. Hold a withdrawal, then post it

A withdrawal pays money out to the customer's own bank, which takes time. Create it as `pending` when the customer asks. Alice withdraws 30.00 USD. The wallet is debited, and the bank cash is credited. Both Accounts' Available Balances drop at once, and neither Posted Balance moves until the payout is final.

Before you create the hold, read Alice's Available Balance.

```bash
available $ALICE_ID
```

```text
7400
```

Create the Pending Transaction and keep its ID.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
WITHDRAWAL_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"Withdrawal to customer bank account\",
    \"metadata\": {\"withdrawal\": \"wd_1001\"},
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"3000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BANK_ID\", \"direction\": \"credit\", \"amount\": \"3000\", \"assetCode\": \"USD\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

The response has the same shape as the top-up, with `status` set to `pending`. Read both Accounts' Balances while the payout is in flight.

```bash
for ID in $ALICE_ID $BANK_ID; do
  curl -s "$API/ledgers/$LEDGER_ID/accounts/$ID" \
    -H "authorization: Bearer $TOKEN" | jq -c '[.balances[] | {balanceType, amount}]'
done
```

```json
[{"balanceType":"pending","amount":"4400"},{"balanceType":"posted","amount":"7400"},{"balanceType":"availableBalance","amount":"4400"}]
[{"balanceType":"pending","amount":"7000"},{"balanceType":"posted","amount":"10000"},{"balanceType":"availableBalance","amount":"7000"}]
```

Alice's Available Balance is now `4400`, so a check against it excludes the 30.00 USD on its way out. The bank's Available Balance drops to `7000` as well, because a Pending Credit on a debit-normal Account counts toward Available. Both Posted Balances move when the Transaction is posted. See [Balances](/concepts/balances/) for how each Balance counts a Pending Transaction.

:::caution
The Ledger does not reject a Transaction that overdraws a wallet. Reading a balance and then creating a Transaction is not atomic, so two concurrent spends can both pass your check. Serialize writes for each wallet in your own system. See [Negative Balances](/concepts/balances/#negative-balances).
:::

When the bank confirms the payout, post the Transaction.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/$WITHDRAWAL_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | jq -c '{status}'
```

```json
{ "status": "posted" }
```

Posting makes the withdrawal immutable. Alice's Posted Balance falls from `7400` to `4400`, and the bank's from `10000` to `7000`.

If the bank rejects the payout, void the Pending Transaction instead. See [Void a Pending Transaction](/guides/post-transactions/#void-a-pending-transaction).

## Reconcile cash to wallets

The bank cash should equal what the operator owes its customers plus the fees it has earned. Define `category` and `reconcile`, then run it.

```bash
category() { curl -s "$CATEGORIES/$1/balances" -H "authorization: Bearer $TOKEN" | jq -r '.assets[].balances[] | select(.balanceType == "posted") | .amount'; }
reconcile() {
  CASH=$(acct $BANK_ID); WALLETS=$(category $WALLETS_ID); FEES=$(acct $FEES_ID)
  echo "cash $CASH = wallets $WALLETS + fees $FEES ($((WALLETS + FEES)))"
}

reconcile
```

```text
cash 7000 = wallets 6900 + fees 100 (7000)
```

| Stage             | Cash    | Wallets | Fees  |
| ----------------- | ------- | ------- | ----- |
| Top-up            | `10000` | `10000` | `0`   |
| Transfer          | `10000` | `9900`  | `100` |
| Withdrawal posted | `7000`  | `6900`  | `100` |

`reconcile` printed only the last row. The Top-up and Transfer rows are derived from the Entries above, applying the same identity to the posted amounts. The Category adds every linked wallet once, so the last row's Wallets is Alice's `4400` plus Bob's `2500`. Compare the Ledger's cash to your bank statement outside the Ledger, and treat a difference as a reconciliation task.

## What lives outside the Ledger

- **Customers and identity.** KYC, wallet ownership and which customer owns which Account. Keep the customer record in your own system. The Account can carry the customer ID in `metadata`, and the lookup from a person stays with you.
- **Fee rules and pricing.** The Ledger records the fee Entry you send. It does not decide the amount or who pays.
- **Payment rails.** Bank transfers, cards and payout files. Create the Transaction when your rail reports an outcome.
- **Spending limits and overdraft policy.** Enforce them before you create the Transaction, as the caveat above explains. A [Balance Monitor](/concepts/balance-monitors/) can alert you to a negative wallet, and it never blocks a Transaction.
- **Customer statements and invoices.** Build them from Ledger reads.

## Related

- Concepts: [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/) and [Categories](/concepts/categories/)
- Guides: [Post Transactions](/guides/post-transactions/) and [Category balances](/guides/category-balances/)
- Reference: [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories) and [Ledger Transactions](/reference#tag/ledger-transactions)
