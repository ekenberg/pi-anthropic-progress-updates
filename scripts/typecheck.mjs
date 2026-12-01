/**
 * Type check against the types of the installed pi. Development only.
 *
 *   node scripts/typecheck.mjs
 *
 * The repository has no dependencies, so this writes a temporary tsconfig that points the
 * host-provided packages at the pi installation, and runs the TypeScript compiler through npx.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findHostDir } from "./host.mjs";

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const hostDir = findHostDir();
if (!hostDir) {
	console.error("pi is not installed (or set PI_HOST_DIR). Cannot type check without its types.");
	process.exit(1);
}

const modules = join(hostDir, "node_modules");
const dir = mkdtempSync(join(tmpdir(), "pi-typecheck-"));
const config = join(dir, "tsconfig.json");
writeFileSync(
	config,
	JSON.stringify({
		extends: join(repo, "tsconfig.json"),
		compilerOptions: {
			typeRoots: [join(modules, "@types")],
			// The entry declaration files of the packages pi supplies. Their own imports resolve from there.
			paths: {
				"@earendil-works/pi-coding-agent": [join(modules, "@earendil-works", "pi-coding-agent", "dist", "index.d.ts")],
				"@earendil-works/pi-tui": [join(modules, "@earendil-works", "pi-tui", "dist", "index.d.ts")],
				"@earendil-works/pi-ai": [join(modules, "@earendil-works", "pi-ai", "dist", "index.d.ts")],
				typebox: [join(modules, "typebox", "build", "index.d.mts")],
			},
		},
		include: ["index.ts", "src", "test", "scripts"].map((path) => join(repo, path)),
	}),
);

const result = spawnSync("npx", ["--yes", "--package", "typescript@5", "tsc", "--project", config], { stdio: "inherit" });
rmSync(dir, { recursive: true, force: true });
process.exit(result.status ?? 1);
