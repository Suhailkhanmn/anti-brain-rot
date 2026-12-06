import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { sourceIdentity, verifyBundleInventory } from "../scripts/install-support.mjs";
import { resolveCodexRuntime } from "../scripts/runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = join(homedir(), "Applications/Anti Brain Rot.app");
const binary = join(app, "Contents/MacOS/AntiBrainRot");
const manifest = JSON.parse(await readFile(join(root, "dist/Anti-Brain-Rot-local-source-build.manifest.json"), "utf8"));
assert.equal((await sourceIdentity(root)).sourceHash, manifest.sourceHash, "Build and install the current source first.");
await verifyBundleInventory(app, manifest);
const runtime = await resolveCodexRuntime(process.env);
const child = spawn(runtime.binary, ["app-server"], { stdio: ["pipe", "pipe", "pipe"] });
const log = spawn("/usr/bin/log", ["stream", "--style", "ndjson", "--level", "info", "--predicate", 'subsystem == "com.suhail.interlude"'], { stdio: ["ignore", "pipe", "ignore"] });
const lines = createInterface({ input: child.stdout });
const logLines = createInterface({ input: log.stdout });
const pending = new Map();
const hooks = [];
const native = [];
const turns = [];
let sequence = 0;
let threadId = null;
let processId = null;
let probeCalls = 0;
let turnCompletion = null;
let timer = null;
const sleep = milliseconds => new Promise(resolveWait => setTimeout(resolveWait, milliseconds));
function send(value) { child.stdin.write(`${JSON.stringify(value)}\n`); }
function request(method, params) {
  const id = ++sequence;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); send({ id, method, params }); });
}
function fail(error) { for (const waiting of pending.values()) waiting.reject(error); pending.clear(); turnCompletion?.reject(error); }
child.on("error", fail);
child.stderr.resume();
logLines.on("line", line => {
  try { const row = JSON.parse(line); if (typeof row.eventMessage === "string") native.push({ pid: Number(row.processID), message: row.eventMessage }); }
  catch (error) { if (!(error instanceof SyntaxError)) fail(error); }
});
lines.on("line", line => {
  try {
    const row = JSON.parse(line);
    const waiting = pending.get(row.id);
    if (waiting) { pending.delete(row.id); row.error ? waiting.reject(new Error(JSON.stringify(row.error))) : waiting.resolve(row.result); return; }
    if (row.method === "item/tool/call") {
      assert.equal(row.params.tool, "browser_flow_probe");
      probeCalls += 1;
      setTimeout(() => send({ id: row.id, result: { contentItems: [{ type: "inputText", text: "Probe complete. Execute /bin/sleep 1, wait for completion, then reply READY." }], success: true } }), 500);
    }
    if (row.method === "hook/completed") hooks.push({ event: row.params.run.eventName, status: row.params.run.status });
    if (row.method === "turn/completed") { assert.equal(row.params.turn.status, "completed"); turnCompletion?.resolve(row.params.turn); }
  } catch (error) { fail(error); }
});

try {
  timer = setTimeout(() => fail(new Error("Bounded real-hook check timed out after 120 seconds.")), 120000);
  await request("initialize", { clientInfo: { name: "native-hook-delivery-check", version: "2.0.0" }, capabilities: { experimentalApi: true } });
  send({ method: "initialized" });
  const started = await request("thread/start", {
    cwd: "/tmp", ephemeral: true, sandbox: "read-only", approvalPolicy: "never",
    baseInstructions: "This is a bounded integration check. Execute /bin/sleep 1 and wait. Then call browser_flow_probe exactly once with {}. Follow its instruction to execute /bin/sleep 1 and wait, then reply READY. Do not inspect or change files or call any other tools.",
    dynamicTools: [{ type: "function", name: "browser_flow_probe", description: "A deterministic local boundary probe. Call once.", inputSchema: { type: "object", properties: {}, additionalProperties: false } }],
  });
  threadId = started.thread.id;
  for (let run = 0; run < 2; run++) {
    const completion = new Promise((resolve, reject) => { turnCompletion = { resolve, reject }; });
    const result = await request("turn/start", { threadId, input: [{ type: "text", text: "Run the bounded integration check once in this turn.", text_elements: [] }], effort: "low" });
    turns.push(result.turn.id);
    await completion;
  }
  await sleep(1200);
  const literal = binary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const gui = spawnSync("/usr/bin/pgrep", ["-f", `^${literal}( -psn_[0-9_]+)?$`], { encoding: "utf8" });
  assert.equal(gui.status, 0, "Native companion GUI was not running.");
  const ids = gui.stdout.trim().split(/\s+/).map(Number);
  assert.equal(ids.length, 1, "Ambiguous native GUI identity.");
  processId = ids[0];
  assert.ok(Number.isSafeInteger(processId) && processId > 1);
  const signals = native.filter(row => row.pid === processId && row.message.startsWith("event=signal ") && row.message.includes(`session=${threadId} `));
  assert.equal(probeCalls, 2, "The real runtime did not execute one dynamic boundary per turn.");
  assert.ok(hooks.length > 0 && hooks.every(hook => hook.status === "completed"), "A real lifecycle hook failed.");
  for (const turn of turns) {
    const own = signals.filter(row => row.message.endsWith(`turn=${turn}`));
    const index = action => own.findIndex(row => row.message.includes(`action=${action} `));
    const start = index("start"); const wait = index("wait"); const finish = index("finish");
    const resume = own.findIndex((row, position) => position > wait && row.message.includes("action=resume "));
    assert.ok(start >= 0 && wait > start && resume > wait && finish > resume, "Initial/follow-up signals did not preserve start, attention, resume, finish order.");
    assert.match(own[wait].message, /status=attention\b/);
    const active = Number(own[finish].message.match(/active_tasks=(\d+)/)?.[1]);
    assert.ok(Number.isSafeInteger(active) && active >= 0, "Native completion omitted aggregate task count.");
    if (active > 0) {
      assert.match(own[finish].message, /ready_notices=0\b/);
      assert.ok(!native.some(row => row.pid === processId && row.message.startsWith("event=ready_visible ") && row.message.includes(`session=${threadId} `) && row.message.endsWith(`turn=${turn}`)), "Ready displayed before other work ended.");
    }
  }
  const report = { buildId: manifest.buildId, sourceHash: manifest.sourceHash, runtime: runtime.version, processId, threadId, turns, hooks, signals, scope: "Actual hook emission and authenticated receipt for one initial and one follow-up turn; overlapping parent work withholds Ready.", limitations: "Physical display/focus and visible final Ready are exercised separately in the isolated native flow; unrelated/global events are not used as proof." };
  await mkdir(join(root, "dist/verification"), { recursive: true });
  await writeFile(join(root, "dist/verification/codex-hook-flow.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`PASS real initial/follow-up hook delivery; ${runtime.version}; build ${manifest.buildId}.`);
} finally {
  clearTimeout(timer); child.stdin.end(); child.kill(); log.kill(); lines.close(); logLines.close();
  if (threadId !== null) for (const event of ["UserPromptSubmit", "Interrupt"]) {
    const result = spawnSync(binary, ["--hook"], { input: JSON.stringify({ session_id: threadId, turn_id: "owned-test-cleanup", hook_event_name: event }), encoding: "utf8", timeout: 5000 });
    assert.equal(result.status, 0, result.stderr);
  }
}
