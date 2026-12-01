// HTTP and metrics edge for k6: sends requests, classifies responses with the core, and records
// custom metrics. Lifecycle wiring lives in main.ts; decisions live in src/core.
//
// Outcome tagging: k6 cannot tag a built-in http_req_* sample after the response is known, so the
// classified `outcome` (and `op`) are tags on the custom metrics (`unexpected`, `server_errors`,
// `confirmed_creates`, ...) instead. The http requests themselves carry only the `op` tag.

import http from "k6/http";
import type { RefinedResponse } from "k6/http";
import { Counter, Rate } from "k6/metrics";
import { classify, settleKey } from "../core/classify.ts";
import type { Attempt, Outcome } from "../core/classify.ts";
import type { RunFile, Scenario } from "../core/files.ts";
import { nextAction, REPLAY_WINDOW_MS } from "../core/workload.ts";
import type { AccountPair, ConfirmedKey } from "../core/workload.ts";

export const unexpected = new Rate("unexpected");
export const serverErrors = new Counter("server_errors");
export const confirmedCreates = new Counter("confirmed_creates");
export const uncertainCreates = new Counter("uncertain_creates");
export const replay409 = new Counter("replay_409");
export const lock409 = new Counter("lock_409");

/** Created in setup() and handed to every VU and to handleSummary. */
export interface SeedData {
	ledgerId: string;
	assetId: string;
	coldAccountIds: string[];
	hotAccountIds: string[];
}

const MAX_OWN_TRANSACTIONS = 1000;
const MAX_ORIGINALS = 100;
// Shorter than the 30s gracefulStop so an in-flight request ends as status 0 (uncertain) rather
// than outliving the scenario and going uncounted.
const REQUEST_TIMEOUT = "20s";
const SEED_BATCH = 20;

type Op = "create" | "read" | "replay";
type Res = RefinedResponse<"text">;

const hex = (n: number): string => Math.floor(Math.random() * n).toString(16);

const uuidV4 = (): string => {
	let out = "";
	for (let i = 0; i < 36; i++) {
		if (i === 8 || i === 13 || i === 18 || i === 23) out += "-";
		else if (i === 14) out += "4";
		else if (i === 19) out += (8 + Math.floor(Math.random() * 4)).toString(16);
		else out += hex(16);
	}
	return out;
};

const headerOf = (res: Res, name: string): string | undefined => {
	const lower = name.toLowerCase();
	for (const key of Object.keys(res.headers)) {
		if (key.toLowerCase() === lower) return res.headers[key];
	}
	return undefined;
};

const headers = (run: RunFile, extra: Record<string, string> = {}): Record<string, string> => ({
	authorization: `Bearer ${run.token}`,
	"content-type": "application/json",
	...extra,
});

interface Tx {
	id: string;
	/** Sorted entry ids joined with commas, for set comparison. */
	entries: string;
}

const parseTx = (res: Res): Tx | undefined => {
	try {
		const body = res.json() as { id?: unknown; ledgerEntries?: { id?: unknown }[] } | null;
		if (!body || typeof body.id !== "string" || !Array.isArray(body.ledgerEntries)) return undefined;
		const ids: string[] = [];
		for (const entry of body.ledgerEntries) {
			if (typeof entry?.id !== "string") return undefined;
			ids.push(entry.id);
		}
		return { id: body.id, entries: ids.sort().join(",") };
	} catch {
		return undefined;
	}
};

const record = (op: Op, outcome: Outcome, bad: boolean): void => {
	const tags = { op, outcome };
	unexpected.add(outcome === "unexpected" || outcome === "transport" || bad, tags);
	if (outcome === "5xx") serverErrors.add(1, tags);
	if (outcome === "replay-409") replay409.add(1, tags);
	if (outcome === "lock-409") lock409.add(1, tags);
};

const settle = (attempts: Attempt[]): void => {
	const settlement = settleKey(attempts);
	if (settlement === "confirmed") confirmedCreates.add(1);
	else if (settlement === "uncertain") uncertainCreates.add(1);
};

const bodyText = (res: Res): string => (typeof res.body === "string" ? res.body : "");

const attemptOf = (res: Res): Attempt => ({
	status: res.status,
	hasRetryAfter: headerOf(res, "retry-after") !== undefined,
});

const post = (run: RunFile, path: string, body: unknown, what: string): { id: string } => {
	const res = http.post(`${run.targetUrl}/api${path}`, JSON.stringify(body), {
		headers: headers(run),
		tags: { op: "seed" },
	});
	if (res.status !== 201) throw new Error(`seed ${what} failed: ${res.status} ${bodyText(res)}`);
	return res.json() as { id: string };
};

/** Seeds an Asset, a Ledger, `cold` cold accounts and 2 hot accounts. Throws on any non-201. */
export const seed = (run: RunFile, cold: number): SeedData => {
	const asset = post(
		run,
		"/assets/",
		{ code: `LT${Date.now()}`, name: "Loadtest asset", minorUnitExponent: 0 },
		"asset"
	);
	const ledger = post(run, "/ledgers/", { name: `loadtest-${Date.now()}` }, "ledger");
	const total = cold + 2;
	const ids: string[] = [];
	for (let start = 0; start < total; start += SEED_BATCH) {
		const requests = [];
		for (let i = start; i < Math.min(start + SEED_BATCH, total); i++) {
			requests.push({
				method: "POST" as const,
				url: `${run.targetUrl}/api/ledgers/${ledger.id}/accounts/`,
				body: JSON.stringify({
					name: i < cold ? `cold-${i}` : `hot-${i - cold}`,
					normalBalance: "debit",
					assetId: asset.id,
				}),
				params: { headers: headers(run), tags: { op: "seed" } },
			});
		}
		for (const res of http.batch(requests)) {
			if (res.status !== 201) throw new Error(`seed account failed: ${res.status} ${bodyText(res)}`);
			ids.push((res.json() as { id: string }).id);
		}
	}
	return {
		ledgerId: ledger.id,
		assetId: asset.id,
		coldAccountIds: ids.slice(0, cold),
		hotAccountIds: ids.slice(cold),
	};
};

