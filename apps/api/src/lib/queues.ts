import { Context, Effect, Fiber, Layer, Tracer } from "effect";
import { Redis } from "effect/persistence";
import { RedisJobStore } from "effect-mq/redis";
import { Redis as IoRedis, type RedisOptions } from "ioredis";

/**
 * Traces a Valkey command as a client span only under an existing parent span.
 * effect-mq runs parentless poll/renew/stalled loops; spanning them would flood root spans.
 */
export const withValkeySpan = <A, E, R>(
	command: string,
	effect: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
	Effect.suspend(() => {
		const fiber = Fiber.getCurrent();
		if (fiber === undefined || Context.getOrUndefined(fiber.context, Tracer.ParentSpan) === undefined)
			return effect;
		const operation = command.toUpperCase();
		return Effect.withSpan(effect, `valkey.${operation}`, {
			kind: "client",
			attributes: { "db.system.name": "valkey", "db.operation.name": operation },
		});
	});

const sendWith =
	(connection: IoRedis) =>
	<A = unknown>(command: string, ...args: ReadonlyArray<string>) =>
		withValkeySpan(
			command,
			Effect.tryPromise({
				try: () => connection.call(command, ...args) as Promise<A>,
				catch: cause => new Redis.RedisError({ cause }),
			})
		);

/** Builds the Effect Redis layer over ioredis; `overrides` are merged over the default options. */
export const makeRedisLayer = (valkeyUrl: string, overrides: RedisOptions = {}) =>
	Layer.effect(
		Redis.Redis,
		Effect.gen(function* () {
			const client = yield* Effect.acquireRelease(
				Effect.sync(() => {
					const connection = new IoRedis(valkeyUrl, {
						maxRetriesPerRequest: 1,
						connectTimeout: 5000,
						commandTimeout: 5000,
						...overrides,
					});
					// Commands surface typed failures; avoid ioredis logging connection credentials.
					connection.on("error", () => undefined);
					return connection;
				}),
				connection => Effect.sync(() => connection.disconnect())
			);
			return yield* Redis.make({
				send: sendWith(client),
				// Dedicated connections behind `reserve`; closing one fails its in-flight command.
				connect: Effect.sync(() => {
					const connection = client.duplicate();
					connection.on("error", () => undefined);
					return { send: sendWith(connection), close: Effect.sync(() => connection.disconnect()) };
				}),
				subscribe: (channel, onMessage) =>
					Effect.gen(function* () {
						const subscriber = yield* Effect.acquireRelease(
							Effect.sync(() => {
								const connection = client.duplicate();
								connection.on("error", () => undefined);
								return connection;
							}),
							connection => Effect.sync(() => connection.disconnect())
						);
						// ioredis reconnects and restores subscriptions; effect-mq supplies polling fallback.
						subscriber.on("message", (channel, message) => onMessage({ channel, message }));
						yield* Effect.tryPromise({
							try: () => subscriber.subscribe(channel),
							catch: cause => new Redis.RedisError({ cause }),
						});
						return Effect.never;
					}),
			});
		})
	);

export const makeJobStore = (valkeyUrl: string, options: RedisJobStore.RedisJobStoreOptions) =>
	RedisJobStore.layer(options).pipe(Layer.provide(makeRedisLayer(valkeyUrl)));
