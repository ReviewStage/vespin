import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packageAssetPaths } from "./package-assets.mjs";
import { APP_ID } from "./package-config.mjs";
import { BUNDLED_HOST } from "./package-layout.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDirectory, "..");

function launchAgentPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${BUNDLED_HOST.label}</string>
	<key>BundleProgram</key>
	<string>Contents/${BUNDLED_HOST.launcherPath}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${BUNDLED_HOST.launcher.binary}</string>
		<string>run</string>
		<string>--bundled</string>
	</array>
	<key>AssociatedBundleIdentifiers</key>
	<array>
		<string>${APP_ID}</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>60</integer>
</dict>
</plist>
`;
}

function smolvmServicePlist() {
  const service = BUNDLED_HOST.smolvmService;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${service.label}</string>
	<key>BundleProgram</key>
	<string>Contents/${service.launcherPath}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${service.launcher.binary}</string>
	</array>
	<key>AssociatedBundleIdentifiers</key>
	<array>
		<string>${APP_ID}</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>AbandonProcessGroup</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>1</integer>
	<key>Umask</key>
	<integer>63</integer>
</dict>
</plist>
`;
}

function pnpm(...args) {
  execFileSync("pnpm", args, { cwd: appRoot, stdio: "inherit" });
}

if (process.platform !== "darwin") {
  throw new Error("Packaging Vespin's host into the app requires macOS");
}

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

fs.writeFileSync(host.plist, launchAgentPlist());

fs.writeFileSync(host.smolvmPlist, smolvmServicePlist());

process.stdout.write(`Readied the host for the bundle: ${path.dirname(host.plist)}\n`);
