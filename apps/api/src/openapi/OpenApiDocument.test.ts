import { readFileSync } from "node:fs";
import { Context, Exit, Schema, SchemaAST } from "effect";
import { HttpApi, HttpApiSchema, OpenApi } from "effect/http-api";
import { describe, expect, it } from "vitest";
import { LedgerApi } from "@/api";
import { useTestWebHandlers } from "@/lib/testing";
import { openApiDocument } from "./document";

const committedPath = new URL("../../openapi.json", import.meta.url);

describe("OpenAPI document", () => {
	const handlerFor = useTestWebHandlers();

	it("matches the committed apps/api/openapi.json", () => {
		const committed = readFileSync(committedPath, "utf8");
		// Plain boolean so a failure prints the fix, not a multi-thousand-line diff.
		expect(
			committed === openApiDocument(),
			"apps/api/openapi.json is stale. Regenerate it with: pnpm --filter=@exchequerio/api openapi:gen"
		).toBe(true);
	});

	it("serves the generated document at /docs/json", async () => {
		const response = await handlerFor({})(new Request("http://localhost/docs/json"));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(JSON.parse(openApiDocument()));
	});
});

type JsonSchema = {
	$ref?: string;
	description?: string;
	enum?: unknown[];
	const?: unknown;
	examples?: unknown[];
	anyOf?: JsonSchema[];
	oneOf?: JsonSchema[];
	allOf?: JsonSchema[];
	items?: JsonSchema;
	properties?: Record<string, JsonSchema>;
};
type Body = { content?: Record<string, { schema: JsonSchema }> };
type DocParameter = { name: string; in: string; schema: JsonSchema };
type DocOperation = {
	operationId: string;
	summary?: string;
	description?: string;
	parameters?: DocParameter[];
	requestBody?: Body;
	responses: Record<string, Body>;
};
type Wire = "json" | "string";
type Root = { readonly ast: SchemaAST.AST; readonly wire: Wire };
type Operation = {
	group: string;
	endpoint: string;
	operationId: string;
	roots: ReadonlyArray<Root>;
};

const openApi = JSON.parse(openApiDocument()) as {
	paths: Record<string, Record<string, DocOperation>>;
	components: { schemas: Record<string, JsonSchema> };
};
const documentedOperations = new Map<string, DocOperation>(
	Object.values(openApi.paths).flatMap(path => Object.values(path).map(op => [op.operationId, op]))
);

const resolve = (schema: JsonSchema): JsonSchema => {
	if (schema.$ref === undefined) return schema;
	const name = schema.$ref.replace("#/components/schemas/", "");
	const target = openApi.components.schemas[name];
	if (target === undefined) throw new Error(`Unresolved schema reference ${schema.$ref}`);
	return resolve(target);
};

/** Examples on the schema, or on every branch of a union; `undefined` when any part lacks them. */
const examplesOf = (schema: JsonSchema): unknown[] | undefined => {
	const resolved = resolve(schema);
	if (resolved.examples !== undefined && resolved.examples.length > 0) return resolved.examples;
	const branches = resolved.anyOf ?? resolved.oneOf;
	if (branches === undefined) return undefined;
	const all = branches.map(branch => examplesOf(branch));
	return all.every(examples => examples !== undefined) ? all.flat() : undefined;
};

/** A description on the schema itself, a wrapping `allOf` branch, or a fixed literal value. */
const isDescribed = (schema: JsonSchema): boolean =>
	schema.description !== undefined ||
	schema.enum !== undefined ||
	schema.const !== undefined ||
	(schema.allOf ?? []).some(child => isDescribed(child));

/** Every inline property of the schema and of the components it references, that lacks a description. */
const undescribedFields = (
	schema: JsonSchema,
	path: string,
	visited: Set<string> = new Set()
): string[] => {
	if (schema.$ref !== undefined) {
		if (visited.has(schema.$ref)) return [];
		visited.add(schema.$ref);
		return undescribedFields(resolve(schema), schema.$ref, visited);
	}
	const children = [
		...(schema.anyOf ?? []),
		...(schema.oneOf ?? []),
		...(schema.allOf ?? []),
		...(schema.items === undefined ? [] : [schema.items]),
	].flatMap(child => undescribedFields(child, path, visited));
	const fields = Object.entries(schema.properties ?? {}).flatMap(([name, property]) => [
		...(property.$ref === undefined && !isDescribed(property) ? [`${path}.${name}`] : []),
		...undescribedFields(property, `${path}.${name}`, visited),
	]);
	return [...children, ...fields];
};

/** The wire-format body schema: `WithHeaders` and problem codecs are unwrapped to the body that is sent. */
const bodyOf = (schema: Schema.Top): Schema.Top => {
	const parts = HttpApiSchema.getEncodeToWithHeadersParts(schema);
	if (parts !== undefined) return parts.body;
	return HttpApiSchema.isWithHeaders(schema) ? schema.schema : schema;
};

