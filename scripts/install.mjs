import { mkdir, writeFile, rename } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = join(homedir(), "Applications/Anti Brain Rot.app");
const binary = join(destination, "Contents/MacOS/AntiBrainRot");
const codex = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
const legacyApp = join(homedir(), "Applications/Interlude.app");
await mkdir(join(homedir(), "Applications"), { recursive: true });
const previousApps = [destination, legacyApp].filter(path => existsSync(path));
for (const previousApp of previousApps) {
  const identifier = execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleIdentifier", join(previousApp, "Contents/Info.plist")], { encoding: "utf8" }).trim();
  if (identifier !== "com.suhail.interlude") throw new Error(`An unrelated application is installed at ${previousApp}. Move it before installing Anti Brain Rot.`);
}
for (const previousApp of previousApps) {
  const executable = join(previousApp, previousApp === legacyApp ? "Contents/MacOS/Interlude" : "Contents/MacOS/AntiBrainRot");
  const literal = executable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stopped = spawnSync("/usr/bin/pkill", ["-TERM", "-f", `^${literal}( |$)`]);
  if (stopped.status !== 0 && stopped.status !== 1) throw new Error("The previous Anti Brain Rot process could not be stopped for installation.");
}
if (existsSync(legacyApp)) {
  const backup = join(homedir(), "Library/Application Support/Anti Brain Rot/Previous Installations");
  await mkdir(backup, { recursive: true });
  execFileSync("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-u", legacyApp], { stdio: "inherit" });
  await rename(legacyApp, join(backup, `Interlude-${Date.now()}.bundle`));
}
execFileSync("/usr/bin/ditto", ["-x", "-k", join(root, "dist/Anti-Brain-Rot.zip"), join(homedir(), "Applications")], { stdio: "inherit" });
execFileSync("codesign", ["--verify", "--deep", "--strict", destination], { stdio: "inherit" });
const command = `"${binary}" --hook`;
const hooks = {};
for (const event of ["UserPromptSubmit", "Stop", "Interrupt", "SessionEnd", "PermissionRequest", "PreModelRequest"]) hooks[event] = [{ hooks: [{ type: "command", command, timeout: event === "Interrupt" || event === "SessionEnd" || event === "PreModelRequest" ? 3 : 5 }] }];
hooks.PreToolUse = [{ matcher: ".*(request_user_input|cua_repl|computer_use|browser).*", hooks: [{ type: "command", command, timeout: 3 }] }];
await mkdir(join(root, "plugin/hooks"), { recursive: true });
await writeFile(join(root, "plugin/hooks/hooks.json"), JSON.stringify({ description: "Shows a local brain game while Codex works; returns focus on completion, interruption, questions, approvals, or computer use. Never approves or blocks Codex work.", hooks }, null, 2));
await writeFile(join(root, "plugin/.mcp.json"), JSON.stringify({ mcpServers: { interlude: { command: binary, args: ["--mcp"] } } }, null, 2));
execFileSync("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", destination], { stdio: "inherit" });
execFileSync(codex, ["plugin", "marketplace", "add", root, "--json"], { stdio: "inherit" });
execFileSync(codex, ["plugin", "add", "interlude@interlude-local", "--json"], { stdio: "inherit" });
console.log("Installed Anti Brain Rot and its Codex plugin.");
