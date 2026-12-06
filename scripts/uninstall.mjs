import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { stopGui, uninstallApplication } from "./install-support.mjs";
import { resolveCodexRuntime, runCommand, verifyCodexPluginCapabilities } from "./runtime.mjs";

if (process.platform !== "darwin") throw new Error("Removal is supported on macOS only.");
const root = fileURLToPath(new URL("../", import.meta.url));
const runtime = await resolveCodexRuntime(process.env);
verifyCodexPluginCapabilities(runtime, runCommand);
console.log(JSON.stringify(await uninstallApplication({ root, home: homedir(), runtime }, { run: runCommand, stopGui }), null, 2));
