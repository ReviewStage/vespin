// app.config.ts -- the iOS app's whole native configuration: Expo generates `ios/` from it on every build, and none is committed.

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
import { BRAND_PALETTE, MANAGER_FACE_FILL } from "@repo/brand/palette";
import { PRODUCT_MARK_SYMBOL_TEMPLATE } from "@repo/brand/product-mark-symbol";
import {
  CLAUDE_PATH,
  CLAUDE_VIEW_BOX,
  CURSOR_PATH,
  GEMINI_GRADIENT,
  GEMINI_PATH,
  GEMINI_VIEW_BOX,
  GITHUB_PATH,
  GOOGLE_MARK_LAYERS,
  OPENAI_PATH,
  OPENAI_VIEW_BOX,
} from "@repo/brand/provider-marks";
import {
  TASK_PRIORITY_SYMBOL_TEMPLATES,
  TASK_STATUS_SYMBOL_TEMPLATES,
} from "@repo/brand/task-status-symbols";
import type { ManagerFaceColor } from "@repo/features/manager-face";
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
    NAME: "CursorMark",
    LIGHT: {
      SVG: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" d="${CURSOR_PATH}"/></svg>`,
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
  readonly IMAGES?: readonly (typeof IMAGE_SETS)[number]["NAME"][];
  readonly ENTITLEMENTS?: Readonly<Record<string, PlistValue>>;
  readonly INFO?: Readonly<Record<string, PlistValue>>;
  readonly FRAMEWORKS?: readonly string[];
  /**
   * Where the extension draws with React Native: the JavaScript entry its
   * own bundle is built from, beside the app's, into the extension
   * (`withReactNativeBundle`), and what its Podfile target links
   * (`withExtensionPods`): the Expo modules it leaves out, by package, and
   * the React Native community modules it links, by package, of those the
   * app links.
   */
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

// Note that the xcode library's addTarget writes the target's name quoted, which its findTargetKey compares bare, so an extension's target is found by either spelling; one not found would be read as the app's, the library's first.
const extensionTargetKey = (project: XcodeProject, extension: AppExtension): string => {
  const key: string | null =
    project.findTargetKey(extension.TARGET) ?? project.findTargetKey(`"${extension.TARGET}"`);

  if (key === null) throw new Error(`the Xcode project holds no ${extension.TARGET} target`);

  return key;
};

// The Inbox widget's snapshot as the app keeps it in the App Group: the
// widget reads it, and the Notification Service Extension moves it on a push.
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
    UNNotificationExtensionCategory: ["inbox-decide", "inbox-reply"],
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

const START_TASK_INTENT: ExtensionFile = { FROM: "app-intents", NAME: "StartTaskIntent.swift" };

const APP_TARGET_INTENTS = [...LIVE_ACTIVITY_INTENTS, START_TASK_INTENT] as const;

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
    { FROM: "live-activity", NAME: "NewTaskControl.swift" },
    START_TASK_INTENT,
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
    ManagerFaceEdge: "CHIP_EDGE_STRONG",
    Well: "WELL",
  },
  SYMBOLS: [
    "Inbox",
    "TaskStatusDone",
    "HardHat",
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
  IMAGES: ["ClaudeMark", "OpenAIMark", "CursorMark", "GeminiMark"],
  ENTITLEMENTS: APP_GROUP_ENTITLEMENTS,
};

