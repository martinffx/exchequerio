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
	AccountCollectionParameters,
	AccountCreateRequest,
	AccountItemParameters,
	AccountListQuery,
	AccountListResponse,
	AccountResponse,
	AccountUpdateRequest,
} from "./AccountSchema";

const AccountsApi = HttpApiGroup.make("accounts")
	.add(
		HttpApiEndpoint.get("list", "/ledgers/:ledgerId/accounts/", {
			params: AccountCollectionParameters,
			query: AccountListQuery,
			success: AccountListResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"listLedgerAccounts",
				"List Ledger Accounts",
				"Lists the Accounts of a Ledger with their Pending, Posted and Available Balances, using offset and limit pagination."
			)
		),
		HttpApiEndpoint.get("get", "/ledgers/:ledgerId/accounts/:accountId", {
			params: AccountItemParameters,
			success: AccountResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"getLedgerAccount",
				"Get a Ledger Account",
				"Returns one Account of a Ledger by its identifier, with its Pending, Posted and Available Balances."
			)
		),
		HttpApiEndpoint.post("create", "/ledgers/:ledgerId/accounts/", {
			params: AccountCollectionParameters,
			payload: AccountCreateRequest,
			success: HttpApiSchema.WithHeaders(AccountResponse.pipe(HttpApiSchema.status(201)), {
				location: Schema.String,
			}),
			error: [NotFoundApiError, ConflictApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"createLedgerAccount",
				"Create a Ledger Account",
				"Creates an Account in a Ledger, permanently assigned to one Asset selected by Asset ID or Asset Code. The response carries a Location header for the new Account."
			)
		),
		HttpApiEndpoint.put("update", "/ledgers/:ledgerId/accounts/:accountId", {
			params: AccountItemParameters,
			payload: AccountUpdateRequest,
			success: AccountResponse,
			error: [NotFoundApiError, ConflictApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"updateLedgerAccount",
				"Replace a Ledger Account",
				"Replaces the name, description and metadata of an Account. Its Asset and Normal Balance cannot change."
			)
		),
		HttpApiEndpoint.delete("delete", "/ledgers/:ledgerId/accounts/:accountId", {
			params: AccountItemParameters,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"deleteLedgerAccount",
				"Delete a Ledger Account",
				"Deletes an Account. Fails with a conflict while the Account is still referenced, for example by Entries."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledger Accounts",
			description:
				"An Account is an atomic balance-bearing bucket permanently assigned to one Asset within a Ledger. It reports Pending, Posted and Available Balances.",
		})
	);

export { AccountsApi };
