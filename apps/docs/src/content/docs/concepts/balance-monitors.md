---
title: Balance Monitors
description: How a Balance Monitor watches an Account's balances and sends a signed webhook when its condition becomes true.
---

A Balance Monitor is an alerting rule on one Account's balances. It sends a signed webhook when its alert condition changes from false to true. It never blocks a Transaction.

Use a Balance Monitor to be told about a low Available Balance or an overdrawn Account. To stop a Transaction from overdrawing an Account, check the balance in your own workflow before you create it. Reading a balance and then creating a Transaction is not atomic, so concurrent Transactions can both pass the check. Serialize writes per Account in your own system. The Ledger does not reject a Transaction for creating a negative Balance. See [Balances](/concepts/balances/).

## What a Monitor watches

A Monitor belongs to one Account. It reads that Account's Posted, Pending and Available Balances. See [Balances](/concepts/balances/) for each. A Balance Monitor does not watch Categories.

A Monitor holds:

- **Alert condition**: one or more comparisons and a `mode`.
- **Webhook**: the `url` that receives alerts, and a signing secret that the API never returns.
- **Optional description and metadata**.
- **`lockVersion`**: the version, which increases with every update.

Each comparison has a `balanceType` (`posted`, `pending` or `availableBalance`), an `operator` (`=`, `!=`, `<`, `<=`, `>` or `>=`) and a `value`. The `value` is a decimal string in Minor Units of the Account's Asset, and it can be negative. The `mode` is `all` or `any`. With `all`, every comparison must hold. With `any`, at least one must hold.

For example, this condition is true when the Available Balance is below 100.00 USD and the Posted Balance is not negative:

```json
{
	"mode": "all",
	"conditions": [
		{ "balanceType": "availableBalance", "operator": "<", "value": "10000" },
		{ "balanceType": "posted", "operator": ">=", "value": "0" }
	]
}
```

## When an alert is sent

When a Transaction changes the Account's balances, the Ledger compares the balances before and after it. The Monitor emits when the condition was false before and is true after. Then it stays quiet until the condition becomes false and later true again.

- **Creating a Monitor** takes the current balance as the baseline. No alert is sent, even when the condition is already true.
- **Updating a Monitor** replaces its condition, webhook and details. The current balance becomes the new baseline, and no alert is sent.
- **Deleting a Monitor** stops monitoring for future balance changes. Alerts already captured for earlier changes are still delivered.

An alert keeps the configuration that applied when it was captured.

## The webhook

The webhook `url` must be a public HTTPS address. It cannot hold credentials or a fragment. A request with any other URL fails with a `400`. Creation only rejects literal IP addresses that are not public. A hostname that resolves to a private address is accepted, then fails at delivery without retry. The Ledger does not follow redirects.

The signing secret is `whsec_` followed by the base64 encoding of 32 random bytes. It is required when you create a Monitor. When you update a Monitor, omit it to keep the existing secret. The secret is never returned. Generate your own with `printf 'whsec_'; openssl rand -base64 32`.

An alert is a `POST` with a JSON body whose `type` is `balance_monitor.triggered`. The body includes the Monitor, Account, Transaction and Asset, the `occurredAt` time, the balances `before` and `after`, and the `alertCondition`. The request carries three headers for verifying it: `webhook-id`, `webhook-timestamp` and `webhook-signature`. The signature has the form `v1,` followed by a base64 HMAC-SHA256 of `{webhook-id}.{webhook-timestamp}.{body}`, keyed with the decoded secret.

Respond with a `2xx` status to acknowledge delivery. A `408`, `429`, `5xx`, timeout or network failure is retried with exponential backoff, for up to 12 attempts. Other responses are not retried. The same alert keeps the same `webhook-id` across retries, so use it to ignore duplicates.

Verify every alert before you act on it. Check the signature over the raw request body, not re-serialized JSON, with a constant-time comparison. Reject a `webhook-timestamp` (Unix seconds) more than five minutes from your clock. The key is the base64-decoded text after `whsec_`. Respond within 10 seconds, because the Ledger treats a slower response as a timeout and retries. After you change the signing secret, keep the old one until in-flight alerts drain: retries run for about 17 hours.

See [Ledger Account Balance Monitors](/reference#tag/ledger-account-balance-monitors) in the API reference.
