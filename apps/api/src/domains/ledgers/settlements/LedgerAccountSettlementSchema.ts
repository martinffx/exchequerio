import { Effect, Schema } from "effect";
import { AssetSummarySchema } from "@/lib/AssetSchema";
import { PositiveAmountSchema } from "@/lib/amounts";
import { IdempotencyHeaders } from "@/lib/IdempotencySchema";
import { ListQuery } from "@/lib/ListQuery";
import {
	dateTimeString,
	MetadataSchema,
	OmittedWhenUndefined,
	responseDateTime,
} from "@/lib/schema";
import { LedgerIdSchema } from "../LedgerSchema";
import { AccountIdSchema } from "../accounts/AccountSchema";

const exampleLedgerId = "lgr_01h2xcejqtf2nbrexx3vqjhp42";
const exampleSettlementId = "las_01h2xcejqtf2nbrexx3vqjhp4g";
const exampleTransactionId = "ltr_01h2xcejqtf2nbrexx3vqjhp4f";
// A USD (Minor Unit Exponent 2) debit-normal Account settled into its contra Account.
const exampleSettledAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp43";
const exampleContraAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp44";
const exampleAssetId = "ast_01h2xcejqtf2nbrexx3vqjhp41";
// The Settlement is created after the end of the day it sweeps; the source Entry is effective within it.
const exampleTimestamp = "2026-12-03T00:05:00Z";
const exampleEntryTimestamp = "2026-12-02T09:30:00Z";
const exampleUpperBound = "2026-12-02T23:59:59Z";
const exampleMetadata = { invoice: "INV-1042", channel: "wire" };
// The Posted debit Entry of 100.00 USD (10000 Minor Units) in the Transaction example is the source;
// the Settlement offsets it with a credit Entry on the settled Account.
const exampleSourceTransactionId = "ltr_01h2xcejqtf2nbrexx3vqjhp47";
const exampleEntryIds = ["lte_01h2xcejqtf2nbrexx3vqjhp48"];
const exampleSettlement = {
	id: exampleSettlementId,
	ledgerId: exampleLedgerId,
	transactionId: exampleTransactionId,
	status: "pending" as const,
	settledAccountId: exampleSettledAccountId,
	contraAccountId: exampleContraAccountId,
	amount: "10000",
	settlementEntryDirection: "credit" as const,
	assetId: exampleAssetId,
	assetCode: "USD",
	minorUnitExponent: 2,
	allowEitherDirection: false,
	effectiveAtUpperBound: exampleUpperBound,
	description: "Daily cash sweep",
	metadata: exampleMetadata,
	externalReference: "bank-sweep-2026-12-02",
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
/* eslint-disable unicorn/no-null -- The wire format represents absent accounting fields as JSON null. */
// A drafting Settlement has no Transaction, Amount or direction until it leaves drafting.
const exampleDraftingSettlement = {
	...exampleSettlement,
	id: "las_01h2xcejqtf2nbrexx3vqjhp4k",
	transactionId: null,
	status: "drafting" as const,
	amount: null,
	settlementEntryDirection: null,
	allowEitherDirection: true,
	effectiveAtUpperBound: null,
};
/* eslint-enable unicorn/no-null */
const {
	description: _d,
	metadata: _m,
	externalReference: _e,
	...exampleDraftingBase
} = exampleDraftingSettlement;
const exampleDraftingResponse = {
	...exampleDraftingBase,
	description: "Manually selected sweep",
};
const exampleSourceEntries = [
	{
		id: exampleEntryIds[0],
		transactionId: exampleSourceTransactionId,
		effectiveAt: exampleEntryTimestamp,
		accountId: exampleSettledAccountId,
		direction: "debit" as const,
		amount: "10000",
		assetId: exampleAssetId,
		assetCode: "USD",
		minorUnitExponent: 2,
		status: "posted" as const,
		metadata: exampleMetadata,
		created: exampleEntryTimestamp,
	},
];

/** Debit or credit direction used by Accounts and Entries. */
const NormalBalance = Schema.Literals(["debit", "credit"]).annotate({
	description: "Whether an Entry is a Debit or a Credit.",
	examples: ["debit", "credit"],
});
/** Persisted Settlement lifecycle states, including resumable processing. */
const SettlementStatus = Schema.Literals([
	"drafting",
	"processing",
	"pending",
	"posted",
	"voided",
]).annotate({
	description:
		"The lifecycle state of the Settlement. A drafting Settlement still accepts Entry changes; processing is an in-flight transition to its target status, which a retry with the same key and target resumes; a pending Settlement can still be posted or voided; posted is final; voiding a drafting or pending Settlement releases its Entries.",
	examples: ["drafting", "pending", "posted", "voided"],
});
/** Accounting statuses a Settlement transition may target. */
const SettlementTargetStatus = Schema.Literals(["pending", "posted", "voided"]).annotate({
	description:
		"The status to move the Settlement to. A drafting Settlement can become pending, posted or voided; a pending Settlement can become posted or voided.",
	examples: ["posted", "voided"],
});
/** Canonical Settlement TypeID wire format. */
const LedgerAccountSettlementId = Schema.String.check(
	Schema.isPattern(/^las_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger Account Settlement, prefixed `las_`.",
	examples: [exampleSettlementId],
});
const SettlementTransactionId = Schema.String.check(
	Schema.isPattern(/^ltr_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger Transaction, prefixed `ltr_`.",
	examples: [exampleTransactionId],
});
const SettlementEntryId = Schema.String.check(
	Schema.isPattern(/^lte_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger Entry, prefixed `lte_`.",
	examples: [exampleEntryIds[0]],
});
/** Ledger scope in Settlement routes. */
const LedgerAccountSettlementCollectionParameters = Schema.Struct({ ledgerId: LedgerIdSchema });
/** Ledger and Settlement identifiers in an item route. */
const LedgerAccountSettlementIdParams = Schema.Struct({
	ledgerId: LedgerIdSchema,
	settlementId: LedgerAccountSettlementId,
});
/** Shared offset and limit validation for Settlement pages. */
const LedgerAccountSettlementListQuery = ListQuery;
/** Client action key required on every Settlement write. */
const LedgerAccountSettlementWriteHeaders = IdempotencyHeaders;

const settlementDescription = Schema.String.annotate({
	description: "A free-text description of the Settlement.",
	examples: ["Daily cash sweep"],
});
const settlementExternalReference = Schema.String.annotate({
	description:
		"An External Reference linking the Settlement to a concept in another system, such as a bank transfer or payment batch.",
	examples: ["bank-sweep-2026-12-02"],
});
const settlementAllowEitherDirection = Schema.Boolean.annotate({
	description:
		"Whether the net of the selected Entries may be either a Debit or a Credit balance. When false, a net that runs against the settled Account's Normal Balance is rejected.",
	examples: [false, true],
});
const settlementAmount = PositiveAmountSchema.annotate({
	description:
		"The netted Amount of the Settlement in Minor Units of its Asset: the absolute net of the selected Entries.",
	examples: ["10000"],
});

/** Creation payload; defaults to pending with automatic source selection. */
const LedgerAccountSettlementRequest = Schema.Struct({
	settledAccountId: AccountIdSchema.annotate({
		description:
			"The Account whose Posted Entries are netted. Its Asset is the Asset of the Settlement.",
	}),
	contraAccountId: AccountIdSchema.annotate({
		description: "The offsetting Account that receives the other side of the netting Transaction.",
		examples: [exampleContraAccountId],
	}),
	status: Schema.Literals(["drafting", "pending", "posted"])
		.annotate({
			default: "pending",
			description:
				"The initial status. With pending or posted (the default is pending), the Ledger automatically selects every unsettled Posted Entry of the settled Account effective at or before effectiveAtUpperBound, which defaults to the time of the request, and creates the netting Transaction. Creation fails with a 409 when no Entries are eligible, when their net is zero, when the net is against the Normal Balance without allowEitherDirection, or when more than 10000 are selected. With drafting, no Entries are selected: attach them yourself with the entries endpoint, then move the Settlement to pending or posted.",
			examples: ["pending", "drafting"],
		})
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed("pending" as const))),
	description: Schema.optionalKey(settlementDescription),
	metadata: Schema.optionalKey(MetadataSchema),
	externalReference: Schema.optionalKey(settlementExternalReference),
	effectiveAtUpperBound: Schema.optionalKey(
		dateTimeString({
			description:
				"For automatic selection, only Entries whose Transaction is effective at or before this time are netted. Optional for a pending or posted Settlement, which selects automatically; defaults to the time of the request. Not allowed for a drafting Settlement, which is rejected with a 400.",
			examples: [exampleUpperBound],
		})
	),
	allowEitherDirection: settlementAllowEitherDirection
		.annotate({ default: false })
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
}).annotate({
	identifier: "LedgerAccountSettlementRequest",
	description:
		"A Settlement to create. It nets Posted Entries of the settled Account against a contra Account, either automatically or from Entries you attach to a drafting Settlement.",
	examples: [
		{
			settledAccountId: exampleSettledAccountId,
			contraAccountId: exampleContraAccountId,
			status: "pending",
			description: "Daily cash sweep",
			metadata: exampleMetadata,
			externalReference: "bank-sweep-2026-12-02",
			effectiveAtUpperBound: exampleUpperBound,
			allowEitherDirection: false,
		},
		{
			settledAccountId: exampleSettledAccountId,
			contraAccountId: exampleContraAccountId,
			status: "drafting",
			description: "Manually selected sweep",
			allowEitherDirection: true,
		},
	],
});
/** Editable Settlement fields and optional lifecycle target. */
const LedgerAccountSettlementPatchRequest = Schema.Struct({
	status: Schema.optionalKey(SettlementTargetStatus),
	description: Schema.optionalKey(settlementDescription),
	metadata: Schema.optionalKey(MetadataSchema),
}).annotate({
	identifier: "LedgerAccountSettlementPatchRequest",
	description:
		"Changes to a Settlement. Supply a status to move it through its lifecycle, and a description or metadata to edit those fields.",
	examples: [{ status: "posted" }, { description: "Daily cash sweep", metadata: exampleMetadata }],
});
/** Settlement response with nullable accounting fields derived from its Transaction. */
const LedgerAccountSettlementResponse = Schema.Struct({
	id: LedgerAccountSettlementId,
	ledgerId: LedgerIdSchema,
	transactionId: Schema.NullOr(SettlementTransactionId).annotate({
		description:
			"The netting Transaction created for the Settlement, or null until the netting Transaction exists, which covers a drafting Settlement, a Settlement voided from drafting, and early processing.",
		examples: [exampleTransactionId],
	}),
	status: SettlementStatus,
	settledAccountId: AccountIdSchema,
	contraAccountId: AccountIdSchema,
	amount: Schema.NullOr(settlementAmount).annotate({
		description:
			"The netted Amount in Minor Units of the Asset, or null until the netting Transaction exists, which covers a drafting Settlement, a Settlement voided from drafting, and early processing.",
		examples: ["10000"],
	}),
	settlementEntryDirection: Schema.NullOr(NormalBalance).annotate({
		description:
			"The direction of the Settlement's Entry on the settled Account, which offsets the net of the selected Entries; null while the Settlement is drafting.",
		examples: ["credit"],
	}),
	...AssetSummarySchema.fields,
	allowEitherDirection: settlementAllowEitherDirection,
	effectiveAtUpperBound: Schema.NullOr(Schema.String.annotate({ format: "date-time" })).annotate({
		description:
			"The upper bound applied to automatic selection: the supplied value, or the time of the request when none was supplied. Null for a drafting Settlement, which selects no Entries automatically.",
		examples: [exampleUpperBound],
	}),
	description: OmittedWhenUndefined(settlementDescription),
	metadata: OmittedWhenUndefined(
		MetadataSchema.annotate({
			description:
				"Additional data on the Settlement represented as key-value pairs. Both the key and value must be strings.",
		})
	),
	externalReference: OmittedWhenUndefined(settlementExternalReference),
	created: responseDateTime("The time the Settlement was created.", exampleTimestamp),
	updated: responseDateTime("The time the Settlement was last updated.", exampleTimestamp),
}).annotate({
	identifier: "LedgerAccountSettlementResponse",
	description:
		"A Settlement that nets Posted Entries of one Account against a contra Account in the Asset of the settled Account.",
	examples: [exampleSettlement],
});
const LedgerAccountSettlementListResponse = Schema.Array(LedgerAccountSettlementResponse).annotate({
	identifier: "LedgerAccountSettlementListResponse",
	description: "A page of Settlements.",
	examples: [[exampleSettlement, exampleDraftingResponse]],
});
/** One to 500 distinct source Entry IDs for a draft membership edit. */
const LedgerAccountSettlementEntriesRequest = Schema.Struct({
	entries: Schema.Array(SettlementEntryId)
		.check(Schema.isMinLength(1), Schema.isMaxLength(500), Schema.isUnique())
		.annotate({
			description:
				"The IDs of the source Entries to attach or remove: between 1 and 500 distinct Posted Entries of the settled Account.",
			examples: [exampleEntryIds],
		}),
}).annotate({
	identifier: "LedgerAccountSettlementEntriesRequest",
	description:
		"Source Entries to attach to or remove from a drafting Settlement. Only a drafting Settlement's Entries can change.",
	examples: [{ entries: exampleEntryIds }],
});
/** Posted source Entry representation with its Transaction effective time. */
const LedgerAccountSettlementEntryResponse = Schema.Struct({
	id: Schema.String.annotate({
		description: "The TypeID of the source Entry, prefixed `lte_`.",
		examples: [exampleEntryIds[0]],
	}),
	transactionId: Schema.String.annotate({
		description: "The TypeID of the Transaction that holds the Entry, prefixed `ltr_`.",
		examples: [exampleSourceTransactionId],
	}),
	effectiveAt: responseDateTime(
		"The effective time inherited from the Entry's Transaction.",
		exampleEntryTimestamp
	),
	accountId: AccountIdSchema,
	direction: NormalBalance,
	amount: PositiveAmountSchema.annotate({
		description: "The Amount of the Entry in Minor Units of its Asset.",
		examples: ["10000"],
	}),
	...AssetSummarySchema.fields,
	status: Schema.Literal("posted"),
	metadata: OmittedWhenUndefined(
		MetadataSchema.annotate({
			description:
				"Additional data on the Entry represented as key-value pairs. Both the key and value must be strings.",
		})
	),
	created: responseDateTime("The time the Entry was created.", exampleEntryTimestamp),
}).annotate({
	identifier: "LedgerAccountSettlementEntryResponse",
	description: "A Posted source Entry netted by a Settlement.",
	examples: [exampleSourceEntries[0]],
});
const LedgerAccountSettlementEntryListResponse = Schema.Array(
	LedgerAccountSettlementEntryResponse
).annotate({
	identifier: "LedgerAccountSettlementEntryListResponse",
	description:
		"A page of the source Entries of a Settlement. Their net is the Settlement's Amount: here one Debit of 100.00 USD nets to 100.00 USD.",
	examples: [exampleSourceEntries],
});

