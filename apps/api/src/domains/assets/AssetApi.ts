import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import {
	commonErrors,
	ConflictApiError,
	NotFoundApiError,
	operation,
	payloadErrors,
} from "@/lib/ApiContract";
import {
	AssetCreateRequest,
	AssetIdParameters,
	AssetListQuery,
	AssetListResponse,
	AssetResponse,
	AssetUpdateRequest,
} from "./AssetSchema";

// Unknown payload fields are rejected rather than stripped.
// 409 on update is a service failure (duplicate code) that the routes have always declared.
const AssetsApi = HttpApiGroup.make("assets")
	.add(
		HttpApiEndpoint.get("list", "/assets/", {
			query: AssetListQuery,
			success: AssetListResponse,
			error: commonErrors,
		}).annotateMerge(
			operation(
				"listAssets",
				"List Assets",
				"Lists the Organization's Assets, using offset and limit pagination. Filter by Asset Code to look one up."
			)
		),
		HttpApiEndpoint.get("get", "/assets/:assetId", {
			params: AssetIdParameters,
			success: AssetResponse,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"getAsset",
				"Get an Asset",
				"Returns one Asset by its identifier, including its Asset Code and Minor Unit Exponent."
			)
		),
		HttpApiEndpoint.post("create", "/assets/", {
			payload: AssetCreateRequest,
			success: HttpApiSchema.WithHeaders(AssetResponse.pipe(HttpApiSchema.status(201)), {
				location: Schema.String,
			}),
			error: [NotFoundApiError, ConflictApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"createAsset",
				"Create an Asset",
				"Creates an Asset with a unique Asset Code and a Minor Unit Exponent that cannot change later. The response carries a Location header for the new Asset."
			)
		),
		HttpApiEndpoint.put("update", "/assets/:assetId", {
			params: AssetIdParameters,
			payload: AssetUpdateRequest,
			success: AssetResponse,
			error: [NotFoundApiError, ConflictApiError, ...payloadErrors],
		}).annotateMerge(
			operation(
				"updateAsset",
				"Replace an Asset",
				"Replaces the code, name, description and metadata of an Asset. The Minor Unit Exponent is immutable. Fails with a conflict if another Asset already uses the Asset Code."
			)
		),
		HttpApiEndpoint.delete("delete", "/assets/:assetId", {
			params: AssetIdParameters,
			success: HttpApiSchema.NoContent,
			error: [NotFoundApiError, ConflictApiError, ...commonErrors],
		}).annotateMerge(
			operation(
				"deleteAsset",
				"Delete an Asset",
				"Deletes an Asset. Fails with a conflict while Ledger Accounts or other records still reference the Asset."
			)
		)
	)
	.annotate(HttpApi.PayloadParseOptions, { onExcessProperty: "error" })
	.annotateMerge(
		OpenApi.annotations({
			title: "Assets",
			description:
				"An Asset is a fungible instrument measured by the Ledger, such as a currency or token, with an immutable Minor Unit Exponent. Its Asset Code is a label used to look it up.",
		})
	);

export { AssetsApi };
