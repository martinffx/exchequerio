---
title: Accounts
description: What a Ledger Account is, and how its Normal Balance orients its balance.
---

A Ledger Account is an atomic, balance-bearing bucket. It is permanently assigned to one Asset within one Ledger. It is not necessarily a bank account, a brokerage account or an External Party.

## What an Account holds

- **Ledger**: the Ledger that contains the Account. Every Account in a Transaction must share one Ledger.
- **Asset**: set at creation, by `assetId` or by `assetCode`. Send exactly one of the two. It cannot change afterwards.
- **Normal Balance**: `debit` or `credit`, set at creation. It cannot change afterwards.
- **Name**: unique within the Ledger. Creating or renaming an Account to a name the Ledger already uses fails with a conflict.
- **Balances**: the Pending, Posted and Available Balances, each with `credits`, `debits` and `amount`.
- **Optional description and metadata**: store External References in metadata. An External Reference is an identifier that links a Ledger resource to another system, such as a customer, broker or bank account.

Updating an Account replaces its name, description and metadata. A new Account starts with every Balance at zero.

The Ledger has no entity for the person or organization behind an Account. That person or organization is an External Party, referenced from metadata.

An Account that other records still reference cannot be deleted, whether Entries, a Balance Monitor or a Settlement. The request fails with a conflict.

## Normal Balance

The Normal Balance is the Debit or Credit orientation of an Account. It sets the direction in which the balance grows.

| Normal Balance | Balance `amount`     | A Debit   | A Credit  |
| -------------- | -------------------- | --------- | --------- |
| `debit`        | Debits minus Credits | Increases | Decreases |
| `credit`       | Credits minus Debits | Decreases | Increases |

Choose the orientation that matches what the Account represents:

- Assets you hold, such as cash at a bank or shares at a broker, are usually debit-normal.
- What you owe, such as a customer's balance, is usually credit-normal.
- An Omnibus Account is an ordinary debit-normal Account. The matching customer balances are ordinary credit-normal Accounts.

For example, a debit-normal USD Account with `debits` of `"15000"` and `credits` of `"5000"` has an `amount` of `"10000"`, which is 100.00 USD. See [Ledgers and Assets](/concepts/ledgers-and-assets/) for how Amounts work.

A Balance can be negative. The Ledger does not reject a Transaction because it would overdraw an Account. Enforce spending limits in your own workflow. Reading a balance and then creating a Transaction is not atomic, so concurrent Transactions can both pass the check. Serialize writes per Account in your own system.

See [Ledger Accounts](/reference#tag/ledger-accounts) in the API reference.
