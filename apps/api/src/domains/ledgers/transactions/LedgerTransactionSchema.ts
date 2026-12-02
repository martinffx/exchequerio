import { Schema } from "effect";
import { AssetSelectorSchema, AssetSummarySchema, type AssetSummary } from "@/lib/AssetSchema";
import { PositiveAmountSchema as AmountSchema } from "@/lib/amounts";
import { IdempotencyHeaders } from "@/lib/IdempotencySchema";
import { ListQuery } from "@/lib/ListQuery";
import { dateTimeString, MetadataSchema, OmittedWhenUndefined } from "@/lib/schema";
import { LedgerIdSchema } from "../LedgerSchema";

const exampleLedgerId = "lgr_01h2xcejqtf2nbrexx3vqjhp42";
const exampleTransactionId = "ltr_01h2xcejqtf2nbrexx3vqjhp47";
const exampleEntryId = "lte_01h2xcejqtf2nbrexx3vqjhp48";
// USD (Minor Unit Exponent 2) Accounts and a EUR (Minor Unit Exponent 2) pair for the multi-Asset example.
const exampleUsdDebitAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp43";
const exampleUsdCreditAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp44";
const exampleEurDebitAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp45";
const exampleEurCreditAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp46";
const exampleUsdAssetId = "ast_01h2xcejqtf2nbrexx3vqjhp41";
const exampleEurAssetId = "ast_01h2xcejqtf2nbrexx3vqjhp40";
const exampleTimestamp = "2026-12-02T09:30:00Z";
const exampleMetadata = { invoice: "INV-1042", channel: "wire" };

// A Posted USD Transaction: 100.00 USD debited from one Account and credited to another.
const examplePostedTransaction = {
	id: exampleTransactionId,
	ledgerId: exampleLedgerId,
	description: "Customer deposit",
	status: "posted" as const,
	metadata: exampleMetadata,
	postedAt: exampleTimestamp,
	effectiveAt: exampleTimestamp,
	created: exampleTimestamp,
	updated: exampleTimestamp,
	ledgerEntries: [
		{
			id: exampleEntryId,
			accountId: exampleUsdDebitAccountId,
			direction: "debit" as const,
			amount: "10000",
			assetId: exampleUsdAssetId,
			assetCode: "USD",
			minorUnitExponent: 2,
		},
		{
			id: "lte_01h2xcejqtf2nbrexx3vqjhp49",
			accountId: exampleUsdCreditAccountId,
			direction: "credit" as const,
			amount: "10000",
			assetId: exampleUsdAssetId,
			assetCode: "USD",
			minorUnitExponent: 2,
		},
	],
};
// A Pending multi-Asset Transaction: Entries balance within USD (100.00) and within EUR (92.00).
const examplePendingTransaction = {
	id: "ltr_01h2xcejqtf2nbrexx3vqjhp4a",
	ledgerId: exampleLedgerId,
	description: "Currency exchange",
	status: "pending" as const,
	effectiveAt: exampleTimestamp,
	created: exampleTimestamp,
	updated: exampleTimestamp,
	ledgerEntries: [
		{
			id: "lte_01h2xcejqtf2nbrexx3vqjhp4b",
			accountId: exampleUsdDebitAccountId,
			direction: "debit" as const,
			amount: "10000",
			assetId: exampleUsdAssetId,
			assetCode: "USD",
			minorUnitExponent: 2,
		},
		{
			id: "lte_01h2xcejqtf2nbrexx3vqjhp4c",
			accountId: exampleUsdCreditAccountId,
			direction: "credit" as const,
			amount: "10000",
			assetId: exampleUsdAssetId,
			assetCode: "USD",
			minorUnitExponent: 2,
		},
		{
			id: "lte_01h2xcejqtf2nbrexx3vqjhp4d",
			accountId: exampleEurDebitAccountId,
			direction: "debit" as const,
			amount: "9200",
			assetId: exampleEurAssetId,
			assetCode: "EUR",
			minorUnitExponent: 2,
		},
		{
			id: "lte_01h2xcejqtf2nbrexx3vqjhp4e",
			accountId: exampleEurCreditAccountId,
			direction: "credit" as const,
			amount: "9200",
			assetId: exampleEurAssetId,
			assetCode: "EUR",
			minorUnitExponent: 2,
		},
	],
};
const { ledgerEntries: _postedEntries, ...examplePostedListItem } = examplePostedTransaction;
const { ledgerEntries: _pendingEntries, ...examplePendingListItem } = examplePendingTransaction;

