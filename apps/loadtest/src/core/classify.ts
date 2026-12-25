// Response classification and idempotency-key settlement shared by k6 (goja) and Node.
// Dependency-free so it runs in every runtime.

export type RequestContext = "create" | "read" | "replay-seq" | "replay-pair";

export type Outcome = "ok" | "replay-409" | "lock-409" | "transport" | "unexpected" | "5xx";

/** One request's result for an idempotency key. Status 0 means no response (transport failure). */
export interface Attempt {
	status: number;
	hasRetryAfter: boolean;
}

/** confirmed: a 201 landed. uncertain: the create may still commit. none: nothing was created. */
export type KeySettlement = "confirmed" | "uncertain" | "none";

/**
 * Every API 409 has problem type CONFLICT, so retry-after is the only discriminator: only the
 * pending-replay 409 sets it. A lock 409 rolls back and releases the claim, and can only occur
 * on a create (create, replay-pair); a retry-less 409 in replay-seq or read is unexpected.
 */
export const classify = (
	status: number,
	hasRetryAfter: boolean,
	context: RequestContext
): Outcome => {
	if (status === 0) return "transport";
	if (status >= 200 && status < 300) return "ok";
	if (status >= 500) return "5xx";
	if (status === 409) {
		if (!hasRetryAfter)
			return context === "create" || context === "replay-pair" ? "lock-409" : "unexpected";
		return context === "replay-pair" ? "replay-409" : "unexpected";
	}
	return "unexpected";
};

/**
 * A pending 409 does not release the claim, so the original may still commit. Hence the count
 * invariant is a range: confirmed <= actual <= confirmed + uncertain.
 */
export const settleKey = (attempts: readonly Attempt[]): KeySettlement => {
	if (attempts.some(a => a.status === 201)) return "confirmed";
	const mayCommit = attempts.some(
		a => a.status === 0 || a.status >= 500 || (a.status === 409 && a.hasRetryAfter)
	);
	return mayCommit ? "uncertain" : "none";
};

/** A created Ledger Transaction as the suite compares it: id plus sorted entry ids joined with commas. */
export interface Tx {
	id: string;
	entries: string;
}

/** False only when both are present and differ: two responses for one key disagree. */
export const sameTx = (a: Tx | undefined, b: Tx | undefined): boolean =>
	a === undefined || b === undefined || (a.id === b.id && a.entries === b.entries);

/**
 * An "ok" outcome that is still wrong: not a 201, an unparseable body, or (for a replay) a body
 * that differs from the original. Non-ok outcomes are counted by classify instead.
 */
export const isBadOk = (
	outcome: Outcome,
	status: number,
	tx: Tx | undefined,
	expected?: Tx
): boolean =>
	outcome === "ok" &&
	(status !== 201 || tx === undefined || (expected !== undefined && !sameTx(tx, expected)));
