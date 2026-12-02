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
	LedgerListResponse,
	LedgerResponse,
	LedgerUpdateRequest,
} from "./LedgerSchema";

const LedgersApi = HttpApiGroup.make("ledgers")
	.add(
		HttpApiEndpoint.get("list", "/ledgers/", {
			query: LedgerListQuery,
			success: LedgerListResponse,
			error: commonErrors,
		}).annotateMerge(
			operation(
				"listLedgers",
				"List Ledgers",
				"Lists the Ledgers of the caller's Organization, using offset and limit pagination."
			)
		),
		HttpApiEndpoint.get("get", "/ledgers/:ledgerId", {
			params: LedgerIdParameters,
			success: LedgerResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(operation("getLedger", "Get a Ledger", "Returns one Ledger by its identifier.")),
		HttpApiEndpoint.post("create", "/ledgers/", {
			payload: LedgerCreateRequest,
			success: HttpApiSchema.WithHeaders(LedgerResponse.pipe(HttpApiSchema.status(201)), {
				location: Schema.String,
			}),
			error: [NotFoundApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"createLedger",
				"Create a Ledger",
				"Creates a Ledger. The response carries a Location header for the new Ledger."
			)
		),
		HttpApiEndpoint.put("update", "/ledgers/:ledgerId", {
			params: LedgerIdParameters,
			payload: LedgerUpdateRequest,
			success: LedgerResponse,
			error: [NotFoundApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"updateLedger",
				"Replace a Ledger",
				"Replaces the name, description and metadata of a Ledger."
			)
		),
		HttpApiEndpoint.delete("delete", "/ledgers/:ledgerId", {
			params: LedgerIdParameters,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"deleteLedger",
				"Delete a Ledger",
				"Deletes a Ledger. Fails with a conflict while the Ledger still has dependent records, such as Accounts."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledgers",
			description:
				"A Ledger is the Organization-owned boundary for atomic Transactions, balance calculation and isolation. It holds the Ledger Accounts of a chart of accounts.",
		})
	);

export { LedgersApi };
