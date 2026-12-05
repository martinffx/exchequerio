---
title: Balance Monitors
description: How a Balance Monitor watches an Account's balances and sends a signed webhook when its condition becomes true.
---

A Balance Monitor is an alerting rule on one Account's balances. It sends a signed webhook when its alert condition changes from false to true. It never blocks a Transaction.

Use a Balance Monitor to be told about a low Available Balance or an overdrawn Account. It does not stop a Transaction from overdrawing an Account. See [Balances](/concepts/balances/).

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

The Ledger compares the Account's Posted, Pending and Available balances before and after each write that changes them: creating, updating, posting or voiding a Transaction, including the netting Transaction that a Settlement creates, posts or voids. A Transaction with several Entries on the Account counts as one change. The Monitor emits when the condition was false before and is true after. Then it stays quiet until the condition becomes false and later true again.

A write that leaves the balances unchanged sends no alert, and neither does a failed Transaction or a replay of a completed one.

- **Creating a Monitor** takes the current balance as the baseline. No alert is sent, even when the condition is already true.
- **Updating a Monitor** replaces its alert condition and webhook URL. An omitted description or metadata keeps its stored value. The current balance becomes the new baseline, and no alert is sent.
- **Deleting a Monitor** stops monitoring for future balance changes. Alerts already captured for earlier changes are still delivered.

An alert keeps the configuration that applied when it was captured.

## The webhook

An alert is a signed `POST` to the Monitor's webhook `url`. The signing secret is chosen by you when you create the Monitor, and the API never returns it. The Ledger retries failed deliveries, so a receiver must verify each alert and ignore duplicates.

The URL rules, the payload, signature verification, retries and secret rotation are in the [Monitor balances](/guides/monitor-balances/) guide. See [Ledger Account Balance Monitors](/reference#tag/ledger-account-balance-monitors) in the API reference.
