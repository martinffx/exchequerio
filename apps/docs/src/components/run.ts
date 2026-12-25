// Acme's agent run, shared by the counting table and the worked account on the home page.
export const purchased = 10_000;

export const steps = [
	{ label: "10,000 bought", spend: 10_000, held: 0, used: 0 },
	{ label: "800 held", spend: 9200, held: 800, used: 0 },
	{ label: "640 used", spend: 9360, held: 0, used: 640 },
] as const;

export const rows = ["spend", "held", "used"] as const;
export const values = [1000, 100, 10] as const;

for (const { label, spend, held, used } of steps) {
	if (spend + held + used !== purchased)
		throw new Error(`Agent run: "${label}" does not total ${purchased}`);
}

type Asset = "CREDIT" | "USD";
type Entry = { account: string; id: string; direction: "debit" | "credit" };
type Pair = { asset: Asset; amount: number; entries: [Entry, Entry] };

const debit = (account: string, id: string): Entry => ({ account, id, direction: "debit" });
const credit = (account: string, id: string): Entry => ({ account, id, direction: "credit" });
const [, { held }, { used }] = steps;

const spend = (amount: number): Pair[] => [
	{
		asset: "CREDIT",
		amount,
		entries: [debit("Credits, Acme", "$ACME_ID"), credit("Credits Consumed", "$CONSUMED_ID")],
	},
	{
		// Acme paid 100.00 USD for 10,000 credits, so one credit is one cent.
		asset: "USD",
		amount,
		entries: [
			debit("Unearned Revenue, Acme", "$ACME_UNEARNED_ID"),
			credit("Usage Revenue", "$USAGE_REV_ID"),
		],
	},
];

const purchase: Pair[] = [
	{
		asset: "USD",
		amount: purchased,
		entries: [
			debit("Operating Cash", "$CASH_ID"),
			credit("Unearned Revenue, Acme", "$ACME_UNEARNED_ID"),
		],
	},
	{
		asset: "CREDIT",
		amount: purchased,
		entries: [
			debit("Purchased Credits Issued", "$PURCHASED_ISSUED_ID"),
			credit("Credits, Acme", "$ACME_ID"),
		],
	},
];

/** The finished run: what was used, what it earned and what the model cost. */
export const finished: Pair[] = [
	...spend(used),
	{
		asset: "USD",
		amount: 210,
		entries: [
			debit("Model Costs", "$MODEL_COSTS_ID"),
			credit("Owed to Model Provider", "$PROVIDER_ID"),
		],
	},
];

const body = (fields: string[], pairs: Pair[]) => {
	const lines = pairs.flatMap(({ asset, amount, entries }) =>
		entries.map(
			({ id, direction }) =>
				`    { "accountId": "${id}", "direction": "${direction}", "amount": "${amount}", "assetCode": "${asset}" }`
		)
	);
	return `{
${fields.map(field => `  ${field},`).join("\n")}
  "ledgerEntries": [
${lines.join(",\n")}
  ]
}`;
};
const transactions = "/api/ledgers/$LEDGER_ID/transactions/";

/** The calls that bring the Ledger to each step. */
export const calls = [
	[
		`POST ${transactions}
Idempotency-Key: $PURCHASE_KEY

${body(['"status": "posted"', '"description": "Purchase of 10000 credits"'], purchase)}`,
	],
	[
		`POST ${transactions}
Idempotency-Key: $HOLD_KEY

${body(['"status": "pending"', '"description": "Hold for agent run 7301"'], spend(held))}`,
	],
	[
		`PUT ${transactions}$HOLD_ID
Idempotency-Key: $UPDATE_KEY

${body(['"description": "Agent run 7301"'], finished)}`,
		`POST ${transactions}$HOLD_ID/post
Idempotency-Key: $POST_KEY`,
	],
];

const line = (name: string, debits: number) => ({
	name,
	credits: purchased,
	debits,
	amount: purchased - debits,
});

/** Acme's Credits Account at each step, as the API returns it. */
export const balances = steps.map(step => {
	const all = step.used + step.held;
	return [line("Available", all), line("Pending", all), line("Posted", step.used)];
});

for (const [i, step] of steps.entries()) {
	if (balances[i][0].amount !== step.spend)
		throw new Error(`Agent run: "${step.label}" has the wrong Available Balance`);
}
