// Run and results files shared by token (Node), k6 (goja) and verify (Node).
// Dependency-free so it runs in every runtime. Parsers throw an Error naming the bad field.

export const PROFILES = ["smoke", "sweep", "autoscale"] as const;
export const SCENARIOS = ["mixed", "hot"] as const;

export type Profile = (typeof PROFILES)[number];
export type Scenario = (typeof SCENARIOS)[number];

export interface RunFile {
	targetUrl: string;
	orgId: string;
	token: string;
}

export interface LevelResult {
	rate: number;
	tps: number;
	createP99Ms: number;
	dropped: number;
}

export interface ResultsFile {
	label: string;
	profile: Profile;
	scenario: Scenario;
	orgId: string;
	ledgerId: string;
	accountIds: string[];
	confirmedCreates: number;
	uncertainCreates: number;
	levels: LevelResult[];
	unexpectedRate: number;
	count5xx: number;
	replay409: number;
	lock409: number;
	thresholdsPassed: boolean;
}

type Obj = Record<string, unknown>;

const fail = (path: string, expected: string): never => {
	throw new Error(`invalid ${path}: expected ${expected}`);
};

const asObject = (value: unknown, path: string): Obj =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Obj)
		: fail(path, "an object");

const str = (value: unknown, path: string): string =>
	typeof value === "string" && value.length > 0 ? value : fail(path, "a non-empty string");

const num = (value: unknown, path: string): number =>
	typeof value === "number" && Number.isFinite(value) ? value : fail(path, "a number");

const nonNegative = (value: unknown, path: string): number => {
	const n = num(value, path);
	return n >= 0 ? n : fail(path, "a number >= 0");
};

const count = (value: unknown, path: string): number => {
	const n = nonNegative(value, path);
	return Number.isInteger(n) ? n : fail(path, "a non-negative integer");
};

const fraction = (value: unknown, path: string): number => {
	const n = num(value, path);
	return n >= 0 && n <= 1 ? n : fail(path, "a number in [0, 1]");
};

const bool = (value: unknown, path: string): boolean =>
	typeof value === "boolean" ? value : fail(path, "a boolean");

export const oneOf = <T extends string>(values: readonly T[], value: unknown, path: string): T =>
	values.find(v => v === value) ?? fail(path, `one of ${values.join(", ")}`);

const array = (value: unknown, path: string): unknown[] =>
	Array.isArray(value) ? value : fail(path, "an array");

const parseJson = (text: string, what: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`invalid ${what}: not valid JSON`);
	}
};

const toRunFile = (input: unknown): RunFile => {
	const o = asObject(input, "run file");
	return {
		targetUrl: str(o["targetUrl"], "targetUrl"),
		orgId: str(o["orgId"], "orgId"),
		token: str(o["token"], "token"),
	};
};

const toLevel = (input: unknown, path: string): LevelResult => {
	const o = asObject(input, path);
	return {
		rate: count(o["rate"], `${path}.rate`),
		tps: nonNegative(o["tps"], `${path}.tps`),
		createP99Ms: nonNegative(o["createP99Ms"], `${path}.createP99Ms`),
		dropped: count(o["dropped"], `${path}.dropped`),
	};
};

const toResultsFile = (input: unknown): ResultsFile => {
	const o = asObject(input, "results file");
	return {
		// LOADTEST_LABEL has no default, so an unlabelled run legitimately writes "".
		label: typeof o["label"] === "string" ? o["label"] : fail("label", "a string"),
		profile: oneOf(PROFILES, o["profile"], "profile"),
		scenario: oneOf(SCENARIOS, o["scenario"], "scenario"),
		orgId: str(o["orgId"], "orgId"),
		ledgerId: str(o["ledgerId"], "ledgerId"),
		accountIds: array(o["accountIds"], "accountIds").map((id, i) => str(id, `accountIds[${i}]`)),
		confirmedCreates: count(o["confirmedCreates"], "confirmedCreates"),
		uncertainCreates: count(o["uncertainCreates"], "uncertainCreates"),
		levels: array(o["levels"], "levels").map((l, i) => toLevel(l, `levels[${i}]`)),
		unexpectedRate: fraction(o["unexpectedRate"], "unexpectedRate"),
		count5xx: count(o["count5xx"], "count5xx"),
		replay409: count(o["replay409"], "replay409"),
		lock409: count(o["lock409"], "lock409"),
		thresholdsPassed: bool(o["thresholdsPassed"], "thresholdsPassed"),
	};
};

/** Parse file contents; throws an Error naming the offending field. */
export const parseRunFile = (text: string): RunFile => toRunFile(parseJson(text, "run file"));

/** Validates before writing so NaN/Infinity cannot silently become null. */
export const serializeRunFile = (file: RunFile): string =>
	JSON.stringify(toRunFile(file), undefined, 2);

/** Parse file contents; throws an Error naming the offending field. */
export const parseResultsFile = (text: string): ResultsFile =>
	toResultsFile(parseJson(text, "results file"));

/** Validates before writing so NaN/Infinity cannot silently become null. */
export const serializeResultsFile = (file: ResultsFile): string =>
	JSON.stringify(toResultsFile(file), undefined, 2);
