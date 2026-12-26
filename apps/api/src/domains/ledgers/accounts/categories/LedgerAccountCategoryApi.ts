import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import {
	ConflictApiError,
	NotFoundApiError,
	operation,
	throttledErrors,
	throttledPayloadErrors,
} from "@/lib/ApiContract";
import { PaginationQuery } from "@/lib/schema";
import {
	LedgerAccountCategoryBalancesResponse,
	LedgerAccountCategoryIdParams,
	LedgerAccountCategoryListResponse,
	LedgerAccountCategoryRequest,
	LedgerAccountCategoryResponse,
	LedgerIdParameters,
	LinkAccountToCategoryParams,
	LinkCategoryToCategoryParams,
} from "./LedgerAccountCategorySchema";

// Every Category route declares 429. Permissions are enforced by the handlers:
// read for GETs, write for create/update/link/unlink, delete for DELETE /:categoryId.

const prefix = "/ledgers/:ledgerId/accounts/categories";

const CategoriesApi = HttpApiGroup.make("categories")
	.add(
		HttpApiEndpoint.get("balances", `${prefix}/:categoryId/balances`, {
			params: LedgerAccountCategoryIdParams,
			success: LedgerAccountCategoryBalancesResponse,
			error: [NotFoundApiError, ConflictApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"getLedgerAccountCategoryBalances",
				"Get Ledger Account Category balances",
				"Returns the current Position of a Category: balances by Asset for all distinct descendant Accounts, including Accounts of nested Categories and balances that predate membership. Each Account is counted once, using one snapshot and the Category's Normal Balance. Membership changes after the snapshot appear on the next read."
			)
		),
		HttpApiEndpoint.get("list", `${prefix}/`, {
			params: LedgerIdParameters,
			query: PaginationQuery,
			success: LedgerAccountCategoryListResponse,
			error: [NotFoundApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"listLedgerAccountCategories",
				"List Ledger Account Categories",
				"Lists the Categories of a Ledger, using offset and limit pagination. Balances are not included; read them from the Category balances endpoint."
			)
		),
		HttpApiEndpoint.get("get", `${prefix}/:categoryId`, {
			params: LedgerAccountCategoryIdParams,
			success: LedgerAccountCategoryResponse,
			error: [NotFoundApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"getLedgerAccountCategory",
				"Get Ledger Account Category",
				"Returns one Category of a Ledger by its identifier. Balances are not included; read them from the Category balances endpoint."
			)
		),
		// Create answers 200 without a Location header (published contract).
		HttpApiEndpoint.post("create", `${prefix}/`, {
			params: LedgerIdParameters,
			payload: LedgerAccountCategoryRequest,
			success: LedgerAccountCategoryResponse,
			error: [NotFoundApiError, ConflictApiError, ...throttledPayloadErrors],
		}).annotateMerge(
			operation(
				"createLedgerAccountCategory",
				"Create Ledger Account Category",
				"Creates an empty Category in a Ledger. Link Accounts and other Categories to it afterwards. The response is 200 without a Location header."
			)
		),
		HttpApiEndpoint.put("update", `${prefix}/:categoryId`, {
			params: LedgerAccountCategoryIdParams,
			payload: LedgerAccountCategoryRequest,
			success: LedgerAccountCategoryResponse,
			error: [NotFoundApiError, ConflictApiError, ...throttledPayloadErrors],
		}).annotateMerge(
			operation(
				"updateLedgerAccountCategory",
				"Update Ledger Account Category",
				"Replaces the name, description, Normal Balance and metadata of a Category. Its linked Accounts and nested Categories are unchanged."
			)
		),
		HttpApiEndpoint.delete("delete", `${prefix}/:categoryId`, {
			params: LedgerAccountCategoryIdParams,
			success: HttpApiSchema.Empty(200),
			error: [NotFoundApiError, ConflictApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"deleteLedgerAccountCategory",
				"Delete Ledger Account Category",
				"Deletes a Category. Its linked Accounts are not deleted and keep their own balances."
			)
		),
		HttpApiEndpoint.patch("linkAccount", `${prefix}/:categoryId/accounts/:accountId`, {
			params: LinkAccountToCategoryParams,
			success: HttpApiSchema.Empty(200),
			error: [NotFoundApiError, ConflictApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"linkLedgerAccountToCategory",
				"Link Ledger Account to Category",
				"Links an Account to a Category so that its balances count toward the Category balances. Linking an Account that is already linked has no further effect."
			)
		),
		HttpApiEndpoint.delete("unlinkAccount", `${prefix}/:categoryId/accounts/:accountId`, {
			params: LinkAccountToCategoryParams,
			success: HttpApiSchema.Empty(200),
			error: [NotFoundApiError, ConflictApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"unlinkLedgerAccountToCategory",
				"Unlink Ledger Account to Category",
				"Unlinks an Account from a Category. The Account and its balances are unchanged but no longer count toward the Category balances."
			)
		),
		HttpApiEndpoint.patch("linkCategory", `${prefix}/:categoryId/categories/:parentCategoryId`, {
			params: LinkCategoryToCategoryParams,
			success: HttpApiSchema.Empty(200),
			error: [NotFoundApiError, ConflictApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"linkLedgerAccountCategoryToCategory",
				"Link Ledger Account Category to Category",
				"Nests a Category within a higher-level parent Category, so the parent balances include it. A Category can have several parents. A link that would make a Category its own ancestor, or its own parent, is rejected with a non-retryable 409; a 409 marked retryable means the Category graph was busy and the same request can be retried."
			)
		),
		HttpApiEndpoint.delete("unlinkCategory", `${prefix}/:categoryId/categories/:parentCategoryId`, {
			params: LinkCategoryToCategoryParams,
			success: HttpApiSchema.Empty(200),
			error: [NotFoundApiError, ConflictApiError, ...throttledErrors],
		}).annotateMerge(
			operation(
				"unlinkLedgerAccountCategoryToCategory",
				"Unlink Ledger Account Category to Category",
				"Removes the nesting of a Category within a higher-level parent Category. Both Categories remain, and the parent balances no longer include the child."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledger Account Categories",
			description:
				"A Category is a reusable rollup of Accounts and other Categories that reports a balance by Asset. Categories can nest within other Categories to form an acyclic graph.",
		})
	);

export { CategoriesApi };
