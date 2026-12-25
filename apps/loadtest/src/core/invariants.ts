// Ledger invariants over folded totals. Node-only: k6 never imports this module.

export interface Totals {
	debits: bigint;
	credits: bigint;
}

export type Violation =
	| {
			kind: "account-mismatch";
			accountId: string;
			balanceType: "posted";
			field: "debits" | "credits";
			expected: bigint;
			actual: bigint;
	  }
	| { kind: "unbalanced-ledger"; debits: bigint; credits: bigint }
	| { kind: "duplicate-key"; key: string; transactionIds: string[] }
	| { kind: "missing-key"; count: number }
	| { kind: "count-mismatch"; min: number; max: number; actual: number };

export interface InvariantInput {
	/** Posted Balance debits and credits per Ledger Account, as the API reports them. */
	apiBalances: ReadonlyMap<string, Totals>;
	/** Sum of each Ledger Account's Ledger Entries. */
	entrySums: ReadonlyMap<string, Totals>;
	/** Idempotency key -> ids of the Ledger Transactions carrying it. */
	keyTransactions: ReadonlyMap<string, readonly string[]>;
	missingKeyCount: number;
	count: { confirmed: number; uncertain: number; actual: number };
}

const ZERO: Totals = { debits: 0n, credits: 0n };
const FIELDS = ["debits", "credits"] as const;

/** An account missing on either side counts as zero there, so the mismatch is still reported. */
export const checkInvariants = (input: InvariantInput): Violation[] => {
	const violations: Violation[] = [];

	const accountIds = [...new Set([...input.apiBalances.keys(), ...input.entrySums.keys()])].sort();
	for (const accountId of accountIds) {
		const api = input.apiBalances.get(accountId) ?? ZERO;
		const entries = input.entrySums.get(accountId) ?? ZERO;
		for (const field of FIELDS) {
			if (api[field] !== entries[field]) {
				violations.push({
					kind: "account-mismatch",
					accountId,
					balanceType: "posted",
					field,
					expected: entries[field],
					actual: api[field],
				});
			}
		}
	}

	let debits = 0n;
	let credits = 0n;
	for (const sums of input.entrySums.values()) {
		debits += sums.debits;
		credits += sums.credits;
	}
	if (debits !== credits) {
		violations.push({ kind: "unbalanced-ledger", debits, credits });
	}

	const keys = [...input.keyTransactions.keys()].sort();
	for (const key of keys) {
		const transactionIds = input.keyTransactions.get(key) ?? [];
		if (transactionIds.length > 1) {
			violations.push({ kind: "duplicate-key", key, transactionIds: [...transactionIds] });
		}
	}

	if (input.missingKeyCount > 0) {
		violations.push({ kind: "missing-key", count: input.missingKeyCount });
	}

	const { confirmed, uncertain, actual } = input.count;
	const max = confirmed + uncertain;
	if (actual < confirmed || actual > max) {
		violations.push({ kind: "count-mismatch", min: confirmed, max, actual });
	}

	return violations;
};
