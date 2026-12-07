import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { requireIsolatedGuiTest } from "../scripts/gui-test-support.mjs";

const mac = { skip: process.platform !== "darwin" };

test("GUI test isolation refuses a real matching process before any test window is created", mac, async () => {
  const child = spawn(process.execPath, [], { stdio: ["pipe", "ignore", "pipe"] });
  await once(child, "spawn");
  try {
    assert.throws(() => requireIsolatedGuiTest(process.execPath), /GUI test refused.*second puzzle/);
    assert.equal(child.exitCode, null);
  } finally {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }
});

test("GUI test isolation accepts an absent GUI and ignores resident command modes", mac, async () => {
  requireIsolatedGuiTest(`/nonexistent-${randomUUID()}/AntiBrainRot`);
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "ignore", "pipe"] });
  await once(child, "spawn");
  try { requireIsolatedGuiTest(process.execPath); }
  finally {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }
});
