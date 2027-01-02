import {
  PRODUCT_PLATFORM,
  PRODUCT_RELEASE_ENVIRONMENT,
  type ProductEvent,
  type ProductPlatform,
} from "@repo/features/analytics";
import type { SessionReplayBootstrap } from "@repo/gateway/window-session";
import { opensWithheldSheet, REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { isRecord, isWireArray, text, type UnparsedWireValue, type WireValue } from "@repo/wire";
import type {
  PostHog,
  Properties,
  SessionRecordingRemoteConfig,
} from "posthog-js/dist/module.no-external";
import type { BundleImporter } from "./bundle-loader.js";
import {
  explainFlagClientAbsence,
  FLAG_CLIENT_ABSENCE,
  type FlagClient,
  installFlagClient,
} from "./feature-flags.js";
import { sessionRecorderLoaded } from "./session-recorder/contract.js";
import { IDLE_TIMEOUT_MS, whenIdle } from "./use-when-idle.js";

const WORKSPACE_GROUP_TYPE = "workspace";

const MASKED_TEXT = [
  `.${REPLAY_PRIVATE}`,
  "pre",
  "code",
  "title",
  "textarea",
  '[contenteditable]:not([contenteditable="false"])',
].join(", ");

const WORDED_ATTRIBUTES = new Set([
  "title",
  "alt",
  "value",
  "content",
  "download",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "src",
  "srcset",
  "srcdoc",
  "poster",
  "data",
  "action",
  "formaction",
  "rr_src",
  "rr_dataurl",
  "data-value",
  "data-file",
  "data-letter",
  "data-inbox-field-label",
]);

const ADDRESSES = new Set(["href", "xlink:href"]);

const SVG_REFERENCES = new Set(["link", "use"]);

const NAMING_ATTRIBUTES = new Set([
  "id",
  "name",
  "for",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-labelledby",
  "aria-owns",
  "placeholder",
  "data-placeholder",
]);

const RECORD_ATTRIBUTES = new Set([
  "data-entry",
  "data-pending",
  "data-row-drop",
  "data-source",
  "data-thread",
  "data-threads",
]);

const RECORD_ATTRIBUTE = /^data-.*-(?:id|key)$/;

const MASKED_ATTRIBUTE_MOST = 16;

function attributeMasked(name: string, element: Element | undefined): boolean {
  if (WORDED_ATTRIBUTES.has(name) || RECORD_ATTRIBUTES.has(name)) return true;

  if (RECORD_ATTRIBUTE.test(name)) return true;

  if (ADDRESSES.has(name)) {
    return !SVG_REFERENCES.has(element?.localName.toLowerCase() ?? "");
  }

  return NAMING_ATTRIBUTES.has(name) && element?.closest(`.${REPLAY_PRIVATE}`) != null;
}

const SESSION_REPLAY_PRIVACY = {
  autocapture: false,
  capture_dead_clicks: false,
  enable_recording_console_log: false,
  session_recording: {
    captureCanvas: { recordCanvas: false },
    maskAllInputs: true,
    maskTextSelector: MASKED_TEXT,
    maskAttributeFn: (name: string, value: string, element?: Element): string =>
      attributeMasked(name.toLowerCase(), element)
        ? "*".repeat(Math.min(value.length, MASKED_ATTRIBUTE_MOST))
        : value,
    slimDOMOptions: { comment: true },
    recordHeaders: false,
    recordBody: false,
  },
} as const;

const WEB_VITALS_ONLY = {
  web_vitals: true,
  web_vitals_attribution: false,
  network_timing: false,
} as const;

declare global {
  interface Window {
    _POSTHOG_REMOTE_CONFIG?: Record<
      string,
      { config: { sessionRecording: SessionRecordingRemoteConfig } }
    >;
  }
}

const PERSISTENCE = {
  SHARING: "localStorage+cookie",
  NOT_SHARING: "memory",
} as const;

type ReplayClient = {
  readonly init: (...args: Parameters<PostHog["init"]>) => void;
} & FlagClient &
  Pick<
    PostHog,
    | "capture"
    | "group"
    | "identify"
    | "reset"
    | "resetGroups"
    | "resetPersonPropertiesForFlags"
    | "set_config"
    | "setPersonProperties"
    | "startSessionRecording"
    | "stopSessionRecording"
    | "unsetPersonProperties"
  >;

export interface SessionReplayShell {
  readonly platform: ProductPlatform;
  readonly projectApiKey: () => string;
  readonly host: { readonly api: string; readonly ui: string };
  readonly address: string;
  readonly namesOwnAddress: (value: string) => boolean;
  readonly importRecorder: BundleImporter<unknown>;
  readonly importClient?: BundleImporter<ReplayClient>;
  readonly consentName?: string;
  readonly flagsLoaded?: (flags: readonly string[]) => void;
  readonly loaded?: (posthog: Pick<PostHog, "get_property" | "register">) => void;
}

type SignedInBootstrap = SessionReplayWord & { accountId: string };

function signedIn(bootstrap: SessionReplayWord): SignedInBootstrap | undefined {
  const accountId = bootstrap.accountId;

  return accountId ? { ...bootstrap, accountId } : undefined;
}

export type SessionReplayWord = SessionReplayBootstrap & { workspaceId?: string | undefined };

export type ApplySessionReplay = (
  bootstrap: SessionReplayWord,
  importRecorder?: BundleImporter<unknown>,
) => void;

type CaptureProductEvent = (event: ProductEvent) => void;

export interface SessionReplay {
  readonly apply: ApplySessionReplay;
  readonly capture: CaptureProductEvent;
}

const WAITING_EVENTS_MOST = 200;

function withoutOwnAddress(
  value: UnparsedWireValue,
  shell: Pick<SessionReplayShell, "address" | "namesOwnAddress">,
): UnparsedWireValue {
  return value === undefined ? undefined : addressless(value, shell);
}

function addressless(
  value: WireValue,
  shell: Pick<SessionReplayShell, "address" | "namesOwnAddress">,
): WireValue {
  const asText = text(value);

  if (asText !== undefined) return shell.namesOwnAddress(asText) ? shell.address : value;

  if (isWireArray(value)) return value.map((entry) => addressless(entry, shell));

  if (!isRecord(value)) return value;
  const scrubbed: Record<string, WireValue> = {};

  for (const [key, entry] of Object.entries(value)) scrubbed[key] = addressless(entry, shell);

  return scrubbed;
}

function withoutWithheldSheets(value: WireValue): WireValue {
  const asText = text(value);

  if (asText !== undefined) return opensWithheldSheet(asText) ? "" : value;

  if (isWireArray(value)) return value.map(withoutWithheldSheets);

  if (!isRecord(value)) return value;
  const rules = value.rules;

  if (isWireArray(rules) && rules.some((each) => isRecord(each) && withheldRule(each.rule))) {
    return { ...value, rules: [] };
  }

  const scrubbed: Record<string, WireValue> = {};

  for (const [key, entry] of Object.entries(value)) scrubbed[key] = withoutWithheldSheets(entry);

  return scrubbed;
}

function withheldRule(rule: UnparsedWireValue): boolean {
  const asText = rule === undefined ? undefined : text(rule);

  return asText !== undefined && opensWithheldSheet(asText);
}

function scrubbedProperties(properties: Properties, shell: SessionReplayShell): Properties {
  const scrubbed: Properties = {};

  for (const [key, value] of Object.entries(properties)) {
    // SAFETY: the library built this bag, so its values are unvalidated wire
    // values by construction; the parsers establish any shape they act on.
    const addressless = withoutOwnAddress(value as UnparsedWireValue, shell);
    scrubbed[key] = addressless === undefined ? undefined : withoutWithheldSheets(addressless);
  }

  return scrubbed;
}

function preloadRemoteConfig(key: string): void {
  window._POSTHOG_REMOTE_CONFIG = {
    [key]: { config: { sessionRecording: {} } },
  };
}

function optIn(posthog: ReplayClient): void {
  posthog.opt_in_capturing({ captureEventName: false });
}

function buildProperties(
  bootstrap: SessionReplayBootstrap | undefined,
  platform: ProductPlatform,
): Properties {
  return {
    app_name: platform,
    app_version: bootstrap?.appVersion,
    environment: PRODUCT_RELEASE_ENVIRONMENT,
    packaged: bootstrap?.packaged,
    platform,
  };
}

function personProperties(
  bootstrap: SessionReplayBootstrap,
  platform: ProductPlatform,
): Properties {
  return {
    platform,
    ...(bootstrap.name ? { name: bootstrap.name } : undefined),
    ...(bootstrap.email ? { email: bootstrap.email } : undefined),
  };
}

export function sessionReplay(shell: SessionReplayShell): SessionReplay {
  let started = false;
  let initialized = false;
  let loading = false;
  let recorderLoading = false;
  let client: ReplayClient | undefined;
  let latest: SignedInBootstrap | undefined;
  let identified: SignedInBootstrap | undefined;
  let capturing: boolean | undefined;
  let grouped: string | undefined;
  let sharing = true;
  let waiting: ProductEvent[] = [];
  let waitingUnder: string | undefined;

  const importClient =
    shell.importClient ??
    (() => import("posthog-js/dist/module.no-external").then((module) => module.default));

  const counts = (): boolean => sharing && started && initialized && capturing === true;

  const followWorkspace = (posthog: ReplayClient, workspaceId: string | undefined): void => {
    if (grouped === workspaceId) return;
    grouped = workspaceId;

    if (workspaceId === undefined) posthog.resetGroups();
    else posthog.group(WORKSPACE_GROUP_TYPE, workspaceId);
  };

  const followConsent = (posthog: ReplayClient, { permitted }: SignedInBootstrap): void => {
    capturing = permitted;
    posthog.set_config({
      persistence: permitted ? PERSISTENCE.SHARING : PERSISTENCE.NOT_SHARING,
    });

    if (permitted) optIn(posthog);
    else posthog.opt_out_capturing();
  };

  const followAccount = (posthog: ReplayClient, bootstrap: SignedInBootstrap): void => {
    const before = identified;
    identified = bootstrap;

    if (before?.accountId === bootstrap.accountId && capturing === bootstrap.permitted) {
      if (!bootstrap.permitted) return;

      if (before.name !== bootstrap.name || before.email !== bootstrap.email) {
        if (before.name && !bootstrap.name) posthog.unsetPersonProperties(["name"]);
        posthog.setPersonProperties(personProperties(bootstrap, shell.platform));
      }

      return;
    }

    if (before !== undefined) {
      if (!bootstrap.permitted) posthog.stopSessionRecording();
      posthog.reset();
      grouped = undefined;
    }

    followConsent(posthog, bootstrap);

    if (bootstrap.permitted) {
      posthog.identify(bootstrap.accountId, personProperties(bootstrap, shell.platform));
    } else posthog.identify(bootstrap.accountId);
  };

  const follow = (posthog: ReplayClient, bootstrap: SignedInBootstrap): void => {
    followAccount(posthog, bootstrap);
    followWorkspace(posthog, bootstrap.workspaceId);
  };

  const send = (posthog: ReplayClient, { name, at, properties }: ProductEvent): void => {
    posthog.capture(name, { ...properties, $geoip_disable: true }, { timestamp: new Date(at) });
  };

  const sendWaiting = (posthog: ReplayClient): void => {
    const held = waiting;
    waiting = [];

    for (const event of held) send(posthog, event);
  };

  const record = (posthog: ReplayClient, importRecorder: BundleImporter<unknown>): void => {
    if (sessionRecorderLoaded()) {
      posthog.startSessionRecording();

      return;
    }

    if (recorderLoading) return;
    recorderLoading = true;

    const landed = () => {
      recorderLoading = false;

      if (started && latest?.permitted && sessionRecorderLoaded()) posthog.startSessionRecording();
    };

    whenIdle(() => void importRecorder().then(landed, landed), IDLE_TIMEOUT_MS.SESSION_RECORDER);
  };

  const run = (
    posthog: ReplayClient,
    bootstrap: SignedInBootstrap,
    importRecorder: BundleImporter<unknown>,
  ): void => {
    follow(posthog, bootstrap);

    if (!bootstrap.permitted) return;
    sendWaiting(posthog);
    record(posthog, importRecorder);
  };

  const open = (
    posthog: ReplayClient,
    key: string,
    bootstrap: SignedInBootstrap,
    importRecorder: BundleImporter<unknown>,
  ): void => {
    if (initialized) {
      run(posthog, bootstrap, importRecorder);

      return;
    }

    initialized = true;
    preloadRemoteConfig(key);
    posthog.init(key, {
      api_host: shell.host.api,
      ui_host: shell.host.ui,
      defaults: "2025-11-30",
      capture_pageview: false,
      capture_pageleave: false,
      capture_exceptions: false,
      save_campaign_params: false,
      save_referrer: false,
      ...SESSION_REPLAY_PRIVACY,
      capture_performance: shell.platform === PRODUCT_PLATFORM.WEB ? WEB_VITALS_ONLY : false,
      person_profiles: "always",
      persistence: bootstrap.permitted ? PERSISTENCE.SHARING : PERSISTENCE.NOT_SHARING,
      opt_out_capturing_by_default: !bootstrap.permitted,
      disable_session_recording: true,
      ...(shell.loaded === undefined ? undefined : { loaded: shell.loaded }),
      ...(shell.consentName === undefined
        ? undefined
        : { consent_persistence_name: shell.consentName }),
      debug: false,
      get_current_url: () => shell.address,
      before_send: (event) => {
        if (!event) return event;

        return {
          ...event,
          properties: {
            ...scrubbedProperties(event.properties, shell),
            ...buildProperties(latest, shell.platform),
          },
          ...(event.$set ? { $set: scrubbedProperties(event.$set, shell) } : undefined),
          ...(event.$set_once
            ? { $set_once: scrubbedProperties(event.$set_once, shell) }
            : undefined),
        };
      },
    });
    posthog.resetPersonPropertiesForFlags(false);
    run(posthog, bootstrap, importRecorder);
    installFlagClient(posthog, counts);
    posthog.onFeatureFlags((flags, _variants, context) => {
      if (context?.errorsLoading !== true) shell.flagsLoaded?.(flags);
    });
  };

  const load = (key: string, importRecorder: BundleImporter<unknown>): void => {
    if (loading) return;
    loading = true;

    void importClient().then(
      (loaded) => {
        loading = false;
        client = loaded;

        if (started && latest) open(client, key, latest, importRecorder);
      },
      () => {
        loading = false;

        if (started) explainFlagClientAbsence(FLAG_CLIENT_ABSENCE.FAILED);
        started = false;
      },
    );
  };

  const start = (bootstrap: SignedInBootstrap, importRecorder: BundleImporter<unknown>) => {
    const key = shell.projectApiKey();

    if (!key) {
      explainFlagClientAbsence(FLAG_CLIENT_ABSENCE.UNAVAILABLE);

      return;
    }

    explainFlagClientAbsence(FLAG_CLIENT_ABSENCE.STARTING);
    started = true;

    if (client !== undefined) open(client, key, bootstrap, importRecorder);
    else load(key, importRecorder);
  };

  const stop = (): void => {
    started = false;
    identified = undefined;
    grouped = undefined;
    const posthog = initialized ? client : undefined;

    if (posthog === undefined) return;
    posthog.stopSessionRecording();
    posthog.reset();
    posthog.opt_out_capturing();
  };

  const apply: ApplySessionReplay = (bootstrap, importRecorder = shell.importRecorder) => {
    sharing = bootstrap.permitted;

    const leftAccount = waitingUnder !== undefined && waitingUnder !== bootstrap.accountId;
    waitingUnder = bootstrap.accountId;

    if (!sharing || leftAccount) waiting = [];
    const wanted = bootstrap.flags ? signedIn(bootstrap) : undefined;

    if (wanted === undefined) {
      explainFlagClientAbsence(
        bootstrap.flags ? FLAG_CLIENT_ABSENCE.STARTING : FLAG_CLIENT_ABSENCE.UNAVAILABLE,
      );

      if (started) stop();

      return;
    }

    const turned = latest?.permitted !== wanted.permitted;
    latest = wanted;

    if (!started || turned) {
      start(wanted, importRecorder);

      return;
    }

    if (initialized && client !== undefined) follow(client, wanted);
  };

  const capture: CaptureProductEvent = (event) => {
    if (!sharing) return;

    if (counts() && client !== undefined) send(client, event);
    else if (waiting.length < WAITING_EVENTS_MOST) waiting.push(event);
  };

  return { apply, capture };
}
