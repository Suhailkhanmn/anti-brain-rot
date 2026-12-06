import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { verifyBundleInventory } from "../scripts/install-support.mjs";

const app = process.env.ANTI_BRAIN_ROT_APP ?? join(homedir(), "Applications/Anti Brain Rot.app");
const binary = join(app, "Contents/MacOS/AntiBrainRot");
const manifestPath = process.env.ANTI_BRAIN_ROT_MANIFEST ?? new URL("../dist/Anti-Brain-Rot-local-source-build.manifest.json", import.meta.url);

/** Every native check is tied to the exact candidate, including its final signed binary. */
test("installed bundle matches the current candidate identity and complete inventory", async () => {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await verifyBundleInventory(app, manifest);
  const result = spawnSync(binary, ["--identity"], { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const identity = JSON.parse(result.stdout);
  assert.equal(identity.buildId, manifest.buildId);
  assert.equal(identity.sourceHash, manifest.sourceHash);
  assert.equal(identity.version, manifest.version);
});

test("current native MCP negotiates and survives malformed and oversized input", () => {
  // These requests never emit lifecycle events or touch the owner's game state.
  const requests = [
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", clientInfo: { name: "native-protocol-check", version: "1" } } }),
    "{broken-json",
    "x".repeat(1_048_577),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "set_work_estimate", arguments: { session_id: "invalid/session", turn_id: "protocol", seconds: 40 } } }),
    JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "set_work_estimate", arguments: { session_id: "protocol", turn_id: "protocol", seconds: -1 } } }),
    JSON.stringify({ jsonrpc: "2.0", id: 5, method: "ping", params: {} }),
  ];
  const result = spawnSync(binary, ["--mcp"], { input: `${requests.join("\n")}\n`, encoding: "utf8", timeout: 10000, maxBuffer: 2_097_152 });
  assert.equal(result.status, 0, result.stderr);
  const replies = result.stdout.trim().split("\n").map(line => JSON.parse(line));
  assert.equal(replies.length, 7);
  assert.equal(replies[0].result.protocolVersion, "2025-03-26");
  assert.equal(replies[1].error.code, -32700);
  assert.equal(replies[2].error.code, -32600);
  assert.equal(replies[3].result.tools[0].name, "set_work_estimate");
  assert.equal(replies[4].result.isError, true);
  assert.equal(replies[5].result.isError, true);
  assert.deepEqual(replies[6].result, {});
});

test("invalid hook input fails before event signing or GUI launch", () => {
  const result = spawnSync(binary, ["--hook"], { input: JSON.stringify({ session_id: "invalid/session", turn_id: "protocol", hook_event_name: "UserPromptSubmit" }), encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /session_id/);
});
