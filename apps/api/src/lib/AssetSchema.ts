import { Schema } from "effect";

const AssetIdSchema = Schema.String.check(
	Schema.isPattern(/^ast_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of an Asset, prefixed `ast_`.",
	examples: ["ast_01h2xcejqtf2nbrexx3vqjhp41"],
});
const AssetCodeSchema = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(64),
	Schema.isPattern(/^[A-Za-z0-9._:-]+$/u)
).annotate({
	description:
		"The Asset Code, such as a currency code or token symbol. Codes are matched case-insensitively and stored in upper case.",
	examples: ["USD", "USDC"],
});
const MinorUnitExponentSchema = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: 18 })
).annotate({
	description:
		"The number of decimal places between the Asset's major unit and its Minor Unit; 2 for USD, where 100 Minor Units are 1 major unit.",
	examples: [2, 6],
});
const AssetSelectorSchema = Schema.Union([
	Schema.Struct({
		assetId: AssetIdSchema,
		assetCode: Schema.optionalKey(
			Schema.Never.annotate({ description: "Must be omitted when the Asset is selected by assetId." })
		),
	}),
	Schema.Struct({
		assetCode: AssetCodeSchema,
		assetId: Schema.optionalKey(
			Schema.Never.annotate({
				description: "Must be omitted when the Asset is selected by assetCode.",
			})
		),
	}),
]);
const AssetSummarySchema = Schema.Struct({
	assetId: AssetIdSchema,
	assetCode: AssetCodeSchema,
	minorUnitExponent: MinorUnitExponentSchema,
});
type AssetSummary = typeof AssetSummarySchema.Type;
const normalizeAssetCode = (code: string): string => code.toUpperCase();

export {
	AssetIdSchema,
	AssetCodeSchema,
	MinorUnitExponentSchema,
	AssetSelectorSchema,
	AssetSummarySchema,
	normalizeAssetCode,
};
export type { AssetSummary };
