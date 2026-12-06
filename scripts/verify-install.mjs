import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { generatedConfiguration, verifyBundleInventory } from "./install-support.mjs";
import { resolveCodexRuntime } from "./runtime.mjs";

const manifest = JSON.parse(await readFile(new URL("../dist/Anti-Brain-Rot-local-source-build.manifest.json", import.meta.url), "utf8"));
await verifyBundleInventory(join(homedir(), "Applications/Anti Brain Rot.app"), manifest);
const runtime = await resolveCodexRuntime(process.env);
const binary = join(homedir(), "Applications/Anti Brain Rot.app/Contents/MacOS/AntiBrainRot");
const configuration = JSON.parse(generatedConfiguration(binary).get("plugin/hooks/hooks.json"));
const names = { UserPromptSubmit: "userPromptSubmit", Stop: "stop", Interrupt: "interrupt", SessionEnd: "sessionEnd", PermissionRequest: "permissionRequest", PreModelRequest: "preModelRequest", PreToolUse: "preToolUse" };
const expected = new Map(Object.entries(configuration.hooks).map(([name, definitions]) => [names[name], { command: definitions[0].hooks[0].command, timeoutSec: definitions[0].hooks[0].timeout, matcher: definitions[0].matcher ?? null }]));

const child = spawn(runtime.binary, ["app-server"], { stdio: ["pipe", "pipe", "pipe"] });
const lines = createInterface({ input: child.stdout });
const pending = new Map();
let sequence = 0;
const timeout = setTimeout(() => { process.stderr.write("Codex installation verification timed out.\n"); child.kill(); process.exitCode = 1; }, 15000);
child.stderr.resume();
child.on("error", error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
lines.on("line", line => {
  const message = JSON.parse(line);
  const request = pending.get(message.id);
  if (request) { pending.delete(message.id); message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result); }
});
function request(method, params) {
  const id = ++sequence;
  return new Promise((resolve,reject) => { pending.set(id,{resolve,reject}); child.stdin.write(`${JSON.stringify({ id, method, params })}\n`); });
}
try {
  await request("initialize", { clientInfo: { name: "interlude-install-check", version: "1.0.0" }, capabilities: { experimentalApi: true } });
  child.stdin.write('{"method":"initialized"}\n');
  const result = await request("hooks/list", { cwds: [fileURLToPath(new URL("../", import.meta.url)), "/tmp"] });
  assert.equal(result.data.length, 2, "Expected hook results for both workspaces");
  for (const location of result.data) {
    assert.deepEqual(location.errors, [], `Hook configuration errors in ${location.cwd}`);
    const hooks = location.hooks.filter(hook => hook.pluginId === "interlude@interlude-local");
    assert.deepEqual(hooks.map(hook => hook.eventName).sort(), [...expected.keys()].sort(), `Expected each of the seven lifecycle events exactly once in ${location.cwd}`);
    for (const hook of hooks) {
      const definition = expected.get(hook.eventName);
      assert.equal(hook.handlerType, "command");
      assert.equal(hook.command, definition.command, "A hook points to a different executable");
      assert.equal(hook.timeoutSec, definition.timeoutSec);
      assert.equal(hook.matcher, definition.matcher);
      assert.equal(hook.async, false);
      const loaded = JSON.parse(await readFile(hook.sourcePath, "utf8"));
      assert.deepEqual(loaded, configuration, "Loaded hook source differs from the current generated definitions");
      assert.equal(hook.enabled, true, `${hook.eventName} is disabled`);
      assert.equal(hook.trustStatus, "trusted", `${hook.eventName} requires review in Codex's /hooks browser`);
    }
    console.log(`Fresh Codex runtime: all seven Anti Brain Rot hooks enabled and trusted in ${location.cwd}.`);
  }
  console.log(`Verified installed build ${manifest.buildId} from source ${manifest.sourceHash}. Existing desktop chats must reload after integration changes; this check does not inspect their in-memory configuration.`);
} finally { clearTimeout(timeout); child.stdin.end(); child.kill(); lines.close(); }
