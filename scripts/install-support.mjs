import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { access, chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

export const applicationIdentifier = "com.suhail.interlude";
export const pluginIdentifier = "interlude@interlude-local";
export const marketplaceName = "interlude-local";
const launchServices = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
const ownedFiles = ["plugin/hooks/hooks.json", "plugin/.mcp.json"];

/** @typedef {import('./runtime.mjs').CommandRunner} CommandRunner */
/** @typedef {{path:string,sha256:string}} FileHash */
/** @typedef {{sourceHash:string,bundleFiles:FileHash[],executableSha256:string,archiveSha256:string}} ArtifactManifest */
/** @typedef {{root:string, home:string, codexHome:string, archive:string, expectedVersion:string, manifest:ArtifactManifest, runtime:import('./runtime.mjs').CodexRuntime}} InstallOptions */
/** @typedef {{run:CommandRunner, stopGui:(binary:string)=>Promise<void>}} InstallServices */
/** @typedef {{path:string, content:string|null,mode:number|null}} FileSnapshot */
/** @typedef {{name:string,root:string}} MarketplaceRegistration */
/** @typedef {{pluginId:string,version:string,installed:boolean,enabled:boolean}} PluginRegistration */
/** @typedef {{marketplace:MarketplaceRegistration|null,plugin:PluginRegistration|null,otherPlugins:boolean}} Registration */

/** @param {string} path @returns {Promise<boolean>} */
async function exists(path) {
  try { await access(path); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

/** @param {string} directory @returns {Promise<FileHash[]>} */
export async function bundleFileHashes(directory) {
  /** @type {FileHash[]} */
  const hashes = [];
  /** @param {string} path @returns {Promise<void>} */
  async function visit(path) {
    const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error("Artifact inventory cannot include symbolic links.");
    if (info.isDirectory()) { for (const name of (await readdir(path)).sort()) await visit(join(path, name)); return; }
    if (!info.isFile()) throw new Error("Artifact inventory contains an unsupported filesystem entry.");
    hashes.push({ path: relative(directory, path).split(sep).join("/"), sha256: createHash("sha256").update(await readFile(path)).digest("hex") });
  }
  for (const name of (await readdir(directory)).sort()) await visit(join(directory, name));
  return hashes.sort((left, right) => left.path.localeCompare(right.path, "en"));
}

/** Source identity deliberately excludes machine config, dependencies, history and output. */
/** @param {string} root @returns {Promise<{sourceHash:string,sourceFiles:FileHash[]}>} */
export async function sourceIdentity(root) {
  const paths = ["src", "native", "scripts", "tests", "docs", "LICENSES", ".github", ".agents/plugins", "plugin/.codex-plugin", "plugin/skills"];
  /** @type {FileHash[]} */
  const sourceFiles = [];
  for (const directory of paths) if (await exists(join(root, directory))) {
    for (const file of await bundleFileHashes(join(root, directory))) if (!file.path.split("/").includes(".DS_Store")) sourceFiles.push({ path: `${directory}/${file.path}`, sha256: file.sha256 });
  }
  for (const path of ["LICENSE", "package.json", "package-lock.json", "tsconfig.json", "README.md", "PRIVACY.md", "SECURITY.md", "AGENTS.md", ".gitignore"]) if (await exists(join(root, path))) sourceFiles.push({ path, sha256: createHash("sha256").update(await readFile(join(root, path))).digest("hex") });
  sourceFiles.sort((left, right) => left.path.localeCompare(right.path, "en"));
  return { sourceHash: createHash("sha256").update(JSON.stringify(sourceFiles)).digest("hex"), sourceFiles };
}

/** @param {string} app @param {ArtifactManifest} manifest @returns {Promise<void>} */
export async function verifyBundleInventory(app, manifest) {
  if (!Array.isArray(manifest.bundleFiles) || manifest.bundleFiles.length === 0) throw new Error("Build manifest has no bundle inventory.");
  const actual = await bundleFileHashes(app);
  if (JSON.stringify(actual) !== JSON.stringify(manifest.bundleFiles)) throw new Error("Application bundle bytes do not match the candidate build manifest.");
  if (actual.find(file => file.path === "Contents/MacOS/AntiBrainRot")?.sha256 !== manifest.executableSha256) throw new Error("Application executable does not match the candidate build manifest.");
}

/** Inspect central and local ZIP headers before ditto can create any archive entry. */
/** @param {Buffer} bytes @returns {string[]} */
export function inspectArchive(bytes) {
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65_557); offset--) if (bytes.readUInt32LE(offset) === 0x06054b50 && offset + 22 + bytes.readUInt16LE(offset + 20) === bytes.length) { end = offset; break; }
  if (end < 0 || bytes.readUInt16LE(end + 4) !== 0 || bytes.readUInt16LE(end + 6) !== 0) throw new Error("Application ZIP is invalid or spans multiple volumes.");
  const count = bytes.readUInt16LE(end + 10);
  let cursor = bytes.readUInt32LE(end + 16);
  if (count === 0 || count === 0xffff || cursor === 0xffffffff || count > 10_000) throw new Error("Application ZIP has an unsupported entry count or ZIP64 format.");
  /** @type {string[]} */
  const entries = [];
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Application ZIP has an invalid central directory.");
    const flags = bytes.readUInt16LE(cursor + 8);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const recordLength = 46 + nameLength + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32);
    const mode = bytes.readUInt32LE(cursor + 38) >>> 16;
    if (flags & 1 || (mode & 0xf000) === 0xa000) throw new Error("Encrypted or symbolic-link ZIP entries are not allowed.");
    if (![0, 0x4000, 0x8000].includes(mode & 0xf000)) throw new Error("Special filesystem ZIP entries are not allowed.");
    if (cursor + recordLength > end) throw new Error("Application ZIP has a truncated entry.");
    const path = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    if (path.includes("\\") || path.includes("\0") || path.startsWith("/") || path.split("/").some(part => part === ".." || part === ".") || !(path.startsWith("Anti Brain Rot.app/") || path === "Anti Brain Rot.app" || path.startsWith("__MACOSX/"))) throw new Error("Application ZIP has unexpected or unsafe entry paths.");
    const local = bytes.readUInt32LE(cursor + 42);
    if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) throw new Error("Application ZIP has an invalid local header.");
    const localLength = bytes.readUInt16LE(local + 26);
    if (bytes.subarray(local + 30, local + 30 + localLength).toString("utf8") !== path) throw new Error("Application ZIP local and central paths disagree.");
    entries.push(path);
    cursor += recordLength;
  }
  return entries;
}

