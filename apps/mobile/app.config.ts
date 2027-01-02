import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import plist, { type PlistValue } from "@expo/plist";
import { everyLucideSymbol } from "@repo/brand/every-lucide-symbol";
import { FILE_TYPE_ICON_ART, FILE_TYPE_ICONS_FOLDER } from "@repo/brand/file-type-icon-art";
import { LUCIDE_SYMBOL_TEMPLATES } from "@repo/brand/lucide-symbols";
import { BRAND_PALETTE, FILE_ICON_INK, MANAGER_FACE_FILL } from "@repo/brand/palette";
import { PRODUCT_MARK_SYMBOL_TEMPLATE } from "@repo/brand/product-mark-symbol";
import {
  CLAUDE_PATH,
  CLAUDE_VIEW_BOX,
  GEMINI_GRADIENT,
  GEMINI_PATH,
  GEMINI_VIEW_BOX,
  GITHUB_PATH,
  GOOGLE_MARK_LAYERS,
  GROK_PATH,
  GROK_VIEW_BOX,
  OPENAI_PATH,
  OPENAI_VIEW_BOX,
} from "@repo/brand/provider-marks";
import {
  TASK_PRIORITY_SYMBOL_TEMPLATES,
  TASK_STATUS_SYMBOL_TEMPLATES,
} from "@repo/brand/task-status-symbols";
import type {
  IOS_UPDATE_CHANNEL,
  IOS_UPDATE_HEADER,
  IOS_UPDATES,
  IosUpdateChannel,
} from "@repo/features/ios-updates-wire";
import type { ManagerFaceColor } from "@repo/features/manager-face";
import type { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import type { SentryEnvironment } from "@repo/host/sentry-environment";
import { Predicate } from "effect";
import type { ConfigContext, ExpoConfig } from "expo/config";
import {
  IOSConfig,
  withAppDelegate,
  withDangerousMod,
  withXcodeProject,
  type XcodeProject,
} from "expo/config-plugins";

const EMBEDDED_WEIGHTS = ["400Regular", "500Medium", "600SemiBold", "700Bold"] as const;

const EMBEDDED_ITALICS = EMBEDDED_WEIGHTS.map((weight) => `${weight}_Italic` as const);

const EMBEDDED_FONTS = [
  ...[...EMBEDDED_WEIGHTS, ...EMBEDDED_ITALICS].map(
    (face) => `./node_modules/@expo-google-fonts/geist/${face}/Geist_${face}.ttf`,
  ),
  ...EMBEDDED_WEIGHTS.map(
    (weight) => `./node_modules/@expo-google-fonts/geist-mono/${weight}/GeistMono_${weight}.ttf`,
  ),
];

export const BUNDLE_IDENTIFIER = "dev.vespin.ios";
export const URL_SCHEME = "vespin";
const ASSOCIATED_DOMAIN = "vespin.dev";

export const APP_GROUP = "group.dev.vespin.ios";
const APP_GROUP_PLIST_KEY = "VespinAppGroup";
const APP_GROUPS_ENTITLEMENT = "com.apple.security.application-groups";
const APP_GROUP_ENTITLEMENTS = { [APP_GROUPS_ENTITLEMENT]: [APP_GROUP] } as const;

const SHARE_KEYCHAIN_GROUP = `$(AppIdentifierPrefix)${BUNDLE_IDENTIFIER}.share`;
const SHARE_KEYCHAIN_GROUP_PLIST_KEY = "VespinShareKeychainGroup";
const KEYCHAIN_GROUPS_ENTITLEMENT = "keychain-access-groups";

const ACCENT_COLOR_NAME = "AccentColor";

const ICON = {
  BUNDLE: "../../packages/brand/assets/ios/Vespin.icon",
  MARKETING: "../../packages/brand/assets/icon/icon-ios-1024.png",
  SIDE: 1024,
};

const PNG_COLOR_TYPE_RGB = 2;

const IMAGE_SETS = [
  {
    NAME: "BrandMark",
    LIGHT: { FILE: "../../packages/brand/assets/mark/mark-color-light.svg" },
    DARK: { FILE: "../../packages/brand/assets/mark/mark-color-dark.svg" },
    TEMPLATE: false,
  },
  {
    NAME: "GitHubMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#000" d="${GITHUB_PATH}"/></svg>`,
    },
    TEMPLATE: true,
  },
  {
    NAME: "GoogleMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18">${GOOGLE_MARK_LAYERS.map(
        ({ fill, path }) => `<path fill="${fill}" d="${path}"/>`,
      ).join("")}</svg>`,
    },
    TEMPLATE: false,
  },
  {
    NAME: "ClaudeMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${CLAUDE_VIEW_BOX}"><path fill="#D97757" d="${CLAUDE_PATH}"/></svg>`,
    },
    TEMPLATE: false,
  },
  {
    NAME: "GeminiMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${GEMINI_VIEW_BOX}"><defs><linearGradient id="fill" x1="${GEMINI_GRADIENT.x1}" y1="${GEMINI_GRADIENT.y1}" x2="${GEMINI_GRADIENT.x2}" y2="${GEMINI_GRADIENT.y2}" gradientTransform="${GEMINI_GRADIENT.transform}" gradientUnits="userSpaceOnUse">${GEMINI_GRADIENT.stops
        .map(({ offset, color }) => `<stop offset="${offset}" stop-color="${color}"/>`)
        .join("")}</linearGradient></defs><path fill="url(#fill)" d="${GEMINI_PATH}"/></svg>`,
    },
    TEMPLATE: false,
  },
  {
    NAME: "OpenAIMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${OPENAI_VIEW_BOX}"><path fill="#000" d="${OPENAI_PATH}"/></svg>`,
    },
    TEMPLATE: true,
  },
  {
    NAME: "GrokMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${GROK_VIEW_BOX}"><path fill="#000" d="${GROK_PATH}"/></svg>`,
    },
    TEMPLATE: true,
  },
] as const;

const INTEGRATION_MARKS = "../../packages/ui-native/assets/provider-marks";
const INTEGRATION_MARKS_FOLDER = "IntegrationMarks";

const MANAGER_FACES = "../../packages/ui-native/assets/manager-faces";
const MANAGER_FACES_FOLDER = "ManagerFaces";

const MANAGER_FACE_FILLS: Readonly<
  Record<ManagerFaceColor, { readonly LIGHT: string; readonly DARK: string }>
> = MANAGER_FACE_FILL;

type GlyphInk = typeof MANAGER_FACE_GLYPH_INK;

