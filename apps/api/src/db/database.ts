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
 * The pool is owned by the layer scope and closes with it. `acquireTimeout` bounds a checkout
 * including opening a new connection, so an unreachable database fails in 2 seconds.
 * Drizzle casts timestamp, date and interval columns to text itself, so no custom type codecs are registered.
 */
const makeDatabaseLive = (connectionString: string, options: DatabaseOptions = {}) =>
	Layer.effect(
		DatabaseTag,
		Effect.gen(function* () {
			const pgClient = yield* PgClient.make({
				url: Redacted.make(connectionString),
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
export { Database, DatabaseLive, DatabaseTag, makeDatabaseLive };