/** @param {string} path @param {string} text @returns {Promise<void>} */
export async function writeAtomic(path, text) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, text, { mode: 0o600 });
  try { await rename(temporary, path); }
  finally { await rm(temporary, { force: true }); }
}

/** Stable local config generation keeps existing hook definitions unchanged. */
/** @param {string} binary @returns {Map<string,string>} */
export function generatedConfiguration(binary) {
  const command = `"${binary.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("$", "\\$").replaceAll("`", "\\`")}" --hook`;
  const hooks = {};
  for (const event of ["UserPromptSubmit", "Stop", "Interrupt", "SessionEnd", "PermissionRequest", "PreModelRequest"]) hooks[event] = [{ hooks: [{ type: "command", command, timeout: event === "Interrupt" || event === "SessionEnd" || event === "PreModelRequest" ? 3 : 5 }] }];
  hooks.PreToolUse = [{ matcher: ".*(request_user_input|cua_repl|computer_use|browser).*", hooks: [{ type: "command", command, timeout: 3 }] }];
  return new Map([
    [ownedFiles[0], JSON.stringify({ description: "Shows local puzzles while Codex works, notifies when ready, and switches back when you choose or Codex needs attention. Never approves or blocks Codex work.", hooks }, null, 2)],
    [ownedFiles[1], JSON.stringify({ mcpServers: { interlude: { command: binary, args: ["--mcp"] } } }, null, 2)],
  ]);
}

/** @param {string} root @returns {Promise<FileSnapshot[]>} */
async function snapshotFiles(root) {
  return Promise.all(ownedFiles.map(async path => {
    if (!await exists(join(root, path))) return { path, content: null, mode: null };
    const info = await lstat(join(root, path));
    if (!info.isFile()) throw new Error("Generated plugin configuration must be a regular file. No live configuration was changed.");
    return { path, content: await readFile(join(root, path), "utf8"), mode: info.mode & 0o777 };
  }));
}

/** @param {string} root @param {FileSnapshot[]} snapshots @returns {Promise<void>} */
async function restoreFiles(root, snapshots) {
  for (const snapshot of snapshots) {
    if (snapshot.content === null) await rm(join(root, snapshot.path), { force: true });
    else { await writeAtomic(join(root, snapshot.path), snapshot.content); await chmod(join(root, snapshot.path), snapshot.mode); }
  }
}

