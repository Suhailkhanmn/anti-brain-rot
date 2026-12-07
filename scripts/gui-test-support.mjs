import { spawnSync } from "node:child_process";
import { guiProcessPattern } from "./install-support.mjs";

/** Refuse a disposable GUI beside the person's installed app; resident hook/MCP helpers are allowed. */
/** @param {string} installedBinary @returns {void} */
export function requireIsolatedGuiTest(installedBinary) {
  const result = spawnSync("/usr/bin/pgrep", ["-f", guiProcessPattern(installedBinary)], { encoding: "utf8", timeout: 5000 });
  if (result.error) throw new Error("Could not check GUI test isolation. No test app should be opened.", { cause: result.error });
  if (result.status === 0) throw new Error("GUI test refused: the installed app is running. A disposable copy would show a second puzzle. Use the installed app for live checks; run isolated GUI tests outside active Codex work with the main app quit.");
  if (result.status !== 1) throw new Error(`GUI test isolation check failed (pgrep exit ${result.status}): ${result.stderr.trim()}`);
}
