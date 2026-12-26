import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, it, vi } from "vitest";
import { sample, shedLoad } from "@/lib/LoadShedding";

const MB = 1024 * 1024;
const GB = 1024 * MB;
const calm = { heapUsed: 100 * MB, rss: 200 * MB };
const nsFor = (delayMs: number, resolutionMs = 10) => (delayMs + resolutionMs) * 1e6;

describe("sample", () => {
	it.each([
		["delay just under", nsFor(999), calm, false],
		["delay just over", nsFor(1001), calm, true],
		["heap just under", nsFor(0), { ...calm, heapUsed: 500 * MB }, false],
		["heap just over", nsFor(0), { ...calm, heapUsed: 500 * MB + 1 }, true],
		["rss just under", nsFor(0), { ...calm, rss: GB }, false],
		["rss just over", nsFor(0), { ...calm, rss: GB + 1 }, true],
	])("%s", (_name, meanNs, memory, expected) => {
		expect(sample(meanNs, 10, memory)).toBe(expected);
	});

	it("treats a NaN histogram mean as overloaded", () => {
		expect(sample(Number.NaN, 10, calm)).toBe(true);
	});

	it("subtracts the resolution from the mean before comparing", () => {
		// mean 1005 ms with 10 ms resolution is 995 ms of delay
		expect(sample(1005 * 1e6, 10, calm)).toBe(false);
		expect(sample(1005 * 1e6, 0, calm)).toBe(true);
	});
});

const run = (overloaded: boolean) => {
	const handled = HttpServerResponse.text("ok", { status: 201 });
	const handler = vi.fn(() => Effect.succeed(handled));
	const response = Effect.runPromise(shedLoad(Effect.succeed(overloaded))(Effect.suspend(handler)));
	return { handled, handler, response };
};

describe("shedLoad", () => {
	it("answers 503 without running the handler when overloaded", async () => {
		const { handler, response } = run(true);
		const res = await response;
		expect(res.status).toBe(503);
		expect(res.headers["retry-after"]).toBe("50");
		expect(handler).not.toHaveBeenCalled();
	});

	it("renders a retryable SERVICE_UNAVAILABLE problem when overloaded", async () => {
		const res = await run(true).response;
		const body: unknown = JSON.parse(await HttpServerResponse.toWeb(res).text());
		expect(body).toMatchObject({ type: "SERVICE_UNAVAILABLE", retryable: true });
	});

	it("renders the shed 503 as application/problem+json", async () => {
		const res = await run(true).response;
		expect(res.headers["content-type"]).toContain("application/problem+json");
		expect(res.headers["retry-after"]).toBe("50");
	});

	it("returns the handler's response unchanged when not overloaded", async () => {
		const { handled, handler, response } = run(false);
		const res = await response;
		expect(res).toBe(handled);
		expect(handler).toHaveBeenCalledOnce();
	});
});
