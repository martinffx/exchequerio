---
title: Categories
description: How a Category rolls up Accounts into a Position, and how nesting and Normal Balance shape its balances.
---

A Category is a reusable rollup of Accounts and other Categories. It reports a balance by Asset, which is a Position. A Position is the derived balance of one Asset across one or more Accounts. It does not include orders, tax lots, cost basis, prices or valuations.

Use a Category to answer questions such as "how much USD do we hold across all settlement banks?" or "how many AAPL shares do all our brokers hold?" Each Account keeps its own balance. The Category only reports the total.

## What a Category holds

- **Ledger**: the Ledger that contains the Category. Accounts and Categories linked together must belong to the same Ledger.
- **Name**: required.
- **Normal Balance**: `debit` or `credit`. It orients the balances the Category reports.
- **Optional description and metadata**: metadata values are strings.

A new Category is empty. Link Accounts and other Categories to it afterwards. Updating a Category replaces its name, description, Normal Balance and metadata, and leaves its links unchanged. Deleting a Category does not delete its Accounts, which keep their own balances.

## Membership

A Category's members come from two kinds of link:

- **Account links** add an Account to a Category. Linking an Account that is already linked has no further effect.
- **Category links** nest a Category within a parent Category. A Category can have several parents.

Categories form an acyclic graph. A link that would make a Category its own parent or its own ancestor is rejected. Existing cycles are preserved, and balance reads count every reachable Account once.

Unlinking removes only the link. The Account or Category remains, and the parent's balances stop including it.

An Account can be linked to any number of Categories, and it can hold a different Asset from the other members.

## How balances aggregate

A Category's balance is a current projection. It includes the full current balances of every distinct descendant Account, whether the Account is linked directly or through nested Categories. Balances that predate the link are included. The Ledger does not store a balance on the Category.

- Each Account counts once, however many paths reach it from the Category you query.
- Totals are grouped by Asset. A Category never adds balances of different Assets together.
- The read uses one snapshot. A membership change made after the snapshot appears on the next read.

The Category's Normal Balance sets the direction, whatever the orientation of its Accounts:

| Category Normal Balance | `amount`             |
| ----------------------- | -------------------- |
| `debit`                 | Debits minus Credits |
| `credit`                | Credits minus Debits |

The Category reports `pending`, `posted` and `availableBalance` for each Asset, each with `credits`, `debits` and `amount`. For `pending` and `posted`, `credits` and `debits` are the sums of the member Accounts' matching Balances. `amount` follows the Category's Normal Balance, not each Account's: Debits minus Credits for a debit-normal Category, and Credits minus Debits for a credit-normal one. `availableBalance` also follows the Category's Normal Balance. For a debit-normal Category it combines the Posted Balance's `debits` with the Pending Balance's `credits`. For a credit-normal Category it combines the Pending Balance's `debits` with the Posted Balance's `credits`.

Take two USD Accounts in a debit-normal Category. Their Posted debits are `"15000"` and `"2500"`, and their Posted credits are `"5000"` and `"0"`. The Category reports Posted `debits` of `"17500"`, `credits` of `"5000"` and an `amount` of `"12500"`, which is 125.00 USD. See [Balances](/concepts/balances/) for the three Balances and [Ledgers and Assets](/concepts/ledgers-and-assets/) for Minor Units.

To create a Category, link Accounts, nest Categories and read balances, with the errors and retry behavior of each step, see [Category balances](/guides/category-balances/).

See [Ledger Account Categories](/reference#tag/ledger-account-categories) in the API reference.
