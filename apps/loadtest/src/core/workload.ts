// Decides the next workload action for a VU. Pure: randomness is injected and the caller (k6
// client) owns key/uuid generation and request bodies.

import type { Scenario } from "./files.ts";

/** The API keeps an idempotency record for 15 minutes; replay only keys comfortably inside that. */
export const REPLAY_WINDOW_MS = 10 * 60 * 1000;

export interface ConfirmedKey {
	key: string;
	confirmedAtMs: number;
}

export interface VuState {
	/**
	 * Idempotency keys whose original create completed; the client keeps key -> request body.
	 * Entries older than REPLAY_WINDOW_MS are never replayed, so the client may prune them to
	 * bound memory.
	 */
	confirmedKeys: readonly ConfirmedKey[];
	/** Current time in ms, on the same clock as `confirmedAtMs`. */
	nowMs: number;
	/** Transaction ids this VU created. */
	ownTransactionIds: readonly string[];
	coldAccountIds: readonly string[];
	hotAccountIds: readonly string[];
}

export interface AccountPair {
	debit: string;
	credit: string;
}

export type Action =
	| { kind: "create"; pair: AccountPair }
	/** Send the same new key twice at once; the caller generates the key. */
	| { kind: "replay-pair"; pair: AccountPair }
	/** Replay the original request stored under this confirmed key. */
	| { kind: "replay-seq"; key: string }
	| { kind: "read"; transactionId: string };

const CREATE_SHARE = 0.8;
const REPLAY_SHARE = 0.02;

const pick = <T>(random: () => number, items: readonly T[]): T => {
	const item = items[Math.floor(random() * items.length)];
	if (item === undefined) throw new Error("cannot pick from an empty list");
	return item;
};

const ordered = (random: () => number, a: string, b: string): AccountPair =>
	random() < 0.5 ? { debit: a, credit: b } : { debit: b, credit: a };

const pickPair = (random: () => number, scenario: Scenario, state: VuState): AccountPair => {
	if (scenario === "hot") {
		return ordered(random, pick(random, state.hotAccountIds), pick(random, state.coldAccountIds));
	}
	const cold = state.coldAccountIds;
	if (cold.length < 2) throw new Error("mixed scenario needs at least two cold accounts");
	const i = Math.floor(random() * cold.length);
	let j = Math.floor(random() * (cold.length - 1));
	if (j >= i) j += 1;
	return ordered(random, cold[i] as string, cold[j] as string);
};

export const nextAction = (random: () => number, scenario: Scenario, state: VuState): Action => {
	if (random() >= CREATE_SHARE && state.ownTransactionIds.length > 0) {
		return { kind: "read", transactionId: pick(random, state.ownTransactionIds) };
	}
	if (random() < REPLAY_SHARE) {
		if (random() < 0.5) {
			const recent = state.confirmedKeys.filter(k => state.nowMs - k.confirmedAtMs < REPLAY_WINDOW_MS);
			if (recent.length > 0) {
				return { kind: "replay-seq", key: pick(random, recent).key };
			}
		} else {
			return { kind: "replay-pair", pair: pickPair(random, scenario, state) };
		}
	}
	return { kind: "create", pair: pickPair(random, scenario, state) };
};
