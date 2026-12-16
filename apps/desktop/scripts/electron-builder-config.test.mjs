import { expect, test } from "vitest";
import { createElectronBuilderConfig } from "./electron-builder-config.mjs";

const SIGNING_ENVIRONMENTS = {
  adHoc: {},
  developerId: { APP_CODESIGN_IDENTITY: "Developer ID Application: Example (TEAMID)" },
};

test.each(Object.entries(SIGNING_ENVIRONMENTS))(
  "the app packaged %s cannot be run as Node, preloaded, or debugged, and loads only its checked asar",
  (_name, env) => {
    expect(createElectronBuilderConfig(env).electronFuses).toEqual({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      enableCookieEncryption: true,
    });
  },
);

const PREVIEW_ENVIRONMENT = {
  APP_BUILD_FLAVOR: "preview",
  APP_FLAVOR_ACCOUNT_ORIGIN: "https://vespin-git-host-only-stage-review.vercel.app",
};

test("a Preview build is its own app beside Vespin, with no update feed and no link scheme", () => {
  const config = createElectronBuilderConfig({
    ...PREVIEW_ENVIRONMENT,
    ...SIGNING_ENVIRONMENTS.developerId,
  });

  expect(config.appId).toBe("dev.vespin.preview");
  expect(config.productName).toBe("Vespin Preview");
  expect(config.publish).toBeNull();
  expect(config.mac.protocols).toBeUndefined();
  expect(config.extraFiles.map((file) => file.to)).toEqual(
    expect.arrayContaining([
      "Library/LaunchAgents/dev.vespin.preview.host.plist",
      "Library/LaunchAgents/dev.vespin.preview.host.smolvm.plist",
    ]),
  );
});

test.each([
  { name: "is ad-hoc signed", env: PREVIEW_ENVIRONMENT },
  {
    name: "names no Preview address",
    env: { APP_BUILD_FLAVOR: "preview", ...SIGNING_ENVIRONMENTS.developerId },
  },
  {
    name: "names an address that is not a Vespin Preview",
    env: {
      APP_BUILD_FLAVOR: "preview",
      APP_FLAVOR_ACCOUNT_ORIGIN: "https://vespin.dev",
      ...SIGNING_ENVIRONMENTS.developerId,
    },
  },
])("a Preview build that $name is refused", ({ env }) => {
  expect(() => createElectronBuilderConfig(env)).toThrow();
});
