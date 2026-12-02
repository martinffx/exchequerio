---
title: Ledgers and Assets
description: How Ledgers bound your accounting, and how Assets and Minor Units define Amounts.
---

A Ledger is the boundary for your accounting. An Asset defines what a quantity measures. An Amount is an integer count of an Asset's Minor Units.

## Ledgers

A Ledger is an Organization-owned boundary for atomic Transactions, balance calculation, querying and isolation. An Organization can own many Ledgers.

- Every Account in a Transaction belongs to the same Ledger. A Transaction cannot span Ledgers, and Ledgers cannot be nested.
- A Ledger can hold many Assets.
- A Ledger has a `name`, an optional `description` and optional `metadata`. Updating a Ledger replaces all three.
- A Ledger that still has dependent records, such as Accounts, cannot be deleted. The request fails with a conflict.

See [Ledgers](/reference#tag/ledgers) in the API reference.

## Assets

An Asset is a fungible instrument that the Ledger measures. It can be a fiat currency, a share class, an option series or a Usage Credit. An Organization defines its Assets once, and every Ledger it owns can use them.

An Asset has these attributes:

| Attribute           | Behavior                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | The immutable Exchequer identity, prefixed `ast_`. Accounts and Entries reference this identity.                                                |
| `code`              | The Asset Code, such as `USD`. It is unique among the Organization's current Assets, is matched case-insensitively and is stored in upper case. |
| `minorUnitExponent` | The Minor Unit Exponent, an integer from 0 to 18. It is set at creation and cannot change.                                                      |
| `name`              | A display name.                                                                                                                                 |

Codes are lookup labels, not identity. You can rename an Asset's code later. A rename fails with a conflict if another Asset already uses the code. Accounts keep pointing at the same Asset after a rename because they reference the `id`.

An Asset that Accounts still reference cannot be deleted. The request fails with a conflict.

See [Assets](/reference#tag/assets) in the API reference.

## Amounts and Minor Units

A Minor Unit is the smallest quantity of an Asset that the Ledger records. An Amount is an integer quantity of one Asset, expressed in its Minor Units. An Amount never combines or values multiple Assets.

The Minor Unit Exponent says how many decimal places separate the major unit from the Minor Unit.

| Asset                         | Minor Unit Exponent | Amount `"10000"` means |
| ----------------------------- | ------------------- | ---------------------- |
| USD                           | 2                   | 100.00 USD             |
| An Asset with six decimals    | 6                   | 0.010000 of the Asset  |
| An Asset with no decimal part | 0                   | 10000 of the Asset     |

The API encodes Amounts as decimal strings, such as `"10000"`, so large values survive JSON. An Amount is a canonical integer string: no decimal point, no leading zeros and no plus sign. Entry Amounts are positive. Balances can be negative, for example `"-2500"`. Every stored quantity fits in a signed 64-bit integer, so the largest value is `9223372036854775807`. A request that would push an Account's stored balances beyond that range is rejected as a whole.

Convert between major units and Minor Units in your own system. The Ledger stores no exchange rates and does not value one Asset in another.