const TransactionIdSchema = Schema.String.check(
	Schema.isPattern(/^ltr_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger Transaction, prefixed `ltr_`.",
	examples: [exampleTransactionId],
});
const AccountIdSchema = Schema.String.check(
	Schema.isPattern(/^lat_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of an Account, prefixed `lat_`.",
	examples: [exampleUsdDebitAccountId],
});
const EntryIdSchema = Schema.String.check(
	Schema.isPattern(/^lte_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger Entry, prefixed `lte_`.",
	examples: [exampleEntryId],
});

const TransactionCollectionParameters = Schema.Struct({ ledgerId: LedgerIdSchema });
const TransactionItemParameters = Schema.Struct({
	ledgerId: LedgerIdSchema,
	transactionId: TransactionIdSchema,
});
const TransactionListQuery = ListQuery;
const TransactionCreateHeaders = IdempotencyHeaders;

const EntryDirectionSchema = Schema.Literals(["debit", "credit"]).annotate({
	description: "Whether the Entry is a Debit or a Credit.",
	examples: ["debit", "credit"],
});
const effectiveAtDescription = (omitted: string) =>
	`The accounting time of the Transaction, inherited by all its Entries. It may precede or follow the created time and becomes immutable once the Transaction is Posted. ${omitted}`;
const effectiveAtSchema = (omitted: string) =>
	dateTimeString({
		description: effectiveAtDescription(omitted),
		examples: ["2026-12-02T09:30:00Z"],
	});
const CreateEffectiveAtSchema = effectiveAtSchema("Defaults to the time of the request.");
const UpdateEffectiveAtSchema = effectiveAtSchema(
	"When omitted, the Transaction keeps its existing effective time."
);
const transactionDescription = Schema.String.annotate({
	description: "A free-text description of the Transaction.",
	examples: ["Customer deposit"],
});
const entryMetadata = MetadataSchema.annotate({
	description:
		"Additional data on the Entry represented as key-value pairs. Both the key and value must be strings.",
});
const entryAmount = AmountSchema.annotate({
	description:
		"The Amount of the Entry in Minor Units of its Asset. Per Asset, the Debits and Credits of a Transaction must sum to the same total.",
	examples: ["10000"],
});
const requestEntryFields = {
	accountId: AccountIdSchema,
	direction: EntryDirectionSchema,
	amount: entryAmount,
	metadata: Schema.optionalKey(entryMetadata),
};
// Exactly one Asset selector: each member of the shared selector union gets the entry fields.
const [assetIdSelector, assetCodeSelector] = AssetSelectorSchema.members;
const TransactionRequestEntry = Schema.Union([
	Schema.Struct({
		...assetIdSelector.fields,
		...requestEntryFields,
	}),
	Schema.Struct({
		...assetCodeSelector.fields,
		...requestEntryFields,
	}),
]).annotate({
	identifier: "TransactionRequestEntry",
	description:
		"One Debit or Credit Entry on an Account. Select its Asset with exactly one of assetId or assetCode.",
	examples: [
		{
			accountId: exampleUsdDebitAccountId,
			direction: "debit",
			amount: "10000",
			assetCode: "USD",
		},
		{
			accountId: exampleUsdCreditAccountId,
			direction: "credit",
			amount: "10000",
			assetId: exampleUsdAssetId,
			metadata: exampleMetadata,
		},
	],
});
const requestEntries = Schema.Array(TransactionRequestEntry)
	.check(Schema.isMinLength(2), Schema.isMaxLength(200))
	.annotate({
		description:
			"The Entries of the Transaction: between 2 and 200. For each Asset, the sum of Debits must equal the sum of Credits.",
		examples: [
			[
				{
					accountId: exampleUsdDebitAccountId,
					direction: "debit",
					amount: "10000",
					assetCode: "USD",
				},
				{
					accountId: exampleUsdCreditAccountId,
					direction: "credit",
					amount: "10000",
					assetCode: "USD",
				},
			],
		],
	});
