// Reads back the run's Ledger and checks its invariants. Exit 0 when clean, 1 on any Violation
// or failure. Usage: tsx src/node/verify.ts [results-file]
import { readdir, readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseResultsFile, parseRunFile } from "../core/files.ts";
import { checkInvariants, type Totals } from "../core/invariants.ts";
import { retryDelayMs } from "../core/retry.ts";

const RUN_FILE = new URL("../../run.json", import.meta.url);
const RESULTS_DIR = new URL("../../results/", import.meta.url);
const PAGE_SIZE = 100;
const MAX_OFFSET = 10_000;
const MAX_RETRIES = 10;
const REQUEST_TIMEOUT_MS = 30_000;
const PROGRESS_EVERY = 1000;
const RETRYABLE = new Set([429, 502, 503, 504]);
const OFFSET_HINT =
	"the target rejects list offsets over 10,000; apply prerequisite 2 (remove the offset maximum in apps/api/src/lib/ListQuery.ts) to verify runs larger than ~10,100 Ledger Transactions";

const die = (message: string): never => {
	console.error(message);
	process.exit(1);
};

const concurrencyEnv = process.env["LOADTEST_VERIFY_CONCURRENCY"];
const CONCURRENCY = Number(concurrencyEnv ?? 32);
if (!Number.isInteger(CONCURRENCY) || CONCURRENCY <= 0) {
	die(
		`LOADTEST_VERIFY_CONCURRENCY must be a positive integer, got ${JSON.stringify(concurrencyEnv)}`
	);
}

const run = parseRunFile(await readFile(RUN_FILE, "utf8"));

const resultsPath = async (): Promise<string> => {
	const arg = process.argv[2];
	if (arg) return arg;
	const names = (await readdir(RESULTS_DIR)).filter(n => n.endsWith(".json")).sort();
	const newest = names.at(-1);
	if (!newest) return die("no results file in results/");
	const path = fileURLToPath(new URL(newest, RESULTS_DIR));
	// k6 exits 0 without writing a file when handleSummary throws, so an older file means a failed run.
	if ((await stat(path)).mtimeMs < (await stat(RUN_FILE)).mtimeMs) {
		return die(
			`stale results: ${newest} is older than run.json; either the last k6 run wrote no results file or token ran since`
		);
	}
	return path;
};

const results = parseResultsFile(await readFile(await resultsPath(), "utf8"));
if (results.orgId !== run.orgId) {
	die(
		`results belong to Organization ${results.orgId} but run.json is for ${run.orgId}; run.json was replaced by a later token`
	);
}

const base = `${run.targetUrl}/api/ledgers/${results.ledgerId}`;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
// stderr only: stdout carries the verdict.
const progress = (message: string) => console.error(`verify: ${message}`);

/**
 * GET retrying transport errors, including the request timeout, and 429/502/503/504 (waiting per
 * retryDelayMs). Other non-2xx is returned to the caller. Exhausted retries or a non-JSON 2xx body
 * fail the run.
 */
