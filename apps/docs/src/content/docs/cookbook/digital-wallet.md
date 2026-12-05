---
title: Model a digital wallet
description: Record customer wallets, top-ups, peer-to-peer transfers with fees and withdrawals on the Ledger, and read total customer liabilities through a Category.
---

A wallet operator holds money for its customers. Each customer sees a wallet balance, and the operator holds the matching cash at a bank. The Ledger records both sides. A customer's wallet is a liability of the operator, so a top-up increases the operator's cash and what it owes the customer by the same amount. This page builds the chart of Accounts, records the common wallet events as Transactions, and reads the balances an operator needs.

## Before you start

Complete the [Quickstart](/quickstart/) and keep its API, PostgreSQL and Valkey running. Skip its clean-up step, and use the same shell, because it holds `API`, `TOKEN`, `ORGANIZATION_ID`, `mint_jwt` and `JWT_SECRET`. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again.

This page creates its own Ledger, so it does not depend on any state the Quickstart or another page left behind. It uses the USD [Asset](/concepts/ledgers-and-assets/) the Quickstart created. Amounts are Minor Units, so `"10000"` is 100.00 USD. Every Transaction needs an `idempotency-key` header. See [Idempotency](/api/conventions/#idempotency) for how to retry.

## Chart of Accounts

Normal Balances are from the operator's point of view. See [Accounts](/concepts/accounts/) for what a Normal Balance means.

| Account                  | Normal Balance | Purpose                                                       |
| ------------------------ | -------------- | ------------------------------------------------------------- |
| Operating Cash at Bank   | `debit`        | The operator's own cash at its bank. An asset.                |
| Wallet Alice, Wallet Bob | `credit`       | One Account per customer wallet. What the operator owes them. |
| Fees Revenue             | `credit`       | Fees the operator has earned. Revenue.                        |

A Category named Customer Wallets groups the wallet Accounts. It is credit-normal, like its members, so its `amount` reads as what the operator owes all its customers. Create one wallet Account per customer, and link each to the Category when you create it. See [Categories](/concepts/categories/).

Create the Ledger and keep its ID.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Wallet Ledger"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<ledger_id>",
	"name": "Wallet Ledger",
	"created": "2026-12-05T07:56:50.431Z",
	"updated": "2026-12-05T07:56:50.431Z"
}
```

Define a helper that creates a USD Account and prints its ID, then create the four Accounts.

```bash
create_account() {
  curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
    -H "authorization: Bearer $TOKEN" \
    -H "content-type: application/json" \
    -d "{\"name\": \"$1\", \"normalBalance\": \"$2\", \"assetCode\": \"USD\"}" | tee /dev/stderr | jq -r .id
}

BANK_ID=$(create_account "Operating Cash at Bank" debit)
FEES_ID=$(create_account "Fees Revenue" credit)
ALICE_ID=$(create_account "Wallet Alice" credit)
BOB_ID=$(create_account "Wallet Bob" credit)
```

Each response is a new Account with all Balances at zero. This is the first.

```json
{
	"id": "<bank_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Operating Cash at Bank",
	"normalBalance": "debit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"balances": [
		{ "balanceType": "pending", "credits": "0", "debits": "0", "amount": "0" },
		{ "balanceType": "posted", "credits": "0", "debits": "0", "amount": "0" },
		{ "balanceType": "availableBalance", "credits": "0", "debits": "0", "amount": "0" }
	],
	"lockVersion": 1,
	"created": "2026-12-05T07:56:50.453Z",
	"updated": "2026-12-05T07:56:50.453Z"
}
```

Create the Category, then link both wallet Accounts. Linking has no request body and answers `200` with no response body.

```bash
CATEGORIES="$API/ledgers/$LEDGER_ID/accounts/categories"

WALLETS_ID=$(curl -s -X POST "$CATEGORIES/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Customer Wallets", "description": "Liabilities to wallet holders", "normalBalance": "credit"}' | tee /dev/stderr | jq -r .id)

for ID in $ALICE_ID $BOB_ID; do
  curl -s -i -X PATCH "$CATEGORIES/$WALLETS_ID/accounts/$ID" -H "authorization: Bearer $TOKEN" | head -1
