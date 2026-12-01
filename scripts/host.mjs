/**
 * Locates the pi installation on this machine, for development only.
 *
 * The extension has no dependencies of its own: at runtime pi supplies its packages. Tests and
 * the type check need the same packages, so they borrow them from the installed pi.
 * Set PI_HOST_DIR to the directory that contains `node_modules/@earendil-works` to override.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

const HOST_PACKAGE = join("node_modules", "@earendil-works", "pi-coding-agent", "package.json");

function hasHost(dir) {
	return existsSync(join(dir, HOST_PACKAGE));
}

/** Walks up from `start` to the first directory whose node_modules holds pi. */
function findUp(start) {
	for (let dir = start; ; dir = dirname(dir)) {
		if (hasHost(dir)) return dir;
		if (dirname(dir) === dir) return undefined;
	}
}

function piOnPath() {
	try {
		return realpathSync(execFileSync("sh", ["-c", "command -v pi"], { encoding: "utf8" }).trim());
	} catch {
		return undefined;
	}
}

/** The directory that contains `node_modules/@earendil-works/pi-coding-agent`, or undefined. */
export function findHostDir() {
	if (process.env.PI_HOST_DIR) return hasHost(process.env.PI_HOST_DIR) ? process.env.PI_HOST_DIR : undefined;
	const pi = piOnPath();
	if (!pi) return undefined;
	// A plain npm install: the binary resolves into the package.
	const fromBinary = findUp(dirname(pi));
	if (fromBinary) return fromBinary;
	// A pi-managed install: <root>/bin/pi next to <root>/install/releases/<version>/node_modules.
	try {
		const install = join(dirname(dirname(pi)), "install");
		const version = readFileSync(join(install, "current-version"), "utf8").trim();
		const release = join(install, "releases", version);
		return hasHost(release) ? release : undefined;
	} catch {
		return undefined;
	}
}
