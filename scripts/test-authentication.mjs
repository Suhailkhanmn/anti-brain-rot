import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "anti-brain-rot-authentication-"));
const executable = join(temporary, "authentication");
try {
  execFileSync("xcrun", ["swiftc", "-swift-version", "6", "-framework", "AppKit", "-framework", "CryptoKit", join(root, "native/EventAuthentication.swift"), join(root, "tests/authentication.swift"), "-o", executable], { stdio: "inherit" });
  execFileSync(executable, [], { stdio: "inherit" });
} finally { await rm(temporary, { recursive: true }); }
