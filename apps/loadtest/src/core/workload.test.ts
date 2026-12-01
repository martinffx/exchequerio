import { describe, expect, it } from "vitest";

import { nextAction, REPLAY_WINDOW_MS, type Action, type VuState } from "./workload.ts";
import type { Scenario } from "./files.ts";

// Tiny seeded PRNG so the draws are deterministic.
const mulberry32 = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = seed;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const NOW = 1_000_000_000;

const full: VuState = {
	confirmedKeys: [
		{ key: "k1", confirmedAtMs: NOW - 1000 },
		{ key: "k2", confirmedAtMs: NOW - 5000 },
		{ key: "k3", confirmedAtMs: NOW },
	],
	nowMs: NOW,
	ownTransactionIds: ["t1", "t2"],
	coldAccountIds: ["c1", "c2", "c3", "c4"],
	hotAccountIds: ["h1", "h2"],
};

const draw = (scenario: Scenario, state: VuState, n = 10_000, seed = 42): Action[] => {
	const random = mulberry32(seed);
	return Array.from({ length: n }, () => nextAction(random, scenario, state));
};

const pairOf = (a: Action) =>
	a.kind === "create" || a.kind === "replay-pair" ? a.pair : undefined;

describe("nextAction", () => {
	it("draws about 80% creates and 20% reads", () => {
		const actions = draw("mixed", full);
		const reads = actions.filter(a => a.kind === "read").length / actions.length;
		expect(reads).toBeGreaterThan(0.18);
		expect(reads).toBeLessThan(0.22);
	});

	it("replays about 2% of creates, split evenly", () => {
		const actions = draw("mixed", full);
		const creates = actions.filter(a => a.kind !== "read");
		const seq = actions.filter(a => a.kind === "replay-seq").length;
		const pair = actions.filter(a => a.kind === "replay-pair").length;
		const rate = (seq + pair) / creates.length;
		expect(rate).toBeGreaterThan(0.015);
		expect(rate).toBeLessThan(0.025);
		expect(seq / (seq + pair)).toBeGreaterThan(0.4);
		expect(seq / (seq + pair)).toBeLessThan(0.6);
	});

	it("always picks two distinct accounts", () => {
		for (const scenario of ["mixed", "hot"] as const) {
			for (const a of draw(scenario, full)) {
				const pair = pairOf(a);
				if (pair) expect(pair.debit).not.toBe(pair.credit);
			}
		}
	});

	it("mixed uses only cold accounts and varies direction", () => {
		const pairs = draw("mixed", full).flatMap(a => pairOf(a) ?? []);
		expect(pairs.every(p => full.coldAccountIds.includes(p.debit))).toBe(true);
		expect(pairs.every(p => full.coldAccountIds.includes(p.credit))).toBe(true);
		expect(pairs.some(p => p.debit === "c1")).toBe(true);
		expect(pairs.some(p => p.credit === "c1")).toBe(true);
	});

	it("hot always includes a hot account", () => {
		const pairs = draw("hot", full).flatMap(a => pairOf(a) ?? []);
		expect(pairs.length).toBeGreaterThan(0);
		for (const p of pairs) {
			expect(full.hotAccountIds.includes(p.debit) || full.hotAccountIds.includes(p.credit)).toBe(true);
		}
	});

	it("falls back to create, not replay-pair, when no key is confirmed", () => {
		const actions = draw("mixed", { ...full, confirmedKeys: [] });
		const creates = actions.filter(a => a.kind !== "read");
		const pair = actions.filter(a => a.kind === "replay-pair").length;
		expect(actions.some(a => a.kind === "replay-seq")).toBe(false);
		// Only the replay-pair half remains (~1% of creates); the seq half became plain creates.
		expect(pair / creates.length).toBeGreaterThan(0.005);
		expect(pair / creates.length).toBeLessThan(0.015);
	});

	it("never replays keys outside the replay window", () => {
		const stale = { key: "old", confirmedAtMs: NOW - REPLAY_WINDOW_MS };
		const state = { ...full, confirmedKeys: [...full.confirmedKeys, stale] };
		const keys = draw("mixed", state).flatMap(a => (a.kind === "replay-seq" ? a.key : []));
		expect(keys.length).toBeGreaterThan(0);
		expect(keys).not.toContain("old");
	});

	it("falls back to create when only stale keys exist", () => {
		const stale = [{ key: "old", confirmedAtMs: NOW - REPLAY_WINDOW_MS - 1 }];
		const actions = draw("mixed", { ...full, confirmedKeys: stale });
		const creates = actions.filter(a => a.kind !== "read");
		const pair = actions.filter(a => a.kind === "replay-pair").length;
		expect(actions.some(a => a.kind === "replay-seq")).toBe(false);
		expect(pair / creates.length).toBeGreaterThan(0.005);
		expect(pair / creates.length).toBeLessThan(0.015);
	});

	it("never reads when the VU has created nothing", () => {
		const actions = draw("mixed", { ...full, ownTransactionIds: [] });
		expect(actions.some(a => a.kind === "read")).toBe(false);
	});

	it("reads and replays only ids the VU owns", () => {
		for (const a of draw("mixed", full)) {
			if (a.kind === "read") expect(full.ownTransactionIds).toContain(a.transactionId);
			if (a.kind === "replay-seq") expect(full.confirmedKeys.map(k => k.key)).toContain(a.key);
		}
	});
});
