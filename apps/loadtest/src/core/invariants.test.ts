import { describe, expect, it } from "vitest";
import { checkInvariants, type InvariantInput, type Totals } from "./invariants.ts";

type Mutable = InvariantInput & {
	apiBalances: Map<string, Totals>;
	entrySums: Map<string, Totals>;
	keyTransactions: Map<string, string[]>;
};

const clean = (): Mutable => ({
	apiBalances: new Map([
		["acc-a", { debits: 100n, credits: 0n }],
		["acc-b", { debits: 0n, credits: 100n }],
	]),
	entrySums: new Map([
		["acc-a", { debits: 100n, credits: 0n }],
		["acc-b", { debits: 0n, credits: 100n }],
	]),
	keyTransactions: new Map([
		["k1", ["t1"]],
		["k2", ["t2"]],
	]),
	missingKeyCount: 0,
	count: { confirmed: 2, uncertain: 0, actual: 2 },
});

describe("checkInvariants", () => {
	it("returns no violations for a clean run", () => {
		expect(checkInvariants(clean())).toEqual([]);
	});

	it("reports account-mismatch per mismatching field", () => {
		const input = clean();
		input.apiBalances.set("acc-a", { debits: 90n, credits: 5n });
		expect(checkInvariants(input)).toEqual([
			{
				kind: "account-mismatch",
				accountId: "acc-a",
				balanceType: "posted",
				field: "debits",
				expected: 100n,
				actual: 90n,
			},
			{
				kind: "account-mismatch",
				accountId: "acc-a",
				balanceType: "posted",
				field: "credits",
				expected: 0n,
				actual: 5n,
			},
		]);
	});

	it("treats an account missing on one side as zero", () => {
		const input = clean();
		input.apiBalances.delete("acc-b");
		input.apiBalances.set("acc-0", { debits: 7n, credits: 0n });
		const violations = checkInvariants(input);
		expect(violations.map(v => (v.kind === "account-mismatch" ? v.accountId : v.kind))).toEqual([
			"acc-0",
			"acc-b",
		]);
		expect(violations[1]).toMatchObject({ field: "credits", expected: 100n, actual: 0n });
	});

	it("reports unbalanced-ledger when debits differ from credits", () => {
		const input = clean();
		input.entrySums.set("acc-b", { debits: 0n, credits: 99n });
		input.apiBalances.set("acc-b", { debits: 0n, credits: 99n });
		expect(checkInvariants(input)).toEqual([
			{ kind: "unbalanced-ledger", debits: 100n, credits: 99n },
		]);
	});

	it("reports duplicate-key for a key on two transactions, sorted by key", () => {
		const input = clean();
		input.keyTransactions.set("k2", ["t2", "t3"]);
		input.keyTransactions.set("k1", ["t1", "t4"]);
		input.count.confirmed = 4;
		input.count.actual = 4;
		expect(checkInvariants(input)).toEqual([
			{ kind: "duplicate-key", key: "k1", transactionIds: ["t1", "t4"] },
			{ kind: "duplicate-key", key: "k2", transactionIds: ["t2", "t3"] },
		]);
	});

	it("reports missing-key when transactions lack a key", () => {
		expect(checkInvariants({ ...clean(), missingKeyCount: 3 })).toEqual([
			{ kind: "missing-key", count: 3 },
		]);
	});

	it("reports count-mismatch when actual is below confirmed", () => {
		const input = { ...clean(), count: { confirmed: 2, uncertain: 1, actual: 1 } };
		expect(checkInvariants(input)).toEqual([{ kind: "count-mismatch", min: 2, max: 3, actual: 1 }]);
	});

	it("reports count-mismatch when actual exceeds confirmed + uncertain", () => {
		const input = { ...clean(), count: { confirmed: 2, uncertain: 1, actual: 4 } };
		expect(checkInvariants(input)).toEqual([{ kind: "count-mismatch", min: 2, max: 3, actual: 4 }]);
	});

	it("accepts actual anywhere within the range", () => {
		for (const actual of [2, 3]) {
			const input = { ...clean(), count: { confirmed: 2, uncertain: 1, actual } };
			expect(checkInvariants(input)).toEqual([]);
		}
	});
});