done
```

```json
{
	"id": "<wallets_category_id>",
	"ledgerId": "<ledger_id>",
	"name": "Customer Wallets",
	"description": "Liabilities to wallet holders",
	"normalBalance": "credit",
	"created": "2026-12-05T07:56:50.541Z",
	"updated": "2026-12-05T07:56:50.540Z"
}
```

```http
HTTP/1.1 200 OK
HTTP/1.1 200 OK
```

Link each later wallet the same way. See [Category balances](/guides/category-balances/) for the full workflow.

## Money movements

Set the Transactions path. Each step below creates one [Transaction](/concepts/transactions/) whose Debits and Credits balance. The Ledger records the Entries. Your own system decides when a movement happens and which wallet it concerns.

```bash
TRANSACTIONS="$API/ledgers/$LEDGER_ID/transactions"
```

### 1. Top up a wallet from the bank

Alice sends 100.00 USD to the operator's bank account, and the operator credits her wallet. The operator's cash increases with a Debit, and its liability to Alice increases with a Credit. Post it at once, because the money has already arrived.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Top-up from bank transfer\",
    \"ledgerEntries\": [
      {\"accountId\": \"$BANK_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount}]}'
```

```json
{
	"status": "posted",
	"ledgerEntries": [
		{ "accountId": "<bank_account_id>", "direction": "debit", "amount": "10000" },
		{ "accountId": "<alice_account_id>", "direction": "credit", "amount": "10000" }
	]
}
```

Debit Operating Cash at Bank, Credit Wallet Alice.

### 2. Transfer between wallets, with a fee

Alice sends Bob 25.00 USD and pays a 1.00 USD fee. Record it as one Transaction with three Entries, so the transfer and the fee either both exist or neither does. Alice's wallet is debited 26.00 USD. Bob's wallet and Fees Revenue are credited 25.00 and 1.00 USD, and the Debits equal the Credits.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Transfer to Bob with 1.00 fee\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"2600\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BOB_ID\", \"direction\": \"credit\", \"amount\": \"2500\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$FEES_ID\", \"direction\": \"credit\", \"amount\": \"100\", \"assetCode\": \"USD\"}
    ]
  }" | jq '{status, ledgerEntries: [.ledgerEntries[] | {accountId, direction, amount}]}'
```

```json
{
	"status": "posted",
	"ledgerEntries": [
		{ "accountId": "<alice_account_id>", "direction": "debit", "amount": "2600" },
		{ "accountId": "<bob_account_id>", "direction": "credit", "amount": "2500" },
		{ "accountId": "<fees_account_id>", "direction": "credit", "amount": "100" }
	]
}
```

Debit Wallet Alice, Credit Wallet Bob and Fees Revenue. The operator's liability moved from Alice to Bob, and the fee turned part of it into revenue. No cash moved, so Operating Cash at Bank is unchanged.

### 3. Hold a withdrawal, then post it

A withdrawal pays money out to the customer's own bank, which takes time. Create it as `pending` when the customer asks. The wallet balance drops at once, and the operator's bank cash does not move until the payout is final. Alice withdraws 30.00 USD. The wallet is debited, and the operator's cash is credited.

Before you create the hold, read Alice's Available Balance, as [Reading balances](#reading-balances) shows. Then create the Pending Transaction and keep its ID.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
WITHDRAWAL_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"Withdrawal to customer bank account\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"3000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BANK_ID\", \"direction\": \"credit\", \"amount\": \"3000\", \"assetCode\": \"USD\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

The response is a Transaction in the same shape as the two above, with `status` set to `pending`. Read Alice's Balances while the payout is in flight.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ALICE_ID" \
  -H "authorization: Bearer $TOKEN" | jq .balances
```

```json
[
	{ "balanceType": "pending", "credits": "10000", "debits": "5600", "amount": "4400" },
	{ "balanceType": "posted", "credits": "10000", "debits": "2600", "amount": "7400" },
	{ "balanceType": "availableBalance", "credits": "10000", "debits": "5600", "amount": "4400" }
]
```

The Available Balance is `4400`, so a check against the Available Balance excludes the 30.00 USD that is on its way out. The Ledger does not block the spend itself. The Posted Balance still shows `7400`. See [Balances](/concepts/balances/) for how each Balance counts a Pending Transaction. When the bank confirms the payout, post the Transaction.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -X POST "$TRANSACTIONS/$WITHDRAWAL_ID/post" \
  -H "authorization: Bearer $TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | jq '{status, postedAt}'
```

```json
{
	"status": "posted",
	"postedAt": "2026-12-05T07:56:50.981Z"
}
```

Posting makes the withdrawal immutable, and Alice's Posted Balance now equals her Available Balance at `4400`.

### 4. Void a withdrawal that fails

If the bank rejects the payout, void the Pending Transaction instead. Create a 10.00 USD withdrawal the same way as above, keeping its ID in `FAILED_ID`.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
FAILED_ID=$(curl -s -X POST "$TRANSACTIONS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"pending\",
    \"description\": \"Withdrawal to customer bank account\",
    \"ledgerEntries\": [
      {\"accountId\": \"$ALICE_ID\", \"direction\": \"debit\", \"amount\": \"1000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$BANK_ID\", \"direction\": \"credit\", \"amount\": \"1000\", \"assetCode\": \"USD\"}
    ]
  }" | tee /dev/stderr | jq -r .id)
```

