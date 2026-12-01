/**
 * Lets tests import the packages that pi supplies at runtime (`@earendil-works/*`, `typebox`)
 * from the pi installation on this machine. Loaded with `node --import`. Without an installed
 * pi nothing is registered, and the tests that need those packages skip themselves.
 */

import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { findHostDir } from "../scripts/host.mjs";

const HOST_PROVIDED = /^(@earendil-works\/|typebox(\/|$))/;
const hostDir = findHostDir();

if (hostDir) {
	// Resolving as if the import came from a file in the pi installation finds pi's own copies.
	const parentURL = pathToFileURL(join(hostDir, "host.mjs")).href;
	registerHooks({
		resolve(specifier, context, nextResolve) {
			return nextResolve(specifier, HOST_PROVIDED.test(specifier) ? { ...context, parentURL } : context);
		},
	});
}