const MANAGER_FACE_INK = {
  yellow: FILE_ICON_INK.YELLOW,
  green: FILE_ICON_INK.GREEN,
  blue: FILE_ICON_INK.BLUE,
  pink: FILE_ICON_INK.PINK,
  purple: FILE_ICON_INK.PURPLE,
  peach: FILE_ICON_INK.ORANGE,
  red: FILE_ICON_INK.RED,
  orange: FILE_ICON_INK.ORANGE,
  teal: FILE_ICON_INK.TEAL,
  gray: undefined,
} as const satisfies {
  readonly [Color in ManagerFaceColor]: GlyphInk[Color] extends TaskSectionIconColor
    ? (typeof FILE_ICON_INK)[Uppercase<GlyphInk[Color]>]
    : undefined;
};

type PrivacyManifest = NonNullable<NonNullable<ExpoConfig["ios"]>["privacyManifests"]>;

const PRIVACY_MANIFEST_NAME = "PrivacyInfo.xcprivacy";

const REQUIRED_REASON_APIS = [
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
    NSPrivacyAccessedAPITypeReasons: ["CA92.1"],
  },
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime",
    NSPrivacyAccessedAPITypeReasons: ["35F9.1"],
  },
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
    NSPrivacyAccessedAPITypeReasons: ["C617.1"],
  },
];

const DATA_PURPOSE = {
  APP: "NSPrivacyCollectedDataTypePurposeAppFunctionality",
  ANALYTICS: "NSPrivacyCollectedDataTypePurposeAnalytics",
} as const;

const COLLECTED_DATA = {
  Name: [DATA_PURPOSE.APP],
  EmailAddress: [DATA_PURPOSE.APP],
  UserID: [DATA_PURPOSE.APP, DATA_PURPOSE.ANALYTICS],
  DeviceID: [DATA_PURPOSE.APP],
  PhotosorVideos: [DATA_PURPOSE.APP],
  AudioData: [DATA_PURPOSE.APP],
  CustomerSupport: [DATA_PURPOSE.APP],
  OtherUserContent: [DATA_PURPOSE.APP],
  ProductInteraction: [DATA_PURPOSE.ANALYTICS],
  CrashData: [DATA_PURPOSE.APP],
  PerformanceData: [DATA_PURPOSE.APP, DATA_PURPOSE.ANALYTICS],
  OtherDiagnosticData: [DATA_PURPOSE.APP, DATA_PURPOSE.ANALYTICS],
} as const;

type CollectedData = {
  readonly [Type in keyof typeof COLLECTED_DATA]?: readonly (typeof DATA_PURPOSE)[keyof typeof DATA_PURPOSE][];
};

