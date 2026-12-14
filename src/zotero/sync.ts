import type { App } from "obsidian";

/** Ask ZotFlow to sync, if it is installed. */
export function runZotflowSync(app: App): boolean {
	const commands = (app as unknown as { commands?: { executeCommandById(id: string): boolean } }).commands;
	return !!commands?.executeCommandById("zotflow:sync-all-libraries");
}