const TransactionCreateRequest = Schema.Struct({
	status: Schema.Literals(["pending", "posted"]).annotate({
		description:
			"The initial status. A pending Transaction can still be updated, posted or voided; a posted Transaction is immutable and is corrected by a new Transaction.",
		examples: ["pending", "posted"],
	}),
	effectiveAt: Schema.optionalKey(CreateEffectiveAtSchema),
	description: Schema.optionalKey(transactionDescription),
	metadata: Schema.optionalKey(MetadataSchema),
	ledgerEntries: requestEntries,
}).annotate({
	identifier: "TransactionCreateRequest",
	description:
		"A Transaction to create from balanced Entries. Create it as pending to hold it open, or as posted to make it an immutable accounting fact.",
	examples: [
		{
			status: "posted",
			effectiveAt: exampleTimestamp,
			description: "Customer deposit",
			metadata: exampleMetadata,
			ledgerEntries: [
				{
					accountId: exampleUsdDebitAccountId,
					direction: "debit",
					amount: "10000",
					assetCode: "USD",
				},
				{
					accountId: exampleUsdCreditAccountId,
					direction: "credit",
					amount: "10000",
					assetCode: "USD",
				},
			],
		},
		{
			status: "pending",
			description: "Currency exchange",
			ledgerEntries: [
				{
					accountId: exampleUsdDebitAccountId,
					direction: "debit",
					amount: "10000",
					assetCode: "USD",
				},
				{
					accountId: exampleUsdCreditAccountId,
					direction: "credit",
					amount: "10000",
					assetCode: "USD",
				},
				{
					accountId: exampleEurDebitAccountId,
					direction: "debit",
					amount: "9200",
					assetCode: "EUR",
				},
				{
					accountId: exampleEurCreditAccountId,
					direction: "credit",
					amount: "9200",
					assetCode: "EUR",
				},
			],
		},
	],
});
const TransactionUpdateRequest = Schema.Struct({
	effectiveAt: Schema.optionalKey(UpdateEffectiveAtSchema),
	description: Schema.optionalKey(transactionDescription),
	metadata: Schema.optionalKey(MetadataSchema),
	ledgerEntries: requestEntries,
}).annotate({
	identifier: "TransactionUpdateRequest",
	description:
		"The new details of a Pending Transaction. Its Entries are replaced by the balanced Entries supplied; its status does not change.",
	examples: [
		{
			effectiveAt: exampleTimestamp,
			description: "Customer deposit, corrected amount",
			metadata: { invoice: "INV-1043" },
			ledgerEntries: [
				{
					accountId: exampleUsdDebitAccountId,
					direction: "debit",
					amount: "12000",
					assetCode: "USD",
				},
				{
					accountId: exampleUsdCreditAccountId,
					direction: "credit",
					amount: "12000",
					assetCode: "USD",
				},
			],
		},
	],
});

