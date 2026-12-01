import { readFileSync } from "node:fs";
import type { ConnectionOptions } from "node:tls";
import { PgClient } from "@effect/sql-pg";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { Context, Effect, Layer, Redacted } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";
import { schemaRelations } from "./schema";

type EffectDrizzleDatabase = PgDrizzle.EffectPgDatabase<typeof schemaRelations>;

abstract class Database {
	abstract readonly effectDb: EffectDrizzleDatabase;
}

const DatabaseTag = Context.Service<Database>("Database");

type DatabaseOptions = {
	/** Upper bound on pooled connections; defaults to 10. */
	readonly maxConnections?: number;
};

class DatabaseLive extends Database {
	constructor(readonly effectDb: EffectDrizzleDatabase) {
		super();
	}
}

/**
 * The driver ignores `sslrootcert`, `sslcert` and `sslkey` in the URL, so they are read here and passed
 * as explicit TLS options, which override the URL's `sslmode` handling. Without them (or with
 * `sslmode=disable`) nothing is returned and the driver applies `sslmode` itself. As with `pg`,
 * `sslmode=verify-ca` skips the host name check. A missing or unreadable file throws, so startup fails.
 */
const sslOptionsFromUrl = (connectionString: string): ConnectionOptions | undefined => {
	const params = new URL(connectionString).searchParams;
	const files = {
		ca: params.get("sslrootcert"),
		cert: params.get("sslcert"),
		key: params.get("sslkey"),
	};
	const mode = params.get("sslmode");
	if (mode === "disable" || Object.values(files).every(path => path === null)) return undefined;
	return {
		...(files.ca === null ? {} : { ca: readFileSync(files.ca) }),
		...(files.cert === null ? {} : { cert: readFileSync(files.cert) }),
		...(files.key === null ? {} : { key: readFileSync(files.key) }),
		...(mode === "verify-ca" ? { checkServerIdentity: () => undefined } : {}),
	};
};

/**
 * The pool is owned by the layer scope and closes with it. `acquireTimeout` bounds a checkout
 * including opening a new connection, so an unreachable database fails in 2 seconds.
 * @effect/sql-pg decodes timestamptz with its binary codec into a millisecond-precision `Date`, which
 * Drizzle passes through, so no custom type codecs are registered. `prepare: false` keeps statements
 * unnamed, as PgBouncer in transaction mode requires.
 */
const makeDatabaseLive = (connectionString: string, options: DatabaseOptions = {}) =>
	Layer.effect(
		DatabaseTag,
		Effect.gen(function* () {
			const ssl = yield* Effect.try(() => sslOptionsFromUrl(connectionString)).pipe(Effect.orDie);
			const pgClient = yield* PgClient.make({
				url: Redacted.make(connectionString),
				...(ssl === undefined ? {} : { ssl }),
				prepare: false,
				idleTimeout: "10 seconds",
				maxConnections: options.maxConnections ?? 10,
				acquireTimeout: "2 seconds",
			}).pipe(Effect.provide(Reactivity.layer), Effect.orDie);
			const effectDb = yield* PgDrizzle.makeWithDefaults({ relations: schemaRelations }).pipe(
				Effect.provideService(PgClient.PgClient, pgClient),
				Effect.orDie
			);
			return new DatabaseLive(effectDb);
		})
	);

export type { DatabaseOptions, EffectDrizzleDatabase };
export { Database, DatabaseLive, DatabaseTag, makeDatabaseLive, sslOptionsFromUrl };
