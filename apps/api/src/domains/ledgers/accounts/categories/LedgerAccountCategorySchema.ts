import { Schema } from "effect";
import { AssetSummarySchema } from "@/lib/AssetSchema";
import { MetadataSchema, OmittedWhenUndefined } from "@/lib/schema";
import { LedgerIdSchema } from "@/domains/ledgers/LedgerSchema";
import {
	AccountBalanceResponse,
	AccountIdSchema,
	NormalBalanceSchema as NormalBalance,
} from "@/domains/ledgers/accounts/AccountSchema";

const exampleLedgerId = "lgr_01h2xcejqtf2nbrexx3vqjhp42";
const exampleCategoryId = "lac_01h2xcejqtf2nbrexx3vqjhp4p";
const exampleParentCategoryId = "lac_01h2xcejqtf2nbrexx3vqjhp4q";
const exampleAssetId = "ast_01h2xcejqtf2nbrexx3vqjhp41";
const exampleTimestamp = "2026-12-02T09:30:00Z";
const exampleMetadata = { region: "eu", purpose: "settlement" };
// A debit-normal Category holding one USD Account (Minor Unit Exponent 2, so "10000" is 100.00 USD),
// the "Operating Cash" Account of the Account examples. A Category reports the full current balances
// of its descendant Accounts by Asset, so its balances equal that Account's balances.
const exampleBalances = [
	{ balanceType: "pending", credits: "5000", debits: "17000", amount: "12000" },
	{ balanceType: "posted", credits: "5000", debits: "15000", amount: "10000" },
	{ balanceType: "availableBalance", credits: "5000", debits: "15000", amount: "10000" },
] as const;
const exampleCategory = {
	id: exampleCategoryId,
	ledgerId: exampleLedgerId,
	name: "Cash Position",
	description: "All cash Accounts held at settlement banks",
	normalBalance: "debit" as const,
	metadata: exampleMetadata,
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
// A higher-level Category that nests the Cash Position Category.
const exampleParentCategory = {
	id: exampleParentCategoryId,
	ledgerId: exampleLedgerId,
	name: "Treasury Assets",
	normalBalance: "debit" as const,
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
const exampleBalancesResponse = {
	categoryId: exampleCategoryId,
	normalBalance: "debit" as const,
	assets: [
		{
			assetId: exampleAssetId,
			assetCode: "USD",
			minorUnitExponent: 2,
			balances: exampleBalances,
		},
	],
};

const LedgerId = LedgerIdSchema.annotate({ description: "The ID of the Ledger." });
const LedgerIdParameters = Schema.Struct({ ledgerId: LedgerId });
type LedgerIdParameters = typeof LedgerIdParameters.Type;
const LedgerAccountId = AccountIdSchema.annotate({ description: "The ID of the Account." });

const LedgerAccountCategoryId = Schema.String.check(
	Schema.isPattern(/^lac_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Ledger Account Category, prefixed `lac_`.",
	examples: [exampleCategoryId],
});
type LedgerAccountCategoryId = typeof LedgerAccountCategoryId.Type;
/** Ledger and Category identifiers in an item route. */
const LedgerAccountCategoryIdParameters = Schema.Struct({
	...LedgerIdParameters.fields,
	categoryId: LedgerAccountCategoryId,
});
type LedgerAccountCategoryIdParameters = typeof LedgerAccountCategoryIdParameters.Type;

const LinkAccountToCategoryParameters = Schema.Struct({
	...LedgerIdParameters.fields,
	categoryId: LedgerAccountCategoryId,
	accountId: LedgerAccountId,
});
type LinkAccountToCategoryParameters = typeof LinkAccountToCategoryParameters.Type;

const LinkCategoryToCategoryParameters = Schema.Struct({
	...LedgerIdParameters.fields,
	categoryId: LedgerAccountCategoryId,
	parentCategoryId: LedgerAccountCategoryId,
});
type LinkCategoryToCategoryParameters = typeof LinkCategoryToCategoryParameters.Type;

const categoryName = Schema.String.annotate({
	description: "The name of the Category.",
	examples: ["Cash Position"],
});
const categoryDescription = Schema.String.annotate({
	description: "An optional free-form description for internal use.",
	examples: ["All cash Accounts held at settlement banks"],
});
const categoryMetadata = MetadataSchema.annotate({
	description:
		"Additional data on the Category represented as key-value pairs. Both the key and value must be strings.",
	examples: [exampleMetadata],
});
const responseTimestamp = (description: string) =>
	Schema.String.annotate({ format: "date-time", description, examples: [exampleTimestamp] });

const LedgerAccountCategoryResponse = Schema.Struct({
	id: LedgerAccountCategoryId,
	ledgerId: LedgerId,
	name: categoryName,
	description: OmittedWhenUndefined(categoryDescription),
	normalBalance: NormalBalance,
	metadata: OmittedWhenUndefined(categoryMetadata),
	created: responseTimestamp("The time the Category was created."),
	updated: responseTimestamp("The time the Category was last updated."),
}).annotate({
	identifier: "LedgerAccountCategoryResponse",
	description:
		"A Category, a reusable rollup of Accounts and other Categories that reports a balance by Asset, such as a Position. Categories can nest within other Categories to form an acyclic graph. Current balances are available from the Category balances endpoint.",
	examples: [exampleCategory],
});
type LedgerAccountCategoryResponse = typeof LedgerAccountCategoryResponse.Type;
const LedgerAccountCategoryListResponse = Schema.Array(LedgerAccountCategoryResponse).annotate({
	identifier: "LedgerAccountCategoryListResponse",
	description:
		"A page of Categories. Here the Cash Position Category sits beside the Treasury Assets Category that can nest it.",
	examples: [[exampleCategory, exampleParentCategory]],
});

const LedgerAccountCategoryBalancesResponse = Schema.Struct({
	categoryId: LedgerAccountCategoryId,
	normalBalance: NormalBalance,
	assets: Schema.Array(
		Schema.Struct({
			...AssetSummarySchema.fields,
			balances: Schema.Array(AccountBalanceResponse).annotate({
				description:
					"The Pending, Posted and Available Balances of the Category in this Asset, following the Category's Normal Balance.",
				examples: [exampleBalances],
			}),
		})
	).annotate({
		description:
			"The Category's Position by Asset: one entry per Asset held by its distinct descendant Accounts, each Account counted once however many paths reach it.",
		examples: [exampleBalancesResponse.assets],
	}),
}).annotate({
	identifier: "LedgerAccountCategoryBalancesResponse",
	description:
		"The current balances of a Category by Asset, summing the full current balances of its descendant Accounts, including balances that predate their membership. Amounts are in Minor Units of each Asset.",
	examples: [exampleBalancesResponse],
});
type LedgerAccountCategoryBalancesResponse = typeof LedgerAccountCategoryBalancesResponse.Type;

const LedgerAccountCategoryRequest = Schema.Struct({
	name: categoryName,
	description: Schema.optionalKey(categoryDescription),
	normalBalance: NormalBalance,
	// Non-string metadata values are rejected here.
	metadata: Schema.optionalKey(categoryMetadata),
}).annotate({
	identifier: "LedgerAccountCategoryRequest",
	description:
		"The details of a Category. Its Normal Balance orients the balances the Category reports, regardless of the orientation of its descendant Accounts.",
	examples: [
		{
			name: "Cash Position",
			description: "All cash Accounts held at settlement banks",
			normalBalance: "debit",
			metadata: exampleMetadata,
		},
		{ name: "Treasury Assets", normalBalance: "debit" },
	],
});
type LedgerAccountCategoryRequest = typeof LedgerAccountCategoryRequest.Type;

export {
	LedgerAccountCategoryBalancesResponse,
	LedgerAccountCategoryListResponse,
	LedgerIdParameters,
	LinkAccountToCategoryParameters as LinkAccountToCategoryParams,
	LinkCategoryToCategoryParameters as LinkCategoryToCategoryParams,
	LedgerAccountCategoryIdParameters as LedgerAccountCategoryIdParams,
	LedgerAccountCategoryResponse,
	LedgerAccountCategoryRequest,
	type LedgerAccountCategoryId,
};
