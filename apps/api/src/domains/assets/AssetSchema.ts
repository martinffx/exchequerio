import { Schema } from "effect";
import { AssetCodeSchema, AssetIdSchema, MinorUnitExponentSchema } from "@/lib/AssetSchema";
import { ListQuery } from "@/lib/ListQuery";
import { MetadataSchema, OmittedWhenUndefined } from "@/lib/schema";

const exampleAssetId = "ast_01h2xcejqtf2nbrexx3vqjhp41";
const exampleTimestamp = "2026-12-02T09:30:00Z";
const exampleAsset = {
	id: exampleAssetId,
	code: "USD",
	name: "US Dollar",
	description: "United States dollar, settled in cents",
	metadata: { invoice: "INV-1042", channel: "wire" },
	minorUnitExponent: 2,
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
const AssetNameSchema = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isPattern(/[^ ]/u)
).annotate({
	description: "The display name of the Asset. Must contain a character other than a space.",
	examples: ["US Dollar", "USD Coin"],
});
const assetDescription = Schema.String.annotate({
	description: "A free-text description of the Asset.",
	examples: ["United States dollar, settled in cents"],
});
const mutableFields = {
	code: AssetCodeSchema,
	name: AssetNameSchema,
	description: Schema.optionalKey(assetDescription),
	metadata: Schema.optionalKey(MetadataSchema),
};
const AssetCreateRequest = Schema.Struct({
	...mutableFields,
	minorUnitExponent: MinorUnitExponentSchema.annotate({
		description:
			"The number of decimal places used to express the Asset in Minor Units, from 0 to 18. It cannot change after creation.",
	}),
}).annotate({
	identifier: "AssetCreateRequest",
	description:
		"The details of an Asset to create. The Asset Code must be unique among the Organization's current Assets.",
	examples: [
		{
			code: "USD",
			name: "US Dollar",
			description: "United States dollar, settled in cents",
			metadata: { invoice: "INV-1042", channel: "wire" },
			minorUnitExponent: 2,
		},
	],
});
const AssetUpdateRequest = Schema.Struct(mutableFields).annotate({
	identifier: "AssetUpdateRequest",
	description:
		"The new details of an Asset. The code, name, description and metadata are replaced; the Minor Unit Exponent cannot change.",
	examples: [
		{
			code: "USD",
			name: "US Dollar",
			description: "United States dollar, settled in cents",
			metadata: { invoice: "INV-1042", channel: "wire" },
		},
	],
});
const AssetIdParameters = Schema.Struct({ assetId: AssetIdSchema });
const AssetListQuery = Schema.Struct({
	...ListQuery.fields,
	code: Schema.optionalKey(
		AssetCodeSchema.annotate({
			description: "Only return the Asset with this Asset Code. The match is case-insensitive.",
		})
	),
});
const AssetResponse = Schema.Struct({
	id: AssetIdSchema,
	code: AssetCodeSchema,
	name: AssetNameSchema,
	description: OmittedWhenUndefined(assetDescription),
	metadata: OmittedWhenUndefined(MetadataSchema),
	minorUnitExponent: MinorUnitExponentSchema,
	created: Schema.String.annotate({
		format: "date-time",
		description: "When the Asset was created.",
		examples: [exampleTimestamp],
	}),
	updated: Schema.String.annotate({
		format: "date-time",
		description: "When the Asset was last updated.",
		examples: [exampleTimestamp],
	}),
}).annotate({
	identifier: "AssetResponse",
	description:
		"An Asset, a fungible instrument measured by the Ledger, owned by an Organization with an Asset Code that can be used to look it up.",
	examples: [exampleAsset],
});
const AssetListResponse = Schema.Array(AssetResponse).annotate({
	identifier: "AssetListResponse",
	description: "A page of Assets.",
	examples: [[exampleAsset]],
});

type AssetCreateRequest = typeof AssetCreateRequest.Type;
type AssetUpdateRequest = typeof AssetUpdateRequest.Type;
type AssetIdParameters = typeof AssetIdParameters.Type;
type AssetListQuery = typeof AssetListQuery.Type;
type AssetResponse = typeof AssetResponse.Type;

export {
	AssetCreateRequest,
	AssetIdParameters,
	AssetListQuery,
	AssetListResponse,
	AssetResponse,
	AssetUpdateRequest,
};
