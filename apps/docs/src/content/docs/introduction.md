---
title: Introduction
description: What Exchequer records, the parts you build with, and what stays in your own systems.
---

A customer tops up a wallet. A card processor pays out a week of sales. A broker buys shares for a hundred clients in one order. In each case money or an asset has moved, and you need to know exactly what you now hold and whom you owe.

Exchequer records those movements. It is an operational double-entry subledger for organizations with treasury operations, such as broker-dealers, fintechs, marketplaces and payment service providers. You post each movement through the API as a balanced Transaction, and Exchequer calculates the resulting balances.

The name comes from the medieval English Exchequer, which was called after the chequered table where its officials counted money by moving counters.

## What you build with

| Part                                           | What it does                                                                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [Ledger](/concepts/ledgers-and-assets/)        | The boundary for your accounting. Every Account in a Transaction belongs to the same Ledger. |
| [Asset](/concepts/ledgers-and-assets/#assets)  | What you measure, such as a fiat currency, a share class or a Usage Credit.                  |
| [Ledger Account](/concepts/accounts/)          | Holds a balance in one Asset.                                                                |
| [Ledger Transaction](/concepts/transactions/)  | Moves value between Accounts as balanced Debits and Credits.                                 |
| [Category](/concepts/categories/)              | Groups Accounts, so you can read their combined balances.                                    |
| [Settlement](/concepts/settlements/)           | Nets an Account's Posted Entries against a contra Account.                                   |
| [Balance Monitor](/concepts/balance-monitors/) | Alerts you about an Account's balance.                                                       |

## What stays in your systems

Exchequer complements your General Ledger rather than replacing it. It does not prescribe your chart of accounts, and it does not model your customers, counterparties, payments or markets.

You link Ledger resources to those concepts with names, metadata and [External References](/api/conventions/#external-reference). An External Reference is an identifier that links a Ledger resource to another system. Store it in metadata on any resource; Settlements also have a dedicated `externalReference` field.

Pricing, invoicing, billing and statements belong in separate systems built on top of the Ledger.

## Where to go next

- Follow the [Quickstart](/quickstart/) to run Exchequer and post your first Transaction.
- Read [Ledgers and Assets](/concepts/ledgers-and-assets/) to learn the vocabulary.
- Start from a worked example, such as a [digital wallet](/cookbook/digital-wallet/) or [marketplace payouts](/cookbook/marketplace-payouts/).
- Look up every endpoint in the [API reference](/reference).
