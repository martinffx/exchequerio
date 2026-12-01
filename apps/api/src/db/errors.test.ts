import { SqlError } from "effect/sql";
import { describe, expect, it } from "vitest";
import { isPostgresUnavailable } from "./errors";

const { ConnectionError, UniqueViolation } = SqlError;

describe("isPostgresUnavailable", () => {
	it("recognises the native driver's pool timeout and closed connection", () => {
		for (const message of [
			"PgPool: Timed out waiting for a pooled connection",
			"PgConnection: Connection closed",
		]) {
			const error = new SqlError.SqlError({
				reason: new ConnectionError({ cause: new Error(message), message }),
			});
			expect(isPostgresUnavailable(error)).toBe(true);
		}
	});

	it("recognises connection-class SQLSTATE and socket error codes", () => {
		expect(isPostgresUnavailable(Object.assign(new Error("down"), { code: "08006" }))).toBe(true);
		expect(isPostgresUnavailable(Object.assign(new Error("down"), { code: "ECONNREFUSED" }))).toBe(
			true
		);
	});

	it("does not treat other SQL failures as unavailability", () => {
		const error = new SqlError.SqlError({
			reason: new UniqueViolation({
				cause: new Error("duplicate key"),
				message: "duplicate",
				constraint: "assets_code_key",
			}),
		});
		expect(isPostgresUnavailable(error)).toBe(false);
	});
});
