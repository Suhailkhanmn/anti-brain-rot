import { build } from "esbuild";
import { mkdir, mkdtemp, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const staging = await mkdtemp(join(tmpdir(), "interlude-build-"));
const app = join(staging, "Anti Brain Rot.app");
const contents = join(app, "Contents");
await mkdir(join(contents, "MacOS"), { recursive: true });
await mkdir(join(contents, "Resources/web"), { recursive: true });
await build({ entryPoints: [join(root, "src/app.ts")], outfile: join(contents, "Resources/web/app.js"), bundle: true, minify: true, platform: "browser", target: "safari17", legalComments: "eof" });
await copyFile(join(root, "src/style.css"), join(contents, "Resources/web/style.css"));
await writeFile(join(contents, "Resources/web/index.html"), '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src \'self\' data:; connect-src \'none\'; object-src \'none\'; base-uri \'none\'"><title>Anti Brain Rot</title><link rel="stylesheet" href="style.css"></head><body><div id="app"></div><script src="app.js"></script></body></html>');
await writeFile(join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.suhail.interlude</string><key>CFBundleName</key><string>Anti Brain Rot</string><key>CFBundleDisplayName</key><string>Anti Brain Rot</string><key>CFBundleExecutable</key><string>AntiBrainRot</string><key>CFBundleShortVersionString</key><string>${version}</string><key>CFBundleVersion</key><string>${version}</string><key>CFBundlePackageType</key><string>APPL</string><key>LSMinimumSystemVersion</key><string>14.0</string><key>LSUIElement</key><true/><key>NSHighResolutionCapable</key><true/><key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Anti Brain Rot lifecycle</string><key>CFBundleURLSchemes</key><array><string>interlude-codex</string></array></dict></array></dict></plist>`);
// Swift requires a main.swift entry point when compiling more than one source file.
await copyFile(join(root, "native/AntiBrainRot.swift"), join(staging, "main.swift"));
execFileSync("xcrun", ["swiftc", "-O", "-swift-version", "6", "-target", "arm64-apple-macosx14.0", "-framework", "AppKit", "-framework", "WebKit", join(staging, "main.swift"), join(root, "native/MCP.swift"), join(root, "native/WorkLedger.swift"), "-o", join(contents, "MacOS/AntiBrainRot")], { stdio: "inherit" });
execFileSync("/usr/bin/xattr", ["-cr", app], { stdio: "inherit" });
execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
await mkdir(join(root, "dist"), { recursive: true });
execFileSync("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, join(root, "dist/Anti-Brain-Rot.zip")], { stdio: "inherit" });
await build({ entryPoints: [join(root, "src/games.ts")], outfile: join(root, "dist/games.mjs"), bundle: true, platform: "node", format: "esm" });
await rm(staging, { recursive: true });
console.log(`Built Anti Brain Rot ${version}.`);
