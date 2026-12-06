import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installApplication, stopGui } from "./install-support.mjs";
import { resolveCodexRuntime, runCommand, verifyCodexPluginCapabilities } from "./runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error("Anti Brain Rot supports Apple Silicon Macs only.");
if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Installation requires Node.js 24 or later.");
if (Number(runCommand("/usr/bin/sw_vers", ["-productVersion"]).split(".")[0]) < 14) throw new Error("Anti Brain Rot requires macOS 14 or later.");
const runtime = await resolveCodexRuntime(process.env);
verifyCodexPluginCapabilities(runtime, runCommand);
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const manifest = JSON.parse(await readFile(join(root, "dist/Anti-Brain-Rot-local-source-build.manifest.json"), "utf8"));
if (manifest.version !== version || manifest.channel !== "local-source-build" || typeof manifest.archiveSha256 !== "string") throw new Error("Build manifest does not match this source checkout. Run npm run build first.");
const result = await installApplication({ root, home: homedir(), codexHome: process.env.CODEX_HOME ?? join(homedir(), ".codex"), archive: join(root, "dist/Anti-Brain-Rot-local-source-build.zip"), manifest, expectedVersion: version, runtime }, { run: runCommand, stopGui });
console.log(JSON.stringify({ ...result, codexVersion: runtime.version, next: "Review and trust the seven hooks in Codex /hooks, fully quit/reopen Codex, then run npm run verify:installed. Hook-containing plugins use manual desktop installation and cannot enter the public directory." }, null, 2));
