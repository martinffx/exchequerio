import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
	test: {
		globals: true,
		clearMocks: false, // Vitest 5 defaults this to true; keep the Vitest 4 behaviour
		setupFiles: ["./src/lib/luxon.ts", "./test.env.ts"],
		environment: "node",
		include: ["src/**/*.test.ts"],
		globalSetup: "./test.setup.ts",
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			exclude: [
				"src/**/*.test.ts",
				"src/**/*.d.ts",
				"src/db/schema.ts",
				"src/domains/ledgers/accounts/categories/fixtures.ts",
			],
			reporter: ["text", "lcov"],
		},
	},
	resolve: {
		alias: {
			"@": path.resolve(import.meta.dirname, "./src"),
		},
	},
});
