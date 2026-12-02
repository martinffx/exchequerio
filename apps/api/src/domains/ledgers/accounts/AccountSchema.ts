import { Schema } from "effect";
import { AssetSelectorSchema, AssetSummarySchema } from "@/lib/AssetSchema";
import { AmountSchema } from "@/lib/amounts";
import { ListQuery } from "@/lib/ListQuery";
import { MetadataSchema, OmittedWhenUndefined } from "@/lib/schema";
import { LedgerIdSchema } from "../LedgerSchema";

const exampleLedgerId = "lgr_01h2xcejqtf2nbrexx3vqjhp42";
const exampleAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp43";
const exampleAssetId = "ast_01h2xcejqtf2nbrexx3vqjhp41";
const exampleTimestamp = "2026-12-02T09:30:00Z";
// A debit-normal USD Account (Minor Unit Exponent 2, so "10000" is 100.00 USD). The Pending Balance
// adds a Pending debit of 2000 on top of the Posted Balance; the Available Balance excludes that
// Pending increase.
const exampleBalances = [
	{ balanceType: "pending", credits: "5000", debits: "17000", amount: "12000" },
	{ balanceType: "posted", credits: "5000", debits: "15000", amount: "10000" },
	{ balanceType: "availableBalance", credits: "5000", debits: "15000", amount: "10000" },
] as const;
const exampleAccount = {
	id: exampleAccountId,
	ledgerId: exampleLedgerId,
	name: "Operating Cash",
	description: "Cash held at the settlement bank",
	normalBalance: "debit" as const,
	assetId: exampleAssetId,
	assetCode: "USD",
	minorUnitExponent: 2,
	balances: exampleBalances,
	metadata: { invoice: "INV-1042", channel: "wire" },
	lockVersion: 3,
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
/** Canonical Account TypeID used by Account and Settlement routes. */
const AccountIdSchema = Schema.String.check(
	Schema.isPattern(/^lat_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of an Account, prefixed `lat_`.",
	examples: [exampleAccountId],
});
const AccountCollectionParameters = Schema.Struct({ ledgerId: LedgerIdSchema });
const AccountItemParameters = Schema.Struct({
	ledgerId: LedgerIdSchema,
	accountId: AccountIdSchema,
});
/** Shared pagination for Account collections. */
const AccountListQuery = ListQuery;
const NormalBalanceSchema = Schema.Literals(["debit", "credit"]).annotate({
	description:
		"The Normal Balance: the direction in which the balance grows. A debit-normal balance is Debits minus Credits; a credit-normal balance is Credits minus Debits.",
	examples: ["debit", "credit"],
});
const accountName = Schema.String.annotate({
	description: "The name of the Account.",
	examples: ["Operating Cash"],
});
const accountDescription = Schema.String.annotate({
	description: "A free-text description of the Account.",
	examples: ["Cash held at the settlement bank"],
});
const accountCreateFields = {
	name: accountName,
	description: Schema.optionalKey(accountDescription),
	normalBalance: NormalBalanceSchema,
	metadata: Schema.optionalKey(MetadataSchema),
};
// Exactly one Asset selector: each member of the shared selector union gets the create fields.
const [assetIdSelector, assetCodeSelector] = AssetSelectorSchema.members;
const AccountCreateRequest = Schema.Union([
	Schema.Struct({
		...accountCreateFields,
		...assetIdSelector.fields,
	}),
	Schema.Struct({
		...accountCreateFields,
		...assetCodeSelector.fields,
	}),
]).annotate({
	identifier: "AccountCreateRequest",
	description:
		"The details of an Account to create. Select its Asset with exactly one of assetId or assetCode; the Asset and Normal Balance cannot change afterwards.",
	examples: [
		{
			name: "Operating Cash",
			description: "Cash held at the settlement bank",
			normalBalance: "debit",
			assetId: exampleAssetId,
			metadata: { invoice: "INV-1042", channel: "wire" },
		},
		{ name: "Customer Funds", normalBalance: "credit", assetCode: "USD" },
	],
});
const AccountUpdateRequest = Schema.Struct({
	name: accountName,
	description: Schema.optionalKey(accountDescription),
	metadata: Schema.optionalKey(MetadataSchema),
}).annotate({
	identifier: "AccountUpdateRequest",
	description: "The new details of an Account. The name, description and metadata are replaced.",
	examples: [
		{
			name: "Operating Cash EU",
			description: "Cash held at the European settlement bank",
			metadata: { region: "eu" },
		},
	],
});
const AccountBalanceResponse = Schema.Struct({
	balanceType: Schema.Literals(["pending", "posted", "availableBalance"]).annotate({
		description:
			"The Balance view: pending (Posted and Pending Transactions), posted (Posted Transactions only) or availableBalance (the conservative spendable projection).",
	}),
	credits: AmountSchema.annotate({
		description: "The sum of Credits in the Balance, in Minor Units of the Asset.",
		examples: ["5000"],
	}),
	debits: AmountSchema.annotate({
		description: "The sum of Debits in the Balance, in Minor Units of the Asset.",
		examples: ["15000"],
	}),
	amount: AmountSchema.annotate({
		description:
			"The Balance in Minor Units of the Asset, following the Normal Balance: Debits minus Credits when it is debit-normal, Credits minus Debits when it is credit-normal. May be negative.",
		examples: ["10000"],
	}),
}).annotate({
	identifier: "AccountBalanceResponse",
	description: "One Balance view of an Account.",
	examples: [exampleBalances[1]],
});
const AccountResponse = Schema.Struct({
	id: AccountIdSchema,
	ledgerId: LedgerIdSchema,
	name: accountName,
	description: OmittedWhenUndefined(accountDescription),
	normalBalance: NormalBalanceSchema,
	...AssetSummarySchema.fields,
	balances: Schema.Array(AccountBalanceResponse).annotate({
		description: "The Pending, Posted and Available Balances of the Account.",
		examples: [exampleBalances],
	}),
	metadata: OmittedWhenUndefined(MetadataSchema),
	lockVersion: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
		description: "The version of the Account, incremented each time its balances or details change.",
		examples: [3],
	}),
	created: Schema.String.annotate({
		format: "date-time",
		description: "When the Account was created.",
		examples: [exampleTimestamp],
	}),
	updated: Schema.String.annotate({
		format: "date-time",
		description: "When the Account was last updated.",
		examples: [exampleTimestamp],
	}),
}).annotate({
	identifier: "AccountResponse",
	description:
		"An Account, an atomic balance-bearing bucket permanently assigned to one Asset within a Ledger.",
	examples: [exampleAccount],
});
const AccountListResponse = Schema.Array(AccountResponse).annotate({
	identifier: "AccountListResponse",
	description: "A page of Accounts.",
	examples: [[exampleAccount]],
});

type AccountCollectionParameters = typeof AccountCollectionParameters.Type;
type AccountItemParameters = typeof AccountItemParameters.Type;
type AccountListQuery = typeof AccountListQuery.Type;
type AccountCreateRequest = typeof AccountCreateRequest.Type;
type AccountUpdateRequest = typeof AccountUpdateRequest.Type;
type AccountResponse = typeof AccountResponse.Type;

export {
	AccountBalanceResponse,
	NormalBalanceSchema,
	AccountCollectionParameters,
	AccountCreateRequest,
	AccountIdSchema,
	AccountItemParameters,
	AccountListQuery,
	AccountListResponse,
	AccountResponse,
	AccountUpdateRequest,
};
