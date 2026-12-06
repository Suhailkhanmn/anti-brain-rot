import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceIdentity } from "./install-support.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const identity = await sourceIdentity(root);
const temporary = await mkdtemp(join(tmpdir(), "anti-brain-rot-export-"));
const folder = `anti-brain-rot-${version}-source`;
const staging = join(temporary, folder);
const output = join(root, "dist/Anti-Brain-Rot-source.zip");
const timestamp = new Date("2026-01-01T00:00:00Z");
const forbiddenPaths = /(^|\/)(\.git|\.env(?:\..*)?|node_modules|dist|debates|\.DS_Store)(\/|$)|plugin\/(?:\.mcp\.json|hooks\/hooks\.json)$/;
const privatePatterns = [
  new RegExp("/" + "Users" + "/[^\\s\"'`]+"),
  new RegExp("/var/" + "folders/[^\\s\"'`]+"),
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{25,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{25,}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\b/,
  /\b[A-Z0-9._%+-]+@(?!(?:example\.(?:com|org)|users\.noreply\.github\.com)\b)[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
];

/** @param {string} path @param {Buffer} bytes @returns {void} */
function scan(path, bytes) {
  if (forbiddenPaths.test(path) || path.startsWith("/") || path.split("/").includes("..")) throw new Error(`Source export contains a forbidden entry: ${path}`);
  const text = bytes.toString("utf8");
  if (privatePatterns.some(pattern => pattern.test(text))) throw new Error(`Source export privacy scan requires review of ${path}; no archive was emitted.`);
}

/** @param {string} directory @returns {Promise<void>} */
async function normalize(directory) {
  for (const name of await readdir(directory)) {
    const path = join(directory, name);
    if ((await lstat(path)).isDirectory()) await normalize(path);
    await utimes(path, timestamp, timestamp);
  }
  await utimes(directory, timestamp, timestamp);
}

try {
  for (const file of identity.sourceFiles) {
    const bytes = await readFile(join(root, file.path));
    scan(file.path, bytes);
    if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new Error("Source changed while exporting; retry from a stable checkout.");
    const destination = join(staging, file.path);
    await mkdir(dirname(destination), { recursive: true, mode: 0o755 });
    await writeFile(destination, bytes, { mode: 0o644 });
  }
  await writeFile(join(staging, "SOURCE-MANIFEST.json"), `${JSON.stringify({ schemaVersion: 1, version, license: "MIT", ...identity, history: "excluded", privacyScan: "allowlisted names, extracted contents, ZIP comments and entry metadata" }, null, 2)}\n`, { mode: 0o644 });
  await normalize(staging);
  const archive = join(temporary, "source.zip");
  execFileSync("/usr/bin/zip", ["-X", "-q", "-r", archive, folder], { cwd: temporary });
  const bytes = await readFile(archive);
  const end = bytes.length - 22;
  if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50 || bytes.readUInt16LE(end + 20) !== 0) throw new Error("Export archive must have no archive comment.");
  const entries = bytes.readUInt16LE(end + 10);
  let cursor = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < entries; index++) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Export archive has invalid central metadata.");
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    if (extraLength !== 0 || commentLength !== 0) throw new Error("Export archive contains unexpected entry metadata/comments.");
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    scan(name, Buffer.from(name));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  const extracted = join(temporary, "inspection");
  await mkdir(extracted);
  execFileSync("/usr/bin/unzip", ["-q", archive, "-d", extracted]);
  for (const file of identity.sourceFiles) {
    const data = await readFile(join(extracted, folder, file.path));
    scan(file.path, data);
    if (createHash("sha256").update(data).digest("hex") !== file.sha256) throw new Error(`Extracted source differs: ${file.path}`);
  }
  scan("SOURCE-MANIFEST.json", await readFile(join(extracted, folder, "SOURCE-MANIFEST.json")));
  if ((await sourceIdentity(root)).sourceHash !== identity.sourceHash) throw new Error("Source changed during export. No archive was emitted.");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, bytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await writeFile(`${output}.sha256`, `${sha256}  Anti-Brain-Rot-source.zip\n`);
  console.log(JSON.stringify({ version, archive: "dist/Anti-Brain-Rot-source.zip", sourceHash: identity.sourceHash, sha256, files: identity.sourceFiles.length, historyIncluded: false, privacyScan: "passed" }, null, 2));
} finally { await rm(temporary, { recursive: true, force: true }); }
