import { defineConfig } from "tsdown";

export default defineConfig({
	entry: ["src/index.ts", "src/worker.ts", "src/monitor-jobs.ts"],
	platform: "node",
	target: "node26",
	format: "esm",
	outDir: "dist",
	sourcemap: true,
	deps: {
		neverBundle: true,
	},
});