// The share extension: the system's share sheet offers the app for text, a
// web link and up to four pictures, and its sheet is the app's own share
// page, drawn by React Native from the extension's own bundle (`share.ts`)
// under the system's bar (`share-extension/`), named in the share sheet as
// the app is. It links the Expo modules the page draws with and none of the
// app's own that stand for the app alone, such as its notifications, its
// background tasks, its database, its Live Activity, its calls and its
// updates, and of the community's modules only the three the page's
// components load: the safe area, the web view, which the design system's
// Markdown names though the page never draws one, and the worklets
// `@expo/ui` starts as it loads.
const SHARE_EXTENSION: AppExtension = {
  TARGET: "ShareExtension",
  BUNDLE_IDENTIFIER: `${BUNDLE_IDENTIFIER}.ShareExtension`,
  SOURCES: [
    { FROM: "share-extension", NAME: "ShareViewController.swift" },
    { FROM: "share-extension", NAME: "SharedItems.swift" },
    { FROM: "share-extension", NAME: "AppGroupFiles.swift" },
    { FROM: "share-extension", NAME: "ShareNotice.swift" },
    { FROM: "share-extension", NAME: "ShareGate.swift" },
    { FROM: "share-extension", NAME: "ShareDependencyProvider.m" },
    { FROM: "modules/share-token/ios", NAME: "ShareToken.swift" },
  ],
  EXTENSION_POINT: "com.apple.share-services",
  PRINCIPAL_CLASS: "ShareViewController",
  ATTRIBUTES: {
    NSExtensionActivationRule: {
      NSExtensionActivationSupportsText: true,
      NSExtensionActivationSupportsWebURLWithMaxCount: 1,
      NSExtensionActivationSupportsImageWithMaxCount: 4,
    },
  },
  ENTITLEMENTS: {
    ...APP_GROUP_ENTITLEMENTS,
    [KEYCHAIN_GROUPS_ENTITLEMENT]: [SHARE_KEYCHAIN_GROUP],
  },
  INFO: { CFBundleDisplayName: "Vespin", [SHARE_KEYCHAIN_GROUP_PLIST_KEY]: SHARE_KEYCHAIN_GROUP },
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
      // Note that the page never reaches these, or reaches them only through markdown, which the sheet draws none of, and the extension runs its JavaScript as it is first used (`metro.config.js`), so their native code stays out of its binary.
      "diff-view",
      "app-returns",
      "expo-video",
    ],
    // Note that react-native-webview is left out: only a diagram draws a web view, and the sheet draws none.
    COMMUNITY_MODULES: ["react-native-safe-area-context", "react-native-worklets"],
  },
};

/** The app's own module that only the share extension links, as its page's door to the extension's Swift (`modules/share-extension/`). */
const SHARE_EXTENSION_MODULE = "share-extension";

// The build number TestFlight orders uploads by: release-ios.yml names its
// run in it, and a local build, which never uploads, is build 1.
const BUILD_NUMBER = process.env.VESPIN_IOS_BUILD_NUMBER ?? "1";

const CAMERA_USAGE = "Vespin never uses the camera: a call with an agent is audio only.";

const MICROPHONE_USAGE =
  "Vespin uses the microphone while you talk with an agent on a call or dictate a message.";

const VERSION = "0.1.2";

const SENTRY = {
  ORGANIZATION: "stage-review",
  PROJECT: "vespin-desktop",
  URL: "https://sentry.io/",
  DSN: process.env.SENTRY_DSN ?? "",
  RELEASED: process.env.VESPIN_IOS_BUILD_NUMBER !== undefined,
} as const;

const SENTRY_LAUNCH_ENVIRONMENT: SentryEnvironment = SENTRY.RELEASED ? "production" : "test";

