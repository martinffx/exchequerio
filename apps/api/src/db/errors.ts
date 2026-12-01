import { Cause } from "effect";

const unavailableCodes = new Set([
	"57P01",
	"57P02",
	"57P03",
	"53300",
	"ECONNREFUSED",
	"ECONNRESET",
	"ENETDOWN",
	"ENETUNREACH",
	"EHOSTDOWN",
	"EHOSTUNREACH",
	"ETIMEDOUT",
	"ENOTFOUND",
	"EAI_AGAIN",
	"EPIPE",
]);

const isRecord = (value: unknown): value is Record<PropertyKey, unknown> =>
	typeof value === "object" && value !== null;

const nestedErrors = (error: Record<PropertyKey, unknown>): readonly unknown[] => {
	const errors: readonly unknown[] = Array.isArray(error.errors)
		? error.errors.map((value: unknown) => value)
		: [];
	if (!Cause.isCause(error)) return errors;
	return [
		...errors,
		...error.reasons.flatMap(reason =>
			Cause.isFailReason(reason) ? [reason.error] : Cause.isDieReason(reason) ? [reason.defect] : []
		),
	];
};

const isPostgresUnavailable = (cause: unknown, seen = new Set<object>()): boolean => {
	if (!isRecord(cause) || seen.has(cause)) return false;
	seen.add(cause);

	if (
		typeof cause.code === "string" &&
		(cause.code.startsWith("08") || unavailableCodes.has(cause.code))
	) {
		return true;
	}
	// The native driver reports a pool acquire timeout and a closed connection as an SqlError whose
	// reason is a ConnectionError; neither carries a SQLSTATE or errno code.
	if (cause._tag === "ConnectionError") return true;
	if (isPostgresUnavailable(cause.cause, seen)) return true;
	return nestedErrors(cause).some(error => isPostgresUnavailable(error, seen));
};

const postgresErrorCode = (cause: unknown, seen = new Set<object>()): string | undefined => {
	if (!isRecord(cause) || seen.has(cause)) return undefined;
	seen.add(cause);

	if (typeof cause.code === "string") return cause.code;
	const causedBy = postgresErrorCode(cause.cause, seen);
	if (causedBy !== undefined) return causedBy;
	for (const error of nestedErrors(cause)) {
		const code = postgresErrorCode(error, seen);
		if (code !== undefined) return code;
	}
	return undefined;
};

const postgresConstraint = (cause: unknown, seen = new Set<object>()): string | undefined => {
	if (!isRecord(cause) || seen.has(cause)) return undefined;
	seen.add(cause);
	if (typeof cause.constraint === "string") return cause.constraint;
	const nested = postgresConstraint(cause.cause, seen);
	if (nested !== undefined) return nested;
	for (const error of nestedErrors(cause)) {
		const constraint = postgresConstraint(error, seen);
		if (constraint !== undefined) return constraint;
	}
	return undefined;
};

export { isPostgresUnavailable, postgresErrorCode, postgresConstraint };
