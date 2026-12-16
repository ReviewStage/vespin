import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DMG_WINDOW } from "@repo/brand/dmg-window";
import { APP_FLAVOR_NAME, resolveAppFlavor } from "./app-flavor.mjs";
import {
  assertPackagedApp,
  finalizeElectronBuilderArtifacts,
  notarizeElectronBuilderApp,
  signElectronBuilderApp,
} from "./electron-builder-hooks.mjs";
import { packageAssetPaths } from "./package-assets.mjs";
import {
  APP_UPDATE_CACHE_DIR_NAME,
  APP_UPDATE_FEED_URL,
  APPLE_EVENTS_USAGE_DESCRIPTION,
  MAC_SIGNING_TEAM_ID,
  MACOS_DEPLOYMENT_TARGET,
  MICROPHONE_USAGE_DESCRIPTION,
  resolveSigningMode,
  SHELL_ACCESS_USAGE_DESCRIPTIONS,
  SIGNING_MODE,
} from "./package-config.mjs";
import {
  BUNDLED_HOST,
  LIQUID_GLASS_ADDON,
  launchAgentPlistPath,
  NATIVE_HELPERS,
  NODE_PTY,
  packagedAppPath,
} from "./package-layout.mjs";
import {
  builderReleaseArtifactDirectory,
  installerVolumeName,
  releaseDmgArtifactName,
  releaseZipArtifactName,
} from "./release-config.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDirectory, "..");
const repoRoot = path.resolve(appRoot, "../..");
const desktopPackage = JSON.parse(fs.readFileSync(path.join(appRoot, "package.json"), "utf8"));
const packageAssets = packageAssetPaths({ appRoot });
const electronBuilderMetadataName = "desktop";

export const ELECTRON_BUILDER_UPDATE_PUBLISH_CONFIG = {
  provider: "generic",
  url: APP_UPDATE_FEED_URL,
  useMultipleRangeRequest: false,
  updaterCacheDirName: APP_UPDATE_CACHE_DIR_NAME,
};

export const ELECTRON_BUILDER_GITHUB_PUBLISH_CONFIG = {
  provider: "github",
  owner: "ReviewStage",
  repo: "vespin",
};

function macBinaryPath(helper) {
  return path.join("Contents", "Resources", helper.binary);
}

