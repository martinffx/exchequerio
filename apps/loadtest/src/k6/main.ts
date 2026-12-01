// k6 entry point: reads run.json, builds options from the profile, seeds in setup(), drives the
// workload, and writes the results file and a text summary in handleSummary().

import { parseRunFile, serializeResultsFile } from "../core/files.ts";
import type { LevelResult, ResultsFile } from "../core/files.ts";
import { buildOptions } from "../core/profiles.ts";
import { createVu, seed } from "./client.ts";
import type { SeedData } from "./client.ts";

const input = {
	profile: __ENV["LOADTEST_PROFILE"],
	rates: __ENV["LOADTEST_RATES"],
	scenario: __ENV["LOADTEST_SCENARIO"],
};
const built = buildOptions(input);
// k6 takes ownership of the exported options object and it reads back empty in handleSummary,
// so the level definitions come from a second, untouched copy.
const levelScenarios = buildOptions(input).options.scenarios;
const run = parseRunFile(open("../../run.json"));
const label = __ENV["LOADTEST_LABEL"] ?? "";
const coldAccounts = Number(__ENV["LOADTEST_ACCOUNTS"] || 200);
if (!Number.isInteger(coldAccounts) || coldAccounts < 2) {
	throw new Error(
		`invalid LOADTEST_ACCOUNTS: expected an integer >= 2, got "${__ENV["LOADTEST_ACCOUNTS"]}"`
	);
}

export const options = built.options;

export const setup = (): SeedData => seed(run, coldAccounts);

let step: (() => void) | undefined;

export default function (data: SeedData): void {
	step ??= createVu(run, data, built.scenario);
	step();
}

interface SummaryMetric {
	values?: Record<string, number>;
	thresholds?: Record<string, { ok?: boolean }>;
}

interface SummaryData {
	setup_data?: SeedData;
	metrics: Record<string, SummaryMetric | undefined>;
}

const value = (data: SummaryData, metric: string, stat: string): number =>
	data.metrics[metric]?.values?.[stat] ?? 0;

const seconds = (duration: string): number => Number.parseInt(duration, 10);

const formatText = (r: ResultsFile): string =>
	[
		`loadtest ${r.profile}/${r.scenario}${r.label ? ` (${r.label})` : ""}`,
		`ledger: ${r.ledgerId}  accounts: ${r.accountIds.length}`,
		`confirmed creates: ${r.confirmedCreates}  uncertain creates: ${r.uncertainCreates}`,
		`unexpected rate: ${r.unexpectedRate}  5xx: ${r.count5xx}  replay 409: ${r.replay409}  lock 409: ${r.lock409}`,
		...r.levels.map(
			l =>
				`level ${l.rate}/s: tps ${l.tps.toFixed(1)}  create p99 ${l.createP99Ms.toFixed(1)}ms  dropped ${l.dropped}`
		),
		`thresholds passed: ${r.thresholdsPassed}`,
		"",
	].join("\n");

export function handleSummary(data: SummaryData): Record<string, string> {
	const seeded = data.setup_data;
	if (!seeded)
		throw new Error("setup_data is missing: setup() failed or the summary format changed");

	const levels: LevelResult[] = Object.entries(levelScenarios).map(([name, s]) => {
		const create = `http_req_duration{op:create,scenario:${name}}`;
		return {
			rate: s.rate,
			tps: value(data, `confirmed_creates{scenario:${name}}`, "count") / seconds(s.duration),
			createP99Ms: value(data, create, "p(99)"),
			dropped: value(data, `dropped_iterations{scenario:${name}}`, "count"),
		};
	});

	const results: ResultsFile = {
		label,
		profile: built.profile,
		scenario: built.scenario,
		orgId: run.orgId,
		ledgerId: seeded.ledgerId,
		accountIds: [...seeded.coldAccountIds, ...seeded.hotAccountIds],
		confirmedCreates: value(data, "confirmed_creates", "count"),
		uncertainCreates: value(data, "uncertain_creates", "count"),
		levels,
		unexpectedRate: value(data, "unexpected", "rate"),
		count5xx: value(data, "server_errors", "count"),
		replay409: value(data, "replay_409", "count"),
		lock409: value(data, "lock_409", "count"),
		thresholdsPassed: Object.values(data.metrics).every(m =>
			Object.values(m?.thresholds ?? {}).every(t => t.ok !== false)
		),
	};

	const base = `results/${new Date().toISOString().replace(/[:.]/g, "-")}-${built.profile}-${built.scenario}`;
	const text = formatText(results);
	return {
		[`${base}.json`]: serializeResultsFile(results),
		[`${base}.txt`]: text,
		stdout: text,
	};
}
