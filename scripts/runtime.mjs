import { spawnSync } from "node:child_process";
import { access, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, isAbsolute, join, resolve } from "node:path";

/** @typedef {{ binary: string, version: string }} CodexRuntime */
/** @typedef {(command: string, args: readonly string[]) => string} CommandRunner */

/** Runs one bounded command without a shell; callers receive an actionable failure. */
/** @param {string} command @param {readonly string[]} args @returns {string} */
export function runCommand(command, args) {
  const result = spawnSync(command, [...args], { encoding: "utf8", timeout: 30_000, maxBuffer: 8_388_608 });
  if (result.error) throw new Error(`${basename(command)} could not run: ${result.error.message}`, { cause: result.error });
  if (result.status !== 0) throw new Error(`${basename(command)} ${args.slice(0, 3).join(" ")} failed (exit ${result.status ?? result.signal}): ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** @param {string} path @returns {Promise<boolean>} */
async function isExecutable(path) {
  try { await access(path, constants.X_OK); return true; }
  catch (error) { if (error.code === "ENOENT" || error.code === "EACCES" || error.code === "ENOTDIR") return false; throw error; }
}

/** Explicit CODEX_BINARY never silently falls through to a different installation. */
/** @param {NodeJS.ProcessEnv} environment @returns {Promise<CodexRuntime>} */
export async function resolveCodexRuntime(environment) {
  const home = environment.HOME ?? homedir();
  const explicit = environment.CODEX_BINARY;
  const candidates = explicit ? [isAbsolute(explicit) ? explicit : resolve(explicit)] : [
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    join(home, "Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"),
    "/Applications/Codex.app/Contents/Resources/codex",
    join(home, "Applications/Codex.app/Contents/Resources/codex"),
    ...(environment.PATH ?? "").split(delimiter).filter(Boolean).map(directory => join(directory, "codex")),
  ];
  for (const candidate of [...new Set(candidates)]) {
    if (!await isExecutable(candidate)) continue;
    const binary = await realpath(candidate);
    const output = runCommand(binary, ["--version"]);
    const version = output.match(/\b\d+\.\d+\.\d+(?:[-+][\w.-]+)?\b/)?.[0];
    if (!version) throw new Error("Codex returned an unrecognized version. Set CODEX_BINARY to a supported desktop runtime executable.");
    return { binary, version };
  }
  throw new Error(explicit ? "CODEX_BINARY is not executable. Correct that explicit path before installing." : "Codex was not found in installed apps or PATH. Install the desktop runtime or set CODEX_BINARY explicitly.");
}

/** @param {CodexRuntime} runtime @param {CommandRunner} run @returns {void} */
export function verifyCodexPluginCapabilities(runtime, run) {
  for (const operation of [
    ["plugin", "add"], ["plugin", "remove"], ["plugin", "list"],
    ["plugin", "marketplace", "add"], ["plugin", "marketplace", "remove"], ["plugin", "marketplace", "list"],
  ]) {
    const help = run(runtime.binary, [...operation, "--help"]);
    if (!help.includes("--json")) throw new Error(`Codex ${runtime.version} lacks the required ${operation.join(" ")} JSON interface.`);
  }
}
