import { describe, expect, it } from "vitest";
import { retryDelayMs } from "./retry.ts";

describe("retryDelayMs", () => {
	// oxlint-disable-next-line unicorn/no-null -- Headers.get returns null for a missing header.
	it.each([null, "", "soon", "Wed, 21 Oct 2026 07:28:00 GMT", "Infinity", "0", "-5"])(
		"waits 1 s for a retry-after of %j",
		header => {
			expect(retryDelayMs(header)).toBe(1000);
		}
	);

	it("waits the retry-after seconds, including the API's load-shedding 50 s", () => {
		expect(retryDelayMs("2")).toBe(2000);
		expect(retryDelayMs("50")).toBe(50_000);
	});

	it("caps the wait at 60 s", () => {
		expect(retryDelayMs("60")).toBe(60_000);
		expect(retryDelayMs("3600")).toBe(60_000);
	});
});