interface Original {
	body: string;
	tx: Tx;
}

/** Per-VU workload driver. k6 gives each VU its own runtime, so this state is never shared. */
export const createVu = (run: RunFile, data: SeedData, scenario: Scenario) => {
	const originals = new Map<string, Original>();
	// Insertion order is time order, so `confirmed` is oldest-first and mirrors `originals`.
	const confirmed: ConfirmedKey[] = [];
	const ownTransactionIds: string[] = [];
	const url = `${run.targetUrl}/api/ledgers/${data.ledgerId}/transactions/`;

	const bodyFor = (key: string, pair: AccountPair): string =>
		JSON.stringify({
			status: "posted",
			metadata: { loadtestKey: key },
			ledgerEntries: [
				{ accountId: pair.debit, direction: "debit", amount: "1", assetId: data.assetId },
				{ accountId: pair.credit, direction: "credit", amount: "1", assetId: data.assetId },
			],
		});

	const send = (key: string, body: string, op: Op) => ({
		method: "POST" as const,
		url,
		body,
		params: {
			headers: headers(run, { "idempotency-key": key }),
			tags: { op },
			timeout: REQUEST_TIMEOUT,
		},
	});

	const remember = (key: string, body: string, tx: Tx, nowMs: number): void => {
		originals.set(key, { body, tx });
		confirmed.push({ key, confirmedAtMs: nowMs });
		if (confirmed.length > MAX_ORIGINALS) {
			const oldest = confirmed.shift();
			if (oldest) originals.delete(oldest.key);
		}
		ownTransactionIds.push(tx.id);
		if (ownTransactionIds.length > MAX_OWN_TRANSACTIONS) ownTransactionIds.shift();
	};

	const create = (pair: AccountPair): void => {
		const key = uuidV4();
		const body = bodyFor(key, pair);
		const req = send(key, body, "create");
		const res = http.post(req.url, req.body, req.params);
		const outcome = classify(res.status, attemptOf(res).hasRetryAfter, "create");
		const tx = res.status === 201 ? parseTx(res) : undefined;
		record("create", outcome, outcome === "ok" && (res.status !== 201 || !tx));
		settle([attemptOf(res)]);
		if (tx) remember(key, body, tx, Date.now());
	};

	const replayPair = (pair: AccountPair): void => {
		const key = uuidV4();
		const body = bodyFor(key, pair);
		const [a, b] = http.batch([send(key, body, "replay"), send(key, body, "replay")]);
		if (!a || !b) throw new Error("batch returned fewer responses than requests");
		const txs = [a, b].map(r => (r.status === 201 ? parseTx(r) : undefined));
		const mismatch =
			txs[0] !== undefined &&
			txs[1] !== undefined &&
			(txs[0].id !== txs[1].id || txs[0].entries !== txs[1].entries);
		for (const [i, res] of [a, b].entries()) {
			const outcome = classify(res.status, attemptOf(res).hasRetryAfter, "replay-pair");
			const badBody = outcome === "ok" && (res.status !== 201 || !txs[i]);
			record("replay", outcome, badBody || mismatch);
		}
		settle([attemptOf(a), attemptOf(b)]);
		const tx = txs[0] ?? txs[1];
		if (tx) remember(key, body, tx, Date.now());
	};

	const replaySeq = (key: string): void => {
		const original = originals.get(key);
		if (!original) return;
		const req = send(key, original.body, "replay");
		const res = http.post(req.url, req.body, req.params);
		const outcome = classify(res.status, attemptOf(res).hasRetryAfter, "replay-seq");
		const tx = res.status === 201 ? parseTx(res) : undefined;
		const bad =
			outcome === "ok" &&
			(res.status !== 201 || !tx || tx.id !== original.tx.id || tx.entries !== original.tx.entries);
		record("replay", outcome, bad);
	};

	const read = (transactionId: string): void => {
		const res = http.get(`${url}${transactionId}`, {
			headers: headers(run),
			tags: { op: "read" },
			timeout: REQUEST_TIMEOUT,
		});
		record("read", classify(res.status, attemptOf(res).hasRetryAfter, "read"), false);
	};

	const prune = (nowMs: number): void => {
		for (let first = confirmed[0]; first && nowMs - first.confirmedAtMs >= REPLAY_WINDOW_MS;) {
			originals.delete(first.key);
			confirmed.shift();
			first = confirmed[0];
		}
	};

	return (): void => {
		const nowMs = Date.now();
		prune(nowMs);
		const action = nextAction(Math.random, scenario, {
			confirmedKeys: confirmed,
			nowMs,
			ownTransactionIds,
			coldAccountIds: data.coldAccountIds,
			hotAccountIds: data.hotAccountIds,
		});
		switch (action.kind) {
			case "create":
				return create(action.pair);
			case "replay-pair":
				return replayPair(action.pair);
			case "replay-seq":
				return replaySeq(action.key);
			case "read":
				return read(action.transactionId);
		}
	};
};
