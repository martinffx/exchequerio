---
title: Transactions and Entries
description: How a Transaction records balanced Entries, and how it moves from Pending to Posted or Voided.
---

A Transaction is an atomic accounting event. It holds two or more Entries in one Ledger, and the Entries balance for every Asset. It need not represent a physical money movement.

## Entries

An Entry is one Debit or Credit Amount on one Account. An Entry has no lifecycle of its own: it takes its status from its Transaction and cannot be created, changed or removed separately.

- **Account**: the Account the Entry applies to. It must belong to the Transaction's Ledger.
- **Direction**: `debit` or `credit`.
- **Amount**: a positive integer count of the Asset's Minor Units, sent as a decimal string.
- **Asset**: select it with exactly one of `assetId` or `assetCode`. It must be the Asset of the Account, or the request fails.
- **Optional metadata**: string key-value pairs.

A Transaction has between 2 and 200 Entries, and may contain several Entries for the same Account. Every Entry inherits the Transaction's effective time (`effectiveAt`), which defaults to the time of the request.

A Transaction can use more than one Asset. See [Ledgers and Assets](/concepts/ledgers-and-assets/) for how Amounts work.

## Balancing

For each Asset in a Transaction, the Debits must equal the Credits. Balancing is checked per Asset, and Amounts of different Assets never offset each other. A Transaction that does not balance is rejected.

For example, a 100.00 USD deposit and a 92.00 EUR exchange in one Transaction need four Entries: a Debit and a Credit of `"10000"` USD, and a Debit and a Credit of `"9200"` EUR.

A Debit increases a debit-normal Account and decreases a credit-normal Account. A Credit does the opposite. See [Accounts](/concepts/accounts/) for the Normal Balance.

## Status

A Transaction is created as `pending` or `posted`, and has one of three statuses:

| Status    | Meaning                                                                                                | Can change            |
| --------- | ------------------------------------------------------------------------------------------------------ | --------------------- |
| `pending` | Mutable. Counts toward the Pending Balance, and only its decreases count toward the Available Balance. | Update, post or void. |
| `posted`  | Immutable accounting fact, and counts toward every Balance.                                            | Nothing.              |
| `voided`  | A retained Pending Transaction that was abandoned. It has no effect.                                   | Nothing.              |

The transitions are:

- **Create** a Transaction as `pending` or as `posted`. A Transaction created as `posted` is Posted at once, and its `postedAt` equals its created time.
- **Update** a Pending Transaction to replace its Entries, which must balance. An omitted `effectiveAt` keeps the current value, but an omitted description or metadata is cleared. Its status does not change.
- **Post** a Pending Transaction. It becomes immutable, and `postedAt` records the time. Posting an already Posted Transaction returns it unchanged.
- **Void** a Pending Transaction. It is retained with no effect on any Balance. Voiding an already Voided Transaction succeeds without change.

Any other transition fails with a conflict: a Posted Transaction cannot be updated or voided, and a Voided Transaction cannot be updated or posted.

Posted does not mean that an external payment, trade or bank transfer has settled. Record that in your own system and store it as an External Reference in the Transaction's metadata.

## Corrections

A Posted Transaction is never reversed or edited. To correct it, create a new balanced Transaction that offsets the original, and leave the original unchanged. Store each Transaction's ID in the other's metadata as an External Reference if you want to keep the relationship.

A Pending Transaction is different: update or void it freely until you post it.

## Settlement Transactions

A Ledger Account Settlement generates its own Transaction. You cannot change that Transaction through the Transaction endpoints. They fail with a conflict, and the Settlement controls it.

## Idempotency keys

Creating, updating, posting and voiding a Transaction each need an `idempotency-key` header. Use a fresh UUID for each new action and reuse it only to retry that action.

The Balances that a Transaction moves are described in [Balances](/concepts/balances/).

See [Ledger Transactions](/reference#tag/ledger-transactions) in the API reference.
