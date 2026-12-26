export type Line = { account: string; amount: number };
type Asset = "CREDIT" | "USD";

const sum = (lines: Line[]) => lines.reduce((total, { amount }) => total + amount, 0);

/** The Debits and Credits of one Asset. Fails the build if they do not balance. */
export const sheet = (asset: Asset, debits: Line[], credits: Line[]) => {
	const total = sum(debits);
	if (total !== sum(credits)) throw new Error(`${asset} does not balance`);
	return { asset, debits, credits, total };
};

/** An amount in minor units, as a reader expects to see it. */
export const show = (asset: Asset, amount: number) =>
	asset === "USD" ? (amount / 100).toFixed(2) : amount.toLocaleString("en");