Alice's Available Balance drops to `3400` while it is held. Voiding needs an `org_admin` token.

```bash
ADMIN_TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_admin)
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
curl -s -i -X DELETE "$TRANSACTIONS/$FAILED_ID" \
  -H "authorization: Bearer $ADMIN_TOKEN" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" | head -1
```

```http
HTTP/1.1 204 No Content
```

The voided Transaction is retained but moves no Balance, and Alice's Available Balance returns to `4400`. See [Post Transactions](/guides/post-transactions/) for updating, posting and voiding Pending Transactions and for their errors.

## Reading balances

### One wallet before a spend

Before you accept a spend or a withdrawal, read the wallet's Available Balance. It counts every Posted Entry and every Pending Entry that decreases the wallet, so a held withdrawal is already excluded. This is the balance read from Alice's wallet after the transfer and before step 3.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$ALICE_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Wallet Alice",
	"normalBalance": "credit",
	"balances": [
		{ "balanceType": "pending", "credits": "10000", "debits": "2600", "amount": "7400" },
		{ "balanceType": "posted", "credits": "10000", "debits": "2600", "amount": "7400" },
		{ "balanceType": "availableBalance", "credits": "10000", "debits": "2600", "amount": "7400" }
	]
}
```

Alice can spend up to `7400`, which is 74.00 USD.

:::caution
The Ledger does not reject a Transaction that overdraws a wallet. Reading a balance and then creating a Transaction is not atomic, so two concurrent spends can both pass your check. Serialize writes for each wallet in your own system. See [Negative Balances](/concepts/balances/#negative-balances).
:::

### Total customer liabilities

Read the Category to see what the operator owes all its wallet holders. It adds every linked wallet once.

```bash
curl -s "$CATEGORIES/$WALLETS_ID/balances" -H "authorization: Bearer $TOKEN"
```

```json
{
	"categoryId": "<wallets_category_id>",
	"normalBalance": "credit",
	"assets": [
		{
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2,
			"balances": [
				{ "balanceType": "pending", "credits": "12500", "debits": "5600", "amount": "6900" },
				{ "balanceType": "posted", "credits": "12500", "debits": "5600", "amount": "6900" },
				{ "balanceType": "availableBalance", "credits": "12500", "debits": "5600", "amount": "6900" }
			]
		}
	]
}
```

The operator owes 69.00 USD: Alice's `4400` and Bob's `2500`. This read was taken after the failed withdrawal was voided. The operator's cash and revenue reconcile with it.

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$BANK_ID" \
  -H "authorization: Bearer $TOKEN" | jq '{name, normalBalance, balances}'
```

```json
{
	"name": "Operating Cash at Bank",
	"normalBalance": "debit",
	"balances": [
		{ "balanceType": "pending", "credits": "3000", "debits": "10000", "amount": "7000" },
		{ "balanceType": "posted", "credits": "3000", "debits": "10000", "amount": "7000" },
		{ "balanceType": "availableBalance", "credits": "3000", "debits": "10000", "amount": "7000" }
	]
}
```

Cash at the bank is 70.00 USD. That is the 69.00 USD owed to wallet holders plus 1.00 USD of fees in Fees Revenue, which reads `100` the same way. Compare the Ledger's cash to your bank statement outside the Ledger, and treat a difference as a reconciliation task.

## What lives outside the Ledger

- **Customers and identity.** KYC, wallet ownership and which Account belongs to which customer. Keep that mapping in your own system. The Ledger only knows the Account.
- **Fee rules and pricing.** The Ledger records the fee Entry you send. It does not decide the amount or who pays.
- **Payment rails.** Bank transfers, cards and payout files. Create the Transaction when your rail reports an outcome.
- **Spending limits and overdraft policy.** Enforce them before you create the Transaction, as the caveat above explains. A [Balance Monitor](/concepts/balance-monitors/) can alert you to a negative wallet, and it never blocks a Transaction.
- **Customer statements and invoices.** Build them from Ledger reads.

## Related

- Concepts: [Accounts](/concepts/accounts/), [Transactions](/concepts/transactions/), [Balances](/concepts/balances/) and [Categories](/concepts/categories/)
- Guides: [Post Transactions](/guides/post-transactions/) and [Category balances](/guides/category-balances/)
- Reference: [Ledger Accounts](/reference#tag/ledger-accounts), [Ledger Account Categories](/reference#tag/ledger-account-categories) and [Ledger Transactions](/reference#tag/ledger-transactions)
