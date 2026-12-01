import { describe, expect, it } from "vitest";
import { buildOptions } from "./profiles.ts";

const rateOf = (options: ReturnType<typeof buildOptions>) =>
	Object.values(options.options.scenarios).map(s => s.rate);

describe("buildOptions defaults", () => {
	it("defaults to the smoke profile and mixed scenario", () => {
		const options = buildOptions({});
		expect(options.profile).toBe("smoke");
		expect(options.scenario).toBe("mixed");
		expect(buildOptions({ profile: "", scenario: "" })).toEqual(options);
	});

	it("smoke is one short low level", () => {
		const options = buildOptions({ profile: "smoke" });
		expect(options.options.scenarios).toEqual({
			level_0_5: {
				executor: "constant-arrival-rate",
				rate: 5,
				timeUnit: "1s",
				duration: "30s",
				preAllocatedVUs: 5,
				maxVUs: 20,
				gracefulStop: "30s",
				startTime: "0s",
			},
		});
	});

	it("sweep steps through five levels held 5 minutes", () => {
		const options = buildOptions({ profile: "sweep" });
		expect(rateOf(options)).toEqual([25, 50, 100, 200, 400]);
		expect(Object.keys(options.options.scenarios)).toEqual([
			"level_0_25",
			"level_1_50",
			"level_2_100",
			"level_3_200",
			"level_4_400",
		]);
		expect(Object.values(options.options.scenarios).map(s => s.duration)).toEqual(
			Array(5).fill("300s")
		);
		expect(options.options.scenarios["level_4_400"]).toMatchObject({
			preAllocatedVUs: 100,
			maxVUs: 800,
		});
	});

	it("autoscale steps through five higher levels", () => {
		const options = buildOptions({ profile: "autoscale" });
		expect(rateOf(options)).toEqual([100, 200, 400, 800, 1600]);
	});
});

describe("buildOptions rates", () => {
	it("LOADTEST_RATES replaces the levels and keeps the hold", () => {
		const options = buildOptions({ profile: "sweep", rates: "10, 20,30" });
		expect(rateOf(options)).toEqual([10, 20, 30]);
		expect(Object.values(options.options.scenarios).map(s => s.duration)).toEqual(
			Array(3).fill("300s")
		);
		expect(options.options.scenarios["level_0_10"]).toMatchObject({ preAllocatedVUs: 5, maxVUs: 20 });
	});

	it.each(["0", "-5", "1.5", "abc", "10,,20", "10,x", "1e3"])("rejects rates %j", rates => {
		expect(() => buildOptions({ rates })).toThrow(/rates/);
	});
});

describe("buildOptions validation", () => {
	it("rejects an unknown profile", () => {
		expect(() => buildOptions({ profile: "burst" })).toThrow(/profile/);
	});

	it("rejects an unknown scenario", () => {
		expect(() => buildOptions({ scenario: "cold" })).toThrow(/scenario/);
	});
});

describe("buildOptions chaining", () => {
	it("chains levels by startTime with a gap for gracefulStop", () => {
		const options = buildOptions({ profile: "sweep" });
		expect(Object.values(options.options.scenarios).map(s => s.startTime)).toEqual([
			"0s",
			"330s",
			"660s",
			"990s",
			"1320s",
		]);
	});
});

describe("buildOptions thresholds", () => {
	it("mixed has global thresholds, tracking and a create p99 per level", () => {
		const options = buildOptions({ profile: "sweep", scenario: "mixed", rates: "25,50" });
		expect(options.options.thresholds).toEqual({
			unexpected: ["rate<0.001"],
			server_errors: ["count==0"],
			"dropped_iterations{scenario:level_0_25}": ["count>=0"],
			"confirmed_creates{scenario:level_0_25}": ["count>=0"],
			"dropped_iterations{scenario:level_1_50}": ["count>=0"],
			"confirmed_creates{scenario:level_1_50}": ["count>=0"],
			"http_req_duration{op:create,scenario:level_0_25}": ["p(99)<500"],
			"http_req_duration{op:create,scenario:level_1_50}": ["p(99)<500"],
		});
	});

	it("hot has tracking thresholds but no p99 SLO threshold", () => {
		const options = buildOptions({ profile: "sweep", scenario: "hot", rates: "25,50" });
		const { thresholds } = options.options;
		expect(thresholds).toEqual({
			unexpected: ["rate<0.001"],
			server_errors: ["count==0"],
			"dropped_iterations{scenario:level_0_25}": ["count>=0"],
			"confirmed_creates{scenario:level_0_25}": ["count>=0"],
			"dropped_iterations{scenario:level_1_50}": ["count>=0"],
			"confirmed_creates{scenario:level_1_50}": ["count>=0"],
			"http_req_duration{op:create,scenario:level_0_25}": ["max>=0"],
			"http_req_duration{op:create,scenario:level_1_50}": ["max>=0"],
		});
		expect(
			Object.values(thresholds)
				.flat()
				.some(t => t.startsWith("p(99)"))
		).toBe(false);
	});
});

describe("buildOptions shape", () => {
	it("returns k6 options separately from profile and scenario with trend stats", () => {
		const built = buildOptions({});
		expect(Object.keys(built).sort()).toEqual(["options", "profile", "scenario"]);
		expect(built.options.summaryTrendStats).toEqual([
			"avg",
			"min",
			"med",
			"max",
			"p(90)",
			"p(95)",
			"p(99)",
			"count",
		]);
	});
});
