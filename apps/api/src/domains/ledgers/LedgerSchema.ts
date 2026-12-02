import { Schema } from "effect";
import { ListQuery } from "@/lib/ListQuery";
import { MetadataSchema, OmittedWhenUndefined } from "@/lib/schema";

const exampleLedgerId = "lgr_01h2xcejqtf2nbrexx3vqjhp42";
const exampleTimestamp = "2026-12-02T09:30:00Z";
const exampleLedger = {
	id: exampleLedgerId,
	name: "Operating Ledger",
	description: "Operating cash and customer liabilities",
	metadata: { invoice: "INV-1042", channel: "wire" },
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
/** Canonical Ledger TypeID used by Ledger-scoped routes. */
const LedgerIdSchema = Schema.String.check(
	Schema.isPattern(/^lgr_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger, prefixed `lgr_`.",
	examples: [exampleLedgerId],
});
const LedgerIdParameters = Schema.Struct({ ledgerId: LedgerIdSchema });
/** Shared pagination for Ledger collections. */
const LedgerListQuery = ListQuery;
const ledgerName = Schema.String.annotate({
	description: "The name of the Ledger.",
	examples: ["Operating Ledger"],
});
const ledgerDescription = Schema.String.annotate({
	description: "A free-text description of the Ledger.",
	examples: ["Operating cash and customer liabilities"],
});
const LedgerCreateRequest = Schema.Struct({
	name: ledgerName,
	description: Schema.optionalKey(ledgerDescription),
	metadata: Schema.optionalKey(MetadataSchema),
}).annotate({
	identifier: "LedgerCreateRequest",
	description: "The details of a Ledger to create in the caller's Organization.",
	examples: [
		{
			name: "Operating Ledger",
			description: "Operating cash and customer liabilities",
			metadata: { invoice: "INV-1042", channel: "wire" },
		},
	],
});
const LedgerUpdateRequest = Schema.Struct({
	name: ledgerName,
	description: Schema.optionalKey(ledgerDescription),
	metadata: Schema.optionalKey(MetadataSchema),
}).annotate({
	identifier: "LedgerUpdateRequest",
	description: "The new details of a Ledger. The name, description and metadata are replaced.",
	examples: [
		{
			name: "Operating Ledger EU",
			description: "European operating cash",
			metadata: { region: "eu" },
		},
	],
});
const LedgerResponse = Schema.Struct({
	id: LedgerIdSchema,
	name: ledgerName,
	description: OmittedWhenUndefined(ledgerDescription),
	metadata: OmittedWhenUndefined(MetadataSchema),
	created: Schema.String.annotate({
		format: "date-time",
		description: "When the Ledger was created.",
		examples: [exampleTimestamp],
	}),
	updated: Schema.String.annotate({
		format: "date-time",
		description: "When the Ledger was last updated.",
		examples: [exampleTimestamp],
	}),
}).annotate({
	identifier: "LedgerResponse",
	description:
		"A Ledger, the Organization-owned boundary for atomic Transactions, balance calculation and isolation.",
	examples: [exampleLedger],
});
const LedgerListResponse = Schema.Array(LedgerResponse).annotate({
	identifier: "LedgerListResponse",
	description: "A page of Ledgers.",
	examples: [[exampleLedger]],
});

type LedgerIdParameters = typeof LedgerIdParameters.Type;
type LedgerListQuery = typeof LedgerListQuery.Type;
type LedgerCreateRequest = typeof LedgerCreateRequest.Type;
type LedgerUpdateRequest = typeof LedgerUpdateRequest.Type;
type LedgerResponse = typeof LedgerResponse.Type;

export {
	LedgerCreateRequest,
	LedgerIdParameters,
	LedgerIdSchema,
	LedgerListQuery,
	LedgerListResponse,
	LedgerResponse,
	LedgerUpdateRequest,
};