const collectedData = (collected: CollectedData) =>
  Object.entries(collected).map(([type, purposes]) => ({
    NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${type}`,
    NSPrivacyCollectedDataTypeLinked: true,
    NSPrivacyCollectedDataTypeTracking: false,
    NSPrivacyCollectedDataTypePurposes: [...purposes],
  }));

const APP_PRIVACY_MANIFEST: PrivacyManifest = {
  NSPrivacyTracking: false,
  NSPrivacyTrackingDomains: [],
  NSPrivacyAccessedAPITypes: REQUIRED_REASON_APIS,
  NSPrivacyCollectedDataTypes: collectedData(COLLECTED_DATA),
};

interface XcodeBuildConfiguration {
  buildSettings?: Record<string, string>;
}

type ExtensionFile = { readonly FROM: string; readonly NAME: string; readonly AS?: string };

const copiedName = ({ NAME, AS }: ExtensionFile) => AS ?? NAME;

type AppExtension = {
  readonly TARGET: string;
  readonly BUNDLE_IDENTIFIER: string;
  readonly SOURCES: readonly ExtensionFile[];
  readonly EXTENSION_POINT: string;
  readonly PRINCIPAL_CLASS?: string;
  readonly ATTRIBUTES?: Readonly<Record<string, PlistValue>>;
  readonly COLORS?: Readonly<Record<string, keyof typeof BRAND_PALETTE.LIGHT>>;
  readonly SYMBOLS?: readonly string[];
  readonly MANAGER_FACES?: boolean;
  readonly EVERY_LUCIDE?: boolean;
  readonly IMAGES?: readonly (typeof IMAGE_SETS)[number]["NAME"][];
  readonly ENTITLEMENTS?: Readonly<Record<string, PlistValue>>;
  readonly INFO?: Readonly<Record<string, PlistValue>>;
  readonly FRAMEWORKS?: readonly string[];
  readonly PRIVACY_MANIFEST?: Readonly<Record<string, PlistValue>>;
  readonly REACT_NATIVE?: {
    readonly ENTRY: string;
    readonly EXCLUDED_EXPO_MODULES: readonly string[];
    readonly COMMUNITY_MODULES: readonly string[];
  };
};

const EXTENSION_SWIFT_VERSION = "5.0";

const ASSET_CATALOG_INFO = { info: { author: "xcode", version: 1 } };

const extensionPlistName = (extension: AppExtension) => `${extension.TARGET}-Info.plist`;
const extensionEntitlementsName = (extension: AppExtension) => `${extension.TARGET}.entitlements`;
const extensionCatalogName = (extension: AppExtension) => `${extension.TARGET}.xcassets`;

const extensionTargetKey = (project: XcodeProject, extension: AppExtension): string => {
  const key: string | null =
    project.findTargetKey(extension.TARGET) ?? project.findTargetKey(`"${extension.TARGET}"`);

  if (key === null) throw new Error(`the Xcode project holds no ${extension.TARGET} target`);

  return key;
};

const INBOX_WIDGET_SNAPSHOT: ExtensionFile = {
  FROM: "live-activity",
  NAME: "InboxWidgetSnapshot.swift",
};

const NOTIFICATION_SERVICE: AppExtension = {
  TARGET: "NotificationService",
  BUNDLE_IDENTIFIER: `${BUNDLE_IDENTIFIER}.NotificationService`,
  SOURCES: [
    { FROM: "notification-service", NAME: "NotificationService.swift" },
    { ...INBOX_WIDGET_SNAPSHOT, AS: "NotificationServiceInboxWidgetSnapshot.swift" },
  ],
  EXTENSION_POINT: "com.apple.usernotifications.service",
  PRINCIPAL_CLASS: "NotificationService",
  ENTITLEMENTS: APP_GROUP_ENTITLEMENTS,
};

const NOTIFICATION_CONTENT: AppExtension = {
  TARGET: "NotificationContent",
  BUNDLE_IDENTIFIER: `${BUNDLE_IDENTIFIER}.NotificationContent`,
  SOURCES: [{ FROM: "notification-content", NAME: "NotificationViewController.swift" }],
  EXTENSION_POINT: "com.apple.usernotifications.content-extension",
  PRINCIPAL_CLASS: "NotificationViewController",
  FRAMEWORKS: ["UserNotificationsUI"],
  ATTRIBUTES: {
    UNNotificationExtensionCategory: [
      "inbox-decide",
      "inbox-reply",
      "inbox-post",
      "later-reminder",
    ],
    UNNotificationExtensionInitialContentSizeRatio: 0.4,
    UNNotificationExtensionDefaultContentHidden: true,
  },
  COLORS: {
    Ground: "GROUND",
    Text: "TEXT",
    TextMuted: "TEXT_MUTED",
    Edge: "CHIP_EDGE",
    Well: "WELL",
  },
};

const CALL_PRESS_INTENT: ExtensionFile = { FROM: "live-activity", NAME: "CallPressIntent.swift" };
const LIVE_ACTIVITY_INTENTS = [CALL_PRESS_INTENT] as const;

const MESSAGE_CHIEF_INTENT: ExtensionFile = {
  FROM: "app-intents",
  NAME: "MessageChiefIntent.swift",
};

const APP_TARGET_INTENTS = [...LIVE_ACTIVITY_INTENTS, MESSAGE_CHIEF_INTENT] as const;

const LIVE_ACTIVITY: AppExtension = {
  TARGET: "AgentsLiveActivity",
  BUNDLE_IDENTIFIER: `${BUNDLE_IDENTIFIER}.AgentsLiveActivity`,
  SOURCES: [
    { FROM: "live-activity", NAME: "AgentsLiveActivity.swift" },
    { FROM: "live-activity", NAME: "CallLiveActivity.swift" },
    ...LIVE_ACTIVITY_INTENTS,
    { FROM: "modules/live-activity/ios", NAME: "AgentsActivityAttributes.swift" },
    { FROM: "modules/live-activity/ios", NAME: "CallActivityAttributes.swift" },
    { FROM: "live-activity", NAME: "InboxWidget.swift" },
    INBOX_WIDGET_SNAPSHOT,
    { FROM: "live-activity", NAME: "AgentsWidget.swift" },
    { FROM: "modules/live-activity/ios", NAME: "AgentsWidgetSnapshot.swift" },
    { FROM: "live-activity", NAME: "MessageChiefControl.swift" },
    MESSAGE_CHIEF_INTENT,
  ],
  EXTENSION_POINT: "com.apple.widgetkit-extension",
  COLORS: {
    Working: "WORKING",
    Attention: "ATTENTION",
    Complete: "COMPLETE",
    Ground: "GROUND",
    Text: "TEXT",
    TextMuted: "TEXT_MUTED",
    Danger: "DANGER_FILL",
    Well: "WELL",
  },
  SYMBOLS: [
    "Inbox",
    "TaskStatusDone",
    "ProductMark",
    "Orbit",
    "Split",
    "SquareCheck",
    "PenLine",
    "AudioLines",
    "Mic",
    "MicOff",
    "Volume2",
    "VolumeOff",
    "PhoneOff",
    "SquarePen",
  ],
  MANAGER_FACES: true,
  EVERY_LUCIDE: true,
  IMAGES: ["ClaudeMark", "OpenAIMark", "GrokMark", "GeminiMark"],
  ENTITLEMENTS: APP_GROUP_ENTITLEMENTS,
};

const SHARE_EXTENSION: AppExtension = {
  TARGET: "ShareExtension",
  BUNDLE_IDENTIFIER: `${BUNDLE_IDENTIFIER}.ShareExtension`,
  SOURCES: [
    { FROM: "share-extension", NAME: "ShareViewController.swift" },
    { FROM: "share-extension", NAME: "SharedItems.swift" },
    { FROM: "share-extension", NAME: "AppGroupFiles.swift" },
    { FROM: "share-extension", NAME: "ShareGate.swift" },
    { FROM: "share-extension", NAME: "ShareDependencyProvider.m" },
    { FROM: "modules/share-token/ios", NAME: "ShareToken.swift" },
    { FROM: "modules/system-activity/ios", NAME: "ManagerSuggestion.swift" },
  ],
  EXTENSION_POINT: "com.apple.share-services",
  PRINCIPAL_CLASS: "ShareViewController",
  FRAMEWORKS: ["Intents"],
  PRIVACY_MANIFEST: {
    NSPrivacyTracking: false,
    NSPrivacyTrackingDomains: [],
    NSPrivacyAccessedAPITypes: REQUIRED_REASON_APIS,
    NSPrivacyCollectedDataTypes: collectedData({
      UserID: [DATA_PURPOSE.APP],
      OtherUserContent: [DATA_PURPOSE.APP],
      PhotosorVideos: [DATA_PURPOSE.APP],
    }),
  },
  ATTRIBUTES: {
    NSExtensionActivationRule: {
      NSExtensionActivationSupportsText: true,
      NSExtensionActivationSupportsWebURLWithMaxCount: 1,
      NSExtensionActivationSupportsImageWithMaxCount: 4,
    },
    IntentsSupported: ["INSendMessageIntent"],
  },
  ENTITLEMENTS: {
    ...APP_GROUP_ENTITLEMENTS,
    [KEYCHAIN_GROUPS_ENTITLEMENT]: [SHARE_KEYCHAIN_GROUP],
  },
  INFO: {
    CFBundleDisplayName: "Vespin",
    [SHARE_KEYCHAIN_GROUP_PLIST_KEY]: SHARE_KEYCHAIN_GROUP,
    NSUserActivityTypes: ["INSendMessageIntent"],
  },
  REACT_NATIVE: {
    ENTRY: "share.ts",
    EXCLUDED_EXPO_MODULES: [
      "expo-dev-client",
      "expo-dev-launcher",
      "expo-dev-menu",
      "expo-updates",
      "expo-router",
      "expo-notifications",
      "expo-task-manager",
      "unimodules-app-loader",
      "expo-sqlite",
      "expo-quick-actions",
      "expo-splash-screen",
      "expo-status-bar",
      "expo-audio",
      "expo-media-library",
      "expo-image-picker",
      "expo-image-manipulator",
      "expo-file-system",
      "expo-secure-store",
      "expo-web-browser",
      "expo-linking",
      "expo-clipboard",
      "expo-application",
      "expo-glass-effect",
      "@expo/dom-webview",
      "crash-reports",
      "live-activity",
      "system-activity",
      "voice-audio",
      "menu-commands",
      "picture-viewer",
      "quick-look",
      "rich-pasteboard",
      "share-token",
      "diff-view",
      "swipe-card",
      "app-returns",
      "file-protection",
      "shake-undo",
      "scroll-hitches",
      "expo-video",
    ],
    COMMUNITY_MODULES: ["react-native-safe-area-context", "react-native-worklets"],
  },
};

const SHARE_EXTENSION_MODULE = "share-extension";

const BUILD_NUMBER = process.env.VESPIN_IOS_BUILD_NUMBER ?? "1";

const CAMERA_USAGE = "Vespin takes photos and videos you choose to attach to a message.";

const MICROPHONE_USAGE =
  "Vespin uses the microphone while you talk with an agent on a call or dictate a message.";

// SAFETY: a package.json is JSON, and only its version is read.
const VERSION = (
  JSON.parse(readFileSync(join(__dirname, "package.json"), "utf8")) as { version: string }
).version;

const OTA = {
  CHANNELS: { TESTFLIGHT: "testflight" } satisfies typeof IOS_UPDATE_CHANNEL,
  MANIFEST_PATH: "/api/ios/updates/manifest" satisfies typeof IOS_UPDATES.MANIFEST_PATH,
  CHANNEL_HEADER: "expo-channel-name" satisfies typeof IOS_UPDATE_HEADER.CHANNEL_NAME,
  CERTIFICATE: "./certs/ota-cert.pem",
  SIGNING: { keyid: "main", alg: "rsa-v1_5-sha256" },
} as const;

function otaChannel(named: string | undefined): IosUpdateChannel | undefined {
  if (named === undefined) return undefined;
  const channel = Object.values(OTA.CHANNELS).find((known) => known === named);

  if (channel === undefined) {
    throw new Error(`VESPIN_IOS_OTA_CHANNEL names no update channel: ${named}`);
  }

  return channel;
}

const OTA_CHANNEL = otaChannel(process.env.VESPIN_IOS_OTA_CHANNEL);

const SENTRY = {
  ORGANIZATION: "stage-review",
  PROJECT: "vespin-ios",
  URL: "https://sentry.io/",
  DSN: process.env.SENTRY_IOS_DSN ?? "",
  RELEASED: process.env.VESPIN_IOS_BUILD_NUMBER !== undefined || OTA_CHANNEL !== undefined,
} as const;

const POSTHOG_PROJECT_API_KEY = process.env.POSTHOG_PROJECT_API_KEY ?? "";

const SENTRY_LAUNCH_ENVIRONMENT: SentryEnvironment = SENTRY.RELEASED ? "production" : "test";

const SENTRY_LAUNCH_OPTIONS = {
  dsn: SENTRY.DSN,
  enabled: SENTRY.DSN !== "",
  environment: SENTRY_LAUNCH_ENVIRONMENT,
  release: `${BUNDLE_IDENTIFIER}@${VERSION}+${BUILD_NUMBER}`,
  dist: BUILD_NUMBER,
  enableAutoBreadcrumbTracking: false,
  enableNetworkBreadcrumbs: false,
  enableMetricKit: true,
} as const;

const SPLASH = {
  IMAGE_WIDTH: 160,
  LIGHT_IMAGE: "../../packages/brand/assets/mark/mark-color-light-1024.png",
  DARK_IMAGE: "../../packages/brand/assets/mark/mark-color-dark-1024.png",
};

const channel = (hex: string, at: number) =>
  (Number.parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(4);

const colorComponents = (hex: string) => ({
  red: channel(hex, 1),
  green: channel(hex, 3),
  blue: channel(hex, 5),
  alpha: "1.000",
});

const colorSetOf = (light: string, dark: string) => {
  const entry = (hex: string, isDark: boolean) => ({
    ...(isDark && { appearances: [{ appearance: "luminosity", value: "dark" }] }),
    color: { "color-space": "srgb", components: colorComponents(hex) },
    idiom: "universal",
  });

  return {
    colors: [entry(light, false), entry(dark, true)],
    info: { author: "xcode", version: 1 },
  };
};

const colorSet = (role: keyof typeof BRAND_PALETTE.LIGHT) =>
  colorSetOf(BRAND_PALETTE.LIGHT[role], BRAND_PALETTE.DARK[role]);

const withCrashReportsLaunch = (config: ExpoConfig): ExpoConfig =>
  SENTRY.DSN === ""
    ? config
    : withAppDelegate(config, (modConfig) => {
        const { contents } = modConfig.modResults;

        const started = contents.replace(
          /(func application\([^)]*\) -> Bool \{)\s*\n(\s*)/s,
          "$1\n$2if CrashReportsLaunch.sharesUsageData() { RNSentrySDK.start() }\n$2",
        );

        if (started === contents)
          throw new Error("The AppDelegate has no didFinishLaunching to start Sentry in.");
        modConfig.modResults.contents = started.replace(
          /(import \S+\n)/,
          "$1import RNSentry\ninternal import VespinCrashReports\n",
        );

        return modConfig;
      });

const withAccentColor = (config: ExpoConfig): ExpoConfig => {
  const written = withDangerousMod(config, [
    "ios",
    (modConfig) => {
      const catalog = join(
        IOSConfig.Paths.getSourceRoot(modConfig.modRequest.projectRoot),
        "Images.xcassets",
        `${ACCENT_COLOR_NAME}.colorset`,
      );

      mkdirSync(catalog, { recursive: true });
      writeFileSync(
        join(catalog, "Contents.json"),
        `${JSON.stringify(colorSet("ACCENT"), null, 2)}\n`,
      );

      return modConfig;
    },
  ]);

  return withXcodeProject(written, (modConfig) => {
    // SAFETY: the Xcode project's build configuration section is an object keyed by configuration id.
    for (const settings of Object.values(
      modConfig.modResults.pbxXCBuildConfigurationSection() as Record<
        string,
        XcodeBuildConfiguration | string
      >,
    )) {
      const build = Predicate.isString(settings) ? undefined : settings.buildSettings;

      if (build?.PRODUCT_NAME)
        build.ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME = ACCENT_COLOR_NAME;
    }

    return modConfig;
  });
};

const withMarketingIcon = (config: ExpoConfig): ExpoConfig =>
  withDangerousMod(config, [
    "ios",
    (modConfig) => {
      const { projectRoot } = modConfig.modRequest;
      const png = readFileSync(join(projectRoot, ICON.MARKETING));
      const [width, height, colorType] = [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];

      if (width !== ICON.SIDE || height !== ICON.SIDE || colorType !== PNG_COLOR_TYPE_RGB)
        throw new Error(
          `${ICON.MARKETING} must be a ${ICON.SIDE}x${ICON.SIDE} RGB PNG with no alpha; it is ${width}x${height}, color type ${colorType}`,
        );

      const iconSet = join(
        IOSConfig.Paths.getSourceRoot(projectRoot),
        "Images.xcassets",
        `${basename(ICON.BUNDLE, ".icon")}.appiconset`,
      );

      mkdirSync(iconSet, { recursive: true });
      const file = basename(ICON.MARKETING);
      writeFileSync(join(iconSet, file), png);

      const contents = {
        images: [
          {
            filename: file,
            idiom: "universal",
            platform: "ios",
            size: `${ICON.SIDE}x${ICON.SIDE}`,
          },
        ],
        info: { author: "xcode", version: 1 },
      };

      writeFileSync(join(iconSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);

      return modConfig;
    },
  ]);

const writeSymbolSet = (catalog: string, name: string, svg: string) => {
  const symbolSet = join(catalog, `${name}.symbolset`);
  mkdirSync(symbolSet, { recursive: true });
  writeFileSync(join(symbolSet, `${name}.svg`), svg);

  const contents = {
    info: { author: "xcode", version: 1 },
    symbols: [{ filename: `${name}.svg`, idiom: "universal" }],
  };

  writeFileSync(join(symbolSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);
};

const extensionPlist = (
  extension: AppExtension,
  version: string,
  build: string,
  fabricComponents: Readonly<Record<string, string>> | undefined,
) =>
  plist.build({
    CFBundleDevelopmentRegion: "$(DEVELOPMENT_LANGUAGE)",
    CFBundleDisplayName: extension.TARGET,
    CFBundleExecutable: "$(EXECUTABLE_NAME)",
    CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "$(PRODUCT_NAME)",
    CFBundlePackageType: "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
    CFBundleShortVersionString: version,
    CFBundleVersion: build,
    NSExtension: {
      NSExtensionPointIdentifier: extension.EXTENSION_POINT,
      ...(extension.PRINCIPAL_CLASS === undefined
        ? undefined
        : { NSExtensionPrincipalClass: `$(PRODUCT_MODULE_NAME).${extension.PRINCIPAL_CLASS}` }),
      ...(extension.ATTRIBUTES === undefined
        ? undefined
        : { NSExtensionAttributes: extension.ATTRIBUTES }),
    },
    ...(extension.ENTITLEMENTS?.[APP_GROUPS_ENTITLEMENT] === undefined
      ? undefined
      : { [APP_GROUP_PLIST_KEY]: APP_GROUP }),
    ...(fabricComponents === undefined
      ? undefined
      : { [FABRIC_COMPONENTS_PLIST_KEY]: fabricComponents }),
    ...extension.INFO,
  });

const FABRIC_COMPONENTS_PLIST_KEY = "VespinFabricComponents";

type LinkedModule = { readonly root: string };

type CodegenConfig = {
  readonly type?: string;
  readonly ios?: { readonly componentProvider?: Readonly<Record<string, string>> };
};

const linkedFabricComponents = (
  projectRoot: string,
  modules: readonly string[],
): Readonly<Record<string, string>> => {
  const config = execFileSync(
    "node",
    [
      "--no-warnings",
      "--eval",
      "require('expo/bin/autolinking')",
      "expo-modules-autolinking",
      "react-native-config",
      "--json",
      "--platform",
      "ios",
    ],
    { cwd: projectRoot, encoding: "utf8" },
  );

  // SAFETY: React Native's autolinking writes its config as JSON whose dependencies are keyed by package name.
  const linked = (JSON.parse(config) as { dependencies: Record<string, LinkedModule | undefined> })
    .dependencies;

  return Object.assign(
    {},
    ...modules.map((name) => {
      const root = linked[name]?.root;

      if (root === undefined) throw new Error(`${name} is not linked for the extension.`);

      // SAFETY: a package.json is JSON, and only its codegen config is read.
      const codegen = (
        JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
          codegenConfig?: CodegenConfig;
        }
      ).codegenConfig;

      const components = codegen?.ios?.componentProvider;
      const draws = codegen?.type === "all" || codegen?.type === "components";

      if (draws && components === undefined)
        throw new Error(`${name} draws components but names none for the extension.`);

      return components ?? {};
    }),
  );
};

const REACT_NATIVE_BUNDLE_PHASE = "Bundle React Native code and images";

const REACT_NATIVE_BUNDLE_NAME = "share";

const reactNativeBundleScript = (entry: string) =>
  [
    "set -e",
    'if [[ -f "$SRCROOT/.xcode.env" ]]; then source "$SRCROOT/.xcode.env"; fi',
    'if [[ -f "$SRCROOT/.xcode.env.local" ]]; then source "$SRCROOT/.xcode.env.local"; fi',
    'export PROJECT_ROOT="$PROJECT_DIR"/..',
    `export ENTRY_FILE="$PROJECT_ROOT/${entry}"`,
    `export BUNDLE_NAME=${REACT_NATIVE_BUNDLE_NAME}`,
    "export VESPIN_BUNDLE=share",
    "export FORCE_BUNDLING=1",
    "unset SKIP_BUNDLING",
    'export CLI_PATH="$("$NODE_BINARY" --print "require.resolve(\'@expo/cli\', { paths: [require.resolve(\'expo/package.json\')] })")"',
    'export BUNDLE_COMMAND="export:embed"',
    "\"$(\"$NODE_BINARY\" --print \"require('path').dirname(require.resolve('react-native/package.json')) + '/scripts/react-native-xcode.sh'\")\"",
    "",
  ].join("\\n");

const extensionPodfileTarget = (extension: AppExtension) => {
  const native = extension.REACT_NATIVE;

  if (native === undefined) return "";
  const quoted = (names: readonly string[]) => names.map((name) => `'${name}'`).join(", ");

  return `
target '${extension.TARGET}' do
  use_expo_modules!(exclude: [${quoted(native.EXCLUDED_EXPO_MODULES)}])

  listed = list_native_modules!([
    'node',
    '--no-warnings',
    '--eval',
    'require(\\'expo/bin/autolinking\\')',
    'expo-modules-autolinking',
    'react-native-config',
    '--json',
    '--platform',
    'ios'
  ])
  linked = [${quoted(native.COMMUNITY_MODULES)}]
  listed[:ios_packages] = listed[:ios_packages].select { |package| linked.include?(package[:name]) }
  config = link_native_modules!(listed)

  use_react_native!(
    :path => config[:reactNativePath],
    :hermes_enabled => podfile_properties['expo.jsEngine'] == nil || podfile_properties['expo.jsEngine'] == 'hermes',
    :app_path => "#{Pod::Config.instance.installation_root}/..",
    :privacy_file_aggregation_enabled => podfile_properties['apple.privacyManifestAggregationEnabled'] != 'false',
  )
end
`;
};

const EXTENSION_POST_INSTALL = `
    installer.pods_project.targets.each do |target|
      next if target.name == 'Sentry'
      target.build_configurations.each do |configuration|
        configuration.build_settings['APPLICATION_EXTENSION_API_ONLY'] = 'NO'
      end
    end
`;

const SHARED_PRODUCTS_MODULE_MAPS = `
    installer.pod_targets.each do |pod|
      native = installer.pods_project.targets.find { |target| target.name == pod.label }
      next unless pod.defines_module? && native
      next unless native.build_configurations.any? { |configuration| configuration.build_settings['CONFIGURATION_BUILD_DIR'] == '\${PODS_CONFIGURATION_BUILD_DIR}' }
      map = pod.module_map_path.to_s
      next unless File.exist?(map)
      kept = File.read(map).lines.reject { |line| line.strip == 'module * { export * }' }.join
      File.write(map, kept.sub('umbrella header', 'header'))
    end
`;

const withExtensionPods = (config: ExpoConfig, extension: AppExtension): ExpoConfig =>
  withDangerousMod(config, [
    "ios",
    (modConfig) => {
      const podfile = join(modConfig.modRequest.platformProjectRoot, "Podfile");
      const contents = readFileSync(podfile, "utf8");

      if (extension.REACT_NATIVE === undefined || contents.includes(`target '${extension.TARGET}'`))
        return modConfig;

      const appModules = /^( *)use_expo_modules!\s*$/mu;
      const postInstall = /react_native_post_install\([\s\S]*?\n\s*\)\n/u;

      if (!appModules.test(contents) || !postInstall.test(contents))
        throw new Error(`The Podfile has no place for ${extension.TARGET}'s pods.`);

      const written = contents
        .replace(appModules, `$1use_expo_modules!(exclude: ['${SHARE_EXTENSION_MODULE}'])`)
        .replace(
          postInstall,
          (call) => `${call}${EXTENSION_POST_INSTALL}${SHARED_PRODUCTS_MODULE_MAPS}`,
        );

      writeFileSync(podfile, `${written.trimEnd()}\n${extensionPodfileTarget(extension)}`);

      return modConfig;
    },
  ]);

