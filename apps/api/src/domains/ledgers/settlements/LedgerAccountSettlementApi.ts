import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import {
	ConflictApiError,
	NotFoundApiError,
	operation,
	throttledErrors,
	throttledPayloadErrors,
} from "@/lib/ApiContract";
import {
	LedgerAccountSettlementCollectionParameters,
	LedgerAccountSettlementEntriesRequest,
	LedgerAccountSettlementEntryListResponse,
	LedgerAccountSettlementIdParams,
	LedgerAccountSettlementListQuery,
	LedgerAccountSettlementListResponse,
	LedgerAccountSettlementPatchRequest,
	LedgerAccountSettlementRequest,
	LedgerAccountSettlementResponse,
	LedgerAccountSettlementWriteHeaders,
} from "./LedgerAccountSettlementSchema";

// Every Settlement route declares 429, so the whole group keeps it.

const SettlementsApi = HttpApiGroup.make("settlements")
	.add(
		HttpApiEndpoint.get("list", "/ledgers/:ledgerId/settlements/", {
			params: LedgerAccountSettlementCollectionParameters,
			query: LedgerAccountSettlementListQuery,
			success: LedgerAccountSettlementListResponse,
			error: throttledErrors,
		}).annotateMerge(
			operation(
				"listLedgerAccountSettlements",
				"List Ledger Account Settlements",
				"Lists the Settlements of a Ledger using offset and limit pagination. Each Settlement reports its status, its netted Amount in Minor Units and the Transaction that carries the netting."
			)
		),
		HttpApiEndpoint.get("get", "/ledgers/:ledgerId/settlements/:settlementId", {
			params: LedgerAccountSettlementIdParams,
			success: LedgerAccountSettlementResponse,
			error: [NotFoundApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"getLedgerAccountSettlement",
				"Get Ledger Account Settlement",
				"Returns one Settlement of a Ledger by its identifier, including its status, netted Amount and netting Transaction."
			)
		),
		HttpApiEndpoint.post("create", "/ledgers/:ledgerId/settlements/", {
			params: LedgerAccountSettlementCollectionParameters,
			headers: LedgerAccountSettlementWriteHeaders,
			payload: LedgerAccountSettlementRequest,
			success: HttpApiSchema.WithHeaders(
				LedgerAccountSettlementResponse.pipe(HttpApiSchema.status(201)),
				{ location: Schema.String }
			),
			// The service fails with 404 when the settled Account is missing.
			error: [NotFoundApiError, ConflictApiError, ...throttledPayloadErrors],
		}).annotateMerge(
			operation(
				"createLedgerAccountSettlement",
				"Create Ledger Account Settlement",
				"Creates a Settlement that nets the Posted Entries of the settled Account against a contra Account. With the default pending status, or posted, the Ledger selects the unsettled Entries automatically, up to effectiveAtUpperBound (default: the time of the request), and creates the netting Transaction; creation fails with a conflict when no Entries are eligible or their net is zero or against the Normal Balance without allowEitherDirection. With drafting, effectiveAtUpperBound is not allowed and no Entries are selected until you attach them. Set allowEitherDirection to permit a net against the Normal Balance of the settled Account. Requires an idempotency-key header; a retry with the same key within the idempotency window returns the Settlement's current state; the request body is not compared. The response carries a Location header for the new Settlement."
			)
		),
		HttpApiEndpoint.patch("patch", "/ledgers/:ledgerId/settlements/:settlementId", {
			params: LedgerAccountSettlementIdParams,
			headers: LedgerAccountSettlementWriteHeaders,
			payload: LedgerAccountSettlementPatchRequest,
			success: LedgerAccountSettlementResponse,
			error: [NotFoundApiError, ConflictApiError, ...throttledPayloadErrors],
		}).annotateMerge(
			operation(
				"patchLedgerAccountSettlement",
				"Update Ledger Account Settlement",
				"Edits the description or metadata of a Settlement, or moves it through its lifecycle: a drafting Settlement becomes pending, posted or voided, and a pending Settlement becomes posted or voided. Voiding a drafting or pending Settlement releases its Entries for later Settlements. Requires an idempotency-key header."
			)
		),
		HttpApiEndpoint.patch("addEntries", "/ledgers/:ledgerId/settlements/:settlementId/entries", {
			params: LedgerAccountSettlementIdParams,
			headers: LedgerAccountSettlementWriteHeaders,
			payload: LedgerAccountSettlementEntriesRequest,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...throttledPayloadErrors],
		}).annotateMerge(
			operation(
				"addLedgerAccountSettlementEntries",
				"Add Ledger Account Settlement Entries",
				"Attaches Posted Entries of the settled Account to a drafting Settlement. Entries that already belong to an active or posted Settlement cannot be attached. Requires an idempotency-key header."
			)
		),
		HttpApiEndpoint.delete("removeEntries", "/ledgers/:ledgerId/settlements/:settlementId/entries", {
			params: LedgerAccountSettlementIdParams,
			headers: LedgerAccountSettlementWriteHeaders,
			payload: LedgerAccountSettlementEntriesRequest,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...throttledPayloadErrors],
		}).annotateMerge(
			operation(
				"removeLedgerAccountSettlementEntries",
				"Remove Ledger Account Settlement Entries",
				"Removes Entries from a drafting Settlement so they stay eligible for later Settlements. Requires an idempotency-key header."
			)
		),
		HttpApiEndpoint.get("listEntries", "/ledgers/:ledgerId/settlements/:settlementId/entries", {
			params: LedgerAccountSettlementIdParams,
			query: LedgerAccountSettlementListQuery,
			success: LedgerAccountSettlementEntryListResponse,
			error: [NotFoundApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"listLedgerAccountSettlementEntries",
				"List Settlement source Entries",
				"Lists the Posted source Entries netted by a Settlement using offset and limit pagination. Their net is the Settlement's Amount."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledger Account Settlements",
			description:
				"A Settlement nets the Posted Entries of one Account against a contra Account in a balanced Transaction, and releases those Entries from later Settlements if it is voided.",
		})
	);

export { SettlementsApi };
