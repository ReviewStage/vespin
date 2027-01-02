import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { PANEL_PATH } from "@repo/features/link-home";
import { POSTHOG_PROXY, POSTHOG_PUBLIC_PROJECT_TOKEN } from "@repo/features/posthog-proxy";
import { chooseAccountDatabase } from "@repo/host/web-store";
import type { AppPlatform } from "@repo/panel/app-platform";
import type { BundleImporter } from "@repo/panel/bundle-loader";
import {
  type ApplySessionReplay,
  type SessionReplay,
  sessionReplay,
} from "@repo/panel/session-replay";
import { scrubStoredFirstVisit } from "../analytics";
import { onProduction } from "../web-deployment";
import { chooseHostInWorker } from "./host-choice";

type SessionReplayBootstrap = Parameters<AppPlatform["applySessionReplay"]>[0];

const OWN_PATH = /^\/(?![/*])\S*$/u;

const APP_CONSENT = "app_replay_consent";

const AFTER_ORIGIN = new Set(["/", "?", "#"]);

const RECORDING_CHANNEL = "app-session-replay";

const RECORDING_NOTICE = {
  ACCOUNT_DELETED: "account-deleted",
} as const;

function projectApiKey(): string {
  return import.meta.env.VITE_POSTHOG_PROJECT_API_KEY || POSTHOG_PUBLIC_PROJECT_TOKEN;
}

function namesThisTab(value: string): boolean {
  if (OWN_PATH.test(value)) return true;

  if (!value.startsWith(location.origin)) return false;
  const next = value.charAt(location.origin.length);

  return next === "" || AFTER_ORIGIN.has(next);
}

function namesReferrer(value: string): boolean {
  const referrer = document.referrer;

  if (referrer === "") return false;

  if (value === referrer) return true;

  return URL.canParse(referrer) && value === new URL(referrer).host;
}

function namesAddress(value: string): boolean {
  return namesThisTab(value) || namesReferrer(value);
}

const importSessionRecorder: BundleImporter<unknown> = () => import("./session-recorder");

const recording = sessionReplay({
  platform: PRODUCT_PLATFORM.WEB,
  projectApiKey,
  host: { api: POSTHOG_PROXY.PATH, ui: POSTHOG_PROXY.UI_ORIGIN },
  address: `${location.origin}${PANEL_PATH}`,
  namesOwnAddress: namesAddress,
  importRecorder: importSessionRecorder,
  importClient: () => import("./posthog-client").then((module) => module.default),
  consentName: APP_CONSENT,
  flagsLoaded: (flags) => {
    chooseAccountDatabase(localStorage, flags.includes(FEATURE_FLAG.ACCOUNT_DATABASE));
    chooseHostInWorker(localStorage, flags.includes(FEATURE_FLAG.WEB_WORKER_HOST));
  },
  loaded: scrubStoredFirstVisit,
});

let latest: SessionReplayBootstrap | undefined;

let held: { signedOutSince: boolean } | undefined;

function underHold(bootstrap: SessionReplayBootstrap): SessionReplayBootstrap {
  if (held === undefined) return bootstrap;

  if (bootstrap.accountId === undefined) held.signedOutSince = true;
  else if (held.signedOutSince) held = undefined;

  return held === undefined ? bootstrap : { ...bootstrap, permitted: false, flags: false };
}

const channel = new BroadcastChannel(RECORDING_CHANNEL);

channel.addEventListener("message", (event) => {
  if (event.data !== RECORDING_NOTICE.ACCOUNT_DELETED) return;
  held = { signedOutSince: latest !== undefined && latest.accountId === undefined };

  if (latest !== undefined) recording.apply({ ...latest, permitted: false, flags: false });
});

function deletionLanded(bootstrap: SessionReplayBootstrap): boolean {
  return !bootstrap.permitted && bootstrap.accountId === undefined;
}

const applyWebSessionReplay: ApplySessionReplay = (bootstrap, importRecorder) => {
  if (deletionLanded(bootstrap) && (latest === undefined || !deletionLanded(latest))) {
    channel.postMessage(RECORDING_NOTICE.ACCOUNT_DELETED);
  }

  latest = bootstrap;
  const word = underHold(bootstrap);
  recording.apply({ ...word, permitted: word.permitted && onProduction() }, importRecorder);
};

export const webSessionReplay: SessionReplay = {
  apply: applyWebSessionReplay,
  capture: recording.capture,
};
