import { expect, test } from "vitest";
import { resolveAppFlavor } from "./app-flavor.mjs";
import { hostLaunchAgentPlist, smolvmLaunchAgentPlist } from "./launch-agent-plists.mjs";

const RELEASE = resolveAppFlavor({});

const PREVIEW = resolveAppFlavor({
  APP_BUILD_FLAVOR: "preview",
  APP_FLAVOR_ACCOUNT_ORIGIN: "https://vespin-git-host-only-stage-review.vercel.app",
});

test.each([
  { name: "host", plist: hostLaunchAgentPlist, label: "dev.vespin.preview.host" },
  { name: "smolVM", plist: smolvmLaunchAgentPlist, label: "dev.vespin.preview.host.smolvm" },
])("the Preview's $name agent runs under its own label and folders", ({ plist, label }) => {
  const written = plist(PREVIEW);

  expect(written).toContain(`<key>Label</key>\n\t<string>${label}</string>`);
  expect(written).toContain("<string>dev.vespin.preview</string>");
  expect(written).toContain(
    "<key>APP_HOST_STATE_FOLDER</key>\n\t\t<string>.local/state/vespin-preview-host</string>",
  );
  expect(written).toContain(
    "<key>APP_HOST_LOG_FOLDER</key>\n\t\t<string>Library/Logs/Vespin Preview Host</string>",
  );
  expect(written).not.toContain("dev.vespin.app");
});

test("the Preview's smolVM serve binds its own guest rollout port, and the release keeps smolvm's", () => {
  expect(smolvmLaunchAgentPlist(PREVIEW)).toContain(
    "<key>SMOLVM_GUEST_ROLLOUT_HOST_PORT</key>\n\t\t<string>10091</string>",
  );
  expect(smolvmLaunchAgentPlist(RELEASE)).not.toContain("SMOLVM_GUEST_ROLLOUT_HOST_PORT");
});