const operations: Operation[] = [];
HttpApi.reflect(LedgerApi, {
	onGroup: () => undefined,
	onEndpoint: ({ group, endpoint, successes, errors }) => {
		const roots: Root[] = [
			...[...endpoint.payload.values()].flatMap(entry =>
				[...entry.schemas].map(schema => ({ ast: schema.ast, wire: "json" as const }))
			),
			...[...successes, ...errors].flatMap(([, schemas]) =>
				schemas.map(schema => ({ ast: bodyOf(schema).ast, wire: "json" as const }))
			),
			...[endpoint.params, endpoint.query, endpoint.headers].flatMap(schema =>
				schema === undefined ? [] : [{ ast: schema.ast, wire: "string" as const }]
			),
		];
		operations.push({
			group: group.identifier,
			endpoint: endpoint.identifier,
			operationId:
				Context.getOrUndefined(endpoint.annotations, OpenApi.Identifier) ??
				`${group.identifier}.${endpoint.identifier}`,
			roots,
		});
	},
});

type Example = { readonly label: string; readonly schema: Schema.Top; readonly input: unknown };

const examplesIn = (annotations: Readonly<Record<string, unknown>> | undefined): unknown[] => {
	const examples = annotations?.examples;
	return Array.isArray(examples) ? (examples as unknown[]) : [];
};

/**
 * Examples annotated on the node, on every check, and on its context, plus those of its encoding
 * targets. `SchemaAST.resolveAt` is not enough: with checks it returns only the last check's
 * annotations, hiding an example annotated before `.check`.
 */
const annotatedExamples = (node: SchemaAST.AST): unknown[] =>
	[node, ...(node.encoding ?? []).map(link => link.to)].flatMap(source => [
		...examplesIn(source.annotations),
		...(source.checks ?? []).flatMap(check => examplesIn(check.annotations)),
		...examplesIn(source.context?.annotations),
	]);

type Child = { readonly node: SchemaAST.AST; readonly suffix: string; readonly name?: string };

/** The structural children of a node, shared by every walker so they cannot diverge. */
const childrenOf = (node: SchemaAST.AST): Child[] => {
	if (node._tag === "Objects") {
		return [
			...node.propertySignatures.map(property => ({
				node: property.type,
				suffix: `.${String(property.name)}`,
				name: String(property.name),
			})),
			...node.indexSignatures.map(signature => ({ node: signature.type, suffix: "[]" })),
		];
	}
	if (node._tag === "Arrays") {
		return [...node.elements, ...node.rest].map(element => ({ node: element, suffix: "[]" }));
	}
	if (node._tag === "Union") return node.types.map(member => ({ node: member, suffix: "" }));
	return [];
};

/**
 * Every `examples` annotation reachable from `node`, paired with a schema it must decode against. A
 * property's examples are decoded as that property of a one-field struct, so key annotations and
 * optionality are honoured.
 */
const collectExamples = (node: SchemaAST.AST, label: string, name?: string): Example[] => {
	const own: Example[] = annotatedExamples(node).map(example =>
		name === undefined
			? { label, schema: Schema.make(node) as Schema.Top, input: example }
			: {
					label,
					schema: Schema.Struct({ [name]: Schema.make(node) }) as Schema.Top,
					input: { [name]: example },
				}
	);
	return [
		...own,
		...childrenOf(node).flatMap(child =>
			collectExamples(child.node, `${label}${child.suffix}`, child.name)
		),
	];
};

const decodes = ({ schema, input }: Example, wire: Wire): boolean => {
	const codec =
		wire === "string" ? Schema.toCodecStringTree(schema as Schema.Codec<unknown, unknown>) : schema;
	// A misspelled key in a JSON body example must fail rather than be silently dropped.
	return Exit.isSuccess(
		Schema.decodeUnknownExit(codec as Schema.Decoder<unknown>)(
			input,
			wire === "json" ? { onExcessProperty: "error" } : undefined
		)
	);
};

/**
 * The fewest examples the guard may decode across all operations. A collector that silently stops
 * seeing examples would otherwise pass; raise this when examples are added.
 */
const MINIMUM_DECODED_EXAMPLES = 1283;

