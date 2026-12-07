import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "anti-brain-rot-lifecycle-"));
const executable = join(temporary, "lifecycle");
try {
  execFileSync("xcrun", ["swiftc", "-swift-version", "6", join(root, "native/WorkLedger.swift"), join(root, "native/WorkSnapshot.swift"), join(root, "native/LifecycleSequencer.swift"), join(root, "native/HookEvent.swift"), join(root, "native/OpeningGate.swift"), join(root, "native/WindowPresentation.swift"), join(root, "native/DisplayLayout.swift"), join(root, "tests/lifecycle.swift"), "-o", executable], { stdio: "inherit" });
  execFileSync(executable, [], { stdio: "inherit" });
} finally { await rm(temporary, { recursive: true }); }
