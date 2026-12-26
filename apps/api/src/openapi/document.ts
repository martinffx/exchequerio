import { OpenApi } from "effect/http-api";
import { LedgerApi } from "@/api";

/** The API contract as committed in `apps/api/openapi.json`: 2-space JSON with a trailing newline. */
const openApiDocument = (): string =>
	`${JSON.stringify(OpenApi.fromApi(LedgerApi), undefined, 2)}\n`;

export { openApiDocument };
