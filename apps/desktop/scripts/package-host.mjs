import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveAppFlavor } from "./app-flavor.mjs";
import { hostLaunchAgentPlist, smolvmLaunchAgentPlist } from "./launch-agent-plists.mjs";
import { packageAssetPaths } from "./package-assets.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDirectory, "..");

function pnpm(...args) {
  execFileSync("pnpm", args, { cwd: appRoot, stdio: "inherit" });
}

if (process.platform !== "darwin") {
  throw new Error("Packaging Vespin's host into the app requires macOS");
}

const flavor = resolveAppFlavor(process.env);

const { host } = packageAssetPaths({ appRoot });

pnpm("--filter", "@repo/agent-runner", "build");

pnpm("--filter", "@repo/host-daemon", "build");

pnpm(
  "--filter",
  "@repo/host-daemon",
  "run",
  "package",
  "--",
  "--os",
  "darwin",
  "--arch",
  "arm64",
  "--folder",
  host.release,
);

fs.mkdirSync(path.dirname(host.plist), { recursive: true });

fs.writeFileSync(host.plist, hostLaunchAgentPlist(flavor));

fs.writeFileSync(host.smolvmPlist, smolvmLaunchAgentPlist(flavor));

process.stdout.write(`Readied the host for the bundle: ${path.dirname(host.plist)}\n`);
