// Builds the k6 `options` (scenarios and thresholds) from the profile, rate and scenario inputs.
// Pure and dependency-free; k6 option types are declared locally because the core project has no k6 types.

import { PROFILES, SCENARIOS } from "./files.ts";
import type { Profile, Scenario } from "./files.ts";

export interface LevelScenario {
	executor: "constant-arrival-rate";
	rate: number;
	timeUnit: "1s";
	duration: string;
	preAllocatedVUs: number;
	maxVUs: number;
	gracefulStop: string;
	startTime: string;
}

export interface LoadtestOptions {
	profile: Profile;
	scenario: Scenario;
	options: K6Options;
}

export interface K6Options {
	scenarios: Record<string, LevelScenario>;
	thresholds: Record<string, string[]>;
	summaryTrendStats: string[];
}

export interface ProfileInput {
	profile?: string | undefined;
	rates?: string | undefined;
	scenario?: string | undefined;
}

interface ProfileSpec {
	rates: readonly number[];
	holdSeconds: number;
}

const GRACEFUL_STOP_SECONDS = 30;

const SPECS: Record<Profile, ProfileSpec> = {
	smoke: { rates: [5], holdSeconds: 30 },
	sweep: { rates: [25, 50, 100, 200, 400], holdSeconds: 300 },
	autoscale: { rates: [100, 200, 400, 800, 1600], holdSeconds: 300 },
};

const oneOf = <T extends string>(values: readonly T[], value: string, what: string): T =>
	values.find(v => v === value) ??
	(() => {
		throw new Error(`invalid ${what}: expected one of ${values.join(", ")}`);
	})();

const parseRates = (text: string): number[] =>
	text.split(",").map(part => {
		const trimmed = part.trim();
		if (!/^[1-9]\d*$/.test(trimmed)) {
			throw new Error(`invalid rates: expected comma-separated positive integers, got "${text}"`);
		}
		return Number(trimmed);
	});

const level = (index: number, rate: number, holdSeconds: number): [string, LevelScenario] => [
	`level_${index}_${rate}`,
	{
		executor: "constant-arrival-rate",
		rate,
		timeUnit: "1s",
		duration: `${holdSeconds}s`,
		preAllocatedVUs: Math.max(Math.ceil(rate / 4), 5),
		maxVUs: Math.max(rate * 2, 20),
		gracefulStop: `${GRACEFUL_STOP_SECONDS}s`,
		startTime: `${index * (holdSeconds + GRACEFUL_STOP_SECONDS)}s`,
	},
];

export const buildOptions = (input: ProfileInput): LoadtestOptions => {
	const profile = oneOf(PROFILES, input.profile || "smoke", "profile");
	const scenario = oneOf(SCENARIOS, input.scenario || "mixed", "scenario");
	const spec = SPECS[profile];
	const rates = input.rates ? parseRates(input.rates) : spec.rates;

	const levels = rates.map((rate, i) => level(i, rate, spec.holdSeconds));
	const thresholds: Record<string, string[]> = {
		unexpected: ["rate<0.001"],
		server_errors: ["count==0"],
	};
	// Tracking thresholds make k6 report per-level submetrics for handleSummary; hot has no SLO.
	for (const [name] of levels) {
		thresholds[`dropped_iterations{scenario:${name}}`] = ["count>=0"];
		thresholds[`confirmed_creates{scenario:${name}}`] = ["count>=0"];
		thresholds[`http_req_duration{op:create,scenario:${name}}`] =
			scenario === "mixed" ? ["p(99)<500"] : ["max>=0"];
	}

	return {
		profile,
		scenario,
		options: {
			scenarios: Object.fromEntries(levels),
			thresholds,
			summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)", "count"],
		},
	};
};
