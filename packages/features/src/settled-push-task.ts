import { agentsPushStateOf, inboxPushOf, PUSH_KIND } from "./inbox-push-wire.js";

export const SETTLED_PUSH_OUTCOME = {
  NEW_DATA: "new-data",
  NO_DATA: "no-data",
  FAILED: "failed",
} as const;

export type SettledPushOutcome = (typeof SETTLED_PUSH_OUTCOME)[keyof typeof SETTLED_PUSH_OUTCOME];

export const SETTLED_PUSH_FAILURE = {
  REGISTER: "register",
  PAYLOAD: "payload",
  AGENTS_WIDGET: "agents-widget",
  INBOX_WIDGET: "inbox-widget",
  DISMISS: "dismiss",
} as const;

export type SettledPushFailure = (typeof SETTLED_PUSH_FAILURE)[keyof typeof SETTLED_PUSH_FAILURE];

const FAILURE_LINE = {
  [SETTLED_PUSH_FAILURE.REGISTER]: "Failed to register the settled push task.",
  [SETTLED_PUSH_FAILURE.PAYLOAD]: "Failed to read the settled push task payload.",
  [SETTLED_PUSH_FAILURE.AGENTS_WIDGET]:
    "Failed to update the agents widget from a background push.",
  [SETTLED_PUSH_FAILURE.INBOX_WIDGET]: "Failed to update the Inbox widget for a settled thread.",
  [SETTLED_PUSH_FAILURE.DISMISS]: "Failed to dismiss the settled thread's notification.",
} as const satisfies { readonly [Failure in SettledPushFailure]: string };

const DURATION_METRIC = "ios.settled_push.duration";

const MECHANISM = { type: "auto.ios.settled_push", handled: true } as const;

interface ReportedEvent {
  readonly user?: unknown;
  readonly breadcrumbs?: unknown;
}

interface SettledPushScope<Scope> {
  clone(): Scope;
  setUser(user: null): void;
  setTags(tags: Record<string, string>): void;
  setFingerprint(fingerprint: string[]): void;
  addEventProcessor(processor: <Event extends ReportedEvent>(event: Event) => Event): void;
  captureException(error: Error, hint: { readonly mechanism: typeof MECHANISM }): string;
}

export interface SettledPushSentry<Scope extends SettledPushScope<Scope>> {
  readonly getCurrentScope: () => Scope;
  readonly metrics: {
    readonly distribution: (
      name: string,
      value: number,
      options: {
        readonly unit: string;
        readonly attributes: Record<string, string>;
        readonly scope: Scope;
      },
    ) => void;
  };
  readonly flush: () => PromiseLike<boolean>;
}

export interface SettledPushTelemetry {
  readonly failed: (failure: SettledPushFailure, cause: unknown) => void;
  readonly finished: (outcome: SettledPushOutcome, durationMs: number) => void;
}

function scopeWithoutAccountOrConsole<Scope extends SettledPushScope<Scope>>(
  sentry: SettledPushSentry<Scope>,
): Scope {
  const scope = sentry.getCurrentScope().clone();

  scope.setUser(null);
  scope.addEventProcessor((event) => ({ ...event, user: undefined, breadcrumbs: undefined }));

  return scope;
}

function withoutThrowing(send: () => void): void {
  try {
    send();
  } catch (error) {
    console.error("Failed to report on the settled push task.", error);
  }
}

export function settledPushTelemetry<Scope extends SettledPushScope<Scope>>(
  sentry: SettledPushSentry<Scope>,
  appBuild: { readonly app_build: string } | undefined,
): SettledPushTelemetry {
  return {
    failed: (failure, cause) => {
      console.error(FAILURE_LINE[failure], cause);
      withoutThrowing(() => {
        const scope = scopeWithoutAccountOrConsole(sentry);

        scope.setTags({ settled_push_failure: failure, ...appBuild });
        scope.setFingerprint(["ios.settled_push", failure]);
        scope.captureException(new Error(FAILURE_LINE[failure]), { mechanism: MECHANISM });
      });
    },
    finished: (outcome, durationMs) =>
      withoutThrowing(() => {
        sentry.metrics.distribution(DURATION_METRIC, durationMs, {
          unit: "millisecond",
          attributes: { outcome, ...appBuild },
          scope: scopeWithoutAccountOrConsole(sentry),
        });
        sentry.flush().then(undefined, (cause: unknown) => {
          console.error("Failed to flush the settled push task's metric.", cause);
        });
      }),
  };
}

type SettledPushPayload = { readonly data?: unknown } | { readonly actionIdentifier: string };

export interface SettledPush {
  readonly data: SettledPushPayload;
  readonly error?: unknown;
}

export interface SettledPushSeams {
  readonly keepAgentsWidget: (contentState: string) => Promise<void>;
  readonly settleInboxWidget: (itemId: string) => void;
  readonly dismissThreadNotifications: (itemId: string) => Promise<void>;
  readonly telemetry: SettledPushTelemetry;
  readonly now: () => number;
}

function endedBy(
  work: Promise<void>,
  failure: SettledPushFailure,
  telemetry: SettledPushTelemetry,
): Promise<SettledPushOutcome> {
  return work.then(
    () => SETTLED_PUSH_OUTCOME.NEW_DATA,
    (cause: unknown) => {
      telemetry.failed(failure, cause);

      return SETTLED_PUSH_OUTCOME.FAILED;
    },
  );
}

async function handled(
  { data, error }: SettledPush,
  seams: SettledPushSeams,
): Promise<SettledPushOutcome> {
  const { telemetry } = seams;

  if (error !== null && error !== undefined) {
    telemetry.failed(SETTLED_PUSH_FAILURE.PAYLOAD, error);

    return SETTLED_PUSH_OUTCOME.FAILED;
  }

  if ("actionIdentifier" in data) return SETTLED_PUSH_OUTCOME.NO_DATA;
  const agentsState = agentsPushStateOf(data.data);

  if (agentsState !== undefined) {
    return endedBy(
      seams.keepAgentsWidget(JSON.stringify(agentsState)),
      SETTLED_PUSH_FAILURE.AGENTS_WIDGET,
      telemetry,
    );
  }

  const push = inboxPushOf(data.data);

  if (push?.kind !== PUSH_KIND.SETTLED) return SETTLED_PUSH_OUTCOME.NO_DATA;

  try {
    seams.settleInboxWidget(push.itemId);
  } catch (failure) {
    telemetry.failed(SETTLED_PUSH_FAILURE.INBOX_WIDGET, failure);
  }

  return endedBy(
    seams.dismissThreadNotifications(push.itemId),
    SETTLED_PUSH_FAILURE.DISMISS,
    telemetry,
  );
}

export async function handleSettledPush(
  push: SettledPush,
  seams: SettledPushSeams,
): Promise<SettledPushOutcome> {
  const startedAt = seams.now();
  const outcome = await handled(push, seams);

  seams.telemetry.finished(outcome, seams.now() - startedAt);

  return outcome;
}
