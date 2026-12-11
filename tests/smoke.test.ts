import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, resolveConfigPath, sanitizeSettings } from "../src/settings";

describe("settings", () => {
	it("drops obsolete 1.x keys and clamps ranges", () => {
		const s = sanitizeSettings({ allowedTagPrefixes: ["DOM/"], graphK: 99, folderFilter: "x" });
		expect(s).not.toHaveProperty("allowedTagPrefixes");
		expect(s.graphK).toBe(30);
		expect(s.extractionPath).toBe(DEFAULT_SETTINGS.extractionPath);
	});
	it("puts the config next to the extraction file by default", () => {
		expect(resolveConfigPath({ ...DEFAULT_SETTINGS, extractionPath: "a/b/x.json" })).toBe("a/b/tagflow-config.json");
	});
});
