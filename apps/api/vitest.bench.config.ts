import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
	test: {
		globals: true,
		clearMocks: false, // Vitest 5 defaults this to true; keep the Vitest 4 behaviour
		setupFiles: ["./src/lib/luxon.ts", "./test.env.ts"],
		environment: "node",
		include: ["test/bench/**/*.bench.ts"],
		globalSetup: process.env.BENCH_CHECK === "true" ? undefined : "./test.setup.ts",
		testTimeout: 120000, // 2 minutes per test (benchmarks take longer)
		hookTimeout: 60000, // 1 minute for setup/teardown
	},
	resolve: {
		alias: {
			"@": path.resolve(import.meta.dirname, "./src"),
		},
	},
});