/** @param {FileSnapshot[]} snapshots @param {string[]} binaries @returns {void} */
function assertOwnedFiles(snapshots, binaries) {
  for (const snapshot of snapshots) if (snapshot.content !== null && !binaries.some(binary => JSON.stringify(JSON.parse(snapshot.content)) === JSON.stringify(JSON.parse(generatedConfiguration(binary).get(snapshot.path))))) throw new Error("Generated plugin configuration was customized. Review it explicitly before installation/removal; no files or registrations were changed.");
}

/** @param {import('./runtime.mjs').CodexRuntime} runtime @param {CommandRunner} run @returns {Registration} */
export function readRegistration(runtime, run) {
  const marketplaces = JSON.parse(run(runtime.binary, ["plugin", "marketplace", "list", "--json"]));
  const plugins = JSON.parse(run(runtime.binary, ["plugin", "list", "--marketplace", marketplaceName, "--json"]));
  if (!Array.isArray(marketplaces?.marketplaces) || !Array.isArray(plugins?.installed) || !marketplaces.marketplaces.every(item => item && typeof item.name === "string" && typeof item.root === "string") || !plugins.installed.every(item => item && typeof item.pluginId === "string" && typeof item.version === "string" && typeof item.installed === "boolean" && typeof item.enabled === "boolean")) throw new Error("Codex returned an unsupported plugin-list schema. Installation was not changed.");
  const marketplace = marketplaces.marketplaces.find(item => item.name === marketplaceName);
  const plugin = plugins.installed.find(item => item.pluginId === pluginIdentifier);
  return {
    marketplace: marketplace ? { name: marketplace.name, root: marketplace.root } : null,
    plugin: plugin ? { pluginId: plugin.pluginId, version: plugin.version, installed: plugin.installed, enabled: plugin.enabled } : null,
    otherPlugins: plugins.installed.some(item => item.pluginId !== pluginIdentifier),
  };
}

/** @param {Registration} registration @param {string} root @returns {void} */
function assertOwnedRegistration(registration, root) {
  if (registration.marketplace && (typeof registration.marketplace.root !== "string" || resolve(registration.marketplace.root) !== resolve(root))) throw new Error("The interlude-local marketplace belongs to another checkout. Run installation/removal from its registered source; no registration was changed.");
}

/** @param {string} app @param {CommandRunner} run @returns {void} */
function assertApplicationIdentity(app, run) {
  const identifier = run("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleIdentifier", join(app, "Contents/Info.plist")]);
  if (identifier !== applicationIdentifier) throw new Error("The destination contains an unrelated application. Move it explicitly before installing/removing Anti Brain Rot.");
}

/** @param {string} directory @returns {Promise<void>} */
async function assertRegularBundle(directory) {
  for (const name of await readdir(directory)) {
    const path = join(directory, name);
    const entry = await lstat(path);
    if (entry.isSymbolicLink()) throw new Error("The application archive contains a symbolic link; this source-build package must contain regular files only.");
    if (entry.isDirectory()) await assertRegularBundle(path);
    else if (!entry.isFile()) throw new Error("The application archive contains an unsupported filesystem entry.");
  }
}

/** All checks run against staging before the old GUI is stopped. */
/** @param {InstallOptions} options @param {string} staging @param {CommandRunner} run @returns {Promise<string>} */
async function stageApplication(options, staging, run) {
  const bytes = await readFile(options.archive);
  const archiveHash = createHash("sha256").update(bytes).digest("hex");
  if (archiveHash !== options.manifest.archiveSha256) throw new Error("Application ZIP does not match its build manifest. Rebuild before installing.");
  inspectArchive(bytes);
  run("/usr/bin/ditto", ["-x", "-k", options.archive, staging]);
  const app = join(staging, "Anti Brain Rot.app");
  await assertRegularBundle(app);
  assertApplicationIdentity(app, run);
  const plist = join(app, "Contents/Info.plist");
  const version = run("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleShortVersionString", plist]);
  if (version !== options.expectedVersion) throw new Error("Staged application version does not match this source checkout. Rebuild before installing.");
  const minimumOS = run("/usr/libexec/PlistBuddy", ["-c", "Print LSMinimumSystemVersion", plist]);
  if (minimumOS !== "14.0") throw new Error("The staged app has an unexpected minimum macOS version.");
  const architectures = run("/usr/bin/lipo", ["-archs", join(app, "Contents/MacOS/AntiBrainRot")]).split(/\s+/);
  if (!architectures.includes("arm64")) throw new Error("The staged app does not support Apple Silicon.");
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
  for (const notice of ["LICENSE.txt", "Microsoft-VSCode-License.txt", "Build-Provenance.json"]) if (!await exists(join(app, "Contents/Resources", notice))) throw new Error(`The staged app is missing ${notice}. Rebuild before installing.`);
  await verifyBundleInventory(app, options.manifest);
  return app;
}