describe("example collection", () => {
	it("collects an example annotated before a check", () => {
		const schema = Schema.String.annotate({ examples: ["short"] }).check(Schema.isMinLength(10));
		const found = collectExamples(schema.ast, "root");
		expect(found.map(example => example.input)).toEqual(["short"]);
		// It is collected so that it is decoded: this example violates the check and must fail.
		expect(found.filter(example => !decodes(example, "json"))).toHaveLength(1);
	});

	it("collects examples from the base node, every check and nested properties", () => {
		const schema = Schema.Struct({
			name: Schema.String.annotate({ examples: ["a"] })
				.check(Schema.isMinLength(1, { examples: ["b"] }))
				.check(Schema.isMaxLength(5)),
		});
		const inputs = collectExamples(schema.ast, "root").map(example => example.input);
		expect(inputs).toEqual(expect.arrayContaining([{ name: "a" }, { name: "b" }]));
	});

	it("rejects a misspelled key in a JSON body example", () => {
		const schema = Schema.Struct({ name: Schema.String });
		expect(decodes({ label: "root", schema, input: { name: "a" } }, "json")).toBe(true);
		expect(decodes({ label: "root", schema, input: { name: "a", nmae: "b" } }, "json")).toBe(false);
	});

	it("decodes at least the floor number of examples", () => {
		const total = operations.reduce(
			(sum, operation) =>
				sum +
				operation.roots.reduce(
					(rootSum, root) => rootSum + collectExamples(root.ast, "root").length,
					0
				),
			0
		);
		expect(total).toBeGreaterThanOrEqual(MINIMUM_DECODED_EXAMPLES);
	});
});

describe("OpenAPI operation coverage", () => {
	it("reflects every documented operation", () => {
		expect(operations.length).toBeGreaterThan(0);
		for (const operation of operations) {
			expect(documentedOperations.has(operation.operationId), operation.operationId).toBe(true);
		}
		expect(operations.length).toBe(documentedOperations.size);
	});

	for (const operation of operations) {
		const name = `${operation.group}.${operation.endpoint}`;
		const doc = documentedOperations.get(operation.operationId);

		it(`${name} has a description and examples on every body`, () => {
			expect(doc?.description, "operation description").toBeTruthy();
			expect(doc?.description, "description must add to the summary").not.toBe(doc?.summary);
			const missing: string[] = [];
			for (const [mediaType, media] of Object.entries(doc?.requestBody?.content ?? {})) {
				if (examplesOf(media.schema) === undefined) missing.push(`request ${mediaType}`);
			}
			for (const [status, response] of Object.entries(doc?.responses ?? {})) {
				for (const [mediaType, media] of Object.entries(response.content ?? {})) {
					if (examplesOf(media.schema) === undefined) missing.push(`${status} ${mediaType}`);
				}
			}
			expect(missing, "bodies without examples").toEqual([]);
		});

		it(`${name} documents every field in the generated document`, () => {
			const schemas = [
				...(doc?.parameters ?? []).map(parameter => ({
					path: `parameter ${parameter.name}`,
					schema: parameter.schema,
				})),
				...Object.entries(doc?.requestBody?.content ?? {}).map(([mediaType, media]) => ({
					path: `request ${mediaType}`,
					schema: media.schema,
				})),
				...Object.entries(doc?.responses ?? {}).flatMap(([status, response]) =>
					Object.entries(response.content ?? {}).map(([mediaType, media]) => ({
						path: `${status} ${mediaType}`,
						schema: media.schema,
					}))
				),
			];
			const missing = schemas.flatMap(({ path, schema }) => [
				...(isDescribed(schema) ||
				schema.$ref !== undefined ||
				schema.anyOf !== undefined ||
				schema.items !== undefined
					? []
					: [path]),
				...undescribedFields(schema, path),
			]);
			expect(missing, "fields and parameters without a description").toEqual([]);
		});

		it(`${name} examples decode against the schemas they annotate`, () => {
			const failing = operation.roots.flatMap(root =>
				collectExamples(root.ast, "root")
					.filter(example => !decodes(example, root.wire))
					.map(example => `${example.label} ${JSON.stringify(example.input)}`)
			);
			expect(failing, "examples that do not decode").toEqual([]);
		});
	}
});

/** Every `description` annotation on `node`, its checks, its encoding and everything beneath it. */
const sourceDescriptions = (node: SchemaAST.AST, found: Set<string>, seen: Set<SchemaAST.AST>) => {
	if (seen.has(node)) return;
	seen.add(node);
	const own: unknown[] = [
		node.annotations?.description,
		node.context?.annotations?.description,
		...(node.checks ?? []).map(check => check.annotations?.description),
	];
	for (const description of own) if (typeof description === "string") found.add(description);
	for (const link of node.encoding ?? []) sourceDescriptions(link.to, found, seen);
	for (const child of childrenOf(node)) sourceDescriptions(child.node, found, seen);
};

describe("source descriptions", () => {
	it("all reach the generated document", () => {
		const found = new Set<string>();
		const seen = new Set<SchemaAST.AST>();
		for (const operation of operations)
			for (const root of operation.roots) sourceDescriptions(root.ast, found, seen);
		expect(found.size).toBeGreaterThan(0);
		const emitted = new Set<string>();
		JSON.stringify(openApi, (_key, value: unknown) => {
			if (typeof value === "string") emitted.add(value);
			return value;
		});
		// A description missing here was annotated where the OpenAPI generator cannot see it, for
		// example with `.annotate` after a custom `.check`.
		expect([...found].filter(description => !emitted.has(description))).toEqual([]);
	});
});
