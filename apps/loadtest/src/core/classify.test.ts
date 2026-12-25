import { describe, expect, it } from "vitest";

import { classify, isBadOk, sameTx, settleKey } from "./classify.ts";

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

describe("response verdicts", () => {
	const tx = { id: "tx_1", entries: "e1,e2" };

	it("accepts a 201 with a parsed body", () => {
		expect(isBadOk("ok", 201, tx)).toBe(false);
	});

	it("flags a non-201 success on create", () => {
		expect(isBadOk("ok", 200, tx)).toBe(true);
	});

	it("flags an unparseable body", () => {
		expect(isBadOk("ok", 201, undefined)).toBe(true);
	});

	it("flags a replay whose id differs from the original", () => {
		expect(isBadOk("ok", 201, { ...tx, id: "tx_2" }, tx)).toBe(true);
	});

	it("flags a replay whose entry set differs from the original", () => {
		expect(isBadOk("ok", 201, { ...tx, entries: "e1,e3" }, tx)).toBe(true);
	});

	it("accepts a replay matching the original", () => {
		expect(isBadOk("ok", 201, { ...tx }, tx)).toBe(false);
	});

	it("never flags a non-ok outcome", () => {
		expect(isBadOk("lock-409", 409, undefined, tx)).toBe(false);
	});

	it("treats a missing side as no mismatch", () => {
		expect(sameTx(tx, undefined)).toBe(true);
		expect(sameTx(tx, { ...tx, entries: "e9" })).toBe(false);
	});
});