const withAppExtension = (config: ExpoConfig, extension: AppExtension): ExpoConfig => {
  const colors = Object.entries(extension.COLORS ?? {});

  const symbols = [
    ...LUCIDE_SYMBOL_TEMPLATES,
    ...TASK_STATUS_SYMBOL_TEMPLATES,
    PRODUCT_MARK_SYMBOL_TEMPLATE,
  ].filter(({ name }) => (extension.SYMBOLS ?? []).includes(name));

  const missing = (extension.SYMBOLS ?? []).filter(
    (name) => !symbols.some((symbol) => symbol.name === name),
  );

  if (missing.length > 0)
    throw new Error(`${extension.TARGET} names symbols with no template: ${missing.join(", ")}`);

  const faces = extension.MANAGER_FACES === true;
  const everyLucide = extension.EVERY_LUCIDE === true;
  const images = IMAGE_SETS.filter(({ NAME }) => (extension.IMAGES ?? []).includes(NAME));

  const catalogued =
    colors.length > 0 ||
    symbols.length > 0 ||
    faces ||
    everyLucide ||
    images.length > 0 ||
    extension.REACT_NATIVE !== undefined;

  const written = withDangerousMod(config, [
    "ios",
    async (modConfig) => {
      const { projectRoot, platformProjectRoot } = modConfig.modRequest;
      const folder = join(platformProjectRoot, extension.TARGET);
      mkdirSync(folder, { recursive: true });

      for (const file of extension.SOURCES)
        copyFileSync(join(projectRoot, file.FROM, file.NAME), join(folder, copiedName(file)));
      writeFileSync(
        join(folder, extensionPlistName(extension)),
        extensionPlist(
          extension,
          modConfig.version ?? "1.0",
          modConfig.ios?.buildNumber ?? "1",
          extension.REACT_NATIVE === undefined
            ? undefined
            : linkedFabricComponents(projectRoot, extension.REACT_NATIVE.COMMUNITY_MODULES),
        ),
      );

      if (extension.ENTITLEMENTS !== undefined)
        writeFileSync(
          join(folder, extensionEntitlementsName(extension)),
          plist.build(extension.ENTITLEMENTS),
        );

      if (extension.PRIVACY_MANIFEST !== undefined)
        writeFileSync(join(folder, PRIVACY_MANIFEST_NAME), plist.build(extension.PRIVACY_MANIFEST));

      if (catalogued) {
        const catalog = join(folder, extensionCatalogName(extension));
        mkdirSync(catalog, { recursive: true });
        writeFileSync(
          join(catalog, "Contents.json"),
          `${JSON.stringify(ASSET_CATALOG_INFO, null, 2)}\n`,
        );
      }

      for (const [name, role] of colors) {
        writeColorSet(join(folder, extensionCatalogName(extension)), name, colorSet(role));
      }

      const lucide = everyLucide
        ? await everyLucideSymbol(new Set(symbols.map(({ name }) => name)))
        : [];

      for (const { name, svg } of [...symbols, ...lucide])
        writeSymbolSet(join(folder, extensionCatalogName(extension)), name, svg);

      if (faces) writeManagerFaces(join(folder, extensionCatalogName(extension)), projectRoot);

      for (const set of images)
        writeImageSet(join(folder, extensionCatalogName(extension)), set, projectRoot);

      if (extension.REACT_NATIVE !== undefined)
        await writeImageCatalog(join(folder, extensionCatalogName(extension)), projectRoot);

      return modConfig;
    },
  ]);

  return withXcodeProject(written, (modConfig) => {
    const project = modConfig.modResults;
    const sources = extension.SOURCES.map(copiedName);

    const resources = [
      ...(catalogued ? [extensionCatalogName(extension)] : []),
      ...(extension.PRIVACY_MANIFEST === undefined ? [] : [PRIVACY_MANIFEST_NAME]),
    ];

    const entitlements =
      extension.ENTITLEMENTS === undefined ? [] : [extensionEntitlementsName(extension)];

    if (!project.pbxTargetByName(extension.TARGET)) {
      const group = project.addPbxGroup(
        [...sources, ...resources, extensionPlistName(extension), ...entitlements],
        extension.TARGET,
        extension.TARGET,
      );

      project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
      const objects = project.hash.project.objects;
      objects.PBXTargetDependency ??= {};
      objects.PBXContainerItemProxy ??= {};

      const target = project.addTarget(
        extension.TARGET,
        "app_extension",
        extension.TARGET,
        extension.BUNDLE_IDENTIFIER,
      );

      project.addBuildPhase(sources, "PBXSourcesBuildPhase", "Sources", target.uuid);
      project.addBuildPhase(resources, "PBXResourcesBuildPhase", "Resources", target.uuid);
      project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);
    } else {
      const target = extensionTargetKey(project, extension);
      const group = project.findPBXGroupKey({ name: extension.TARGET });

      for (const source of sources)
        if (!project.hasFile(source)) project.addSourceFile(source, { target }, group);
    }

    if (extension.REACT_NATIVE !== undefined) {
      const target = extensionTargetKey(project, extension);

      const phases: readonly { readonly comment?: string }[] =
        project.pbxNativeTargetSection()[target]?.buildPhases ?? [];

      if (!phases.some(({ comment }) => comment === REACT_NATIVE_BUNDLE_PHASE))
        project.addBuildPhase([], "PBXShellScriptBuildPhase", REACT_NATIVE_BUNDLE_PHASE, target, {
          shellPath: "/bin/sh",
          shellScript: reactNativeBundleScript(extension.REACT_NATIVE.ENTRY),
        });
    }

    // SAFETY: the Xcode project's build configuration section is an object keyed by configuration id.
    for (const settings of Object.values(
      project.pbxXCBuildConfigurationSection() as Record<string, XcodeBuildConfiguration | string>,
    )) {
      const build = Predicate.isString(settings) ? undefined : settings.buildSettings;

      if (build?.PRODUCT_NAME !== `"${extension.TARGET}"`) continue;
      Object.assign(build, {
        CODE_SIGN_STYLE: "Automatic",
        GENERATE_INFOPLIST_FILE: "NO",
        INFOPLIST_FILE: `${extension.TARGET}/${extensionPlistName(extension)}`,
        IPHONEOS_DEPLOYMENT_TARGET: modConfig.ios?.deploymentTarget ?? "26.0",
        PRODUCT_BUNDLE_IDENTIFIER: extension.BUNDLE_IDENTIFIER,
        SKIP_INSTALL: "YES",
        SWIFT_ACTIVE_COMPILATION_CONDITIONS: '"$(inherited) APP_EXTENSION"',
        SWIFT_VERSION: EXTENSION_SWIFT_VERSION,
        TARGETED_DEVICE_FAMILY: '"1,2"',
        ...(extension.REACT_NATIVE === undefined
          ? undefined
          : { ENABLE_USER_SCRIPT_SANDBOXING: "NO", CLANG_ENABLE_OBJC_ARC: "YES" }),
        ...(entitlements.length === 0
          ? undefined
          : { CODE_SIGN_ENTITLEMENTS: `${extension.TARGET}/${entitlements[0]}` }),
        ...(extension.FRAMEWORKS === undefined
          ? undefined
          : {
              OTHER_LDFLAGS: `"${["$(inherited)", ...extension.FRAMEWORKS.map((name) => `-framework ${name}`)].join(" ")}"`,
            }),
      });
    }

    return modConfig;
  });
};