const TransactionResponseEntry = Schema.Struct({
	id: EntryIdSchema,
	accountId: AccountIdSchema,
	direction: EntryDirectionSchema,
	amount: entryAmount,
	...AssetSummarySchema.fields,
	metadata: OmittedWhenUndefined(entryMetadata),
}).annotate({
	identifier: "TransactionResponseEntry",
	description: "One Debit or Credit Entry of a Transaction, with the Asset of its Account.",
	examples: [examplePostedTransaction.ledgerEntries[0]],
});
const transactionResponseFields = {
	id: TransactionIdSchema,
	ledgerId: LedgerIdSchema,
	description: OmittedWhenUndefined(transactionDescription),
	status: Schema.Literals(["pending", "posted", "voided"]).annotate({
		description:
			"The status of the Transaction: pending (mutable, may be posted or voided), posted (immutable) or voided (abandoned, no balance effect).",
		examples: ["pending", "posted", "voided"],
	}),
	metadata: OmittedWhenUndefined(MetadataSchema),
	postedAt: OmittedWhenUndefined(
		Schema.String.annotate({
			format: "date-time",
			description:
				"When the Transaction became Posted. Absent until it is Posted; equals the created time for a Transaction created as posted.",
			examples: [exampleTimestamp],
		})
	),
	effectiveAt: Schema.String.annotate({
		format: "date-time",
		description: "The accounting time of the Transaction, inherited by all its Entries.",
		examples: [exampleTimestamp],
	}),
	created: Schema.String.annotate({
		format: "date-time",
		description: "When the Transaction was created.",
		examples: [exampleTimestamp],
	}),
	updated: Schema.String.annotate({
		format: "date-time",
		description: "When the Transaction was last updated.",
		examples: [exampleTimestamp],
	}),
};
const TransactionResponse = Schema.Struct({
	...transactionResponseFields,
	ledgerEntries: Schema.Array(TransactionResponseEntry)
		.check(Schema.isMinLength(2))
		.annotate({
			description:
				"The Entries of the Transaction. For each Asset, the sum of Debits equals the sum of Credits.",
			examples: [examplePostedTransaction.ledgerEntries],
		}),
}).annotate({
	identifier: "TransactionResponse",
	description:
		"A Ledger Transaction: an atomic accounting event of two or more balanced Entries in one Ledger.",
	examples: [examplePostedTransaction, examplePendingTransaction],
});
const TransactionListItemResponse = Schema.Struct(transactionResponseFields).annotate({
	identifier: "TransactionListItemResponse",
	description: "A Transaction as listed, without its Entries; get the Transaction to read them.",
	examples: [examplePostedListItem, examplePendingListItem],
});
const TransactionListResponse = Schema.Array(TransactionListItemResponse).annotate({
	identifier: "TransactionListResponse",
	description: "A page of Transactions, without their Entries.",
	examples: [[examplePostedListItem, examplePendingListItem]],
});

type TransactionCollectionParameters = typeof TransactionCollectionParameters.Type;
type TransactionItemParameters = typeof TransactionItemParameters.Type;
type TransactionListQuery = typeof TransactionListQuery.Type;
type TransactionCreateHeaders = typeof TransactionCreateHeaders.Type;
type TransactionRequestEntry = typeof TransactionRequestEntry.Type;
type TransactionCreateRequest = typeof TransactionCreateRequest.Type;
type TransactionUpdateRequest = typeof TransactionUpdateRequest.Type;
type TransactionResponseEntry = typeof TransactionResponseEntry.Type;
type TransactionResponse = typeof TransactionResponse.Type;
type TransactionListItemResponse = typeof TransactionListItemResponse.Type;
type TransactionListResponse = typeof TransactionListResponse.Type;

export {
	AccountIdSchema,
	EntryIdSchema,
	TransactionCollectionParameters,
	TransactionCreateHeaders,
	TransactionCreateRequest,
	TransactionIdSchema,
	TransactionItemParameters,
	TransactionListQuery,
	TransactionListItemResponse,
	TransactionListResponse,
	TransactionUpdateRequest,
	TransactionRequestEntry,
	TransactionResponse,
	TransactionResponseEntry,
};

export { PositiveAmountSchema as AmountSchema } from "@/lib/amounts";

export type ResolvedTransactionRequestEntry = Omit<
	TransactionRequestEntry,
	"assetId" | "assetCode"
> &
	AssetSummary;
export type ResolvedTransactionCreateRequest = Omit<TransactionCreateRequest, "ledgerEntries"> & {
	ledgerEntries: ResolvedTransactionRequestEntry[];
};
export type ResolvedTransactionUpdateRequest = Omit<TransactionUpdateRequest, "ledgerEntries"> & {
	ledgerEntries: ResolvedTransactionRequestEntry[];
};
