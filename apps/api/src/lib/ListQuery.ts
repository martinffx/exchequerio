import { Option, Schema, SchemaGetter } from "effect";

/**
 * A query number whose absence decodes to `fallback`. `withDecodingDefaultKey` keeps the decoded key
 * required, which OpenAPI documents as `required: true`; here the key stays optional in the schema AST
 * (so it is documented as optional) while decoding always supplies a value, hence the narrowed type.
 */
const defaultedQueryNumber = (
	schema: Schema.Codec<number, number>,
	fallback: number,
	documentation?: { readonly description: string; readonly examples: ReadonlyArray<string> }
): Schema.Codec<number, number> =>
	// Annotated on the key of the encoded side: annotations on the number itself are dropped when the
	// query is documented as a string, whereas key annotations reach the OpenAPI parameter.
	Schema.optionalKey(schema)
		.annotateKey(
			// Examples are the query-string forms, which is how OpenAPI documents them.
			(documentation ?? {}) as unknown as Schema.Annotations.Key<number>
		)
		.pipe(
			Schema.decodeTo(Schema.optionalKey(schema), {
				decode: SchemaGetter.transformOptional(option => Option.orElseSome(option, () => fallback)),
				encode: SchemaGetter.passthrough(),
			})
		) as unknown as Schema.Codec<number, number>; // safe: decoding always supplies a value, see above

/** Shared bounded offset pagination with defaults of zero offset and 20 results. */
const ListQuery = Schema.Struct({
	offset: defaultedQueryNumber(
		Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10_000 })),
		0,
		{
			description: "The number of results to skip. Defaults to 0.",
			examples: ["0", "40"],
		}
	),
	limit: defaultedQueryNumber(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })), 20, {
		description: "The maximum number of results to return, from 1 to 100. Defaults to 20.",
		examples: ["20", "100"],
	}),
});

/** Validated values derived from the ListQuery transport schema. */
type ListQuery = typeof ListQuery.Type;

export { ListQuery, defaultedQueryNumber };
