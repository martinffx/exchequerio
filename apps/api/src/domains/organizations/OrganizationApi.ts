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
	OrganizationCreateRequest,
	OrganizationIdParameters,
	OrganizationListQuery,
	OrganizationListResponse,
	OrganizationResponse,
	OrganizationUpdateRequest,
} from "./OrganizationSchema";

const OrganizationApi = HttpApiGroup.make("organizations")
	.add(
		HttpApiEndpoint.get("list", "/organizations/", {
			query: OrganizationListQuery,
			success: OrganizationListResponse,
			error: commonErrors,
		}).annotateMerge(
			operation(
				"listOrganizations",
				"List Organizations",
				"Lists the Organizations, using offset and limit pagination."
			)
		),
		HttpApiEndpoint.get("get", "/organizations/:orgId", {
			params: OrganizationIdParameters,
			success: OrganizationResponse,
			error: [NotFoundApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"getOrganization",
				"Get an Organization",
				"Returns one Organization by its identifier."
			)
		),
		HttpApiEndpoint.post("create", "/organizations/", {
			payload: OrganizationCreateRequest,
			success: HttpApiSchema.WithHeaders(OrganizationResponse.pipe(HttpApiSchema.status(201)), {
				location: Schema.String,
			}),
			error: payloadErrors,
		}).annotateMerge(
			operation(
				"createOrganization",
				"Create an Organization",
				"Creates an Organization. The response carries a Location header for the new Organization."
			)
		),
		HttpApiEndpoint.put("update", "/organizations/:orgId", {
			params: OrganizationIdParameters,
			payload: OrganizationUpdateRequest,
			success: OrganizationResponse,
			error: [NotFoundApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"updateOrganization",
				"Update an Organization",
				"Replaces the name and description of an Organization."
			)
		),
		HttpApiEndpoint.delete("delete", "/organizations/:orgId", {
			params: OrganizationIdParameters,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"deleteOrganization",
				"Delete an Organization",
				"Deletes an Organization. Fails with a conflict while any dependent record, such as an Asset or a Ledger, still exists."
			)
		)
	)
	.annotateMerge(
		OpenApi.annotations({
			title: "Organizations",
			description:
				"An Organization is a company that uses Exchequer. It owns its Ledgers and reusable Asset definitions.",
		})
	);

export { OrganizationApi };
