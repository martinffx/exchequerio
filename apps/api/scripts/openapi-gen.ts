import { writeFileSync } from "node:fs";
import { openApiDocument } from "../src/openapi/document";

writeFileSync(new URL("../openapi.json", import.meta.url), openApiDocument());
