---
title: Quickstart
description: Run Exchequer locally, create your first Ledger resources, post a Transaction and read the Account Balances.
---

This page takes a fresh clone to a Balance read. You run the Ledger API locally, create an Organization, an Asset, a Ledger and two Accounts, post a Transaction between them and read both Balances.

You need Node.js 26 (see `.node-version`), pnpm 11.18 or later, Docker with Compose, `curl`, `jq` and `openssl`. Run every command from the repository root, in one shell, unless a step says otherwise.

## Start PostgreSQL and Valkey

Install the dependencies and start the two services the API needs. The command starts PostgreSQL on port 5432 and Valkey on port 6379.

```bash
pnpm install
pnpm run docker:up
```

`pnpm run docker:up` runs `docker-compose --profile infra up -d`. If your Docker provides Compose as a plugin, run `docker compose --profile infra up -d` instead.

The command returns before PostgreSQL is ready to accept connections. Wait until the container reports healthy, or rerun the migration below if it cannot connect.

## Configure the API

Copy the example environment file, then generate a signing secret and write it to `JWT_SECRET`.

```bash
cp apps/api/.env.example apps/api/.env
export JWT_SECRET=$(openssl rand -base64 32)
sed -i.bak "s|^JWT_SECRET=.*|JWT_SECRET=$JWT_SECRET|" apps/api/.env
rm apps/api/.env.bak
```

The API verifies the bearer JWTs that you send with `JWT_SECRET`, and you sign the tokens you mint below with the same secret. Keep it exported in this shell.

:::caution
Always set a strong `JWT_SECRET`. The API must not run without one, and an empty secret makes the token verifier fail with an invalid-key error instead of accepting tokens.
:::

The example file leaves `BALANCE_MONITOR_ENCRYPTION_KEY` empty. This Quickstart does not use Balance Monitors, so you can leave it empty.

## Migrate the database

Apply the migrations to the new PostgreSQL database.

```bash
pnpm --filter=@exchequerio/api db:migrate
```

The command ends with `migrations applied successfully!`.

## Start the API

Start the API in a second terminal. It listens on port 3000 and reads `apps/api/.env`.

```bash
pnpm --filter=@exchequerio/api dev
```

Back in your first shell, check that it is running.

```bash
curl -s http://localhost:3000/health
```

```json
{}
```

All resources are under `/api`. The rest of this page uses the base URL below.

```bash
export API=http://localhost:3000/api
```

## Mint a super_admin token

The API accepts a JWT signed with HMAC-SHA256 (`HS256`) with two claims. `sub` is the ID of an Organization, and `scope` is a list whose first item is the role: `super_admin`, `org_admin`, `org_user` or `org_readonly`. The API reads the role from the first item. Every Organization-scoped request acts on the Organization in `sub`.

Define a helper that signs a token with Node.js, using no extra dependencies. It takes the `sub` claim and the role, and the token expires after one hour. Mint a new token if a later step answers 401.

```bash
mint_jwt() {
  SUB="$1" ROLE="$2" node -e '
    const { createHmac } = require("node:crypto");
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: process.env.SUB, scope: [process.env.ROLE], exp: Math.floor(Date.now() / 1000) + 3600 })}`;
    const signature = createHmac("sha256", process.env.JWT_SECRET).update(unsigned).digest("base64url");
    console.log(`${unsigned}.${signature}`);
  '
}
```

Only a `super_admin` can create Organizations. Its `sub` must be a well-formed Organization ID, but that Organization does not have to exist. Use any placeholder ID.

```bash
SUPER_ADMIN_TOKEN=$(mint_jwt org_01hxk3v9q2m7n4p8r5t6w0yzab super_admin)
```

This helper is for a local run. For tokens in production, see [Authentication](/api/authentication/).

## Create an Organization

Create the [Organization](/concepts/ledgers-and-assets/) that owns your Ledgers and Assets. See [Organizations](/reference#tag/organizations) in the API reference.

```bash
ORGANIZATION_ID=$(curl -s -X POST "$API/organizations/" \
  -H "authorization: Bearer $SUPER_ADMIN_TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Acme Treasury"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<organization_id>",
	"name": "Acme Treasury",
	"created": "2026-12-02T17:56:08.239Z",
	"updated": "2026-12-02T17:56:08.239Z"
}
```

The command saves the new ID. Mint an `org_user` token whose `sub` is that Organization. It is the smallest role the remaining steps need.

```bash
TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)
```

Use `$TOKEN` for everything that follows. An `org_user` can read, create and update the Ledger resources of its own Organization, and none of another Organization.

## Create an Asset

An [Asset](/concepts/ledgers-and-assets/) defines what you measure. USD has a Minor Unit Exponent of 2, so one Minor Unit is one cent. See [Assets](/reference#tag/assets) in the API reference.

```bash
curl -s -X POST "$API/assets/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"code": "USD", "name": "US Dollar", "minorUnitExponent": 2}'
```

```json
{
	"id": "<asset_id>",
	"code": "USD",
	"name": "US Dollar",
	"minorUnitExponent": 2,
	"created": "2026-12-02T17:56:08.342Z",
	"updated": "2026-12-02T17:56:08.342Z"
}
```

## Create a Ledger

A [Ledger](/concepts/ledgers-and-assets/) isolates your accounting. See [Ledgers](/reference#tag/ledgers) in the API reference.

```bash
LEDGER_ID=$(curl -s -X POST "$API/ledgers/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Operating Ledger"}' | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<ledger_id>",
	"name": "Operating Ledger",
	"created": "2026-12-02T17:56:08.364Z",
	"updated": "2026-12-02T17:56:08.364Z"
}
```

## Create two Accounts

Create a debit-normal Account that holds your cash, and a credit-normal Account that records what you owe a customer. Each [Account](/concepts/accounts/) selects its Asset by `assetCode`. See [Ledger Accounts](/reference#tag/ledger-accounts) in the API reference.

```bash
CASH_ID=$(curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Operating Cash", "normalBalance": "debit", "assetCode": "USD"}' | tee /dev/stderr | jq -r .id)

FUNDS_ID=$(curl -s -X POST "$API/ledgers/$LEDGER_ID/accounts/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"name": "Customer Funds", "normalBalance": "credit", "assetCode": "USD"}' | tee /dev/stderr | jq -r .id)
```

The first response looks like this. A new Account starts with every Balance at zero.

```json
{
	"id": "<cash_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Operating Cash",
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
	"created": "2026-12-02T17:56:08.396Z",
	"updated": "2026-12-02T17:56:08.396Z"
}
```

## Post a Transaction

Record a 100.00 USD customer deposit. A [Transaction](/concepts/transactions/) holds balanced Entries: a Debit that increases Operating Cash, and a Credit that increases Customer Funds. Amounts are decimal strings of Minor Units, so `"10000"` is 100.00 USD. See [Ledger Transactions](/reference#tag/ledger-transactions) in the API reference.

Creating a Transaction requires an `idempotency-key` header. Use a fresh UUID for each new Transaction, and reuse it only to retry that same request.

```bash
IDEMPOTENCY_KEY=$(node -e 'console.log(crypto.randomUUID())')
```

```bash
curl -s -X POST "$API/ledgers/$LEDGER_ID/transactions/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $IDEMPOTENCY_KEY" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Customer deposit\",
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"debit\", \"amount\": \"10000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"credit\", \"amount\": \"10000\", \"assetCode\": \"USD\"}
    ]
  }"
