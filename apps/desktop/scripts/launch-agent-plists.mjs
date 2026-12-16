import { BUNDLED_HOST } from "./package-layout.mjs";

const XML_ESCAPES = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
]);

function xml(value) {
  return value.replace(/[&<>]/g, (character) => XML_ESCAPES.get(character));
}

function environmentEntries(flavor) {
  const entries = Object.entries(flavor.host.environment);

  if (entries.length === 0) return "";

  const pairs = entries
    .map(([name, value]) => `\t\t<key>${xml(name)}</key>\n\t\t<string>${xml(value)}</string>\n`)
    .join("");

  return `\t<key>EnvironmentVariables</key>\n\t<dict>\n${pairs}\t</dict>\n`;
}

export function hostLaunchAgentPlist(flavor) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${xml(flavor.host.label)}</string>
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
		<string>${xml(flavor.appId)}</string>
	</array>
${environmentEntries(flavor)}	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>60</integer>
</dict>
</plist>
`;
}

export function smolvmLaunchAgentPlist(flavor) {
  const service = BUNDLED_HOST.smolvmService;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${xml(flavor.host.smolvmLabel)}</string>
	<key>BundleProgram</key>
	<string>Contents/${service.launcherPath}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${service.launcher.binary}</string>
	</array>
	<key>AssociatedBundleIdentifiers</key>
	<array>
		<string>${xml(flavor.appId)}</string>
	</array>
${environmentEntries(flavor)}	<key>RunAtLoad</key>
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
