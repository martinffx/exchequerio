import { Schema } from "effect";
import { defaultedQueryNumber } from "@/lib/ListQuery";
import { OmittedWhenUndefined } from "@/lib/schema";

const exampleId = "org_01hxk3v9q2m7n4p8r5t6w0yzab";
const exampleTimestamp = "2026-12-02T09:30:00Z";
const exampleOrganization = {
	id: exampleId,
	name: "Acme Treasury",
	description: "Treasury operations for Acme Payments",
	created: exampleTimestamp,
	updated: exampleTimestamp,
};
const OrganizationIdSchema = Schema.String.check(Schema.isPattern(/^org_[0-9a-z]{26}$/u)).annotate({
	description: "The identifier of an Organization, prefixed `org_`.",
	examples: [exampleId],
});
const OrganizationIdParameters = Schema.Struct({ orgId: OrganizationIdSchema });
const OrganizationListQuery = Schema.Struct({
	offset: defaultedQueryNumber(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)), 0, {
		description: "The number of Organizations to skip. Defaults to 0.",
		examples: ["0", "40"],
	}),
	limit: defaultedQueryNumber(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })), 20, {
		description: "The maximum number of Organizations to return, from 1 to 100. Defaults to 20.",
		examples: ["20", "100"],
	}),
});
const organizationName = Schema.String.annotate({
	description: "The name of the Organization.",
	examples: ["Acme Treasury"],
});
const organizationDescription = Schema.String.annotate({
	description: "A free-text description of the Organization.",
	examples: ["Treasury operations for Acme Payments"],
});
const createdAt = Schema.String.annotate({
	format: "date-time",
	description: "When the Organization was created.",
	examples: [exampleTimestamp],
});
const updatedAt = Schema.String.annotate({
	format: "date-time",
	description: "When the Organization was last updated.",
	examples: [exampleTimestamp],
});
const OrganizationCreateRequest = Schema.Struct({
	name: organizationName,
	description: Schema.optionalKey(organizationDescription),
}).annotate({
	identifier: "OrganizationCreateRequest",
	description: "The details of an Organization to create.",
	examples: [{ name: "Acme Treasury", description: "Treasury operations for Acme Payments" }],
});
const OrganizationUpdateRequest = Schema.Struct({
	name: organizationName,
	description: Schema.optionalKey(organizationDescription),
}).annotate({
	identifier: "OrganizationUpdateRequest",
	description: "The new details of an Organization. The name and description are replaced.",
	examples: [{ name: "Acme Treasury EU", description: "European treasury operations" }],
});
const OrganizationResponse = Schema.Struct({
	id: OrganizationIdSchema,
	name: organizationName,
	description: OmittedWhenUndefined(organizationDescription),
	created: createdAt,
	updated: updatedAt,
}).annotate({
	identifier: "OrganizationResponse",
	description: "An Organization, the owner of Ledgers and reusable Asset definitions.",
	examples: [exampleOrganization],
});
const OrganizationListResponse = Schema.Array(OrganizationResponse).annotate({
	identifier: "OrganizationListResponse",
	description: "A page of Organizations.",
	examples: [[exampleOrganization]],
});

type OrganizationIdParameters = typeof OrganizationIdParameters.Type;
type OrganizationListQuery = typeof OrganizationListQuery.Type;
type OrganizationCreateRequest = typeof OrganizationCreateRequest.Type;
type OrganizationUpdateRequest = typeof OrganizationUpdateRequest.Type;
type OrganizationResponse = typeof OrganizationResponse.Type;

export {
	OrganizationCreateRequest,
	OrganizationIdParameters,
	OrganizationIdSchema,
	OrganizationListQuery,
	OrganizationListResponse,
	OrganizationResponse,
	OrganizationUpdateRequest,
};
