---
title: Balances
description: The Posted, Pending and Available Balances of an Account, and which Transactions move each.
---

A Balance is a projection of Entries for one Account and one Asset. The Entries are the accounting source of truth, and the Balance is derived from them. Every Account reports three Balances.

## The three Balances

| Balance   | `balanceType`      | Calculated from                                                 |
| --------- | ------------------ | --------------------------------------------------------------- |
| Posted    | `posted`           | Posted Transactions only.                                       |
| Pending   | `pending`          | Posted and Pending Transactions.                                |
| Available | `availableBalance` | Posted Entries, plus Pending Entries that decrease the Account. |

Each Balance has `credits`, `debits` and `amount`, all in Minor Units of the Account's Asset. `credits` and `debits` are the sums of the Entries in that Balance. `amount` follows the Normal Balance: Debits minus Credits for a debit-normal Account, and Credits minus Debits for a credit-normal Account.

The Pending Balance is the projection of Posted and Pending Transactions together. It is not the change from Pending Transactions alone.

The Available Balance is the conservative spendable projection. It counts every Posted Entry, and every Pending Entry that decreases the balance. It excludes Pending Entries that increase the balance, because they may still be updated or voided.

## What each status moves

An Entry increases an Account when its direction matches the Account's Normal Balance, and decreases it otherwise.

| Transaction status | Posted Balance           | Pending Balance          | Available Balance        |
| ------------------ | ------------------------ | ------------------------ | ------------------------ |
| `pending`          | No effect.               | Increases and decreases. | Decreases only.          |
| `posted`           | Increases and decreases. | Increases and decreases. | Increases and decreases. |
| `voided`           | No effect.               | No effect.               | No effect.               |

Posting a Pending Transaction adds its Entries to the Posted Balance, and adds its increases to the Available Balance. The Pending Balance does not change, because it already included them. Voiding or updating a Pending Transaction removes its previous effect from the Pending and Available Balances.

## Example

A debit-normal USD Account starts at zero. A Posted Transaction debits it `"10000"`, which is 100.00 USD. A Pending Transaction then debits it `"2000"`:

| Balance   | `debits` | `credits` | `amount` |
| --------- | -------- | --------- | -------- |
| Posted    | `10000`  | `0`       | `10000`  |
| Pending   | `12000`  | `0`       | `12000`  |
| Available | `10000`  | `0`       | `10000`  |

The Pending debit increases a debit-normal Account, so the Available Balance excludes it. A Pending Credit of `"3000"` would decrease the Account. It would lower the Pending Balance to `9000` and the Available Balance to `7000`, and leave the Posted Balance at `10000`.

For a credit-normal Account the roles swap: Pending Credits are excluded from the Available Balance, and Pending Debits reduce it.

## Negative Balances

A Balance can be negative. The Ledger does not reject a Transaction because it would make a Balance negative. A negative Balance records an overdraft, a short position or an issuer position. Enforce spending limits in your own workflow before you create the Transaction. Reading a balance and then creating a Transaction is not atomic, so concurrent Transactions can both pass the check. Serialize writes per Account in your own system. To be alerted instead, use a Balance Monitor, which never blocks a Transaction.

A Balance, including its `credits` and `debits`, must fit in a signed 64-bit integer. A Transaction that would push a stored value outside that range is rejected with a conflict.

## Category Balances

A Category reports the same three Balances by Asset. Its increases and decreases follow the Category's Normal Balance, whatever the orientation of its descendant Accounts. See [Category balances](/guides/category-balances/).

See [Ledger Accounts](/reference#tag/ledger-accounts) in the API reference for the Balances of an Account.
