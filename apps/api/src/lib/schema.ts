import { Option, Schema, SchemaGetter } from "effect";
import { defaultedQueryNumber } from "./ListQuery";

const PaginationQuery = Schema.Struct({
	offset: defaultedQueryNumber(Schema.Finite, 0, {
		description: "The number of results to skip. Defaults to 0.",
		examples: ["0", "40"],
	}),
	limit: defaultedQueryNumber(Schema.Finite, 20, {
		description: "The maximum number of results to return. Defaults to 20.",
		examples: ["20", "100"],
	}),
});
type PaginationQuery = typeof PaginationQuery.Type;

const MetadataSchema = Schema.Record(Schema.String, Schema.String).annotate({
	description:
		"Additional data represented as key-value pairs. Both the key and value must be strings.",
	examples: [{ invoice: "INV-1042", channel: "wire" }],
});
type Metadata = Readonly<typeof MetadataSchema.Type>;

// `toResponse()` emits `undefined` for an absent field; the key must be omitted from the body.
const OmittedWhenUndefined = <S extends Schema.Top>(schema: S) =>
	Schema.optionalKey(schema).pipe(
		Schema.decodeTo(Schema.optional(schema), {
			decode: SchemaGetter.passthrough(),
			encode: SchemaGetter.transformOptional(Option.filter(value => value !== undefined)),
		})
	);

const exampleResponseTimestamp = "2026-12-02T09:30:00Z";

const dateTimePattern =
	/^(\d{4})-(\d{2})-(\d{2})[Tt]([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:[Zz]|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)$/;

const isCalendarDate = (value: string): boolean => {
	const match = dateTimePattern.exec(value);
	if (match === null) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	date.setUTCFullYear(year);
	return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/**
 * RFC 3339 `date-time` matching the ajv-formats `date-time` check: a timezone is required,
 * a space separator and leap seconds are not accepted. Annotations come before `.check` so the
 * OpenAPI schema keeps them; build field-specific variants with `dateTimeString` rather than
 * annotating the result.
 */
const dateTimeString = (annotations: {
	readonly description: string;
	readonly examples: readonly [string, ...string[]];
}) =>
	Schema.String.annotate({
		format: "date-time",
		...annotations,
	}).check(
		Schema.makeFilter(value => isCalendarDate(value) || "Expected a valid RFC 3339 date-time")
	);

/**
 * Response-only `date-time` documentation. It deliberately has no check: stored timestamps must
 * encode as-is, so a response must never fail on a value that is not strict RFC 3339. Use
 * `dateTimeString` for request fields that must be validated.
 */
const responseDateTime = (description: string, example: string = exampleResponseTimestamp) =>
	Schema.String.annotate({ format: "date-time", description, examples: [example] });

export { dateTimeString, MetadataSchema, OmittedWhenUndefined, PaginationQuery, responseDateTime };
export type { Metadata };
