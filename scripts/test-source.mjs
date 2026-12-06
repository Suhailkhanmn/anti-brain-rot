import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "anti-brain-rot-source-tests-"));
try {
  await mkdir(join(temporary, "dist"));
  await writeFile(join(temporary, "package.json"), '{"type":"module"}\n');
  await symlink(join(root, "node_modules"), join(temporary, "node_modules"), "dir");
  await cp(join(root, "src"), join(temporary, "src"), { recursive: true });
  await cp(join(root, "scripts"), join(temporary, "scripts"), { recursive: true });
  await cp(join(root, "tests"), join(temporary, "tests"), { recursive: true });
  const sources = (await readdir(join(temporary, "src"))).filter(name => name.endsWith(".ts")).sort();
  for (const source of sources) await build({ entryPoints: [join(temporary, "src", source)], outfile: join(temporary, "dist", source.replace(/\.ts$/, ".mjs")), bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  const tests = (await readdir(join(temporary, "tests"))).filter(name => name.endsWith(".test.mjs") && name !== "native.test.mjs").sort().map(name => join(temporary, "tests", name));
  if (tests.length === 0) throw new Error("No source tests were found.");
  const result = spawnSync(process.execPath, ["--test", ...tests], { cwd: temporary, stdio: "inherit", timeout: 120_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Current-source tests failed (exit ${result.status ?? result.signal}).`);
} finally { await rm(temporary, { recursive: true, force: true }); }
