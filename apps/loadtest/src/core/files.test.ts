import { describe, expect, it } from "vitest";
import {
	parseResultsFile,
	parseRunFile,
	serializeResultsFile,
	serializeRunFile,
	type ResultsFile,
	type RunFile,
} from "./files.ts";

const run: RunFile = {
	targetUrl: "http://localhost:3000",
	orgId: "org_01",
	token: "jwt.token.value",
};

const results: ResultsFile = {
	label: "baseline",
	profile: "sweep",
	scenario: "mixed",
	orgId: "org_01",
	ledgerId: "lgr_01",
	accountIds: ["lac_01", "lac_02"],
	confirmedCreates: 120,
	uncertainCreates: 2,
	levels: [
		{ rate: 50, tps: 49.5, createP99Ms: 31.2, dropped: 0 },
		{ rate: 100, tps: 97, createP99Ms: 80, dropped: 3 },
	],
	unexpectedRate: 0,
	count5xx: 0,
	replay409: 4,
	lock409: 1,
	thresholdsPassed: true,
};

describe("run file", () => {
	it("round-trips through serialize and parse", () => {
		expect(parseRunFile(serializeRunFile(run))).toEqual(run);
	});

	it("rejects a missing field", () => {
		const { orgId: _orgId, ...rest } = run;
		expect(() => parseRunFile(JSON.stringify(rest))).toThrow(/orgId/);
	});

	it("rejects a wrong field type", () => {
		expect(() => parseRunFile(JSON.stringify({ ...run, orgId: 7 }))).toThrow(/orgId/);
	});

	it("rejects an empty token", () => {
		expect(() => parseRunFile(JSON.stringify({ ...run, token: "" }))).toThrow(/token/);
	});

	it("rejects input that is not JSON", () => {
		expect(() => parseRunFile("not json")).toThrow(/run file/);
	});
});

describe("results file", () => {
	it("round-trips through serialize and parse", () => {
		expect(parseResultsFile(serializeResultsFile(results))).toEqual(results);
	});

	it("rejects a missing field", () => {
		const { ledgerId: _ledgerId, ...rest } = results;
		expect(() => parseResultsFile(JSON.stringify(rest))).toThrow(/ledgerId/);
	});

	it("rejects a missing orgId", () => {
		const { orgId: _orgId, ...rest } = results;
		expect(() => parseResultsFile(JSON.stringify(rest))).toThrow(/orgId/);
	});

	it("rejects a wrong field type", () => {
		expect(() => parseResultsFile(JSON.stringify({ ...results, count5xx: "0" }))).toThrow(/count5xx/);
	});

	it("rejects a malformed level", () => {
		const levels = [{ rate: 50, tps: 49, createP99Ms: "slow", dropped: 0 }];
		expect(() => parseResultsFile(JSON.stringify({ ...results, levels }))).toThrow(
			/levels\[0\]\.createP99Ms/
		);
	});

	it("rejects an unknown profile or scenario", () => {
		expect(() => parseResultsFile(JSON.stringify({ ...results, profile: "soak" }))).toThrow(
			/profile/
		);
		expect(() => parseResultsFile(JSON.stringify({ ...results, scenario: "cold" }))).toThrow(
			/scenario/
		);
	});

	it("accepts an empty label", () => {
		const unlabelled = { ...results, label: "" };
		expect(parseResultsFile(serializeResultsFile(unlabelled))).toEqual(unlabelled);
	});

	it("rejects a negative count and a fractional count", () => {
		expect(() => parseResultsFile(JSON.stringify({ ...results, count5xx: -1 }))).toThrow(/count5xx/);
		expect(() => parseResultsFile(JSON.stringify({ ...results, replay409: 1.5 }))).toThrow(
			/replay409/
		);
	});

	it("rejects unexpectedRate outside [0, 1]", () => {
		expect(() => parseResultsFile(JSON.stringify({ ...results, unexpectedRate: 2 }))).toThrow(
			/unexpectedRate/
		);
	});

	it("throws on serialize when a value is NaN", () => {
		const levels = [{ rate: 50, tps: Number.NaN, createP99Ms: 1, dropped: 0 }];
		expect(() => serializeResultsFile({ ...results, levels })).toThrow(/levels\[0\]\.tps/);
		expect(() => serializeRunFile({ ...run, token: "" })).toThrow(/token/);
	});
});