type LedgerAccountSettlementId = typeof LedgerAccountSettlementId.Type;
type LedgerAccountSettlementIdParams = typeof LedgerAccountSettlementIdParams.Type;
type LedgerAccountSettlementCollectionParameters =
	typeof LedgerAccountSettlementCollectionParameters.Type;
type LedgerAccountSettlementListQuery = typeof LedgerAccountSettlementListQuery.Type;
type LedgerAccountSettlementRequest = typeof LedgerAccountSettlementRequest.Type;
type LedgerAccountSettlementPatchRequest = typeof LedgerAccountSettlementPatchRequest.Type;
type LedgerAccountSettlementResponse = typeof LedgerAccountSettlementResponse.Type;
type LedgerAccountSettlementEntriesRequest = typeof LedgerAccountSettlementEntriesRequest.Type;
type LedgerAccountSettlementEntryResponse = typeof LedgerAccountSettlementEntryResponse.Type;
type NormalBalance = typeof NormalBalance.Type;
type SettlementStatus = typeof SettlementStatus.Type;
type SettlementTargetStatus = typeof SettlementTargetStatus.Type;

export {
	LedgerAccountSettlementEntriesRequest,
	LedgerAccountSettlementCollectionParameters,
	LedgerAccountSettlementEntryListResponse,
	LedgerAccountSettlementId,
	LedgerAccountSettlementIdParams,
	LedgerAccountSettlementListQuery,
	LedgerAccountSettlementListResponse,
	LedgerAccountSettlementRequest,
	LedgerAccountSettlementPatchRequest,
	LedgerAccountSettlementResponse,
	LedgerAccountSettlementEntryResponse,
	LedgerAccountSettlementWriteHeaders,
	NormalBalance,
	SettlementStatus,
	SettlementTargetStatus,
};
