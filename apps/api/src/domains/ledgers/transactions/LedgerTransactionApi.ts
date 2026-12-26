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
	TransactionCollectionParameters,
	TransactionCreateHeaders,
	TransactionCreateRequest,
	TransactionItemParameters,
	TransactionListQuery,
	TransactionListResponse,
	TransactionResponse,
	TransactionUpdateRequest,
} from "./LedgerTransactionSchema";

const TransactionsApi = HttpApiGroup.make("transactions")
	.add(
		HttpApiEndpoint.get("list", "/ledgers/:ledgerId/transactions/", {
			params: TransactionCollectionParameters,
			query: TransactionListQuery,
			success: TransactionListResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"listLedgerTransactions",
				"List Ledger Transactions",
				"Lists the Transactions of a Ledger, without their Entries, using offset and limit pagination. Get a Transaction to read its Entries."
			)
		),
		HttpApiEndpoint.get("get", "/ledgers/:ledgerId/transactions/:transactionId", {
			params: TransactionItemParameters,
			success: TransactionResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"getLedgerTransaction",
				"Get a Ledger Transaction",
				"Returns one Transaction of a Ledger by its identifier, with its Entries."
			)
		),
		HttpApiEndpoint.post("create", "/ledgers/:ledgerId/transactions/", {
			params: TransactionCollectionParameters,
			headers: TransactionCreateHeaders,
			payload: TransactionCreateRequest,
			success: HttpApiSchema.WithHeaders(TransactionResponse.pipe(HttpApiSchema.status(201)), {
				location: Schema.String,
			}),
			error: [NotFoundApiError, ConflictApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"createLedgerTransaction",
				"Create a Ledger Transaction",
				"Creates a Pending or Posted Transaction from two or more Entries that balance per Asset. Requires an idempotency-key header; a retry with the same key within the idempotency window returns the Transaction's current state; the request body is not compared. The response carries a Location header for the new Transaction."
			)
		),
		HttpApiEndpoint.put("update", "/ledgers/:ledgerId/transactions/:transactionId", {
			params: TransactionItemParameters,
			headers: TransactionCreateHeaders,
			payload: TransactionUpdateRequest,
			success: TransactionResponse,
			error: [NotFoundApiError, ConflictApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"updateLedgerTransaction",
				"Update a Ledger Transaction",
				"Replaces the effective time, description, metadata and Entries of a Pending Transaction. A Posted Transaction is immutable and is corrected with a new Transaction. Requires an idempotency-key header."
			)
		),
		HttpApiEndpoint.post("post", "/ledgers/:ledgerId/transactions/:transactionId/post", {
			params: TransactionItemParameters,
			headers: TransactionCreateHeaders,
			success: TransactionResponse,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"postLedgerTransaction",
				"Post a Ledger Transaction",
				"Posts a Pending Transaction, making it an immutable accounting fact that counts toward the Posted Balance. Requires an idempotency-key header."
			)
		),
		HttpApiEndpoint.delete("void", "/ledgers/:ledgerId/transactions/:transactionId", {
			params: TransactionItemParameters,
			headers: TransactionCreateHeaders,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"voidLedgerTransaction",
				"Void a Ledger Transaction",
				"Voids a Pending Transaction, retaining it with no balance effect. A Posted Transaction cannot be voided; a correction is a new Transaction. Requires an idempotency-key header."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledger Transactions",
			description:
				"A Transaction is an atomic accounting event of two or more balanced Entries across Accounts in one Ledger. It is pending until posted, and a posted Transaction is immutable.",
		})
	);

export { TransactionsApi };