/** Matches only a plain GUI invocation, never --mcp/--hook/--estimate residents. */
/** @param {string} binary @returns {string} */
export function guiProcessPattern(binary) {
  const literal = binary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `^${literal}( -psn_[0-9_]+)?$`;
}

/** @param {string} binary @returns {Promise<void>} */
export async function stopGui(binary) {
  const result = spawnSync("/usr/bin/pgrep", ["-f", guiProcessPattern(binary)], { encoding: "utf8", timeout: 5_000 });
  if (result.error) throw result.error;
  if (result.status === 1) return;
  if (result.status !== 0) throw new Error("The prior companion GUI process could not be identified safely.");
  const pids = result.stdout.trim().split(/\s+/).map(Number);
  for (const pid of pids) {
    if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) throw new Error("An invalid GUI process identifier was returned; installation was stopped.");
    try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  const deadline = Date.now() + 5_000;
  for (const pid of pids) while (true) {
    try { process.kill(pid, 0); } catch (error) { if (error.code === "ESRCH") break; throw error; }
    if (Date.now() >= deadline) throw new Error("The companion GUI did not quit within five seconds. Quit it and retry; MCP processes were not terminated.");
    await new Promise(resolveWait => setTimeout(resolveWait, 50));
  }
}

/** Filesystem replacement is atomic; external registration has an explicit repair state. */
/** @param {InstallOptions} options @param {InstallServices} services @returns {Promise<{status:string,version:string}>} */
export async function installApplication(options, services) {
  if ((await sourceIdentity(options.root)).sourceHash !== options.manifest.sourceHash) throw new Error("Current source differs from the candidate build manifest. Rebuild before installing.");
  const before = readRegistration(options.runtime, services.run);
  assertOwnedRegistration(before, options.root);
  const applications = join(options.home, "Applications");
  const destination = join(applications, "Anti Brain Rot.app");
  const legacy = join(applications, "Interlude.app");
  const binary = join(destination, "Contents/MacOS/AntiBrainRot");
  for (const app of [destination, legacy]) if (await exists(app)) assertApplicationIdentity(app, services.run);
  await mkdir(applications, { recursive: true });
  const lock = join(applications, ".anti-brain-rot-install.lock");
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (error) { if (error.code === "EEXIST") throw new Error("Another installation/removal is in progress. If an installer was interrupted, inspect its recovery directory before removing the install lock."); throw error; }
  let staging = "";
  /** @type {FileSnapshot[]} */
  let snapshots = [];
  let movedPrevious = false;
  let movedLegacy = false;
  let swapped = false;
  let configurationAttempted = false;
  let registrationAttempted = false;
  let retainRecovery = false;
  try {
    staging = await mkdtemp(join(applications, ".anti-brain-rot-install-"));
    await chmod(staging, 0o700);
    snapshots = await snapshotFiles(options.root);
    assertOwnedFiles(snapshots, [binary, join(legacy, "Contents/MacOS/Interlude")]);
    const backup = join(staging, "previous.app");
    const legacyBackup = join(staging, "previous-legacy.app");
    const candidate = await stageApplication(options, staging, services.run);
    if ((await sourceIdentity(options.root)).sourceHash !== options.manifest.sourceHash) throw new Error("Source changed during staging. Rebuild before installing.");
    await writeAtomic(join(staging, "recovery.json"), JSON.stringify({ applicationIdentifier, version: 1, before, snapshots, source: options.root, destination }, null, 2));
    if (before.plugin && typeof before.plugin.version === "string") {
      const cache = join(options.codexHome, "plugins/cache", marketplaceName, "interlude", before.plugin.version);
      if (await exists(cache)) await cp(cache, join(staging, "previous-plugin"), { recursive: true });
    }
    if (await exists(destination)) { await services.stopGui(binary); await rename(destination, backup); movedPrevious = true; }
    if (await exists(legacy)) { await services.stopGui(join(legacy, "Contents/MacOS/Interlude")); await rename(legacy, legacyBackup); movedLegacy = true; }
    await rename(candidate, destination);
    swapped = true;
    configurationAttempted = true;
    for (const [path, text] of generatedConfiguration(binary)) await writeAtomic(join(options.root, path), text);
    registrationAttempted = true;
    services.run(options.runtime.binary, ["plugin", "marketplace", "add", options.root, "--json"]);
    services.run(options.runtime.binary, ["plugin", "add", pluginIdentifier, "--json"]);
    const after = readRegistration(options.runtime, services.run);
    assertOwnedRegistration(after, options.root);
    if (!after.plugin?.installed) throw new Error("Codex did not confirm the candidate plugin installation.");
    services.run(launchServices, ["-f", destination]);
    return { status: "installed-awaiting-hook-review-and-runtime-reload", version: options.expectedVersion };
  } catch (failure) {
    try {
      if (swapped) await rm(destination, { recursive: true });
      if (movedPrevious) await rename(join(staging, "previous.app"), destination);
      if (movedLegacy) await rename(join(staging, "previous-legacy.app"), legacy);
      if (configurationAttempted) await restoreFiles(options.root, snapshots);
    } catch (rollbackFailure) {
      retainRecovery = true;
      throw new AggregateError([failure, rollbackFailure], `Installation and filesystem recovery failed. Repair required; retained recovery: ${staging}`);
    }
    if (registrationAttempted) {
      retainRecovery = true;
      throw new Error(`Application and generated files were restored, but Codex registration may have changed. Repair required; retained recovery: ${staging}. Re-run install from this checkout, then review hooks/reload Codex. Cause: ${failure.message}`, { cause: failure });
    }
    throw failure;
  } finally {
    if (!retainRecovery && staging) await rm(staging, { recursive: true, force: true });
    await rm(lock, { recursive: true });
  }
}

