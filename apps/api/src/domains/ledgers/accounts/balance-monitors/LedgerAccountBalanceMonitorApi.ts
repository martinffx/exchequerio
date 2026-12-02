import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import {
	ConflictApiError,
	ContentTooLargeApiError,
	operation,
	NotFoundApiError,
	throttledErrors,
} from "@/lib/ApiContract";
import { AccountItemParameters } from "../AccountSchema";
import {
	LedgerAccountBalanceMonitorIdParameters,
	LedgerAccountBalanceMonitorListQuerySchema,
	LedgerAccountBalanceMonitorListResponse,
	LedgerAccountBalanceMonitorRequest,
	LedgerAccountBalanceMonitorResponse,
	LedgerAccountBalanceMonitorUpdateRequest,
} from "./LedgerAccountBalanceMonitorSchema";

// Every route declares 429. Permissions are enforced by the handlers: balance_monitor:read for the
// GETs, :write for create and update, :delete for delete.
const itemErrors = [NotFoundApiError, ...throttledErrors] as const;
const writeErrors = [NotFoundApiError, ConflictApiError, ...throttledErrors] as const;

const prefix = "/ledgers/:ledgerId/accounts/:accountId/balance-monitors";

const BalanceMonitorsApi = HttpApiGroup.make("balanceMonitors")
	.add(
		HttpApiEndpoint.get("list", `${prefix}/`, {
			params: AccountItemParameters,
			query: LedgerAccountBalanceMonitorListQuerySchema,
			success: LedgerAccountBalanceMonitorListResponse,
			error: itemErrors,
		}).annotateMerge(
			operation(
				"listLedgerAccountBalanceMonitors",
				"List Ledger Account Balance Monitors",
				"Lists the Balance Monitors on an Account, using offset and limit pagination. Each monitor shows its alert condition and webhook URL; the signing secret is never returned."
			)
		),
		HttpApiEndpoint.get("get", `${prefix}/:balanceMonitorId`, {
			params: LedgerAccountBalanceMonitorIdParameters,
			success: LedgerAccountBalanceMonitorResponse,
			error: itemErrors,
		}).annotateMerge(
			operation(
				"getLedgerAccountBalanceMonitor",
				"Get Ledger Account Balance Monitor",
				"Returns one Balance Monitor of an Account by its identifier, with its alert condition, webhook URL and lock version. The signing secret is never returned."
			)
		),
		HttpApiEndpoint.post("create", `${prefix}/`, {
			params: AccountItemParameters,
			payload: LedgerAccountBalanceMonitorRequest,
			success: LedgerAccountBalanceMonitorResponse,
			error: [ContentTooLargeApiError, ...writeErrors],
		}).annotateMerge(
			operation(
				"createLedgerAccountBalanceMonitor",
				"Create Ledger Account Balance Monitor",
				"Creates a Balance Monitor on an Account. The current balance becomes the baseline, so no alert is sent at creation even when the alert condition is already true. The monitor emits a signed webhook each time the condition later crosses from false to true."
			)
		),
		HttpApiEndpoint.put("update", `${prefix}/:balanceMonitorId`, {
			params: LedgerAccountBalanceMonitorIdParameters,
			payload: LedgerAccountBalanceMonitorUpdateRequest,
			success: LedgerAccountBalanceMonitorResponse,
			error: [ContentTooLargeApiError, ...writeErrors],
		}).annotateMerge(
			operation(
				"updateLedgerAccountBalanceMonitor",
				"Update Ledger Account Balance Monitor",
				"Replaces the alert condition, webhook and details of a Balance Monitor. The current balance becomes the new baseline and no alert is sent. Omit the webhook signing secret to keep the existing one. Alerts already captured keep the configuration that applied when they were captured."
			)
		),
		HttpApiEndpoint.delete("delete", `${prefix}/:balanceMonitorId`, {
			params: LedgerAccountBalanceMonitorIdParameters,
			success: HttpApiSchema.Empty(200),
			error: writeErrors,
		}).annotateMerge(
			operation(
				"deleteLedgerAccountBalanceMonitor",
				"Delete Ledger Account Balance Monitor",
				"Deletes a Balance Monitor, which stops monitoring for future balance changes. Alerts already captured for earlier changes are still delivered."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Ledger Account Balance Monitors",
			description:
				"A Balance Monitor is an alerting rule on one Account's balances. It sends a signed webhook when its alert condition crosses from false to true, and never blocks a Transaction.",
		})
	);

export { BalanceMonitorsApi };
