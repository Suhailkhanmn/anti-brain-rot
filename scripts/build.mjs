import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applicationIdentifier, bundleFileHashes, sourceIdentity } from "./install-support.mjs";
import { runCommand } from "./runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const command = process.argv[2] ?? "local";
if (!["local", "public"].includes(command) || process.argv.length > 3) throw new Error("Usage: node scripts/build.mjs [local|public]");
if (process.platform !== "darwin") throw new Error("Building the native app requires macOS with Xcode command-line tools and Swift 6.");
if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Builds require Node.js 24 or later.");
const swift = runCommand("xcrun", ["swiftc", "--version"]);
const swiftMajor = Number(swift.match(/Swift version (\d+)\./)?.[1]);
if (!Number.isInteger(swiftMajor) || swiftMajor < 6) throw new Error("The selected Xcode command-line tools must provide Swift 6 or later. Select a compatible toolchain before building.");
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const channel = command === "public" ? "public" : "local-source-build";
const identity = command === "public" ? developerIdentity() : null;
const notaryProfile = process.env.NOTARYTOOL_PROFILE;
if (command === "public" && !notaryProfile) throw new Error("Public distribution requires a preconfigured NOTARYTOOL_PROFILE keychain profile. No public artifact was produced.");
const source = await sourceIdentity(root);
const provenance = {
  schemaVersion: 1, buildId: randomUUID(), version, channel,
  ...source,
  toolchain: { node: process.version, swift, sdk: runCommand("xcrun", ["--show-sdk-version"]), os: runCommand("/usr/bin/sw_vers", ["-productVersion"]), architecture: process.arch, targetArchitecture: "arm64", minimumSystemVersion: "14.0" },
};
const staging = await mkdtemp(join(tmpdir(), "anti-brain-rot-build-"));
const app = join(staging, "Anti Brain Rot.app");
const contents = join(app, "Contents");
const distribution = join(root, "dist");
const archiveName = `Anti-Brain-Rot-${channel}.zip`;
const manifestName = `Anti-Brain-Rot-${channel}.manifest.json`;
try {
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await mkdir(join(contents, "Resources/web"), { recursive: true });
  await writeFile(join(contents, "Resources/Build-Provenance.json"), `${JSON.stringify(provenance, null, 2)}\n`);
  await copyFile(join(root, "LICENSE"), join(contents, "Resources/LICENSE.txt"));
  await copyFile(join(root, "LICENSES/microsoft-vscode.txt"), join(contents, "Resources/Microsoft-VSCode-License.txt"));
  await build({ entryPoints: [join(root, "src/app.ts")], outfile: join(contents, "Resources/web/app.js"), bundle: true, minify: true, platform: "browser", target: "safari17", legalComments: "eof" });
  const video = await build({ entryPoints: [join(root, "src/video.ts")], bundle: true, minify: true, platform: "browser", target: "safari17", write: false });
  await writeFile(join(contents, "Resources/web/video.html"), `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com https://www.youtube-nocookie.com; style-src 'unsafe-inline'; frame-src https://www.youtube-nocookie.com https://www.youtube.com; base-uri 'none'"><title>Brain rot video</title><style>html,body,#player{width:100%;height:100%;margin:0;background:#000;overflow:hidden}iframe{display:block;border:0}</style></head><body><div id="player"></div><script>${video.outputFiles[0].text}</script></body></html>`);
  await copyFile(join(root, "src/style.css"), join(contents, "Resources/web/style.css"));
  await copyFile(join(root, "src/themes.css"), join(contents, "Resources/web/themes.css"));
  await writeFile(join(contents, "Resources/web/index.html"), '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src \'self\' data:; connect-src \'none\'; object-src \'none\'; base-uri \'none\'"><title>Anti Brain Rot</title><link rel="stylesheet" href="style.css"></head><body><div id="app"></div><script src="app.js"></script></body></html>');
  await writeFile(join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${applicationIdentifier}</string><key>CFBundleName</key><string>Anti Brain Rot</string><key>CFBundleDisplayName</key><string>Anti Brain Rot</string><key>CFBundleExecutable</key><string>AntiBrainRot</string><key>CFBundleShortVersionString</key><string>${version}</string><key>CFBundleVersion</key><string>${version}</string><key>CFBundlePackageType</key><string>APPL</string><key>LSMinimumSystemVersion</key><string>14.0</string><key>LSUIElement</key><false/><key>NSHighResolutionCapable</key><true/><key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Anti Brain Rot lifecycle</string><key>CFBundleURLSchemes</key><array><string>interlude-codex</string></array></dict></array></dict></plist>`);
  const native = join(staging, "Sources");
  await cp(join(root, "native"), native, { recursive: true });
  // Swift requires main.swift when an executable spans several source files.
  await copyFile(join(native, "AntiBrainRot.swift"), join(native, "main.swift"));
  const sources = (await readdir(native)).filter(name => name.endsWith(".swift") && name !== "AntiBrainRot.swift").sort().map(name => join(native, name));
  runCommand("xcrun", ["swiftc", "-O", "-swift-version", "6", "-target", "arm64-apple-macosx14.0", "-file-prefix-map", `${staging}=/AntiBrainRotBuild`, "-debug-prefix-map", `${staging}=/AntiBrainRotBuild`, "-framework", "AppKit", "-framework", "WebKit", ...sources, "-o", join(contents, "MacOS/AntiBrainRot")]);
  runCommand("/usr/bin/xattr", ["-cr", app]);
  if (command === "public") await signPublicApplication(app, identity, notaryProfile, staging);
  else signLocalApplication(app);
  runCommand("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
  if ((await sourceIdentity(root)).sourceHash !== source.sourceHash) throw new Error("Source changed during the build. No candidate was emitted; retry from a stable checkout.");
  const bundleFiles = await bundleFileHashes(app);
  const executableSha256 = bundleFiles.find(file => file.path === "Contents/MacOS/AntiBrainRot")?.sha256;
  if (!executableSha256) throw new Error("Built executable is missing from the artifact inventory.");
  const archive = join(staging, archiveName);
  runCommand("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, archive]);
  const archiveBytes = await readFile(archive);
  const manifest = { ...provenance, bundleIdentifier: applicationIdentifier, executableSha256, bundleFiles, archiveSha256: createHash("sha256").update(archiveBytes).digest("hex"), signing: command === "public" ? "developer-id-notarized-stapled-gatekeeper-assessed" : "ad-hoc-local-only" };
  await mkdir(distribution, { recursive: true });
  await writeFile(join(distribution, archiveName), archiveBytes);
  await writeFile(join(distribution, manifestName), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify({ version, channel, buildId: provenance.buildId, sourceHash: source.sourceHash, archive: `dist/${archiveName}`, manifest: `dist/${manifestName}`, publicDistribution: command === "public" }, null, 2));
} finally { await rm(staging, { recursive: true, force: true }); }

/** @returns {string} */
function developerIdentity() {
  const requested = process.env.DEVELOPER_ID_APPLICATION;
  if (!requested) throw new Error("Public distribution requires DEVELOPER_ID_APPLICATION and a Developer ID Application identity. Apple Development and ad hoc signing do not qualify; no public artifact was produced.");
  const inventory = runCommand("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"]);
  const identities = [...inventory.matchAll(/\b([A-Fa-f0-9]{40})\s+"(Developer ID Application:[^"]+)"/g)];
  const selected = identities.find(match => match[1] === requested || match[2] === requested);
  if (!selected) throw new Error("The requested Developer ID Application identity is unavailable. No public artifact was produced.");
  return selected[1];
}

/** @param {string} app @returns {void} */
function signLocalApplication(app) {
  runCommand("/usr/bin/codesign", ["--force", "--sign", "-", app]);
}

/** Public signing never falls back to a development identity or ad hoc signature. */
/** @param {string} app @param {string} identity @param {string} profile @param {string} staging @returns {Promise<void>} */
async function signPublicApplication(app, identity, profile, staging) {
  runCommand("/usr/bin/codesign", ["--force", "--options", "runtime", "--timestamp", "--sign", identity, app]);
  const submission = join(staging, "notarization.zip");
  runCommand("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, submission]);
  const notarization = await submitNotarization(submission, profile);
  if (notarization.status !== "Accepted") throw new Error("Apple did not accept the notarization submission. No public artifact was produced; inspect the notary log locally.");
  runCommand("xcrun", ["stapler", "staple", app]);
  runCommand("xcrun", ["stapler", "validate", app]);
  runCommand("/usr/sbin/spctl", ["--assess", "--type", "execute", "--verbose=2", app]);
}

/** Retries only transport/command failures; a definitive Apple rejection is never retried. */
/** @param {string} archive @param {string} profile @returns {Promise<{status:string}>} */
async function submitNotarization(archive, profile) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = spawnSync("xcrun", ["notarytool", "submit", archive, "--keychain-profile", profile, "--wait", "--output-format", "json"], { encoding: "utf8", timeout: 900_000, maxBuffer: 8_388_608 });
    if (!result.error && result.status === 0) {
      let response;
      try { response = JSON.parse(result.stdout); }
      catch (error) { throw new Error("notarytool submit returned invalid JSON. No public artifact was produced.", { cause: error }); }
      if (typeof response.status !== "string") throw new Error("notarytool submit returned no definitive status. No public artifact was produced.");
      return response;
    }
    const failure = result.error ? new Error(`Notarization could not complete: ${result.error.message}`, { cause: result.error }) : new Error(`Notarization failed (exit ${result.status}): ${result.stderr.trim()}`);
    if (attempt === 3) throw failure;
    console.warn(JSON.stringify({ operation: "notarytool-submit", attempt, status: result.status, warning: "Submission transport failed; retrying. A timed-out upload may leave a duplicate notary submission." }));
    await new Promise(resolveWait => setTimeout(resolveWait, attempt * 500));
  }
  throw new Error("Notarization exhausted its bounded attempts.");
}
