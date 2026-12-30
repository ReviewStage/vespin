import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import {
  AGY_USAGE_ARGS,
  agyUsageWindows,
  isGeminiWindow,
} from "@repo/agent-runner/agy-usage-windows";
import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  type ProviderKeyRow,
  setPlanStatus,
  setPlanUsageWindows,
} from "@repo/database/models/provider-key-store";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { shellQuoted } from "@repo/features/shell-quote";
import { Sandbox } from "@repo/sandbox";
import { DateTime, Duration, Effect, Option, Redacted } from "effect";
import { agentUserCommand } from "../agents/agent-user-command.js";
import type { AgentBaseSeam } from "../agents/coder-host/agent-image.js";
import {
  type CredentialFolder,
  ranWithCredentialFolder,
  type SecretEnv,
  secretEnv,
} from "../agents/credential-folder.js";
import { onAccountSandbox } from "../agents/sandbox-placement.js";
import {
  AGY_BOX_ENV,
  AGY_HOME,
  AGY_INSTALLED,
  agyFilesIn,
  agyRun,
  planBoxClaimed,
  planBoxDeletedLater,
} from "./gemini-plan-box.js";
import { type GeminiPlanFiles, openGeminiPlan } from "./gemini-plan-credential.js";

const USAGE_BOX = {
  LABEL: "gemini-usage-",
  PURPOSE: "gemini-plan-usage",
  LIFETIME: Duration.minutes(5),
} as const;

const READ_WITHIN = { SIGNED_IN: Duration.seconds(15), FRESH_BOX: Duration.seconds(30) } as const;

const WINDOW_SPENT_PERCENT = 100;

const inAgyHome = (...lines: readonly string[]) =>
  ["set -eu", `cd ${shellQuoted(AGY_HOME)}`, ...lines].join("\n");

const usageScript = (folder: CredentialFolder) => inAgyHome(agyRun(folder, AGY_USAGE_ARGS));

const fileWritten = (variable: string, file: string): string =>
  `if [ -n "\${${variable}:-}" ]; then mkdir -p ${shellQuoted(dirname(file))}; printf %s "$${variable}" > ${shellQuoted(file)}; fi`;

function signedInUsageScript(folder: CredentialFolder): string {
  const { token, authState } = agyFilesIn(folder);

  return inAgyHome(
    "umask 077",
    fileWritten(RUNNER_ENV.AGY_TOKEN, token),
    fileWritten(RUNNER_ENV.AGY_AUTH_STATE, authState),
    `unset ${RUNNER_ENV.AGY_TOKEN} ${RUNNER_ENV.AGY_AUTH_STATE}`,
    `{ ${AGY_INSTALLED}; } > /dev/null`,
    agyRun(folder, AGY_USAGE_ARGS),
  );
}

const USAGE_FAILURES = [
  ["Eligibility check failed", "account ineligible or unverified"],
  ["no quota summary is available", "no quota summary"],
  ["retrieving quota summary:", "quota request failed"],
] as const;

const QUOTA_STATUS = /\(code (\d{3})\)/u;

function usageFailureOf(stderr: string): string {
  const kind = USAGE_FAILURES.find(([said]) => stderr.includes(said))?.[1] ?? "unknown";
  const status = kind === "quota request failed" ? QUOTA_STATUS.exec(stderr)?.[1] : undefined;

  return status === undefined ? kind : `${kind} with ${status}`;
}

const usagePrinted = /* @__PURE__ */ Effect.fnUntraced(function* (
  sandboxName: string,
  scriptIn: (folder: CredentialFolder) => string,
  within: Duration.Duration,
  secrets?: SecretEnv,
) {
  const api = yield* Sandbox;

  const ran = yield* ranWithCredentialFolder(api, sandboxName, (folder) =>
    agentUserCommand({
      command: "sh",
      args: ["-c", scriptIn(folder)],
      env: { ...AGY_BOX_ENV, ...folder.opened(secrets) },
      within,
    }),
  );

  const windows = ran.exitCode === 0 ? agyUsageWindows(ran.stdout) : undefined;

  if (windows === undefined) {
    yield* Effect.logWarning(
      `A Google AI plan's usage was not read: agy exited ${ran.exitCode}: ${usageFailureOf(ran.stderr)}`,
    );
  }

  return windows ?? [];
});

const signedInEnv = ({ token, authState }: GeminiPlanFiles) =>
  secretEnv({
    [RUNNER_ENV.AGY_TOKEN]: Redacted.value(token),
    ...(authState === undefined
      ? undefined
      : { [RUNNER_ENV.AGY_AUTH_STATE]: Redacted.value(authState) }),
  });

export interface SignedInPlan {
  readonly subscriptionId: string;
  readonly savedAt: Date;
}

export const keepSignedInUsage = /* @__PURE__ */ Effect.fnUntraced(
  function* (userId: string, plan: SignedInPlan, sandboxName: string) {
    const asked = yield* DateTime.nowAsDate;
    const windows = yield* usagePrinted(sandboxName, usageScript, READ_WITHIN.SIGNED_IN);

    if (windows.length === 0) return;
    yield* setPlanUsageWindows(userId, plan.subscriptionId, windows, asked, null, plan.savedAt);
  },
  Effect.catch((failure) =>
    Effect.logWarning(`A Google AI plan's first usage read failed: ${failure._tag}`),
  ),
);

const usageInFreshBox = (files: GeminiPlanFiles, fromBase: AgentBaseSeam) =>
  Effect.acquireUseRelease(
    fromBase((from) =>
      planBoxClaimed(from, {
        label: `${USAGE_BOX.LABEL}${randomUUID()}`,
        purpose: USAGE_BOX.PURPOSE,
        lifetime: USAGE_BOX.LIFETIME,
      }),
    ),
    ({ name }) =>
      usagePrinted(name, signedInUsageScript, READ_WITHIN.FRESH_BOX, signedInEnv(files)),
    ({ name }) => planBoxDeletedLater(name),
  );

export const rereadGeminiUsage = /* @__PURE__ */ Effect.fnUntraced(
  function* (userId: string, ring: KeyRing, row: ProviderKeyRow, fromBase: AgentBaseSeam) {
    const files = openGeminiPlan(ring, userId, row);

    if (Option.isNone(files)) return;
    const asked = yield* DateTime.nowAsDate;
    const windows = yield* usageInFreshBox(files.value, fromBase);

    if (windows.length === 0) return;
    yield* setPlanUsageWindows(userId, row.id, windows, asked, null, row.createdAt);

    const gemini = windows.filter(isGeminiWindow);

    const room =
      gemini.length > 0 && gemini.every((window) => window.usedPercent < WINDOW_SPENT_PERCENT);

    if (row.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED || !room) return;
    yield* setPlanStatus({
      userId,
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      status: PROVIDER_KEY_STATUS.VERIFIED,
      limitResetsAt: undefined,
      savedBy: row.createdAt,
      statusBy: asked,
      now: yield* DateTime.nowAsDate,
      subscriptionId: row.id,
    });
  },
  Effect.catch((failure) =>
    Effect.logWarning(`A Google AI plan's usage refresh failed: ${failure._tag}`),
  ),
  onAccountSandbox,
);
