import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { sourceIdentity, verifyBundleInventory } from "../scripts/install-support.mjs";
import { requireIsolatedGuiTest } from "../scripts/gui-test-support.mjs";
import { runCommand } from "../scripts/runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const original = process.env.ANTI_BRAIN_ROT_APP ?? join(homedir(), "Applications/Anti Brain Rot.app");
const installedBinary = join(original, "Contents/MacOS/AntiBrainRot");
requireIsolatedGuiTest(installedBinary);
const manifest = JSON.parse(await readFile(join(root, "dist/Anti-Brain-Rot-local-source-build.manifest.json"), "utf8"));
assert.equal((await sourceIdentity(root)).sourceHash, manifest.sourceHash, "Build the current stable source before native checks.");
await verifyBundleInventory(original, manifest);
const temporary = await realpath(await mkdtemp(join(tmpdir(), "anti-brain-rot-native-flow-")));
const app = join(temporary, "Anti Brain Rot.app");
const binary = join(app, "Contents/MacOS/AntiBrainRot");
const runId = randomUUID();
const bundleId = `com.suhail.interlude.testing.${runId}`;
const records = [];
let processId = null;
let stream = null;
let lines = null;
let passed = null;
let primaryFailure = null;
const sleep = milliseconds => new Promise(resolveWait => setTimeout(resolveWait, milliseconds));

