---
title: Settlements
description: How a Ledger Account Settlement nets an Account's Posted Entries into a Transaction, and how its status changes.
---

A Ledger Account Settlement nets previously unsettled Posted Entries of one Account against a contra Account. The Ledger records the net as a balanced Transaction between the two Accounts. Entries that are not selected stay eligible for a later Settlement. Each Entry belongs to at most one active or posted Settlement.

A Ledger Settlement nets Ledger Entries. It does not say that a payment, bank transfer or trade has settled in another system. Record that link as an External Reference. An External Reference is an identifier that links a Ledger resource to another system. Store it in metadata on any resource; Settlements also have a dedicated `externalReference` field.

## What a Settlement holds

- **Settled Account**: the Account whose Posted Entries are netted. Its Asset is the Asset of the Settlement.
- **Contra Account**: the offsetting Account that receives the other side. It must be a different Account in the same Ledger, and it must use the same Asset.
- **Status**: where the Settlement is in its lifecycle.
- **Amount**: the absolute net of the selected Entries, in Minor Units of the Asset. It is `null` until the netting Transaction exists.
- **Netting Transaction**: `transactionId` identifies the Transaction that carries the netting. It is `null` until that Transaction exists.
- **`settlementEntryDirection`**: the direction of the Settlement's Entry on the settled Account. It is `null` while the Settlement is `drafting`.
- **`allowEitherDirection`**: whether the net may run against the settled Account's Normal Balance. It defaults to `false`.
- **`effectiveAtUpperBound`**: the cutoff for automatic selection.
- **Optional description, metadata and External Reference**.

## How the net is calculated

The Ledger sums the selected Entries on the settled Account. Entries in the Account's Normal Balance direction count as positive, and opposite Entries count as negative. The Settlement then adds an offsetting Entry on the settled Account and the reverse Entry on the contra Account. The offset zeroes the net, and the Settlement `amount` is its absolute value.

For example, a debit-normal USD Account has one Posted debit of `"10000"`, which is 100.00 USD. A Settlement creates a credit of `"10000"` on that Account and a debit of `"10000"` on the contra Account. The Settlement's `settlementEntryDirection` is `credit`.

A net that runs against the Normal Balance fails with a `409` unless `allowEitherDirection` is `true`.

## Create a Settlement

Create a Settlement with a `status` of `pending`, `posted` or `drafting`. The default is `pending`. Every write requires an `idempotency-key` header, which should be a fresh UUID for each new action. Reuse it only to retry the same action.

**Automatic selection** applies to `pending` and `posted`. The Ledger selects every unsettled Posted Entry of the settled Account whose Transaction is effective at or before `effectiveAtUpperBound`, and creates the netting Transaction. `effectiveAtUpperBound` is optional and defaults to the time of the request. The response reports the bound that was applied.

**Manual selection** applies to `drafting`. No Entries are selected. Attach Posted Entries of the settled Account with the entries endpoint, 1 to 500 distinct Entry IDs per request, then move the Settlement to `pending` or `posted`. Sending `effectiveAtUpperBound` with `drafting` fails with a `400`.

Creation fails with a `409` when:

- No Entries are eligible.
- The net is zero, or does not fit in a signed 64-bit integer.
- The net runs against the Normal Balance and `allowEitherDirection` is `false`.
- More than 10000 Entries are selected.
- The two Accounts are not distinct Accounts of the Ledger.

Accounts that use different Assets fail with a `400`.

An Entry is eligible when its Transaction is Posted and it is not already in an active or posted Settlement. Offsetting Entries that a Settlement created on its own settled Account are not eligible. Contra Entries are ordinary Entries and remain eligible.

## Lifecycle

| Status       | Meaning                                                               |
| ------------ | --------------------------------------------------------------------- |
| `drafting`   | Entries can be attached or removed. No netting Transaction exists.    |
| `processing` | A transition to the requested status is in flight.                    |
| `pending`    | The netting Transaction is Pending. The Settlement can still change.  |
| `posted`     | The netting Transaction is Posted. This is final.                     |
| `voided`     | The Settlement was cancelled and released its Entries. This is final. |

Move a Settlement with a `PATCH` that sets `status`:

- A `drafting` Settlement can become `pending`, `posted` or `voided`.
- A `pending` Settlement can become `posted` or `voided`.
- A `posted` or `voided` Settlement cannot change to a different status. The request fails with a `409`. Requesting the status a Settlement already has succeeds and keeps that status.

`processing` is a short in-flight state, not a target. If a request is interrupted, a retry with the same `idempotency-key` and the same target resumes it. A request for a different target while one is processing fails with a `409`.

Voiding a `drafting` or `pending` Settlement releases its Entries, so later Settlements can select them.

Only a `drafting` Settlement can have Entries attached or removed. Other states fail with a `409`. Entries must be Posted Entries of the settled Account that no active or posted Settlement already holds. A `posted` or `voided` Settlement accepts only `metadata`. Any request that includes `description`, even an unchanged one, fails with a `409`.

## Settlements and Transactions

The netting Transaction is an ordinary balanced Transaction with two Entries, one on each Account. Its status follows the Settlement: a `pending` Settlement has a Pending Transaction, and a `posted` Settlement has a Posted Transaction. Posting a pending Settlement posts the Transaction, and voiding it voids the Transaction. Its Effective Time is the creation time of the Settlement, and its metadata includes the `settlementId`.

The Entries it nets stay in the Ledger. The Settlement links to them and does not change them. Read them with the Settlement's entries endpoint. Their net is the Settlement's Amount. See [Transactions](/concepts/transactions/) for how statuses move Balances.

See [Ledger Account Settlements](/reference#tag/ledger-account-settlements) in the API reference.
