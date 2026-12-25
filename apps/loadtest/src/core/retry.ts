const DEFAULT_DELAY_MS = 1000;
// Above the 50 s the API sends when it sheds load.
const MAX_DELAY_MS = 60_000;

/** Wait before retrying, from a retry-after header in seconds. */
export const retryDelayMs = (header: string | null): number => {
	const seconds = Number(header);
	return Number.isFinite(seconds) && seconds > 0
		? Math.min(seconds * 1000, MAX_DELAY_MS)
		: DEFAULT_DELAY_MS;
};