export function createElectronBuilderConfig(env = process.env) {
  const signing = resolveSigningMode(env);
  const developerIdSigned = signing.mode === SIGNING_MODE.DEVELOPER_ID;
  const flavor = resolveAppFlavor(env);
  const productName = flavor.appName;

  if (flavor.flavor !== APP_FLAVOR_NAME.RELEASE && !developerIdSigned) {
    throw new Error(
      `The ${flavor.flavor} flavor is only built Developer ID signed, so its host never installs as the standalone one`,
    );
  }

  return {
    appId: flavor.appId,
    productName,
    copyright: `Copyright (c) ${new Date().getFullYear()} Stage Inc.`,
    electronVersion: desktopPackage.devDependencies.electron,
    generateUpdatesFilesForAllChannels: true,
    extraMetadata: {
      name: electronBuilderMetadataName,
      productName,
    },
    publish: flavor.updates
      ? [
          { ...ELECTRON_BUILDER_UPDATE_PUBLISH_CONFIG },
          { ...ELECTRON_BUILDER_GITHUB_PUBLISH_CONFIG },
        ]
      : null,
    directories: {
      output: builderReleaseArtifactDirectory(repoRoot),
    },
    asar: true,
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      enableCookieEncryption: true,
    },
    npmRebuild: false,
    files: ["dist/**/*", "package.json", "!dist/**/*.map"],
    extraResources: [
      ...packageAssets.helperPaths.map((helperPath) => ({
        from: helperPath,
        to: path.basename(helperPath),
      })),
      {
        from: packageAssets.licensePath,
        to: path.basename(packageAssets.licensePath),
      },
      {
        from: packageAssets.noticePath,
        to: path.basename(packageAssets.noticePath),
      },
      { from: packageAssets.host.lib, to: BUNDLED_HOST.libPath },
      { from: packageAssets.host.smolvm, to: BUNDLED_HOST.smolvm.path },
    ],
    extraFiles: [
      { from: packageAssets.host.launcher, to: BUNDLED_HOST.launcherPath },
      { from: packageAssets.host.node, to: BUNDLED_HOST.nodePath },
      { from: packageAssets.host.plist, to: launchAgentPlistPath(flavor.host.label) },
      {
        from: packageAssets.host.smolvmLauncher,
        to: BUNDLED_HOST.smolvmService.launcherPath,
      },
      {
        from: packageAssets.host.smolvmPlist,
        to: launchAgentPlistPath(flavor.host.smolvmLabel),
      },
    ],
    afterPack: assertPackagedApp,
    afterSign: notarizeElectronBuilderApp,
    afterAllArtifactBuild: finalizeElectronBuilderArtifacts,
    mac: {
      category: "public.app-category.developer-tools",
      target: "default",
      artifactName: releaseZipArtifactName(flavor.artifactName),
      executableName: productName,
      icon: packageAssets.iconPath,
      identity: developerIdSigned ? signing.identity : "-",
      hardenedRuntime: developerIdSigned,
      gatekeeperAssess: false,
      notarize: false,
      entitlements: packageAssets.entitlementsPath,
      entitlementsInherit: packageAssets.entitlementsPath,
      minimumSystemVersion: MACOS_DEPLOYMENT_TARGET,
      binaries: [
        ...[...NATIVE_HELPERS, LIQUID_GLASS_ADDON].map(macBinaryPath),
        ...NODE_PTY.binaries.map((binary) =>
          path.join("Contents", "Resources", NODE_PTY.folder, NODE_PTY.prebuilds, binary),
        ),
        ...[
          BUNDLED_HOST.launcherPath,
          BUNDLED_HOST.smolvmService.launcherPath,
          BUNDLED_HOST.nodePath,
        ].map((binary) => path.join("Contents", binary)),
      ],
      sign: (configuration) =>
        signElectronBuilderApp(configuration, {
          appId: flavor.appId,
          teamIds: developerIdSigned ? Object.values(MAC_SIGNING_TEAM_ID) : undefined,
        }),
      ...(flavor.claimsLinks
        ? { protocols: [{ name: "Vespin link", schemes: ["vespin", "tryluke"], role: "Viewer" }] }
        : undefined),
      extendInfo: {
        CFBundleName: productName,
        CFBundleDisplayName: productName,
        LSMinimumSystemVersion: MACOS_DEPLOYMENT_TARGET,
        NSAppleEventsUsageDescription: APPLE_EVENTS_USAGE_DESCRIPTION,
        NSMicrophoneUsageDescription: MICROPHONE_USAGE_DESCRIPTION,
        ...SHELL_ACCESS_USAGE_DESCRIPTIONS,
        NSPrefersDisplaySafeAreaCompatibilityMode: false,
      },
    },
    dmg: {
      artifactName: releaseDmgArtifactName(flavor.artifactName),
      title: installerVolumeName(productName),
      background: packageAssets.dmgBackgroundPath,
      iconSize: DMG_WINDOW.ICON_SIZE,
      iconTextSize: DMG_WINDOW.TEXT_SIZE,
      sign: true,
      window: {
        x: DMG_WINDOW.BOUNDS.LEFT,
        y: DMG_WINDOW.BOUNDS.BOTTOM,
        width: DMG_WINDOW.BOUNDS.WIDTH,
        height: DMG_WINDOW.BOUNDS.HEIGHT,
      },
      contents: [
        {
          x: DMG_WINDOW.POSITIONS.APP.X,
          y: DMG_WINDOW.POSITIONS.APP.Y,
          type: "file",
          path: packagedAppPath(repoRoot, productName),
          name: `${productName}.app`,
        },
        {
          x: DMG_WINDOW.POSITIONS.APPLICATIONS.X,
          y: DMG_WINDOW.POSITIONS.APPLICATIONS.Y,
          type: "link",
          path: "/Applications",
        },
      ],
    },
  };
}
