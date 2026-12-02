import { readFileSync } from "node:fs";
import { Context, Exit, Schema, SchemaAST } from "effect";
import { HttpApi, HttpApiSchema, OpenApi } from "effect/http-api";
import { describe, expect, it } from "vitest";
import { LedgerApi } from "@/api";
import { OrganizationResponse } from "@/domains/organizations/OrganizationSchema";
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

	it("declares a {baseUrl} server defaulting to http://localhost:3000", () => {
		const document = JSON.parse(openApiDocument()) as { servers: unknown[] };
		expect(document.servers[0]).toMatchObject({
			url: "{baseUrl}",
			variables: { baseUrl: { default: "http://localhost:3000" } },
		});
	});

	it("is deterministic", () => {
		expect(openApiDocument()).toBe(openApiDocument());
		expect(openApiDocument().endsWith("}\n")).toBe(true);
	});
});

// Groups whose operations are not annotated yet. Each group task deletes its entry; `statements`
// has no operations in LedgerApi at the moment but keeps its place until the last task empties the set.
const pendingGroups: ReadonlySet<string> = new Set(["statements"]);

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

const document = JSON.parse(openApiDocument()) as {
	paths: Record<string, Record<string, DocOperation>>;
	components: { schemas: Record<string, JsonSchema> };
};
const documented = new Map<string, DocOperation>(
	Object.values(document.paths).flatMap(path => Object.values(path).map(op => [op.operationId, op]))
);

const resolve = (schema: JsonSchema): JsonSchema => {
	if (schema.$ref === undefined) return schema;
	const name = schema.$ref.replace("#/components/schemas/", "");
	const target = document.components.schemas[name];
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
const described = (schema: JsonSchema): boolean =>
	schema.description !== undefined ||
	schema.enum !== undefined ||
	schema.const !== undefined ||
	(schema.allOf ?? []).some(child => described(child));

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
		...(property.$ref === undefined && !described(property) ? [`${path}.${name}`] : []),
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

const annotatedExamples = (node: SchemaAST.AST): unknown[] => {
	const sources = [node, ...(node.encoding ?? []).map(link => link.to)];
	return sources.flatMap(source => {
		const found: unknown[] = [
			SchemaAST.resolveAt<unknown[]>("examples")(source),
			source.context?.annotations?.examples,
		];
		return found.flatMap((examples): unknown[] =>
			Array.isArray(examples) ? (examples as unknown[]) : []
		);
	});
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
	const children: Example[] = [];
	if (node._tag === "Objects") {
		for (const property of node.propertySignatures) {
			const key = String(property.name);
			children.push(...collectExamples(property.type, `${label}.${key}`, key));
		}
		for (const signature of node.indexSignatures) {
			children.push(...collectExamples(signature.type, `${label}[]`));
		}
	} else if (node._tag === "Arrays") {
		for (const element of [...node.elements, ...node.rest]) {
			children.push(...collectExamples(element, `${label}[]`));
		}
	} else if (node._tag === "Union") {
		for (const member of node.types) children.push(...collectExamples(member, label));
	}
	return [...own, ...children];
};

const decodes = ({ schema, input }: Example, wire: Wire): boolean => {
	const codec =
		wire === "string" ? Schema.toCodecStringTree(schema as Schema.Codec<unknown, unknown>) : schema;
	return Exit.isSuccess(Schema.decodeUnknownExit(codec as Schema.Decoder<unknown>)(input));
};

describe("OpenAPI operation coverage", () => {
	it("reflects every documented operation", () => {
		expect(operations.length).toBeGreaterThan(0);
		for (const operation of operations) {
			expect(documented.has(operation.operationId), operation.operationId).toBe(true);
		}
		expect(operations.length).toBe(documented.size);
	});

	for (const operation of operations) {
		const name = `${operation.group}.${operation.endpoint}`;
		const skip = pendingGroups.has(operation.group);
		const doc = documented.get(operation.operationId);

		it.skipIf(skip)(`${name} has a description and examples on every body`, () => {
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

		it.skipIf(skip)(`${name} documents every field in the generated document`, () => {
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
				...(described(schema) ||
				schema.$ref !== undefined ||
				schema.anyOf !== undefined ||
				schema.items !== undefined
					? []
					: [path]),
				...undescribedFields(schema, path),
			]);
			expect(missing, "fields and parameters without a description").toEqual([]);
		});

		it.skipIf(skip)(`${name} examples decode against the schemas they annotate`, () => {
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
	if (node._tag === "Objects") {
		for (const property of node.propertySignatures) sourceDescriptions(property.type, found, seen);
		for (const signature of node.indexSignatures) sourceDescriptions(signature.type, found, seen);
	} else if (node._tag === "Arrays") {
		for (const element of [...node.elements, ...node.rest]) sourceDescriptions(element, found, seen);
	} else if (node._tag === "Union") {
		for (const member of node.types) sourceDescriptions(member, found, seen);
	}
};

describe("source descriptions", () => {
	it("all reach the generated document", () => {
		const found = new Set<string>();
		const seen = new Set<SchemaAST.AST>();
		for (const operation of operations)
			for (const root of operation.roots) sourceDescriptions(root.ast, found, seen);
		expect(found.size).toBeGreaterThan(0);
		const emitted = new Set<string>();
		JSON.stringify(document, (_key, value: unknown) => {
			if (typeof value === "string") emitted.add(value);
			return value;
		});
		// A description missing here was annotated where the OpenAPI generator cannot see it, for
		// example with `.annotate` after a custom `.check`.
		expect([...found].filter(description => !emitted.has(description))).toEqual([]);
	});
});

describe("response documentation annotations", () => {
	it("still encode an arbitrary stored timestamp string", () => {
		const stored = {
			id: "org_01hxk3v9q2m7n4p8r5t6w0yzab",
			name: "Acme",
			created: "not an RFC 3339 value",
			updated: "2026-12-02 09:30:00",
		};
		expect(Exit.isSuccess(Schema.encodeUnknownExit(OrganizationResponse)(stored))).toBe(true);
	});
});

describe("problem body examples", () => {
	it("documents a realistic example on every problem response schema", () => {
		const statuses = Object.entries(document.components.schemas).filter(([name]) =>
			name.endsWith("Problem")
		);
		expect(statuses.length).toBeGreaterThanOrEqual(9);
		for (const [name, schema] of statuses) {
			expect(schema.examples?.length, name).toBeGreaterThan(0);
		}
	});
});
