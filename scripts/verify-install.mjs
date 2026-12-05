import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const child = spawn("/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex", ["app-server"], { stdio: ["pipe", "pipe", "pipe"] });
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
    assert.equal(hooks.length, 7, `Expected seven Anti Brain Rot hooks in ${location.cwd}`);
    for (const hook of hooks) {
      assert.equal(hook.enabled, true, `${hook.eventName} is disabled`);
      assert.equal(hook.trustStatus, "trusted", `${hook.eventName} requires review in Codex's /hooks browser`);
    }
    console.log(`Fresh Codex runtime: all seven Anti Brain Rot hooks enabled and trusted in ${location.cwd}.`);
  }
  console.log("Existing desktop chats must reload after installation; this check does not inspect their in-memory configuration.");
} finally { clearTimeout(timeout); child.stdin.end(); child.kill(); lines.close(); }
