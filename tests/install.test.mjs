import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bundleFileHashes, generatedConfiguration, guiProcessPattern, inspectArchive, installApplication, sourceIdentity, uninstallApplication, verifyBundleInventory } from "../scripts/install-support.mjs";
import { resolveCodexRuntime, runCommand, verifyCodexPluginCapabilities } from "../scripts/runtime.mjs";

const mac = { skip: process.platform !== "darwin" };
const fixtureCLI = `
import {readFileSync,writeFileSync} from "node:fs";
const args=process.argv.slice(2);
if(args[0]==="--version"){console.log("codex-cli 0.0.1-fixture");process.exit(0);}
if(args.includes("--help")){console.log("Usage: fixture --json");process.exit(0);}
const state=JSON.parse(readFileSync(process.env.FIXTURE_STATE,"utf8"));
const save=()=>writeFileSync(process.env.FIXTURE_STATE,JSON.stringify(state));
if(args[0]!=="plugin")throw new Error("Unexpected fixture command");
if(args[1]==="marketplace"&&args[2]==="list")console.log(JSON.stringify({marketplaces:state.marketplace?[state.marketplace]:[]}));
else if(args[1]==="list")console.log(JSON.stringify({installed:[...(state.plugin?[state.plugin]:[]),...state.others]}));
else if(args[1]==="marketplace"&&args[2]==="add"){
  state.marketplace={name:"interlude-local",root:args[3]};save();
  if(process.env.FIXTURE_FAILURE==="marketplace-add"){process.stderr.write("Injected marketplace failure");process.exit(2);}
  console.log("{}");
}else if(args[1]==="add"){
  if(process.env.FIXTURE_FAILURE==="plugin-add"){state.plugin=null;save();process.stderr.write("Injected plugin failure");process.exit(2);}
  state.plugin={pluginId:"interlude@interlude-local",version:"1.3.0",installed:true,enabled:true};save();console.log("{}");
}else if(args[1]==="remove"){
  if(process.env.FIXTURE_FAILURE==="plugin-remove"){process.stderr.write("Injected removal failure");process.exit(2);}
  state.plugin=null;save();console.log("{}");
}else if(args[1]==="marketplace"&&args[2]==="remove"){state.marketplace=null;save();console.log("{}");}
else throw new Error("Unexpected fixture command");
`;

test("GUI process matching is exact and excludes every resident command mode", () => {
  const binary = "/Applications/Anti [Brain] Rot (test).app/Contents/MacOS/AntiBrainRot";
  const pattern = new RegExp(guiProcessPattern(binary));
  assert.equal(pattern.test(binary), true);
  assert.equal(pattern.test(`${binary} -psn_0_123`), true);
  for (const argument of ["--mcp", "--hook", "--estimate", "--identity", "--something-else"]) assert.equal(pattern.test(`${binary} ${argument}`), false);
  assert.equal(pattern.test(binary.replace(".app", "Xapp")), false);
});