async function waitFor(predicate, message, milliseconds, afterIndex) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) { requireIsolatedGuiTest(installedBinary); const found = records.find((record, index) => index >= afterIndex && record.pid === processId && predicate(record.message)); if (found) return found; await sleep(50); }
  throw new Error(`${message}. Fixture events: ${JSON.stringify(records.filter(record => record.pid === processId))}`);
}
function hook(event, session, turn) {
  const result = spawnSync(binary, ["--hook"], { input: JSON.stringify({ session_id: session, turn_id: turn, hook_event_name: event }), encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const reply = JSON.parse(result.stdout);
  assert.equal(reply.decision, undefined);
  assert.equal(reply.continue, undefined);
}
function ownEvents() { return records.filter(record => record.pid === processId); }

try {
  await cp(original, app, { recursive: true });
  runCommand("/usr/libexec/PlistBuddy", ["-c", `Set CFBundleIdentifier ${bundleId}`, join(app, "Contents/Info.plist")]);
  runCommand("/usr/bin/codesign", ["--force", "--sign", "-", app]);
  // A unique bundle ID isolates preferences, WKWebView saves and lifecycle credentials.
  runCommand("/usr/bin/defaults", ["write", bundleId, "interlude.videoVisible", "-bool", "false"]);
  stream = spawn("/usr/bin/log", ["stream", "--style", "ndjson", "--level", "info", "--predicate", 'subsystem == "com.suhail.interlude"'], { stdio: ["ignore", "pipe", "ignore"] });
  lines = createInterface({ input: stream.stdout });
  lines.on("line", line => {
    try { const row = JSON.parse(line); if (typeof row.eventMessage === "string" && row.eventMessage.startsWith("event=")) records.push({ time: performance.now(), pid: Number(row.processID), message: row.eventMessage }); }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  });
  await sleep(500);
  requireIsolatedGuiTest(installedBinary);
  runCommand("/usr/bin/open", ["-g", "-a", app, "interlude-codex://start?session=untrusted&turn=untrusted"]);
  const literal = binary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (let attempt = 0; attempt < 40 && processId === null; attempt++) {
    const result = spawnSync("/usr/bin/pgrep", ["-f", `^${literal}( -psn_[0-9_]+)?$`], { encoding: "utf8" });
    const ids = result.stdout.trim().split(/\s+/).map(Number).filter(value => value > 1);
    if (ids.length === 1) processId = ids[0]; else await sleep(100);
  }
  assert.ok(processId, "Could not bind the isolated native GUI process.");
  await waitFor(message => message.startsWith("event=signal_rejected "), "Unauthenticated URL was not rejected", 5000, 0);
  await sleep(300);
  assert.ok(!ownEvents().some(record => /^event=(show|opening_prompt|manual_status)\b/.test(record.message) || record.message === "event=focus target=game"), "Untrusted cold launch changed visibility or focus.");
  const session = `native-${runId}`;
  hook("UserPromptSubmit", session, "short");
  const invitation = await waitFor(message => message.includes("event=opening_prompt state=pending") || message === "event=display_routing state=deferred", "Opening decision missing", 5000, 0);
  assert.notEqual(invitation.message, "event=display_routing state=deferred", "Native walkthrough requires a visible Codex window on the current Space. Bring it into view and hide other companion windows before rerunning; no personal puzzles were changed.");
  hook("Interrupt", session, "short");
  await waitFor(message => message.includes("action=cancel") && message.includes("turn=short"), "Short cancellation was not delivered", 5000, 0);
  assert.ok(!ownEvents().some(record => record.message.startsWith("event=show ")), "Cancelled countdown opened the game.");
  const boundary = performance.now();
  const longCursor = records.length;
  hook("UserPromptSubmit", session, "long");
  await waitFor(message => message.startsWith("event=opening_prompt state=pending"), "Fresh invitation missing", 5000, longCursor);
  const show = await waitFor(message => message.startsWith("event=show "), "Default invitation did not open the game", 10000, longCursor);
  assert.ok(show.time - boundary >= 4400, "Game opened before the five-second choice elapsed.");
  const mode = show.message.match(/mode=(\w+)/)?.[1];
  if (mode === "companion") {
    const field = name => {
      const value = Number(show.message.match(new RegExp(`${name}=(\\d+)`))?.[1]);
      assert.ok(Number.isSafeInteger(value) && value > 0, `Missing/invalid ${name} in native placement evidence.`);
      return value;
    };
    assert.equal(field("actual_display"), field("target_display"));
    assert.notEqual(field("target_display"), field("host_display"));
    assert.equal(field("foreground_before"), field("foreground_after"), "Companion opening changed foreground app.");
  } else await waitFor(message => message === "event=fullscreen state=entered", "Native full screen did not finish", 7000, 0);
  const other = `overlap-${runId}`;
  hook("UserPromptSubmit", other, "work");
  hook("Stop", session, "long");
  const held = await waitFor(message => message.includes("action=finish") && message.includes(`session=${session}`) && message.includes("turn=long"), "Overlapping completion missing", 5000, 0);
  assert.match(held.message, /active_tasks=1\b/);
  assert.match(held.message, /ready_notices=0\b/);
  assert.ok(!ownEvents().some(record => record.message.startsWith("event=ready_visible")), "Ready appeared while another task was active.");
  const attentionCursor = records.length;
  runCommand("/usr/bin/open", ["-a", app]);
  await waitFor(message => message === "event=focus target=game", "Manual opening did not activate the isolated game", 5000, attentionCursor);
  hook("PermissionRequest", other, "work");
  await waitFor(message => message.includes("action=approval") && message.includes(`session=${other}`) && message.includes("status=attention"), "Input state missing", 5000, 0);
  await waitFor(message => message.startsWith("event=input_visible") && message.includes(`session=${other}`), "Visible input notice missing", 5000, attentionCursor);
  assert.ok(!ownEvents().some(record => records.indexOf(record) >= attentionCursor && record.message.startsWith("event=return focus=codex ")), "Input request returned focus automatically.");
  const resumeCursor = records.length;
  hook("PreModelRequest", other, "work");
  await waitFor(message => message.includes("action=resume") && message.includes(`session=${other}`) && message.includes("status=working"), "Resume state missing", 5000, 0);
  await waitFor(message => message.startsWith("event=show "), "Resume did not show the native game", 7000, resumeCursor);
  await sleep(1000);
  hook("Stop", other, "work");
  const finish = await waitFor(message => message.includes("action=finish") && message.includes(`session=${other}`), "Final completion missing", 5000, 0);
  assert.match(finish.message, /active_tasks=0\b/);
  assert.match(finish.message, /status=ready\b/);
  await waitFor(message => message.startsWith("event=ready_visible") && message.includes(`session=${other}`), "Visible Ready receipt missing; hide overlapping companion/app windows so the isolated puzzle is exposed", 7000, 0);
  await sleep(300);
  assert.ok(!ownEvents().some(record => records.indexOf(record) > records.indexOf(finish) && record.message.startsWith("event=return focus=codex ")), "Completion returned focus automatically.");
  // Clear only this run's prior notices via normal same-chat follow-ups, then cancel them.
  for (const tracked of [session, other]) { hook("UserPromptSubmit", tracked, "cleanup"); hook("Interrupt", tracked, "cleanup"); }
  const idle = await waitFor(message => message.includes("action=cancel") && message.includes(`session=${other}`) && message.includes("status=idle"), "Terminal cancellation did not report honest idle", 5000, 0);
  assert.match(idle.message, /ready_notices=0\b/);
  assert.ok(!ownEvents().some(record => record.message.startsWith("event=fullscreen_failed")), "Native fullscreen failed.");
  const report = { runId, buildId: manifest.buildId, sourceHash: manifest.sourceHash, fixture: { bundleId, processId, executableSha256: createHash("sha256").update(await readFile(binary)).digest("hex"), changesFromCandidate: ["unique bundle identifier", "fresh ad hoc signature", "isolated video-off preference"] }, mode, checks: ["untrusted cold launch inert", "short cancellation", "five-second default", "native placement/fullscreen", "overlap withholding", "attention/resume", "visible Ready", "completion does not return", "honest terminal idle"], limitations: ["Derived isolated bundle; installed production identity/protocol checked separately", "No puzzle answers or streak changes", "Physical hot-plug, three screens, alternate Spaces and VoiceOver not exercised"], events: ownEvents() };
  const reportPath = join(root, "dist/verification/native-flow.json");
  await mkdir(join(root, "dist/verification"), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  passed = `PASS isolated native workflow (${mode}); build ${manifest.buildId}; report dist/verification/native-flow.json`;
} catch (error) {
  primaryFailure = error;
} finally {
  if (primaryFailure !== null && process.env.ANTI_BRAIN_ROT_RETAIN_FAILURE === "1") {
    await mkdir(join(root, "dist/verification"), { recursive: true });
    await writeFile(join(root, "dist/verification/native-flow-failure.json"), JSON.stringify({ bundleId, processId, app, temporary, events: ownEvents(), error: String(primaryFailure) }, null, 2));
    console.error(JSON.stringify({ retainedFailure: true, bundleId, processId, app }));
    throw primaryFailure;
  }
  const cleanupFailures = [];
  if (processId !== null) {
    try {
      try { process.kill(processId, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
      const deadline = Date.now() + 5000;
      while (true) {
        try { process.kill(processId, 0); } catch (error) { if (error.code === "ESRCH") break; throw error; }
        if (Date.now() >= deadline) throw new Error("Isolated fixture GUI did not quit; fixture state retained for explicit recovery.");
        await sleep(50);
      }
    } catch (error) { cleanupFailures.push(error); }
  }
  lines?.close(); stream?.kill();
  for (const [command, args] of [
    ["/usr/bin/defaults", ["delete", bundleId]],
    ["/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-u", app]],
  ]) {
    try { runCommand(command, args); } catch (error) { cleanupFailures.push(error); }
  }
  if (cleanupFailures.length === 0) {
    for (const location of [join(homedir(), "Library/Application Support", bundleId), join(homedir(), "Library/WebKit", bundleId), join(homedir(), "Library/Caches", bundleId)]) await rm(location, { recursive: true, force: true });
    await rm(temporary, { recursive: true, force: true });
  }
  if (cleanupFailures.length > 0) throw new AggregateError([...(primaryFailure === null ? [] : [primaryFailure]), ...cleanupFailures], `Native test cleanup failed; isolated fixture retained at ${temporary}.`);
}
if (primaryFailure !== null) throw primaryFailure;
console.log(passed);