const SENTRY_LAUNCH_OPTIONS = {
  dsn: SENTRY.DSN,
  enabled: SENTRY.DSN !== "",
  environment: SENTRY_LAUNCH_ENVIRONMENT,
  release: `${BUNDLE_IDENTIFIER}@${VERSION}+${BUILD_NUMBER}`,
  dist: BUILD_NUMBER,
  enableNetworkBreadcrumbs: false,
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

// An extension's Info.plist: its extension point and, where it has them, its
// principal class and attributes, the app's version and build, which App
// Store Connect refuses an extension to differ from, the App Group where it
// shares it, and its own keys over the rest.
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

// The Info.plist key the share extension reads the Fabric components it
// links from (`share-extension/ShareDependencyProvider.m`).
const FABRIC_COMPONENTS_PLIST_KEY = "VespinFabricComponents";

/** What React Native's autolinking says of a community module: its folder, whose package.json holds its codegen config. */
type LinkedModule = { readonly root: string };

/** A community module's codegen config, as far as its components go. */
type CodegenConfig = {
  readonly type?: string;
  readonly ios?: { readonly componentProvider?: Readonly<Record<string, string>> };
};

// The Fabric components the community modules an extension links draw, by
// component name with its view's class, as each module's own codegen config
// names them (`codegenConfig.ios.componentProvider`), found where React
// Native's autolinking finds the module for the Podfile. Note that a module
// that draws components but names none there would leave its views
// unregistered in the extension, so the prebuild refuses it.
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

// The build phase that bundles an extension's JavaScript into it, named as
// the app's own is.
const REACT_NATIVE_BUNDLE_PHASE = "Bundle React Native code and images";

// The name of an extension's bundle, `share.jsbundle`, which its Swift loads (`ShareViewController.swift`) and `scripts/simulator-bundle.sh` replaces.
const REACT_NATIVE_BUNDLE_NAME = "share";

// The bundle phase's script: React Native's own, as the app's phase runs it,
// through Expo's CLI, on the extension's entry rather than the app's, into
// the extension's own folder as `share.jsbundle` in Hermes bytecode. Note that
// it bundles in a Debug build too, since a share sheet has no Metro to load
// from, so the extension reads its bundle alone in every build.
const reactNativeBundleScript = (entry: string) =>
  [
    "set -e",
    'if [[ -f "$SRCROOT/.xcode.env" ]]; then source "$SRCROOT/.xcode.env"; fi',
    'if [[ -f "$SRCROOT/.xcode.env.local" ]]; then source "$SRCROOT/.xcode.env.local"; fi',
    'export PROJECT_ROOT="$PROJECT_DIR"/..',
    `export ENTRY_FILE="$PROJECT_ROOT/${entry}"`,
    // Note that the bundle is named apart from the app's, since both phases write theirs in the one build folder before copying it in.
    `export BUNDLE_NAME=${REACT_NATIVE_BUNDLE_NAME}`,
    // Note that Metro builds this bundle with effect's barrel loaded lazily (`metro.config.js`).
    "export VESPIN_BUNDLE=share",
    "export FORCE_BUNDLING=1",
    "unset SKIP_BUNDLING",
    'export CLI_PATH="$("$NODE_BINARY" --print "require.resolve(\'@expo/cli\', { paths: [require.resolve(\'expo/package.json\')] })")"',
    'export BUNDLE_COMMAND="export:embed"',
    "\"$(\"$NODE_BINARY\" --print \"require('path').dirname(require.resolve('react-native/package.json')) + '/scripts/react-native-xcode.sh'\")\"",
    "",
    // Note that each line ends in the two characters Xcode itself writes a script's line ends as, since the xcode library writes the script as given.
  ].join("\\n");

// The Podfile's lines for an extension drawn with React Native, inside its
// own target: Expo's modules but those it leaves out, and React Native with
// the community modules it names alone. Note that the community modules are
// listed as the app's target lists them (`list_native_modules!`), which
// writes the same autolinking file the app's codegen reads, and only the
// named ones are linked, so the extension's pods stand at the same paths as
// the app's, which CocoaPods requires of a pod two targets share.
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

// What the Podfile adds once for an extension drawn with React Native, inside
// the app's \`post_install\`: every pod built for app extension APIs and the
// app's alike, since React Native's and Expo's pods reach APIs an extension
// may not name though the extension never calls them, as Expo's share
// extension library builds them. Sentry's own settings are left as they are.
const EXTENSION_POST_INSTALL = `
    installer.pods_project.targets.each do |target|
      next if target.name == 'Sentry'
      target.build_configurations.each do |configuration|
        configuration.build_settings['APPLICATION_EXTENSION_API_ONLY'] = 'NO'
      end
    end
`;

// The Podfile written for an extension drawn with React Native: its target
// after the app's, the pods built for both, and the app's own target leaving
// out the module only the extension links. Note that each edit is found by
// what Expo's Podfile writes, and a Podfile that lacks it fails the prebuild
// rather than building an extension that fails at launch.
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
        .replace(postInstall, (call) => `${call}${EXTENSION_POST_INSTALL}`);

      writeFileSync(podfile, `${written.trimEnd()}\n${extensionPodfileTarget(extension)}`);

      return modConfig;
    },
  ]);

