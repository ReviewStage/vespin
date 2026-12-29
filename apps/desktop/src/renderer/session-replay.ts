import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import { buildCarriesDeveloperIdSigning } from "@repo/host/app-identity";
import { chooseAccountDatabase } from "@repo/host/web-store";
import type { BundleImporter } from "@repo/panel/bundle-loader";
import { type SessionReplay, sessionReplay } from "@repo/panel/session-replay";

const RENDERER_ADDRESS = "app://desktop/panel";

const ACCOUNTS_DIRECTORY = "/Users/";

function loadedFrom(): string | undefined {
  const path = globalThis.location?.pathname;

  if (path === undefined) return undefined;
  const directory = path.slice(0, path.lastIndexOf("/") + 1);

  return directory.length > 1 ? directory : undefined;
}

function namesThisMachine(value: string): boolean {
  if (value.startsWith("file://") || value.startsWith(ACCOUNTS_DIRECTORY)) return true;
  const directory = loadedFrom();

  return directory !== undefined && value.startsWith(directory);
}

const ADDRESS = { address: RENDERER_ADDRESS, namesOwnAddress: namesThisMachine } as const;

declare const PACKAGED_POSTHOG_PROJECT_API_KEY: string | undefined;

function projectApiKey(): string {
  try {
    return PACKAGED_POSTHOG_PROJECT_API_KEY ?? "";
  } catch {
    return "";
  }
}

const importSessionRecorder: BundleImporter<unknown> = () => import("./session-recorder/index");

const POSTHOG_HOST = {
  api: `${LINK_ORIGIN}${POSTHOG_PROXY.PATH}`,
  ui: POSTHOG_PROXY.UI_ORIGIN,
} as const;

const recording = sessionReplay({
  platform: PRODUCT_PLATFORM.DESKTOP,
  projectApiKey,
  host: POSTHOG_HOST,
  ...ADDRESS,
  importRecorder: importSessionRecorder,
  flagsLoaded: (flags) =>
    chooseAccountDatabase(localStorage, flags.includes(FEATURE_FLAG.ACCOUNT_DATABASE)),
});

export const desktopReplay: SessionReplay = {
  apply: (bootstrap, importRecorder) =>
    recording.apply(
      { ...bootstrap, permitted: bootstrap.permitted && buildCarriesDeveloperIdSigning() },
      importRecorder,
    ),
  capture: recording.capture,
};
