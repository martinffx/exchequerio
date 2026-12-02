import { Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiSchema, OpenApi } from "effect/http-api";
import {
	BadRequestError,
	ConflictError,
	ContentTooLargeError,
	ForbiddenError,
	type HttpError,
	type HttpErrorOptions,
	InternalServerError,
	NotFoundError,
	retryAfterHeaders,
	ServiceUnavailableError,
	TooManyRequestsError,
	UnauthorizedError,
} from "./errors";

/** RFC 9457 media type of every problem response, declared in OpenAPI and set at runtime. */
const problemMediaType = "application/problem+json";

/** Component name and realistic example content of each problem type, as documented in OpenAPI. */
const problemDocs = {
	BAD_REQUEST: {
		identifier: "BadRequestProblem",
		title: "Bad Request",
		detail: "Expected a string matching the pattern ^lgr_[0-9a-z]{26}$ at ledgerId",
	},
	UNAUTHORIZED: {
		identifier: "UnauthorizedProblem",
		title: "Unauthorized",
		detail: "Missing or invalid bearer token",
	},
	FORBIDDEN: {
		identifier: "ForbiddenProblem",
		title: "Forbidden",
		detail: "The token does not grant access to this Organization",
	},
	NOT_FOUND: {
		identifier: "NotFoundProblem",
		title: "Not Found",
		detail: "Ledger not found",
	},
	CONFLICT: {
		identifier: "ConflictProblem",
		title: "Conflict",
		detail: "The request conflicts with the current state of the resource",
	},
	CONTENT_TOO_LARGE: {
		identifier: "ContentTooLargeProblem",
		title: "Content Too Large",
		detail: "The request body exceeds the maximum size",
	},
	TOO_MANY_REQUESTS: {
		identifier: "TooManyRequestsProblem",
		title: "Too Many Requests",
		detail: "Rate limit exceeded; retry after the interval in the Retry-After header",
	},
	INTERNAL_SERVER_ERROR: {
		identifier: "InternalServerErrorProblem",
		title: "Internal Server Error",
		detail: "An unexpected error occurred",
	},
	SERVICE_UNAVAILABLE: {
		identifier: "ServiceUnavailableProblem",
		title: "Service Unavailable",
		detail: "The service is temporarily unable to handle the request",
	},
} as const;

/**
 * Effect schemas for the HttpApi path: each encodes its error class to the problem-detail
 * body plus an optional `retry-after` header. `instance` and `traceId` are minted at
 * encode time, as `toProblemDetail` does. The body has no `_tag`.
 */
const problemBody = <TypeName extends keyof typeof problemDocs, Status extends number>(
	type: TypeName,
	status: Status
) =>
	Schema.Struct({
		type: Schema.Literal(type),
		status: Schema.Literal(status),
		title: Schema.String.annotate({
			description: "A short, human-readable summary of the problem type.",
		}),
		detail: Schema.String.annotate({
			description: "A human-readable explanation of this occurrence.",
		}),
		instance: Schema.String.annotate({
			description: "A URI reference identifying this occurrence of the problem.",
		}),
		traceId: Schema.String.annotate({
			description: "The trace ID to quote when contacting support.",
		}),
		retryable: Schema.optionalKey(
			Schema.Boolean.annotate({ description: "Whether repeating the request may succeed." })
		),
	})
		.annotate({
			identifier: problemDocs[type].identifier,
			description: "An RFC 9457 problem detail.",
			examples: [
				{
					type,
					status,
					title: problemDocs[type].title,
					detail: problemDocs[type].detail,
					instance: "/instance/3f6c1d0e-8a52-4f0b-9d41-7c2e5b9a1f64",
					traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
					...(type === "SERVICE_UNAVAILABLE" || type === "TOO_MANY_REQUESTS" ? { retryable: true } : {}),
				},
			],
		})
		.pipe(HttpApiSchema.status(status), HttpApiSchema.asJson({ contentType: problemMediaType }));

const encodeProblem = <
	Self extends Schema.Top & { readonly Type: HttpError },
	TypeName extends Self["Type"]["type"] & keyof typeof problemDocs,
	Status extends Self["Type"]["statusCode"],