const withLiveActivityIntents = (config: ExpoConfig): ExpoConfig => {
  const written = withDangerousMod(config, [
    "ios",
    (modConfig) => {
      const { projectRoot } = modConfig.modRequest;

      for (const intent of APP_TARGET_INTENTS) {
        copyFileSync(
          join(projectRoot, intent.FROM, intent.NAME),
          join(IOSConfig.Paths.getSourceRoot(projectRoot), intent.NAME),
        );
      }

      return modConfig;
    },
  ]);

  return withXcodeProject(written, (modConfig) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(modConfig.modRequest.projectRoot);

    for (const intent of APP_TARGET_INTENTS) {
      const project = modConfig.modResults;
      const app = IOSConfig.XcodeUtils.getApplicationNativeTarget({ project, projectName });
      modConfig.modResults = IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath: `${projectName}/${intent.NAME}`,
        groupName: projectName,
        project,
        targetUuid: app.uuid,
      });
    }

    return modConfig;
  });
};

const writeNamespace = (catalog: string, name: string): string => {
  const folder = join(catalog, name);
  mkdirSync(folder, { recursive: true });
  const contents = { ...ASSET_CATALOG_INFO, properties: { "provides-namespace": true } };
  writeFileSync(join(folder, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);

  return folder;
};

const writeColorSet = (folder: string, name: string, colors: ReturnType<typeof colorSetOf>) => {
  const set = join(folder, `${name}.colorset`);
  mkdirSync(set, { recursive: true });
  writeFileSync(join(set, "Contents.json"), `${JSON.stringify(colors, null, 2)}\n`);
};

const writeVectorSet = (
  folder: string,
  name: string,
  art: { readonly light: string; readonly dark?: string | undefined; readonly template: boolean },
) => {
  const imageSet = join(folder, `${name}.imageset`);
  mkdirSync(imageSet, { recursive: true });
  writeFileSync(join(imageSet, `${name}.svg`), art.light);

  if (art.dark !== undefined) writeFileSync(join(imageSet, `${name}-dark.svg`), art.dark);

  const contents = {
    images: [
      { filename: `${name}.svg`, idiom: "universal" },
      ...(art.dark === undefined
        ? []
        : [
            {
              appearances: [{ appearance: "luminosity", value: "dark" }],
              filename: `${name}-dark.svg`,
              idiom: "universal",
            },
          ]),
    ],
    ...ASSET_CATALOG_INFO,
    properties: {
      "preserves-vector-representation": true,
      "template-rendering-intent": art.template ? "template" : "original",
    },
  };

  writeFileSync(join(imageSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);
};

const writeManagerFaces = (catalog: string, projectRoot: string) => {
  const facesFolder = writeNamespace(catalog, MANAGER_FACES_FOLDER);
  const faces = join(projectRoot, MANAGER_FACES);

  for (const file of readdirSync(faces).filter((name) => name.endsWith(".svg"))) {
    const drawn = readFileSync(join(faces, file), "utf8");

    for (const [color, fill] of Object.entries(MANAGER_FACE_FILLS))
      writeVectorSet(facesFolder, `${basename(file, ".svg")}-${color}`, {
        light: drawn.replaceAll("currentColor", fill.LIGHT),
        dark: drawn.replaceAll("currentColor", fill.DARK),
        template: false,
      });
  }

  for (const [color, fill] of Object.entries(MANAGER_FACE_FILLS))
    writeColorSet(facesFolder, `fill-${color}`, colorSetOf(fill.LIGHT, fill.DARK));

  for (const [color, ink] of Object.entries(MANAGER_FACE_INK))
    if (ink !== undefined)
      writeColorSet(facesFolder, `ink-${color}`, colorSetOf(ink.LIGHT, ink.DARK));
};

type ImageSource = { readonly FILE: string } | { readonly SVG: string };

const writeImageSet = (catalog: string, set: (typeof IMAGE_SETS)[number], projectRoot: string) => {
  const svgOf = (source: ImageSource) =>
    "FILE" in source ? readFileSync(join(projectRoot, source.FILE), "utf8") : source.SVG;

  writeVectorSet(catalog, set.NAME, {
    light: svgOf(set.LIGHT),
    dark: "DARK" in set ? svgOf(set.DARK) : undefined,
    template: set.TEMPLATE,
  });
};

async function writeImageCatalog(catalog: string, projectRoot: string): Promise<void> {
  for (const set of IMAGE_SETS) writeImageSet(catalog, set, projectRoot);

  const marksFolder = writeNamespace(catalog, INTEGRATION_MARKS_FOLDER);
  const marks = join(projectRoot, INTEGRATION_MARKS);

  const providers = readdirSync(marks)
    .filter((file) => file.endsWith(".svg") && !file.endsWith("-dark.svg"))
    .map((file) => basename(file, ".svg"));

  for (const name of providers) {
    const light = readFileSync(join(marks, `${name}.svg`), "utf8");
    const darkFile = join(marks, `${name}-dark.svg`);
    const dark = existsSync(darkFile) ? readFileSync(darkFile, "utf8") : undefined;

    writeVectorSet(marksFolder, name, {
      light,
      dark,
      template: dark === undefined && light.includes("currentColor"),
    });
  }

  const typesFolder = writeNamespace(catalog, FILE_TYPE_ICONS_FOLDER);

  for (const [type, art] of Object.entries(FILE_TYPE_ICON_ART))
    writeVectorSet(typesFolder, type, { light: art.LIGHT, dark: art.DARK, template: false });

  writeManagerFaces(catalog, projectRoot);

  const named = new Set(LUCIDE_SYMBOL_TEMPLATES.map(({ name }) => name));

  for (const { name, svg } of [
    ...LUCIDE_SYMBOL_TEMPLATES,
    ...(await everyLucideSymbol(named)),
    ...TASK_STATUS_SYMBOL_TEMPLATES,
    ...TASK_PRIORITY_SYMBOL_TEMPLATES,
    PRODUCT_MARK_SYMBOL_TEMPLATE,
  ])
    writeSymbolSet(catalog, name, svg);
}

const withImageSets = (config: ExpoConfig): ExpoConfig =>
  withDangerousMod(config, [
    "ios",
    async (modConfig) => {
      const { projectRoot } = modConfig.modRequest;
      await writeImageCatalog(
        join(IOSConfig.Paths.getSourceRoot(projectRoot), "Images.xcassets"),
        projectRoot,
      );

      return modConfig;
    },
  ]);

const baseConfig = (_context?: ConfigContext): ExpoConfig =>
  withAccentColor({
    name: "Vespin",
    slug: "vespin",
    version: VERSION,
    scheme: URL_SCHEME,
    orientation: "default",
    userInterfaceStyle: "automatic",
    platforms: ["ios"],
    ios: {
      bundleIdentifier: BUNDLE_IDENTIFIER,
      buildNumber: BUILD_NUMBER,
      deploymentTarget: "26.0",
      supportsTablet: true,
      privacyManifests: APP_PRIVACY_MANIFEST,
      icon: ICON.BUNDLE,
      associatedDomains: [
        `applinks:${ASSOCIATED_DOMAIN}`,
        `webcredentials:${ASSOCIATED_DOMAIN}`,
        `activitycontinuation:${ASSOCIATED_DOMAIN}`,
      ],
      entitlements: {
        ...APP_GROUP_ENTITLEMENTS,
        [KEYCHAIN_GROUPS_ENTITLEMENT]: [
          `$(AppIdentifierPrefix)${BUNDLE_IDENTIFIER}`,
          SHARE_KEYCHAIN_GROUP,
        ],
      },
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        CADisableMinimumFrameDurationOnPhone: true,
        UIBackgroundModes: ["audio", "voip"],
        NSSupportsLiveActivities: true,
        NSSupportsLiveActivitiesFrequentUpdates: true,
        NSUserActivityTypes: ["dev.vespin.viewing", "INSendMessageIntent"],
        NSPhotoLibraryAddUsageDescription:
          "Vespin saves the pictures and recordings you choose to your library.",
        [APP_GROUP_PLIST_KEY]: APP_GROUP,
        [SHARE_KEYCHAIN_GROUP_PLIST_KEY]: SHARE_KEYCHAIN_GROUP,
      },
    },
    plugins: [
      "expo-router",
      ["expo-font", { fonts: EMBEDDED_FONTS }],
      ["expo-notifications", { mode: "production", enableBackgroundRemoteNotifications: true }],
      [
        "expo-image-picker",
        {
          photosPermission: "Vespin attaches the photos you pick to a message to an agent.",
          cameraPermission: CAMERA_USAGE,
          microphonePermission: MICROPHONE_USAGE,
        },
      ],
      ["expo-audio", { microphonePermission: MICROPHONE_USAGE, enableBackgroundRecording: false }],
      [
        "expo-quick-actions",
        {
          iosActions: [
            {
              id: "message-chief",
              title: "Message Chief of Staff",
              icon: "symbol:square.and.pencil",
            },
            {
              id: "search",
              title: "Search",
              icon: "symbol:magnifyingglass",
              params: { href: "/search" },
            },
            {
              id: "catch-up",
              title: "Catch Up",
              icon: "symbol:tray",
              params: { href: "/inbox/catch-up" },
            },
          ],
        },
      ],
      [
        "@config-plugins/react-native-webrtc",
        { cameraPermission: CAMERA_USAGE, microphonePermission: MICROPHONE_USAGE },
      ],
      [
        "expo-splash-screen",
        {
          backgroundColor: BRAND_PALETTE.LIGHT.GROUND,
          image: SPLASH.LIGHT_IMAGE,
          imageWidth: SPLASH.IMAGE_WIDTH,
          dark: { backgroundColor: BRAND_PALETTE.DARK.GROUND, image: SPLASH.DARK_IMAGE },
        },
      ],
      [
        "@sentry/react-native/expo",
        {
          organization: SENTRY.ORGANIZATION,
          project: SENTRY.PROJECT,
          url: SENTRY.URL,
          disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
          useNativeInit: false,
          options: SENTRY_LAUNCH_OPTIONS,
        },
      ],
    ],
    extra: {
      sentry: { dsn: SENTRY.DSN, released: SENTRY.RELEASED },
      posthog: { projectApiKey: POSTHOG_PROJECT_API_KEY, released: SENTRY.RELEASED },
    },
    runtimeVersion: { policy: "fingerprint" },
    updates:
      OTA_CHANNEL === undefined
        ? { enabled: false }
        : {
            enabled: true,
            url: `https://${ASSOCIATED_DOMAIN}${OTA.MANIFEST_PATH}`,
            checkAutomatically: "ON_LOAD",
            fallbackToCacheTimeout: 0,
            requestHeaders: { [OTA.CHANNEL_HEADER]: OTA_CHANNEL },
            codeSigningCertificate: OTA.CERTIFICATE,
            codeSigningMetadata: OTA.SIGNING,
          },
  });

const config = (context?: ConfigContext): ExpoConfig =>
  [NOTIFICATION_SERVICE, NOTIFICATION_CONTENT, LIVE_ACTIVITY, SHARE_EXTENSION].reduce(
    (built, extension) => withExtensionPods(withAppExtension(built, extension), extension),
    withCrashReportsLaunch(
      withLiveActivityIntents(withMarketingIcon(withImageSets(baseConfig(context)))),
    ),
  );

export default config;
