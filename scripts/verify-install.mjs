import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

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
  const result = await request("hooks/list", { cwds: [fileURLToPath(new URL("../", import.meta.url))] });
  console.log(JSON.stringify(result, null, 2));
} finally { clearTimeout(timeout); child.stdin.end(); child.kill(); lines.close(); }
