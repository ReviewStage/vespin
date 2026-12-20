import { PACKAGED_ARCHITECTURE } from "./package-layout.mjs";

export const MACOS_DEPLOYMENT_TARGET = "14.0";
export const SWIFT_TARGET_TRIPLE = `${PACKAGED_ARCHITECTURE}-apple-macos${MACOS_DEPLOYMENT_TARGET}`;
export const LICENSE_RESOURCE_NAME = "VESPIN-LICENSE.txt";
export const NOTICE_RESOURCE_NAME = "VESPIN-NOTICE.txt";

export const MICROPHONE_USAGE_DESCRIPTION =
  "Vespin uses the microphone for dictation and voice. What you dictate or say is sent to OpenAI.";

export const APPLE_EVENTS_USAGE_DESCRIPTION =
  "Vespin asks before a command an agent runs on this Mac controls another app.";

export const SHELL_ACCESS_USAGE_DESCRIPTIONS = Object.freeze({
  NSAppleMusicUsageDescription:
    "A command run in Vespin, by you or an agent, asked to read your music library. Vespin never needs it, so Don't Allow is safe.",
  NSDesktopFolderUsageDescription:
    "A command run in Vespin, by you or an agent, asked to use your Desktop folder. Allowing lets every later command in Vespin read and change files there; allow it if you keep code there.",
  NSDocumentsFolderUsageDescription:
    "A command run in Vespin, by you or an agent, asked to use your Documents folder. Allowing lets every later command in Vespin read and change files there; allow it if you keep code there.",
  NSDownloadsFolderUsageDescription:
    "A command run in Vespin, by you or an agent, asked to use your Downloads folder. Allowing lets every later command in Vespin read and change files there; allow it if you keep code there.",
});

export const BUNDLED_HOST_ENTITLEMENTS = Object.freeze({
  launcher: Object.freeze([]),
  node: Object.freeze(["com.apple.security.cs.allow-jit"]),
  smolvm: Object.freeze([
    "com.apple.security.hypervisor",
    "com.apple.security.cs.allow-jit",
    "com.apple.security.cs.disable-library-validation",
  ]),
});

export const SIGNING_MODE = {
  AD_HOC: "ad-hoc",
  DEVELOPER_ID: "developer-id",
};

export const MAC_SIGNING_TEAM_ID = Object.freeze({
  RETIRING: "FZ47TN3469",
  STAGE: "7V5AN2FMDV",
});

export function macAppDesignatedRequirement({ appId, teamIds }) {
  const anyTeam = teamIds
    .map((teamId) => `certificate leaf[subject.OU] = "${teamId}"`)
    .join(" or ");

  return `designated => identifier "${appId}" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ and (${anyTeam})`;
}

export function swiftCompilerArguments(source, output, frameworks = ["AppKit"]) {
  return [
    "swiftc",
    "-parse-as-library",
    "-target",
    SWIFT_TARGET_TRIPLE,
    ...frameworks.flatMap((framework) => ["-framework", framework]),
    source,
    "-o",
    output,
  ];
}

export function resolveSigningMode(env) {
  const rawIdentity = env.APP_CODESIGN_IDENTITY;

  const identity =
    Object.prototype.toString.call(rawIdentity) === "[object String]" ? rawIdentity.trim() : "";

  return identity ? { mode: SIGNING_MODE.DEVELOPER_ID, identity } : { mode: SIGNING_MODE.AD_HOC };
}

export function signingModeDefine(env) {
  return {
    PACKAGED_WITH_DEVELOPER_ID_SIGNING: JSON.stringify(
      resolveSigningMode(env).mode === SIGNING_MODE.DEVELOPER_ID,
    ),
  };
}

export function replayProjectKeyDefine(env) {
  const releaseBuild = resolveSigningMode(env).mode === SIGNING_MODE.DEVELOPER_ID;

  return {
    PACKAGED_POSTHOG_PROJECT_API_KEY: JSON.stringify(
      releaseBuild ? (env.POSTHOG_PROJECT_API_KEY ?? "") : "",
    ),
  };
}

export function firstLaunchReplayDefine(env) {
  const releaseBuild = resolveSigningMode(env).mode === SIGNING_MODE.DEVELOPER_ID;

  return {
    FIRST_LAUNCH_REPLAY: JSON.stringify(releaseBuild ? "" : (env.VESPIN_FIRST_LAUNCH ?? "")),
  };
}

export const APP_UPDATE_FEED_URL =
  "https://github.com/ReviewStage/vespin/releases/latest/download/";

export const APP_UPDATE_CACHE_DIR_NAME = "dev.vespin.app.updater";