// Note that Expo has no setting for an app extension, so each extension's
// folder is written beside the app's, its Swift copied from the app's
// directory and its colors and symbols written as its asset catalog, and its
// target added to the project Expo generates, embedded in the app, built for
// the app's deployment target, and signed as the app is. A project that holds
// the target already, as a prebuild over an existing `ios/` does, keeps it:
// its build settings are written again, and a source added since joins it,
// so a setting or a file added since, such as its entitlements, still
// reaches it.
const withAppExtension = (config: ExpoConfig, extension: AppExtension): ExpoConfig => {
  const colors = Object.entries(extension.COLORS ?? {});

  const symbols = [...LUCIDE_SYMBOL_TEMPLATES, ...TASK_STATUS_SYMBOL_TEMPLATES].filter(({ name }) =>
    (extension.SYMBOLS ?? []).includes(name),
  );

  const missing = (extension.SYMBOLS ?? []).filter(
    (name) => !symbols.some((symbol) => symbol.name === name),
  );

  if (missing.length > 0)
    throw new Error(`${extension.TARGET} names symbols with no template: ${missing.join(", ")}`);

  const faces = extension.MANAGER_FACES === true;
  const images = IMAGE_SETS.filter(({ NAME }) => (extension.IMAGES ?? []).includes(NAME));

  // Note that an extension drawing with React Native draws the app's own components, so it holds the app's whole catalog, since a glyph, a face, or a mark its catalog lacks draws blank.
  const catalogued =
    colors.length > 0 ||
    symbols.length > 0 ||
    faces ||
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

      if (catalogued) {
        const catalog = join(folder, extensionCatalogName(extension));
        mkdirSync(catalog, { recursive: true });
        writeFileSync(
          join(catalog, "Contents.json"),
          `${JSON.stringify(ASSET_CATALOG_INFO, null, 2)}\n`,
        );
      }

      for (const [name, role] of colors) {
        const set = join(folder, extensionCatalogName(extension), `${name}.colorset`);
        mkdirSync(set, { recursive: true });
        writeFileSync(join(set, "Contents.json"), `${JSON.stringify(colorSet(role), null, 2)}\n`);
      }

      for (const { name, svg } of symbols)
        writeSymbolSet(join(folder, extensionCatalogName(extension)), name, svg);

      if (faces)
        writeManagerFaces(join(folder, extensionCatalogName(extension)), projectRoot, true);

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
    const resources = catalogued ? [extensionCatalogName(extension)] : [];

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
      // A target made before a source joined it builds that source too, in its group as a new target's are.
      const target = extensionTargetKey(project, extension);
      const group = project.findPBXGroupKey({ name: extension.TARGET });

      for (const source of sources)
        if (!project.hasFile(source)) project.addSourceFile(source, { target }, group);
    }

    if (extension.REACT_NATIVE !== undefined) {
      const target = extensionTargetKey(project, extension);

      const phases: readonly { readonly comment?: string }[] =
        project.pbxNativeTargetSection()[target]?.buildPhases ?? [];

      // Note that a target made before its bundle joined it gains the phase too, once.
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
        // Note that the bundle phase reads the app's JavaScript and node_modules, which a sandboxed script may not, and the dependency provider's Objective-C is written for ARC.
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

const writeManagerFaces = (catalog: string, projectRoot: string, fills = false) => {
  const facesFolder = join(catalog, MANAGER_FACES_FOLDER);
  mkdirSync(facesFolder, { recursive: true });

  writeFileSync(
    join(facesFolder, "Contents.json"),
    `${JSON.stringify({ info: { author: "xcode", version: 1 }, properties: { "provides-namespace": true } }, null, 2)}\n`,
  );

  const faces = join(projectRoot, MANAGER_FACES);

  for (const file of readdirSync(faces).filter((name) => name.endsWith(".svg"))) {
    const face = basename(file, ".svg");
    const drawn = readFileSync(join(faces, file), "utf8");

    for (const [color, fill] of Object.entries(MANAGER_FACE_FILLS)) {
      const name = `${face}-${color}`;
      const imageSet = join(facesFolder, `${name}.imageset`);
      mkdirSync(imageSet, { recursive: true });
      writeFileSync(join(imageSet, `${name}.svg`), drawn.replaceAll("currentColor", fill.LIGHT));
      writeFileSync(
        join(imageSet, `${name}-dark.svg`),
        drawn.replaceAll("currentColor", fill.DARK),
      );

      const contents = {
        images: [
          { filename: `${name}.svg`, idiom: "universal" },
          {
            appearances: [{ appearance: "luminosity", value: "dark" }],
            filename: `${name}-dark.svg`,
            idiom: "universal",
          },
        ],
        info: { author: "xcode", version: 1 },
        properties: {
          "preserves-vector-representation": true,
          "template-rendering-intent": "original",
        },
      };

      writeFileSync(join(imageSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);
    }
  }

  if (!fills) return;

  for (const [color, fill] of Object.entries(MANAGER_FACE_FILLS)) {
    const set = join(facesFolder, `fill-${color}.colorset`);
    mkdirSync(set, { recursive: true });
    writeFileSync(
      join(set, "Contents.json"),
      `${JSON.stringify(colorSetOf(fill.LIGHT, fill.DARK), null, 2)}\n`,
    );
  }
};

type ImageSource = { readonly FILE: string } | { readonly SVG: string };

const writeImageSet = (catalog: string, set: (typeof IMAGE_SETS)[number], projectRoot: string) => {
  const svgOf = (source: ImageSource) =>
    "FILE" in source ? readFileSync(join(projectRoot, source.FILE), "utf8") : source.SVG;

  const imageSet = join(catalog, `${set.NAME}.imageset`);
  mkdirSync(imageSet, { recursive: true });

  const appearances = [
    { file: `${set.NAME}.svg`, source: set.LIGHT, dark: false },
    ...("DARK" in set ? [{ file: `${set.NAME}-dark.svg`, source: set.DARK, dark: true }] : []),
  ];

  for (const { file, source } of appearances) writeFileSync(join(imageSet, file), svgOf(source));

  const contents = {
    images: appearances.map(({ file, dark }) => ({
      ...(dark && { appearances: [{ appearance: "luminosity", value: "dark" }] }),
      filename: file,
      idiom: "universal",
    })),
    info: { author: "xcode", version: 1 },
    properties: {
      "preserves-vector-representation": true,
      "template-rendering-intent": set.TEMPLATE ? "template" : "original",
    },
  };

  writeFileSync(join(imageSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);
};

// Each of `IMAGE_SETS` as a vector image set of the asset catalog, its dark
// appearance beside its light one where it has one, and every one of Lucide's
// glyphs as a symbol set, a custom SF Symbol from the brand's outlined
// template, so it sizes with Dynamic Type, weighs with its text, and sits on
// its baseline as SF Symbols do. Note that every glyph is written, not only
// those `@repo/ui-native` names (`LUCIDE_SYMBOL`), because a section may
// wear any glyph the panel's picker offers (`EVERY_LUCIDE_SYMBOL`); they are
// outlined here rather than committed, since all of them run to megabytes.
/** Writes every image the screens draw into `catalog`: the image sets, the integrations' marks, the file types' icons, the Managers' faces, and the glyphs. */
async function writeImageCatalog(catalog: string, projectRoot: string): Promise<void> {
  for (const set of IMAGE_SETS) writeImageSet(catalog, set, projectRoot);

  const marksFolder = join(catalog, INTEGRATION_MARKS_FOLDER);
  mkdirSync(marksFolder, { recursive: true });

  writeFileSync(
    join(marksFolder, "Contents.json"),
    `${JSON.stringify({ info: { author: "xcode", version: 1 }, properties: { "provides-namespace": true } }, null, 2)}\n`,
  );

  const marks = join(projectRoot, INTEGRATION_MARKS);

  const providers = readdirSync(marks)
    .filter((file) => file.endsWith(".svg") && !file.endsWith("-dark.svg"))
    .map((file) => basename(file, ".svg"));

  for (const name of providers) {
    const imageSet = join(marksFolder, `${name}.imageset`);
    mkdirSync(imageSet, { recursive: true });
    const light = readFileSync(join(marks, `${name}.svg`), "utf8");
    const darkFile = join(marks, `${name}-dark.svg`);
    const dark = existsSync(darkFile) ? readFileSync(darkFile, "utf8") : undefined;

    writeFileSync(join(imageSet, `${name}.svg`), light);

    if (dark !== undefined) writeFileSync(join(imageSet, `${name}-dark.svg`), dark);

    const contents = {
      images: [
        { filename: `${name}.svg`, idiom: "universal" },
        ...(dark === undefined
          ? []
          : [
              {
                appearances: [{ appearance: "luminosity", value: "dark" }],
                filename: `${name}-dark.svg`,
                idiom: "universal",
              },
            ]),
      ],
      info: { author: "xcode", version: 1 },
      properties: {
        "preserves-vector-representation": true,
        "template-rendering-intent":
          dark === undefined && light.includes("currentColor") ? "template" : "original",
      },
    };

    writeFileSync(join(imageSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);
  }

  // Each file type's icon in its ink, the file tree's own art, light and dark, as the panel's file type icon draws it.
  const typesFolder = join(catalog, FILE_TYPE_ICONS_FOLDER);
  mkdirSync(typesFolder, { recursive: true });

  writeFileSync(
    join(typesFolder, "Contents.json"),
    `${JSON.stringify({ info: { author: "xcode", version: 1 }, properties: { "provides-namespace": true } }, null, 2)}\n`,
  );

  for (const [type, art] of Object.entries(FILE_TYPE_ICON_ART)) {
    const imageSet = join(typesFolder, `${type}.imageset`);
    mkdirSync(imageSet, { recursive: true });
    writeFileSync(join(imageSet, `${type}.svg`), art.LIGHT);
    writeFileSync(join(imageSet, `${type}-dark.svg`), art.DARK);

    const contents = {
      images: [
        { filename: `${type}.svg`, idiom: "universal" },
        {
          appearances: [{ appearance: "luminosity", value: "dark" }],
          filename: `${type}-dark.svg`,
          idiom: "universal",
        },
      ],
      info: { author: "xcode", version: 1 },
      properties: {
        "preserves-vector-representation": true,
        "template-rendering-intent": "original",
      },
    };

    writeFileSync(join(imageSet, "Contents.json"), `${JSON.stringify(contents, null, 2)}\n`);
  }

  writeManagerFaces(catalog, projectRoot);

  // Note that the glyphs the app names stand as their committed templates, and every other Lucide glyph a section may wear is outlined here, each a variable template as theirs are.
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
        UIBackgroundModes: ["audio"],
        NSSupportsLiveActivities: true,
        NSUserActivityTypes: ["dev.vespin.viewing"],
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
              id: "new-task",
              title: "New Task",
              icon: "symbol:square.and.pencil",
              params: { href: "/start-task" },
            },
            {
              id: "search",
              title: "Search",
              icon: "symbol:magnifyingglass",
              params: { href: "/search" },
            },
            { id: "inbox", title: "Activity", icon: "symbol:bell", params: { href: "/inbox" } },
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
    extra: { sentry: { dsn: SENTRY.DSN, released: SENTRY.RELEASED } },
    updates: { enabled: false },
  });

const config = (context?: ConfigContext): ExpoConfig =>
  [NOTIFICATION_SERVICE, NOTIFICATION_CONTENT, LIVE_ACTIVITY, SHARE_EXTENSION].reduce(
    (built, extension) => withExtensionPods(withAppExtension(built, extension), extension),
    withCrashReportsLaunch(
      withLiveActivityIntents(withMarketingIcon(withImageSets(baseConfig(context)))),
    ),
  );

export default config;
