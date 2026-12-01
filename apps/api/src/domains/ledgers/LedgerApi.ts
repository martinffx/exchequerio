import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import {
	commonErrors,
	ConflictApiError,
	NotFoundApiError,
	operation,
	payloadErrors,
} from "@/lib/ApiContract";
import {
	LedgerCreateRequest,
	LedgerIdParameters,
	LedgerListQuery,
	LedgerResponse,
	LedgerUpdateRequest,
} from "./LedgerSchema";

const LedgersApi = HttpApiGroup.make("ledgers")
	.add(
		HttpApiEndpoint.get("list", "/ledgers/", {
			query: LedgerListQuery,
			success: Schema.Array(LedgerResponse),
			error: commonErrors,
		}).annotateMerge(operation("listLedgers", "List Ledgers")),
		HttpApiEndpoint.get("get", "/ledgers/:ledgerId", {
			params: LedgerIdParameters,
			success: LedgerResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(operation("getLedger", "Get a Ledger")),
		HttpApiEndpoint.post("create", "/ledgers/", {
			payload: LedgerCreateRequest,
			success: HttpApiSchema.WithHeaders(LedgerResponse.pipe(HttpApiSchema.status(201)), {
				location: Schema.String,
			}),
			error: [NotFoundApiError, ...payloadErrors],
		}).annotateMerge(operation("createLedger", "Create a Ledger")),
		HttpApiEndpoint.put("update", "/ledgers/:ledgerId", {
			params: LedgerIdParameters,
			payload: LedgerUpdateRequest,
			success: LedgerResponse,
			error: [NotFoundApiError, ...payloadErrors],
		}).annotateMerge(operation("updateLedger", "Replace a Ledger")),
		HttpApiEndpoint.delete("delete", "/ledgers/:ledgerId", {
			params: LedgerIdParameters,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(operation("deleteLedger", "Delete a Ledger"))
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledgers",
			description: "A ledger represents a standard chart of ledger accounts.",
		})
	);

export { LedgersApi };
