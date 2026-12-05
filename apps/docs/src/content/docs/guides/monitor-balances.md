---
title: Monitor balances
description: Create a Balance Monitor, read its alert condition, receive and verify the signed webhook, handle retries and rotate the signing secret.
---

This guide adds a Balance Monitor to the Operating Cash Account from the [Quickstart](/quickstart/), then shows how to receive and verify its alert. For the model, including how an alert fires, see [Balance Monitors](/concepts/balance-monitors/). For the operations, see [Ledger Account Balance Monitors](/reference#tag/ledger-account-balance-monitors) in the API reference.

This guide continues from the Quickstart. Keep the Quickstart's API, PostgreSQL and Valkey running, skip its "Stop and clean up" step, and use the same shell, because it holds the variables, `mint_jwt` and `JWT_SECRET`. If you already cleaned up, rerun the Quickstart. If you ran another guide first, rerun the Quickstart from [Create a Ledger](/quickstart/#create-a-ledger) to get a fresh Ledger with Operating Cash at 100.00 USD. If a request answers `401`, the token has expired. Run `TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_user)` again, and `ADMIN_TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_admin)` for the delete step.

After the Quickstart you have the shell variables `API`, `TOKEN`, `ORGANIZATION_ID`, `LEDGER_ID` and `mint_jwt`, the Operating Cash Account (`CASH_ID`) that holds 100.00 USD, and the Customer Funds Account (`FUNDS_ID`). An `org_user` token has the `ledger:account:balance_monitor:read` and `ledger:account:balance_monitor:write` permissions that creating, updating and reading a Monitor need. Deleting a Monitor needs `ledger:account:balance_monitor:delete`, which an `org_admin` has and an `org_user` does not. The Ledger and the Account must belong to the Organization in the token, or the request answers `404`. The amounts below assume this guide runs right after the Quickstart.

## Before you start: self-hosted setup

Balance Monitors need a payload encryption key and a worker. The Quickstart leaves both out.

1. Generate a key once with `openssl rand -base64 32` and set it as `BALANCE_MONITOR_ENCRYPTION_KEY` in `apps/api/.env`. The API and the worker both need the same key, so set it in the environment of both. No default exists. An API that is already running from the Quickstart does not pick up the change, so restart it. Until it runs with a valid key, creating or updating a Monitor answers `503`. Keep the key while any Monitor or queued alert encrypted with it exists, because replacing it makes the stored signing secrets unreadable.
2. Start the worker next to the restarted API. The worker sends the webhooks, and queued alerts wait until it runs.

```bash
pnpm --filter=@exchequerio/api dev:worker
```

The signing secret is separate from this key. You choose the signing secret, and it signs every alert for the Monitor.

Define the base path for the Monitors of the Account, the URL of your receiver, a signing secret and an admin token for deleting. A signing secret is `whsec_` followed by the base64 encoding of 32 random bytes. Set `WEBHOOK_URL` to the public HTTPS URL of your own receiver. The `example.com` URL is only an example, and the response bodies below show it in place of yours.

```bash
MONITORS="$API/ledgers/$LEDGER_ID/accounts/$CASH_ID/balance-monitors"
WEBHOOK_URL="https://example.com/hooks/balance"
SIGNING_SECRET="whsec_$(openssl rand -base64 32)"
ADMIN_TOKEN=$(mint_jwt "$ORGANIZATION_ID" org_admin)
```

Store the secret where your receiver can read it. The API never returns it.

## Create a Monitor

Alert when the Available Balance falls below 50.00 USD while the Posted Balance is not negative. The `value` is a decimal string in Minor Units of the Account's Asset, so `"5000"` is 50.00 USD. At least one comparison is required. See [What a Monitor watches](/concepts/balance-monitors/#what-a-monitor-watches) for the `balanceType`, `operator` and `mode` choices.

```bash
MONITOR_ID=$(curl -s -X POST "$MONITORS/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d "{
    \"description\": \"Low available balance\",
    \"alertCondition\": {
      \"mode\": \"all\",
      \"conditions\": [
        {\"balanceType\": \"availableBalance\", \"operator\": \"<\", \"value\": \"5000\"},
        {\"balanceType\": \"posted\", \"operator\": \">=\", \"value\": \"0\"}
      ]
    },
    \"webhook\": {\"url\": \"$WEBHOOK_URL\", \"signingSecret\": \"$SIGNING_SECRET\"},
    \"metadata\": {\"team\": \"treasury\"}
  }" | tee /dev/stderr | jq -r .id)
```

```json
{
	"id": "<monitor_id>",
	"accountId": "<cash_account_id>",
	"ledgerId": "<ledger_id>",
	"description": "Low available balance",
	"alertCondition": {
		"mode": "all",
		"conditions": [
			{ "balanceType": "availableBalance", "operator": "<", "value": "5000" },
			{ "balanceType": "posted", "operator": ">=", "value": "0" }
		]
	},
	"webhook": { "url": "https://example.com/hooks/balance" },
	"metadata": { "team": "treasury" },
	"lockVersion": 1,
	"created": "2026-12-03T06:55:34.289Z",
	"updated": "2026-12-03T06:55:34.289Z"
}
```

Creating a Monitor answers `200`. The response has no `signingSecret`. `description` and `metadata` are optional, and metadata values must be strings. `lockVersion` is the version, which increases with every update.

Creating a Monitor sends no alert, see [When an alert is sent](/concepts/balance-monitors/#when-an-alert-is-sent). Creating takes no `idempotency-key`, so repeating a create that timed out can leave two Monitors on the Account. List the Monitors to check before you repeat it.

### The webhook URL

The `url` must be a public HTTPS address. It cannot hold credentials or a fragment, and a literal IP address must be public. Any other URL fails with a `400`, including `http://` and addresses such as `10.0.0.5`.

A hostname that resolves to a private address passes creation, because the Ledger resolves it only at delivery. The delivery then fails without retry. The Ledger does not follow redirects, so a `3xx` response also fails without retry.

### The signing secret

The secret must be `whsec_` followed by the canonical base64 encoding of exactly 32 bytes. The `openssl` command above produces one. A secret in any other form fails with a `400`, and so does a create request without one.

## List and read Monitors

List the Monitors of the Account. The list is a bare array, newest first, with `offset` and `limit` as described in [Request conventions](/api/conventions/).

```bash
curl -s "$MONITORS/" -H "authorization: Bearer $TOKEN"
```

The response is an array with one item, the same Monitor object as in the create response above.

Read one Monitor by its ID. The response is the same object again.

```bash
curl -s "$MONITORS/$MONITOR_ID" -H "authorization: Bearer $TOKEN"
```

A Monitor that does not exist answers `404`.

```json
{
	"type": "NOT_FOUND",
	"status": 404,
	"title": "Not Found",
	"detail": "Balance monitor not found: <monitor_id>",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

## Update or delete a Monitor

An update replaces the alert condition and the webhook URL with the request body. An omitted `description` or `metadata` keeps its stored value, so send a value to change it. This differs from Transactions, which clear an omitted description. Omit `webhook.signingSecret` to keep the existing secret. Send a new one to rotate it, as described below. This request keeps the same URL. Send another `url` to change it.

```bash
curl -s -X PUT "$MONITORS/$MONITOR_ID" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d "{
    \"description\": \"Low available balance\",
    \"alertCondition\": {
      \"mode\": \"all\",
      \"conditions\": [
        {\"balanceType\": \"availableBalance\", \"operator\": \"<\", \"value\": \"5000\"},
        {\"balanceType\": \"posted\", \"operator\": \">=\", \"value\": \"0\"}
      ]
    },
    \"webhook\": {\"url\": \"$WEBHOOK_URL\"},
    \"metadata\": {\"team\": \"treasury\"}
  }"
```

The response is the Monitor with `lockVersion` increased to `2` and a new `updated` time. An update sends no alert, see [When an alert is sent](/concepts/balance-monitors/#when-an-alert-is-sent). An alert that was captured before the update keeps the condition, URL and secret that applied when it was captured.

Delete a Monitor with `DELETE` to its path, using `$ADMIN_TOKEN`. It answers `200` with no body. Alerts already captured are still delivered.

```http
DELETE /api/ledgers/:ledgerId/accounts/:accountId/balance-monitors/:balanceMonitorId
```

## When an alert is sent

The rule, and which writes trigger it, are in [When an alert is sent](/concepts/balance-monitors/#when-an-alert-is-sent). This example crosses it once.

Post a Transaction that withdraws 60.00 USD from Operating Cash. Available drops from 10000 to 4000, below 5000, so the condition crosses from false to true.

```bash
curl -s -X POST "$API/ledgers/$LEDGER_ID/transactions/" \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -H "idempotency-key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d "{
    \"status\": \"posted\",
    \"description\": \"Withdrawal\",
    \"ledgerEntries\": [
      {\"accountId\": \"$CASH_ID\", \"direction\": \"credit\", \"amount\": \"6000\", \"assetCode\": \"USD\"},
      {\"accountId\": \"$FUNDS_ID\", \"direction\": \"debit\", \"amount\": \"6000\", \"assetCode\": \"USD\"}
    ]
  }"
```

This sends one alert. Three more changes show the other cases.

| Step                    | Available balance | Alert                                                |
| ----------------------- | ----------------- | ---------------------------------------------------- |
| Withdraw 10.00 USD more | 3000              | None. The condition was already true.                |
| Deposit 50.00 USD       | 8000              | None. The condition became false.                    |
| Withdraw 40.00 USD      | 4000              | One alert. The condition crossed from false to true. |

Alerts are best effort. The Ledger captures the alert when the Transaction commits and queues it afterwards. If the process fails in between, or queuing fails after retries, the alert can be lost, and nothing sends it again. Treat an alert as a prompt to read the balance, and read the balance if you suspect a missed one.

## The alert webhook

An alert is a `POST` to the Monitor's URL with `Content-Type: application/json`. The Ledger sends no `Authorization` header. Verify the signature instead. The body is shown below. This body is derived from the Ledger source, because a local stack cannot deliver to a public HTTPS endpoint.

```json
{
	"type": "balance_monitor.triggered",
	"eventId": "<event_uuid>:<monitor_id>",
	"monitorId": "<monitor_id>",
	"monitorVersion": 2,
	"organizationId": "<organization_id>",
	"ledgerId": "<ledger_id>",
	"accountId": "<cash_account_id>",
	"accountVersion": 3,
	"transactionId": "<transaction_id>",
	"occurredAt": "2026-12-03T06:55:50.012Z",
	"assetId": "<asset_id>",
	"assetCode": "USD",
	"minorUnitExponent": 2,
	"before": {
		"posted": "10000",
		"pending": "10000",
		"availableBalance": "10000"
	},
	"after": { "posted": "4000", "pending": "4000", "availableBalance": "4000" },
	"alertCondition": {
		"mode": "all",
		"conditions": [
			{ "balanceType": "availableBalance", "operator": "<", "value": "5000" },
			{ "balanceType": "posted", "operator": ">=", "value": "0" }
		]
	}
}
```

- `eventId` identifies the alert. It is also the `webhook-id` header, and a retry keeps it.
- `monitorVersion` is the Monitor's `lockVersion` when the alert was captured.
- `before` and `after` are the Account's balances as decimal strings of Minor Units, in the Account's own orientation.
- `occurredAt` is when the balance changed, not when the alert is delivered.
- `accountVersion` increases with every change to the Account. Alerts can arrive out of order, so use it to order them.
- The Asset details are captured with the change, so renaming an Asset later does not alter a queued alert.

Every request carries three headers.

| Header              | Value                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------- |
| `webhook-id`        | The `eventId`.                                                                         |
| `webhook-timestamp` | The time of this attempt in Unix seconds. A retry sends a new timestamp.               |
| `webhook-signature` | `v1,` followed by the base64 HMAC-SHA256 of `{webhook-id}.{webhook-timestamp}.{body}`. |

The signing follows the [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md) convention. The HMAC key is the base64 decoding of the text after `whsec_`, not the secret string itself. Changing the id, timestamp or body invalidates the signature.

## Verify an alert

Verify every alert before you act on it. Check the signature over the raw request body bytes, not re-serialized JSON. Compare in constant time. Reject a `webhook-timestamp` more than five minutes from your clock. The example below is a complete Node.js receiver. Save it as `receiver.mjs`, set `WEBHOOK_SECRETS` to your signing secret, or to a comma-separated list during a rotation, and run it. The receiver refuses to start without at least one valid signing secret.

```bash
WEBHOOK_SECRETS="$SIGNING_SECRET" node receiver.mjs
```

```js
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

// The Ledger accepts only this form of signing secret.
const secretPattern = /^whsec_[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

// Each key is the base64 decoding of the text after "whsec_". Keep the old
// secret in the list while you rotate. Empty and malformed entries are dropped.
const keys = (process.env.WEBHOOK_SECRETS ?? "")
	.split(",")
	.map(secret => secret.trim())
	.filter(secret => secret !== "")
	.filter(secret => {
		if (secretPattern.test(secret)) return true;
		console.error("Ignoring a malformed entry in WEBHOOK_SECRETS");
		return false;
	})
	.map(secret => Buffer.from(secret.slice("whsec_".length), "base64"))
	.filter(key => key.length === 32);

// Fail closed: with no key, every signature would be forgeable.
if (keys.length === 0) {
	console.error("WEBHOOK_SECRETS holds no valid signing secret");
	process.exit(1);
}

// Remembers the alerts handled so far. Use a shared store if you run several
// receivers, or if duplicates must be caught across restarts.
const seen = new Set();

function verify(headers, rawBody) {
	const id = headers["webhook-id"];
	const timestamp = headers["webhook-timestamp"];
	const signatures = headers["webhook-signature"];
	if (!id || !timestamp || !signatures) return false;

	// Reject a timestamp more than five minutes from your clock.
	const age = Math.abs(Date.now() / 1000 - Number(timestamp));
	if (!(age <= 300)) return false;

	return keys.some(key => {
		const expected = createHmac("sha256", key).update(`${id}.${timestamp}.`).update(rawBody).digest();
		return signatures.split(" ").some(signature => {
			const [version, value] = signature.split(",");
			if (version !== "v1" || !value) return false;
			const given = Buffer.from(value, "base64");
			return given.length === expected.length && timingSafeEqual(given, expected);
		});
	});
}

createServer((request, response) => {
	const chunks = [];
	request.on("data", chunk => chunks.push(chunk));
	request.on("end", () => {
		const rawBody = Buffer.concat(chunks);
		if (!verify(request.headers, rawBody)) {
			response.writeHead(400).end();
			return;
		}
		const alert = JSON.parse(rawBody.toString("utf8"));
		// Ignore a duplicate: a retry carries the same webhook-id.
		const id = request.headers["webhook-id"];
		if (!seen.has(id)) {
			seen.add(id);
			console.log("alert", alert.eventId, alert.after.availableBalance);
		}
		response.writeHead(200).end();
	});
}).listen(3001);
```

This receiver was tested against signatures produced with the same algorithm as the Ledger: a valid signature passes, and a changed body, id, timestamp or secret fails, as does a signature made with an empty key. It accepts plain HTTP on port 3001, so put it behind a TLS-terminating proxy at the public HTTPS URL that you register.

The body is read as bytes, and the HMAC takes those bytes unchanged. A framework that parses JSON before you sign changes the bytes, so configure it to keep the raw body. The check of `age <= 300` is written so that a missing or non-numeric timestamp is rejected.

## Retries and failures

Respond with any `2xx` status to acknowledge an alert. Do the slow work after you respond, because the Ledger allows 10 seconds for the whole request, DNS lookup included, and treats a slower response as a timeout.

The Ledger retries up to 12 attempts in total, starting 30 seconds after the first and doubling each wait, so the last attempt runs about 17 hours after the first. These failures are retried:

- A network or DNS failure.
- A timeout.
- An HTTP `408`, `429` or `5xx` response.

These failures are not retried, and the alert is not sent again:

- Any other HTTP response, including `3xx` and other `4xx` statuses.
- A destination that is not public, such as a hostname that resolves to a private address.
- A signing secret the Ledger cannot use.

A successful request can still be retried when its acknowledgement is lost, so deduplicate by `webhook-id`. There is no API that lists past alerts. If a receiver was down for longer than the retries last, read the Account's balance to recover.

## Rotate the signing secret

1. Generate a new secret with `printf 'whsec_'; openssl rand -base64 32`.
2. Add it to your receiver beside the old one, and deploy that change first. The example accepts a comma-separated list.
3. Update the Monitor with the new `webhook.signingSecret`. The response never returns it.
4. Keep the old secret until in-flight alerts drain. An alert captured before the update is signed with the old secret on every retry, and retries run for about 17 hours. Then remove it. A request that your receiver rejects with a `400` after a secret mismatch is not retried, so deploy the new secret to the receiver before step 3.

## Errors and limits

| Status | When                                                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `400`  | An ID is malformed, the body is invalid, the URL is not a public HTTPS address, or the signing secret is missing or malformed on creation. |
| `403`  | The token lacks the permission. `org_readonly` can only read, and deleting needs an `org_admin`.                                           |
| `404`  | The Ledger, Account or Monitor is missing or belongs to another Organization.                                                              |
| `413`  | The request body is too large.                                                                                                             |
| `429`  | The Organization exceeded its rate limit. See [Request conventions](/api/conventions/).                                                    |
| `503`  | The encryption key is missing or invalid on a self-hosted API.                                                                             |

A request that fails validation answers `400` with the reason in `detail`.

```json
{
	"type": "BAD_REQUEST",
	"status": 400,
	"title": "Bad Request",
	"detail": "Webhook URL must be a public HTTPS destination",
	"instance": "/instance/<instance_id>",
	"traceId": "<trace_id>"
}
```

A Monitor watches one Account, not a Category. See [Errors](/api/errors/) for the error format and [Balances](/concepts/balances/) for what each balance counts.