const getJson = async (
	url: string,
	phase: "list" | "transaction" | "account"
): Promise<{ status: number; body: unknown }> => {
	for (let attempt = 0; ; attempt++) {
		let response: Response;
		let text: string;
		try {
			response = await fetch(url, {
				headers: { authorization: `Bearer ${run.token}` },
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			text = await response.text();
		} catch (error) {
			const cause = error instanceof Error && error.cause ? String(error.cause as string) : "";
			if (attempt < MAX_RETRIES) {
				// oxlint-disable-next-line unicorn/no-null -- No response, so no retry-after header.
				const delay = retryDelayMs(null);
				// Not the error message: fetch can quote a rejected header, token included.
				const reason = cause || (error instanceof Error ? error.name : "transport error");
				progress(`retrying ${phase} in ${delay / 1000} s: ${reason}`);
				await sleep(delay);
				continue;
			}
			return die(
				`GET ${url} (${phase}) failed after ${MAX_RETRIES} retries: ${String(error)}${cause && ` (${cause})`}`
			);
		}
		if (response.ok) {
			try {
				return { status: response.status, body: JSON.parse(text) as unknown };
			} catch {
				return die(`GET ${url} (${phase}): ${response.status} response was not JSON`);
			}
		}
		if (RETRYABLE.has(response.status)) {
			if (attempt >= MAX_RETRIES) {
				return die(`GET ${url} (${phase}) still ${response.status} after ${MAX_RETRIES} retries`);
			}
			const delay = retryDelayMs(response.headers.get("retry-after"));
			progress(`retrying ${phase} in ${delay / 1000} s: ${response.status}`);
			await sleep(delay);
			continue;
		}
		return { status: response.status, body: text };
	}
};

const getOk = async (url: string, phase: "transaction" | "account"): Promise<unknown> => {
	const { status, body } = await getJson(url, phase);
	return status >= 200 && status < 300
		? body
		: die(`GET ${url} (${phase}) failed: ${status} ${String(body)}`);
};

const AMOUNT = /^[1-9]\d*$/;
const BALANCE = /^(0|-?[1-9]\d*)$/;
const parseBig = (value: unknown, pattern: RegExp, what: string): bigint =>
	typeof value === "string" && pattern.test(value)
		? BigInt(value)
		: die(`${what}: invalid value ${JSON.stringify(value)}`);

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** Runs `fn` over `items` with at most `limit` in flight. */
const pool = async <T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>) => {
	let next = 0;
	const worker = async () => {
		while (next < items.length) await fn(items[next++] as T);
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
};

/** Reads every run account's Posted Balance. */
const readPostedBalances = async (): Promise<Map<string, Totals>> => {
	const balancesByAccount = new Map<string, Totals>();
	await pool(results.accountIds, CONCURRENCY, async accountId => {
		const account = await getOk(`${base}/accounts/${accountId}`, "account");
		const balances = isRecord(account) ? account["balances"] : undefined;
		const posted = Array.isArray(balances)
			? (balances as unknown[]).find(b => isRecord(b) && b["balanceType"] === "posted")
			: undefined;
		if (!isRecord(posted)) return die(`account ${accountId} has no posted balance`);
		balancesByAccount.set(accountId, {
			debits: parseBig(posted["debits"], BALANCE, `account ${accountId} posted debits`),
			credits: parseBig(posted["credits"], BALANCE, `account ${accountId} posted credits`),
		});
	});
	return balancesByAccount;
};

// 0. Snapshot balances: a create k6 gave up on can still commit while verify reads.
progress("reading balances before");
const balancesBefore = await readPostedBalances();

// 1. Page the list: dedupe ids, collect keys.
const keyTransactions = new Map<string, string[]>();
const seen = new Set<string>();
let missingKeyCount = 0;
let nextListReport = PROGRESS_EVERY;
progress("listing transactions");
for (let offset = 0; ; offset += PAGE_SIZE) {
	const url = `${base}/transactions/?limit=${PAGE_SIZE}&offset=${offset}`;
	const { status, body } = await getJson(url, "list");
	if (status === 400 && offset > MAX_OFFSET) die(`${OFFSET_HINT} (400 at offset ${offset})`);
	if (status < 200 || status >= 300) die(`GET ${url} failed: ${status} ${String(body)}`);
	if (!Array.isArray(body)) die(`GET ${url}: expected an array`);
	const page = body as unknown[];
	for (const item of page) {
		if (!isRecord(item) || typeof item["id"] !== "string") die(`GET ${url}: item without id`);
		const id = (item as { id: string }).id;
		if (seen.has(id)) continue;
		seen.add(id);
		const metadata = (item as Record<string, unknown>)["metadata"];
		const key = isRecord(metadata) ? metadata["loadtestKey"] : undefined;
		if (typeof key === "string") {
			const ids = keyTransactions.get(key);
			if (ids) ids.push(id);
			else keyTransactions.set(key, [id]);
		} else {
			missingKeyCount++;
		}
	}
	if (seen.size >= nextListReport) {
		progress(`listed ${seen.size} transactions`);
		nextListReport += PROGRESS_EVERY;
	}
	if (page.length < PAGE_SIZE) break;
}

// 2. Fetch each transaction and fold its Ledger Entries.
const entrySums = new Map<string, Totals>();
let fetched = 0;
progress(`fetching ${seen.size} transactions`);
await pool([...seen], CONCURRENCY, async id => {
	const tx = await getOk(`${base}/transactions/${id}`, "transaction");
	const entries = isRecord(tx) ? tx["ledgerEntries"] : undefined;
	if (!Array.isArray(entries)) return die(`transaction ${id} has no ledgerEntries`);
	for (const entry of entries as unknown[]) {
		if (!isRecord(entry)) return die(`transaction ${id} has a malformed entry`);
		const accountId = String(entry["accountId"]);
		const amount = parseBig(entry["amount"], AMOUNT, `transaction ${id} entry amount`);
		const direction = entry["direction"];
		if (direction !== "debit" && direction !== "credit") {
			return die(`transaction ${id} has invalid entry direction ${JSON.stringify(direction)}`);
		}
		const sums = entrySums.get(accountId) ?? { debits: 0n, credits: 0n };
		if (direction === "debit") sums.debits += amount;
		else sums.credits += amount;
		entrySums.set(accountId, sums);
	}
	if (++fetched % PROGRESS_EVERY === 0) progress(`fetched ${fetched}/${seen.size} transactions`);
});

// 3. Read the posted balances again; any change means the Ledger moved mid-read.
progress("reading balances after");
const apiBalances = await readPostedBalances();
for (const [accountId, after] of apiBalances) {
	const before = balancesBefore.get(accountId);
	if (before?.debits !== after.debits || before.credits !== after.credits) {
		die("Ledger still changing during verify (a late create committed); re-run verify");
	}
}

const count = {
	confirmed: results.confirmedCreates,
	uncertain: results.uncertainCreates,
	actual: seen.size,
};
const violations = checkInvariants({
	apiBalances,
	entrySums,
	keyTransactions,
	missingKeyCount,
	count,
});

console.log(
	`ledger=${results.ledgerId} transactions=${seen.size} accounts=${results.accountIds.length} confirmed=${count.confirmed} uncertain=${count.uncertain} actual=${count.actual}`
);
for (const v of violations) {
	console.log(
		JSON.stringify(v, (_k, value: unknown) => (typeof value === "bigint" ? value.toString() : value))
	);
}
console.log(violations.length === 0 ? "verify: clean" : `verify: ${violations.length} violations`);
process.exit(violations.length > 0 ? 1 : 0);