>(
	schema: Self,
	type: TypeName,
	status: Status,
	create: (message: string, options: HttpErrorOptions) => Self["Type"]
) =>
	schema.pipe(
		HttpApiSchema.encodeToWithHeaders(
			{
				body: problemBody(type, status),
				headers: { "retry-after": Schema.optionalKey(Schema.Int) },
			},
			{
				decode: ({ body, headers }) =>
					create(body.detail, {
						retryable: body.retryable,
						retryAfterSeconds: headers["retry-after"],
					}),
				encode: error => {
					const { retryable, ...problem } = error.toProblemDetail();
					return {
						// `type` and `status` are the literals the schema declares; the class states the same values.
						body: {
							...problem,
							type,
							status,
							...(retryable === undefined ? {} : { retryable }),
						},
						headers: retryAfterHeaders(error),
					};
				},
			}
		)
	);

const BadRequestApiError = encodeProblem(
	BadRequestError,
	"BAD_REQUEST",
	400,
	(m, o) => new BadRequestError(m, o)
);
const UnauthorizedApiError = encodeProblem(
	UnauthorizedError,
	"UNAUTHORIZED",
	401,
	(m, o) => new UnauthorizedError(m, o)
);
const ForbiddenApiError = encodeProblem(
	ForbiddenError,
	"FORBIDDEN",
	403,
	(m, o) => new ForbiddenError(m, o)
);
const NotFoundApiError = encodeProblem(
	NotFoundError,
	"NOT_FOUND",
	404,
	(m, o) => new NotFoundError(m, o)
);
const ConflictApiError = encodeProblem(
	ConflictError,
	"CONFLICT",
	409,
	(m, o) => new ConflictError(m, o)
);
const ContentTooLargeApiError = encodeProblem(
	ContentTooLargeError,
	"CONTENT_TOO_LARGE",
	413,
	(m, o) => new ContentTooLargeError(m, o)
);
const TooManyRequestsApiError = encodeProblem(
	TooManyRequestsError,
	"TOO_MANY_REQUESTS",
	429,
	(m, o) => new TooManyRequestsError(m, o)
);
const InternalServerApiError = encodeProblem(
	InternalServerError,
	"INTERNAL_SERVER_ERROR",
	500,
	(m, o) => new InternalServerError(m, o)
);
const ServiceUnavailableApiError = encodeProblem(
	ServiceUnavailableError,
	"SERVICE_UNAVAILABLE",
	503,
	(m, o) => new ServiceUnavailableError(m, o)
);

// Collection paths end with `/` because that is the published OpenAPI path key; routing ignores trailing
// slashes. Authentication adds the 401 at the API level; it is declared per route to match the contract.
const commonErrors = [
	BadRequestApiError,
	UnauthorizedApiError,
	ForbiddenApiError,
	InternalServerApiError,
	ServiceUnavailableApiError,
] as const;

/**
 * Common errors plus an explicit per-route 429. The `RateLimit` middleware declares 429 on every
 * operation, so every group advertises it; these groups also state it on each route.
 */
const throttledErrors = [
	BadRequestApiError,
	UnauthorizedApiError,
	ForbiddenApiError,
	TooManyRequestsApiError,
	InternalServerApiError,
	ServiceUnavailableApiError,
] as const;

/** Operations that take a payload also declare the 413 the edge renders for a body over the limit. */
const payloadErrors = [ContentTooLargeApiError, ...commonErrors] as const;
const throttledPayloadErrors = [ContentTooLargeApiError, ...throttledErrors] as const;

/** Renders an HttpError as an RFC 9457 problem response, with retry-after when the error carries one. */
const problemResponse = (error: HttpError) =>
	HttpServerResponse.jsonUnsafe(error.toProblemDetail(), {
		status: error.statusCode,
		contentType: problemMediaType,
		headers: Object.fromEntries(
			Object.entries(retryAfterHeaders(error)).map(([name, seconds]) => [name, String(seconds)])
		),
	});

const operation = (identifier: string, summary: string, description?: string) =>
	OpenApi.annotations(
		description === undefined ? { identifier, summary } : { identifier, summary, description }
	);

/** An operation whose description repeats its summary. */
const describedOperation = (identifier: string, summary: string) =>
	operation(identifier, summary, summary);

export {
	BadRequestApiError,
	commonErrors,
	ConflictApiError,
	ContentTooLargeApiError,
	describedOperation,
	ForbiddenApiError,
	InternalServerApiError,
	NotFoundApiError,
	operation,
	payloadErrors,
	problemBody,
	problemMediaType,
	problemResponse,
	ServiceUnavailableApiError,
	throttledErrors,
	throttledPayloadErrors,
	TooManyRequestsApiError,
	UnauthorizedApiError,
};