async function makeFixture(t) {
  const temporary = await mkdtemp(join(tmpdir(), "anti-brain-rot-install-test-"));
  t.after(async () => { await rm(temporary, { recursive: true, force: true }); });
  const root = join(temporary, "source");
  const home = join(temporary, "user");
  const oldApp = join(home, "Applications/Anti Brain Rot.app");
  const candidate = join(temporary, "candidate/Anti Brain Rot.app");
  const stateFile = join(temporary, "cli-state.json");
  const cli = join(temporary, "codex-fixture.mjs");
  const archive = join(temporary, "candidate.zip");
  await mkdir(root);
  await writeFile(join(root, "package.json"), '{"version":"2.0.0"}');
  for (const [app, marker] of [[oldApp, "old-binary"], [candidate, "candidate-binary"]]) {
    await mkdir(join(app, "Contents/MacOS"), { recursive: true });
    await mkdir(join(app, "Contents/Resources"));
    await writeFile(join(app, "Contents/MacOS/AntiBrainRot"), marker);
    await writeFile(join(app, "Contents/Info.plist"), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.suhail.interlude</string><key>CFBundleShortVersionString</key><string>2.0.0</string><key>LSMinimumSystemVersion</key><string>14.0</string></dict></plist>`);
    for (const notice of ["LICENSE.txt", "Microsoft-VSCode-License.txt", "Build-Provenance.json"]) await writeFile(join(app, "Contents/Resources", notice), "fixture");
  }
  await writeFile(join(oldApp, "Contents/obsolete.txt"), "must not survive a whole-bundle update");
  const binary = join(oldApp, "Contents/MacOS/AntiBrainRot");
  for (const [path, content] of generatedConfiguration(binary)) { await mkdir(join(root, path, ".."), { recursive: true }); await writeFile(join(root, path), content); }
  await mkdir(join(home, "Library/FixtureSavedState"), { recursive: true });
  await writeFile(join(home, "Library/FixtureSavedState/round.json"), '{"unsolvedEntry":1,"streak":0}');
  const cache = join(home, ".codex/plugins/cache/interlude-local/interlude/1.3.0");
  await mkdir(cache, { recursive: true });
  await writeFile(join(cache, "previous-plugin.txt"), "exact old plugin fixture");
  await writeFile(stateFile, JSON.stringify({ marketplace: { name: "interlude-local", root }, plugin: { pluginId: "interlude@interlude-local", version: "1.3.0", installed: true, enabled: true }, others: [] }));
  await writeFile(cli, `#!${process.execPath}\n${fixtureCLI}`, { mode: 0o700 });
  runCommand("/usr/bin/ditto", ["-c", "-k", "--keepParent", candidate, archive]);
  const source = await sourceIdentity(root);
  const bundleFiles = await bundleFileHashes(candidate);
  const manifest = { ...source, bundleFiles, executableSha256: bundleFiles.find(file => file.path === "Contents/MacOS/AntiBrainRot").sha256, archiveSha256: createHash("sha256").update(await readFile(archive)).digest("hex") };
  const calls = [];
  const stopped = [];
  let failure = "";
  const run = (command, args) => {
    calls.push({ command, args });
    if (command === cli) {
      const result = spawnSync(command, [...args], { encoding: "utf8", env: { ...process.env, FIXTURE_STATE: stateFile, FIXTURE_FAILURE: failure } });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout.trim();
    }
    if (command === "/usr/bin/lipo") return failure === "architecture" ? "x86_64" : "arm64";
    if (command === "/usr/bin/codesign") { if (failure === "signature") throw new Error("Injected signature failure"); return ""; }
    if (command.endsWith("/lsregister")) return "";
    return runCommand(command, args);
  };
  const services = { run, stopGui: async executable => { stopped.push(executable); if (failure === "stop") throw new Error("Injected GUI quit failure"); } };
  return { temporary, root, home, oldApp, binary, archive, candidate, stateFile, cli, manifest, calls, stopped, services, fail: phase => { failure = phase; }, options: { root, home, codexHome: join(home, ".codex"), archive, expectedVersion: "2.0.0", manifest, runtime: { binary: cli, version: "0.0.1-fixture" } } };
}

test("runtime override is executable/version checked and an invalid override never silently changes runtimes", mac, async t => {
  const fixture = await makeFixture(t);
  const runtime = await resolveCodexRuntime({ CODEX_BINARY: fixture.cli });
  assert.equal(runtime.version, "0.0.1-fixture");
  verifyCodexPluginCapabilities(runtime, fixture.services.run);
  await assert.rejects(resolveCodexRuntime({ CODEX_BINARY: join(fixture.temporary, "missing"), PATH: process.env.PATH }), /CODEX_BINARY is not executable/);
});

test("staged update replaces the complete bundle, preserves saved state and never terminates MCP residents", mac, async t => {
  const fixture = await makeFixture(t);
  const result = await installApplication(fixture.options, fixture.services);
  assert.equal(result.status, "installed-awaiting-hook-review-and-runtime-reload");
  assert.equal(await readFile(fixture.binary, "utf8"), "candidate-binary");
  await assert.rejects(access(join(fixture.oldApp, "Contents/obsolete.txt")), { code: "ENOENT" });
  assert.deepEqual(fixture.stopped, [fixture.binary]);
  assert.equal(await readFile(join(fixture.home, "Library/FixtureSavedState/round.json"), "utf8"), '{"unsolvedEntry":1,"streak":0}');
  assert.ok(!fixture.calls.some(call => call.command.includes("pkill") || call.args.includes("--mcp")));
  await verifyBundleInventory(fixture.oldApp, fixture.manifest);
});

test("archive/signature/architecture failures leave the prior app/configuration untouched before GUI stop", mac, async t => {
  for (const phase of ["signature", "zip", "architecture"]) {
    const fixture = await makeFixture(t);
    const previous = await readFile(join(fixture.root, "plugin/hooks/hooks.json"), "utf8");
    if (phase === "zip") fixture.options.manifest.archiveSha256 = "0".repeat(64);
    else fixture.fail(phase);
    await assert.rejects(installApplication(fixture.options, fixture.services));
    assert.equal(await readFile(fixture.binary, "utf8"), "old-binary");
    assert.equal(await readFile(join(fixture.root, "plugin/hooks/hooks.json"), "utf8"), previous);
    assert.deepEqual(fixture.stopped, []);
    assert.ok(!(await readdir(join(fixture.home, "Applications"))).some(name => name.startsWith(".anti-brain-rot")));
  }
});

test("snapshot and GUI quit failures release the lock without registration mutation", mac, async t => {
  for (const phase of ["snapshot", "stop"]) {
    const fixture = await makeFixture(t);
    const state = await readFile(fixture.stateFile, "utf8");
    if (phase === "snapshot") { await rm(join(fixture.root, "plugin/.mcp.json")); await mkdir(join(fixture.root, "plugin/.mcp.json")); }
    else fixture.fail("stop");
    await assert.rejects(installApplication(fixture.options, fixture.services));
    assert.equal(await readFile(fixture.binary, "utf8"), "old-binary");
    assert.equal(await readFile(fixture.stateFile, "utf8"), state);
    await assert.rejects(access(join(fixture.home, "Applications/.anti-brain-rot-install.lock")), { code: "ENOENT" });
  }
});

test("registration failures restore app/configuration and retain a precise repair snapshot", mac, async t => {
  for (const phase of ["marketplace-add", "plugin-add"]) {
    const fixture = await makeFixture(t);
    const previous = await readFile(join(fixture.root, "plugin/.mcp.json"), "utf8");
    fixture.fail(phase);
    await assert.rejects(installApplication(fixture.options, fixture.services), /Repair required/);
    assert.equal(await readFile(fixture.binary, "utf8"), "old-binary");
    assert.equal(await readFile(join(fixture.root, "plugin/.mcp.json"), "utf8"), previous);
    const recoveryName = (await readdir(join(fixture.home, "Applications"))).find(name => name.startsWith(".anti-brain-rot-install-"));
    assert.ok(recoveryName);
    const recovery = join(fixture.home, "Applications", recoveryName);
    assert.equal(JSON.parse(await readFile(join(recovery, "recovery.json"), "utf8")).applicationIdentifier, "com.suhail.interlude");
    assert.equal(await readFile(join(recovery, "previous-plugin/previous-plugin.txt"), "utf8"), "exact old plugin fixture");
  }
});

test("source/artifact mismatches and archive symlinks are rejected before extraction or GUI stop", mac, async t => {
  const changed = await makeFixture(t);
  await writeFile(join(changed.root, "package.json"), '{"version":"2.0.0","changed":true}');
  await assert.rejects(installApplication(changed.options, changed.services), /Current source differs/);
  assert.deepEqual(changed.calls, []);
  const fixture = await makeFixture(t);
  const bytes = await readFile(fixture.archive);
  const offset = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(offset >= 0);
  bytes.writeUInt32LE(0xa1ff0000, offset + 38);
  assert.throws(() => inspectArchive(bytes), /symbolic-link/);
  await writeFile(fixture.archive, bytes);
  fixture.options.manifest.archiveSha256 = createHash("sha256").update(bytes).digest("hex");
  await assert.rejects(installApplication(fixture.options, fixture.services), /symbolic-link/);
  assert.ok(!fixture.calls.some(call => call.command === "/usr/bin/ditto"));
  assert.deepEqual(fixture.stopped, []);
  const altered = await makeFixture(t);
  await writeFile(join(altered.candidate, "Contents/MacOS/AntiBrainRot"), "changed-after-manifest");
  const differentArchive = join(altered.temporary, "different.zip");
  runCommand("/usr/bin/ditto", ["-c", "-k", "--keepParent", altered.candidate, differentArchive]);
  altered.options.archive = differentArchive;
  altered.options.manifest.archiveSha256 = createHash("sha256").update(await readFile(differentArchive)).digest("hex");
  await assert.rejects(installApplication(altered.options, altered.services), /bundle bytes do not match/);
  assert.deepEqual(altered.stopped, []);
});

test("uninstall removes only owned integration/app and reinstall retains unfinished personal data", mac, async t => {
  const fixture = await makeFixture(t);
  const result = await uninstallApplication(fixture.options, fixture.services);
  assert.equal(result.status, "removed");
  await assert.rejects(access(fixture.oldApp), { code: "ENOENT" });
  await assert.rejects(access(join(fixture.root, "plugin/.mcp.json")), { code: "ENOENT" });
  assert.equal(await readFile(join(fixture.home, "Library/FixtureSavedState/round.json"), "utf8"), '{"unsolvedEntry":1,"streak":0}');
  await uninstallApplication(fixture.options, fixture.services);
  await installApplication(fixture.options, fixture.services);
  assert.equal(await readFile(fixture.binary, "utf8"), "candidate-binary");
  assert.equal(await readFile(join(fixture.home, "Library/FixtureSavedState/round.json"), "utf8"), '{"unsolvedEntry":1,"streak":0}');
});

test("uninstall refuses customized files and preserves an app when deregistration fails", mac, async t => {
  const customized = await makeFixture(t);
  await writeFile(join(customized.root, "plugin/.mcp.json"), '{"mcpServers":{"unrelated":{"command":"keep"}}}');
  const before = await readFile(customized.stateFile, "utf8");
  await assert.rejects(uninstallApplication(customized.options, customized.services), /customized/);
  assert.equal(await readFile(customized.stateFile, "utf8"), before);
  const fixture = await makeFixture(t);
  fixture.fail("plugin-remove");
  await assert.rejects(uninstallApplication(fixture.options, fixture.services), /Removal did not finish/);
  assert.equal(await readFile(fixture.binary, "utf8"), "old-binary");
});
