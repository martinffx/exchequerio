import { describe, expect, it } from "vitest";

import { classify, settleKey } from "./classify.ts";

describe("classify", () => {
	it("treats 201 as ok", () => {
		expect(classify(201, false, "create")).toBe("ok");
	});

	it("treats other 2xx as ok", () => {
		expect(classify(200, false, "replay-seq")).toBe("ok");
	});

	it("treats a 409 with retry-after in replay-pair as replay-409", () => {
		expect(classify(409, true, "replay-pair")).toBe("replay-409");
	});

	it("treats a 409 with retry-after in create as unexpected", () => {
		expect(classify(409, true, "create")).toBe("unexpected");
	});

	it("treats a 409 with retry-after in replay-seq as unexpected", () => {
		expect(classify(409, true, "replay-seq")).toBe("unexpected");
	});

	it("treats a 409 with retry-after in read as unexpected", () => {
		expect(classify(409, true, "read")).toBe("unexpected");
	});

	it("treats a 409 without retry-after in replay-pair as lock-409", () => {
		expect(classify(409, false, "replay-pair")).toBe("lock-409");
	});

	it("treats a 409 without retry-after in create as lock-409", () => {
		expect(classify(409, false, "create")).toBe("lock-409");
	});

	it("treats a 409 without retry-after in replay-seq as unexpected", () => {
		expect(classify(409, false, "replay-seq")).toBe("unexpected");
	});

	it("treats a 409 without retry-after in read as unexpected", () => {
		expect(classify(409, false, "read")).toBe("unexpected");
	});

	it("treats 503 as 5xx", () => {
		expect(classify(503, false, "create")).toBe("5xx");
	});

	it("treats status 0 as transport", () => {
		expect(classify(0, false, "create")).toBe("transport");
	});

	it.each([400, 422, 429])("treats %i as unexpected", status => {
		expect(classify(status, false, "create")).toBe("unexpected");
	});
});

describe("settleKey", () => {
	it("is confirmed when any attempt returned 201", () => {
		expect(
			settleKey([
				{ status: 0, hasRetryAfter: false },
				{ status: 201, hasRetryAfter: false },
			])
		).toBe("confirmed");
	});

	it.each([
		["status 0", { status: 0, hasRetryAfter: false }],
		["5xx", { status: 503, hasRetryAfter: false }],
		["pending 409", { status: 409, hasRetryAfter: true }],
	])("is uncertain for %s without a 201", (_name, outcome) => {
		expect(settleKey([{ status: 400, hasRetryAfter: false }, outcome])).toBe("uncertain");
	});

	it("is none for lock 409s and client errors only", () => {
		expect(
			settleKey([
				{ status: 409, hasRetryAfter: false },
				{ status: 422, hasRetryAfter: false },
			])
		).toBe("none");
	});

	it("is none with no attempts", () => {
		expect(settleKey([])).toBe("none");
	});
});