/** @param {{root:string,home:string,runtime:import('./runtime.mjs').CodexRuntime}} options @param {InstallServices} services @returns {Promise<{status:string,retained:string}>} */
export async function uninstallApplication(options, services) {
  const before = readRegistration(options.runtime, services.run);
  assertOwnedRegistration(before, options.root);
  const destination = join(options.home, "Applications/Anti Brain Rot.app");
  const legacy = join(options.home, "Applications/Interlude.app");
  for (const app of [destination, legacy]) if (await exists(app)) assertApplicationIdentity(app, services.run);
  const snapshots = await snapshotFiles(options.root);
  assertOwnedFiles(snapshots, [join(destination, "Contents/MacOS/AntiBrainRot"), join(legacy, "Contents/MacOS/Interlude")]);
  const applications = join(options.home, "Applications");
  await mkdir(applications, { recursive: true });
  const lock = join(applications, ".anti-brain-rot-install.lock");
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (error) { if (error.code === "EEXIST") throw new Error("Another installation/removal is in progress. Resolve its recovery state first."); throw error; }
  try {
    if (before.plugin) services.run(options.runtime.binary, ["plugin", "remove", pluginIdentifier, "--json"]);
    if (before.marketplace && !before.otherPlugins) services.run(options.runtime.binary, ["plugin", "marketplace", "remove", marketplaceName, "--json"]);
    const after = readRegistration(options.runtime, services.run);
    if (after.plugin || (!before.otherPlugins && after.marketplace)) throw new Error("Codex still reports the owned integration. Application and files were retained; removal requires repair.");
    for (const app of [destination, legacy]) if (await exists(app)) {
      await services.stopGui(join(app, app === legacy ? "Contents/MacOS/Interlude" : "Contents/MacOS/AntiBrainRot"));
      services.run(launchServices, ["-u", app]);
      await rm(app, { recursive: true });
    }
    for (const snapshot of snapshots) if (snapshot.content !== null) await rm(join(options.root, snapshot.path));
    return { status: before.otherPlugins ? "removed-owned-plugin-shared-marketplace-retained" : "removed", retained: "Saved puzzles, streaks, preferences, event credentials and installation recovery data are retained. Fully quit/reopen Codex to unload existing hook runtimes." };
  } catch (failure) {
    throw new Error(`Removal did not finish. Re-run uninstall after resolving the reported cause; personal saves were not deleted. ${failure.message}`, { cause: failure });
  } finally { await rm(lock, { recursive: true }); }
}
