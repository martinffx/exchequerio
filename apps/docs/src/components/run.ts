// Acme's agent run, shared by the counting table and the worked account on the home page.
export const purchased = 10_000;

export const steps = [
	{ label: "Before", spend: 10_000, held: 0, used: 0 },
	{ label: "800 held", spend: 9200, held: 800, used: 0 },
	{ label: "640 used", spend: 9360, held: 0, used: 640 },
] as const;

export const rows = ["spend", "held", "used"] as const;
export const values = [1000, 100, 10] as const;

for (const { label, spend, held, used } of steps) {
	if (spend + held + used !== purchased)
		throw new Error(`Agent run: "${label}" does not total ${purchased}`);
}
