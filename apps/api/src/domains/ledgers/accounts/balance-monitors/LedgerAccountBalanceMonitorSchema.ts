import { Schema } from "effect";

import { AmountSchema } from "@/lib/amounts";
import { MetadataSchema, OmittedWhenUndefined, PaginationQuery } from "@/lib/schema";
import { AccountIdSchema, AccountItemParameters } from "../AccountSchema";

const exampleMonitorId = "lbm_01h2xcejqtf2nbrexx3vqjhp4m";
const exampleSecondMonitorId = "lbm_01h2xcejqtf2nbrexx3vqjhp4n";
const exampleLedgerId = "lgr_01h2xcejqtf2nbrexx3vqjhp42";
const exampleAccountId = "lat_01h2xcejqtf2nbrexx3vqjhp43";
const exampleTimestamp = "2026-12-02T09:30:00Z";
const exampleWebhookUrl = "https://example.com/hooks/balance";
// whsec_ followed by the canonical base64 of 32 bytes: an obviously fake value in the documented format.
const exampleSigningSecret = "whsec_BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";
const exampleMetadata = { team: "treasury", severity: "high" };
// The monitored Account is the USD "Operating Cash" Account of the Account examples (Minor Unit
// Exponent 2), so "10000" is 100.00 USD.
// Alert conditions covering each combination: mode all with two comparisons, and mode any.
const exampleLowAvailableCondition = {
	mode: "all" as const,
	conditions: [
		{ balanceType: "availableBalance" as const, operator: "<" as const, value: "10000" },
		{ balanceType: "posted" as const, operator: ">=" as const, value: "0" },
	],
};
const exampleOverdrawnCondition = {
	mode: "any" as const,
	conditions: [
		{ balanceType: "posted" as const, operator: "<" as const, value: "0" },
		{ balanceType: "pending" as const, operator: "<" as const, value: "-5000" },
	],
};
const exampleMonitor = {
	id: exampleMonitorId,
	accountId: exampleAccountId,
	ledgerId: exampleLedgerId,
	description: "Low available balance",
	alertCondition: exampleLowAvailableCondition,
	webhook: { url: exampleWebhookUrl },
	metadata: exampleMetadata,
	lockVersion: 1,
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
const exampleSecondMonitor = {
	id: exampleSecondMonitorId,
	accountId: exampleAccountId,
	ledgerId: exampleLedgerId,
	alertCondition: exampleOverdrawnCondition,
	webhook: { url: "https://example.com/hooks/overdrawn" },
	lockVersion: 2,
	created: exampleTimestamp,
	updated: exampleTimestamp,
};

const LedgerAccountBalanceMonitorId = Schema.String.check(
	Schema.isPattern(/^lbm_[0-7][0-9a-hjkmnp-tv-z]{25}$/u)
).annotate({
	description: "The TypeID of a Balance Monitor, prefixed `lbm_`.",
	examples: [exampleMonitorId],
});
const LedgerAccountBalanceMonitorIdParameters = Schema.Struct({
	...AccountItemParameters.fields,
	balanceMonitorId: LedgerAccountBalanceMonitorId,
});
const BalanceType = Schema.Literals(["posted", "pending", "availableBalance"]);
const AlertCondition = Schema.Struct({
	mode: Schema.Literals(["all", "any"]).annotate({
		description:
			"How the conditions combine: `all` requires every condition to hold, `any` requires at least one.",
	}),
	// Mutable because the stored row and accounting mutation types are.
	conditions: Schema.mutable(
		Schema.Array(
			Schema.Struct({
				balanceType: BalanceType.annotate({
					description:
						"The balance the comparison reads: the Posted Balance, the Pending Balance (which includes Posted and Pending Transactions) or the Available Balance.",
				}),
				operator: Schema.Literals(["=", "!=", "<", "<=", ">", ">="]).annotate({
					description: "The comparison applied to the balance.",
				}),
				value: AmountSchema.annotate({
					description:
						"The threshold in Minor Units of the Account's Asset, encoded as a decimal string. Negative values are allowed.",
					examples: ["10000", "0", "-5000"],
				}),
			})
		)
	)
		.check(Schema.isMinLength(1))
		.annotate({
			description: "The comparisons that make up the alert condition. At least one is required.",
			examples: [exampleLowAvailableCondition.conditions],
		}),
}).annotate({
	description:
		"The alert condition of a Balance Monitor. The monitor emits when the combined condition crosses from false to true.",
	examples: [exampleLowAvailableCondition, exampleOverdrawnCondition],
});
const BalanceSnapshot = Schema.Struct({
	posted: AmountSchema,
	pending: AmountSchema,
	availableBalance: AmountSchema,
});

// The `uri` format check previously applied by Ajv (ajv-formats 3.0.1, "full" mode), copied verbatim from
// ajv-formats/src/formats.ts: `NOT_URI_FRAGMENT` and `URI`. `format` is annotated before `.check` so the
// OpenAPI schema keeps it.
const NOT_URI_FRAGMENT = /\/|:/;
const URI =
	/^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
const UriString = Schema.String.annotate({
	format: "uri",
	description:
		"The public HTTPS endpoint that receives the signed alert webhook. Redirects are not followed.",
	examples: [exampleWebhookUrl],
}).check(
	Schema.makeFilter(
		value => (NOT_URI_FRAGMENT.test(value) && URI.test(value)) || "Expected a valid URI"
	)
);
const signingSecretPattern = /^whsec_[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/u;
const SigningSecret = Schema.String.annotate({ writeOnly: true }).check(
	Schema.isPattern(signingSecretPattern)
);

const monitorDescription = Schema.String.annotate({
	description: "An optional free-form description for internal use.",
	examples: ["Low available balance"],
});
const monitorMetadata = MetadataSchema.annotate({
	description:
		"Additional data on the Balance Monitor represented as key-value pairs. Both the key and value must be strings.",
	examples: [exampleMetadata],
});
const webhookSigningSecret = SigningSecret.annotate({
	description:
		"The secret that signs webhooks, in the form `whsec_` followed by the base64 encoding of 32 random bytes. It is never returned. The example value is public and must never be used; generate a secret instead, for example with `printf 'whsec_'; openssl rand -base64 32`.",
	examples: [exampleSigningSecret],
});
const responseTimestamp = (description: string) =>
	Schema.String.annotate({
		format: "date-time",
		description,
		examples: [exampleTimestamp],
	});

const LedgerAccountBalanceMonitorRequest = Schema.Struct({
	description: Schema.optionalKey(monitorDescription),
	alertCondition: AlertCondition,
	webhook: Schema.Struct({ url: UriString, signingSecret: webhookSigningSecret }).annotate({
		description: "Where and how alerts are delivered. The signing secret is required on creation.",
	}),
	metadata: Schema.optionalKey(monitorMetadata),
}).annotate({
	identifier: "LedgerAccountBalanceMonitorRequest",
	description:
		"The details of a Balance Monitor: an alert condition on one Account's balances and the webhook that receives the alert. Creating a monitor takes the current balance as its baseline and sends no initial alert, even when the condition is already true.",
	examples: [
		{
			description: "Low available balance",
			alertCondition: exampleLowAvailableCondition,
			webhook: { url: exampleWebhookUrl, signingSecret: exampleSigningSecret },
			metadata: exampleMetadata,
		},
		{
			alertCondition: exampleOverdrawnCondition,
			webhook: { url: "https://example.com/hooks/overdrawn", signingSecret: exampleSigningSecret },
		},
	],
});
const LedgerAccountBalanceMonitorUpdateRequest = Schema.Struct({
	...LedgerAccountBalanceMonitorRequest.fields,
	webhook: Schema.Struct({
		url: UriString,
		signingSecret: Schema.optionalKey(
			webhookSigningSecret.annotate({
				description:
					"A new signing secret. Omit it to keep the existing secret. It only affects alerts captured after the update. It is never returned.",
			})
		),
	}).annotate({
		description:
			"Where and how alerts are delivered. Omit the signing secret to keep the existing one.",
	}),
}).annotate({
	identifier: "LedgerAccountBalanceMonitorUpdateRequest",
	description:
		"The replacement details of a Balance Monitor. The new alert condition takes the current balance as its baseline and sends no alert. Omit the webhook signing secret to keep the existing one.",
	examples: [
		{
			description: "Low available balance",
			alertCondition: exampleLowAvailableCondition,
			webhook: { url: exampleWebhookUrl },
		},
		{
			alertCondition: exampleOverdrawnCondition,
			webhook: {
				url: "https://example.com/hooks/overdrawn",
				signingSecret: exampleSigningSecret,
			},
		},
	],
});
const LedgerAccountBalanceMonitorResponse = Schema.Struct({
	id: LedgerAccountBalanceMonitorId,
	accountId: AccountIdSchema,
	ledgerId: AccountItemParameters.fields.ledgerId,
	description: OmittedWhenUndefined(monitorDescription),
	alertCondition: AlertCondition,
	webhook: Schema.Struct({
		url: Schema.String.annotate({
			description: "The endpoint that receives the signed alert webhook.",
			examples: [exampleWebhookUrl],
		}),
	}).annotate({
		description: "Where alerts are delivered. The signing secret is never returned.",
	}),
	metadata: OmittedWhenUndefined(monitorMetadata),
	lockVersion: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
		description: "The version of the Balance Monitor, which increases with every update.",
		examples: [1],
	}),
	created: responseTimestamp("The time the Balance Monitor was created."),
	updated: responseTimestamp("The time the Balance Monitor was last updated."),
}).annotate({
	identifier: "LedgerAccountBalanceMonitorResponse",
	description:
		"A Balance Monitor, an alerting rule on one Account's balances. It emits a webhook when its alert condition crosses from false to true, and rearms only after the condition becomes false. It never blocks a Transaction.",
	examples: [exampleMonitor],
});
const LedgerAccountBalanceMonitorListResponse = Schema.Array(
	LedgerAccountBalanceMonitorResponse
).annotate({
	identifier: "LedgerAccountBalanceMonitorListResponse",
	description:
		"A page of Balance Monitors on one Account, here one monitoring a low Available Balance and one monitoring for an overdrawn Account.",
	examples: [[exampleMonitor, exampleSecondMonitor]],
});
const LedgerAccountBalanceMonitorListQuerySchema = PaginationQuery;

type AlertCondition = typeof AlertCondition.Type;
type BalanceSnapshot = typeof BalanceSnapshot.Type;
type LedgerAccountBalanceMonitorRequest = typeof LedgerAccountBalanceMonitorRequest.Type;
type LedgerAccountBalanceMonitorUpdateRequest =
	typeof LedgerAccountBalanceMonitorUpdateRequest.Type;
type LedgerAccountBalanceMonitorResponse = typeof LedgerAccountBalanceMonitorResponse.Type;
type LedgerAccountBalanceMonitorIdParameters = typeof LedgerAccountBalanceMonitorIdParameters.Type;
type LedgerAccountBalanceMonitorListQuery = typeof LedgerAccountBalanceMonitorListQuerySchema.Type;
export {
	AlertCondition,
	BalanceSnapshot,
	LedgerAccountBalanceMonitorId,
	LedgerAccountBalanceMonitorIdParameters,
	LedgerAccountBalanceMonitorListQuerySchema,
	LedgerAccountBalanceMonitorListResponse,
	LedgerAccountBalanceMonitorRequest,
	LedgerAccountBalanceMonitorUpdateRequest,
	LedgerAccountBalanceMonitorResponse,
};
export type { LedgerAccountBalanceMonitorListQuery };
