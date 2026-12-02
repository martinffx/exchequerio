import { copyFileSync, mkdirSync } from "node:fs";

// The API's committed openapi.json is the docs site's only input from the API.
// apps/docs/turbo.json lists the source as a build input; the two must stay in sync.
mkdirSync(new URL("../public/", import.meta.url), { recursive: true });
copyFileSync(
	new URL("../../api/openapi.json", import.meta.url),
	new URL("../public/openapi.json", import.meta.url)
);