```

```json
{
	"id": "<transaction_id>",
	"ledgerId": "<ledger_id>",
	"description": "Customer deposit",
	"status": "posted",
	"postedAt": "2026-12-02T17:56:13.544Z",
	"effectiveAt": "2026-12-02T17:56:13.544Z",
	"created": "2026-12-02T17:56:13.544Z",
	"updated": "2026-12-02T17:56:13.544Z",
	"ledgerEntries": [
		{
			"id": "<entry_id>",
			"accountId": "<cash_account_id>",
			"direction": "debit",
			"amount": "10000",
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2
		},
		{
			"id": "<entry_id>",
			"accountId": "<funds_account_id>",
			"direction": "credit",
			"amount": "10000",
			"assetId": "<asset_id>",
			"assetCode": "USD",
			"minorUnitExponent": 2
		}
	]
}
```

Rerunning only the `curl` command is a safe retry, because it reuses the same key. Assign a new `IDEMPOTENCY_KEY` before you post a different Transaction.

The Transaction is created as `posted`, so it is an immutable accounting fact at once. Create it as `pending` to hold it open until you post or void it.

## Read the Balances

Read each Account. Its `balances` hold the Pending, Posted and Available [Balances](/concepts/balances/).

```bash
curl -s "$API/ledgers/$LEDGER_ID/accounts/$CASH_ID" -H "authorization: Bearer $TOKEN"
curl -s "$API/ledgers/$LEDGER_ID/accounts/$FUNDS_ID" -H "authorization: Bearer $TOKEN"
```

The debit-normal Operating Cash Account grew by the Debit.

```json
{
	"id": "<cash_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Operating Cash",
	"normalBalance": "debit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"balances": [
		{ "balanceType": "pending", "credits": "0", "debits": "10000", "amount": "10000" },
		{ "balanceType": "posted", "credits": "0", "debits": "10000", "amount": "10000" },
		{ "balanceType": "availableBalance", "credits": "0", "debits": "10000", "amount": "10000" }
	],
	"lockVersion": 2,
	"created": "2026-12-02T17:56:08.396Z",
	"updated": "2026-12-02T17:56:13.544Z"
}
```

The credit-normal Customer Funds Account grew by the Credit. Its `amount` is Credits minus Debits.

```json
{
	"id": "<funds_account_id>",
	"ledgerId": "<ledger_id>",
	"name": "Customer Funds",
	"normalBalance": "credit",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"balances": [
		{ "balanceType": "pending", "credits": "10000", "debits": "0", "amount": "10000" },
		{ "balanceType": "posted", "credits": "10000", "debits": "0", "amount": "10000" },
		{ "balanceType": "availableBalance", "credits": "10000", "debits": "0", "amount": "10000" }
	],
	"lockVersion": 2,
	"created": "2026-12-02T17:56:08.422Z",
	"updated": "2026-12-02T17:56:13.544Z"
}
```

Both Accounts show `10000`, which is 100.00 USD.

## Stop and clean up

The [guides](/guides/category-balances/) continue from the state you have now: the API, PostgreSQL and Valkey running, and this shell with its variables. Skip this step until you have finished with them.

Stop the API with Ctrl+C in its terminal. Then stop PostgreSQL and Valkey and remove their data. Use `pnpm run docker:down` instead to keep the data.

```bash
pnpm run docker:clean
```

## Where to go next

- Read [Concepts](/concepts/ledgers-and-assets/) for the full vocabulary.
- Look up every endpoint in the [API reference](/reference).
- Follow a guide that continues from this state: [Category balances](/guides/category-balances/), [Post Transactions](/guides/post-transactions/), [Settle Accounts](/guides/settle-accounts/) or [Monitor balances](/guides/monitor-balances/).
