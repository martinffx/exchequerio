// Bootstraps a throwaway Organization and writes run.json for k6 and verify.
// Never prints the secret or the tokens.
import { chmod, writeFile } from "node:fs/promises";
import { createSigner } from "fast-jwt";
import { typeid } from "typeid-js";
import { serializeRunFile } from "../core/files.ts";

const RUN_FILE = new URL("../../run.json", import.meta.url);

const die = (message: string): never => {
	console.error(message);
	process.exit(1);
};

const rawUrl = process.env["LOADTEST_TARGET_URL"];
const secret = process.env["JWT_SECRET"];

if (!rawUrl) die("LOADTEST_TARGET_URL is not set");
if (!secret) die("JWT_SECRET is not set");

const targetUrl = (rawUrl ?? "").replace(/\/+$/, "");
// Outlasts the longest profile (~27.5 min) plus verify, so a copied run.json does not stay valid forever.
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const sign = createSigner({ key: secret ?? "", expiresIn: TOKEN_TTL_MS });
const signShortLived = createSigner({ key: secret ?? "", expiresIn: 60_000 });

const superAdminToken = signShortLived({ sub: typeid("org").toString(), scope: ["super_admin"] });

const response = await fetch(`${targetUrl}/api/organizations/`, {
	method: "POST",
	headers: {
		"content-type": "application/json",
		authorization: `Bearer ${superAdminToken}`,
	},
	body: JSON.stringify({ name: `loadtest-${Date.now()}` }),
});

if (response.status !== 201) {
	die(`Organization create failed: ${response.status} ${await response.text()}`);
}

const body: unknown = await response.json();
const id = (body as { id?: unknown } | null)?.id;
const orgId =
	typeof id === "string" && id.length > 0 ? id : die("Organization create response had no id");

const token = sign({ sub: orgId, scope: ["org_user"] });
const runFile = serializeRunFile({ targetUrl, orgId, token });
// mode only applies when the file is created, so tighten an existing run.json before it receives the token.
await chmod(RUN_FILE, 0o600).catch((error: NodeJS.ErrnoException) => {
	if (error.code !== "ENOENT") throw error;
});
await writeFile(RUN_FILE, runFile, { mode: 0o600 });
console.log(`Wrote run.json for ${orgId}`);
