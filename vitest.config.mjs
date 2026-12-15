import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";

export default defineConfig({
	test: {
		include: ["tests/**/*.test.ts"],
		environment: "node",
	},
	resolve: {
		alias: {
			// Only used by the DOM smoke test; the plugin bundle uses the real modules.
			obsidian: fileURLToPath(new URL("./tests/mocks/obsidian.ts", import.meta.url)),
			"force-graph": fileURLToPath(new URL("./tests/mocks/force-graph.ts", import.meta.url)),
		},
	},
});
