import { dropChatGptDeviceLogin } from "@repo/database/models/chatgpt-device-login-store";
import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import {
  type KeyRing,
  openProviderKey,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import {
  type CopiedProviderKeyEntry,
  copyProviderKeysToWorkspace,
  listAccountProviderKeyRows,
  listOtherWorkspaceProviderKeys,
  listProviderKeyRows,
  type OtherWorkspaceProviderRow,
  type ProviderKeyRow,
  removeProviderKey,
  reorderSubscriptions,
  saveProviderKey,
  setProviderKeyForAgents,
  setSubscriptionLabel,
  setSubscriptionStopAt,
} from "@repo/database/models/provider-key-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { gatewayBaseUrlOf } from "@repo/features/gateway-base-url";
import {
  CHATGPT_DEVICE_FAILURE_MESSAGE,
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDeviceLoginOutcome,
  type ChatGptDevicePollAnswer,
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_LOGIN_FAILURE_MESSAGE,
  type GeminiPlanLoginOutcome,
  type GeminiPlanLoginPollAnswer,
  gatewayTokenHint,
  type OtherWorkspaceProviders,
  type PlanUsage,
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
  type ProviderKeyRejection,
  type ProviderKeySummary,
  planLimitResetsAt,
  planStanding,
  SUBSCRIPTION_KIND_PROVIDER,
  type SubscriptionKeySummary,
  takesGatewayBaseUrl,
} from "@repo/features/provider-key-wire";
import { Clock, DateTime, Duration, Effect, Option, Predicate, Redacted, Result } from "effect";
import type { AgentBaseSeam } from "../agents/coder-host/agent-image.js";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { createRateBrake } from "../http/rate-brake.js";
import { settleProviderKeyAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";
import { cursorPlanRequired } from "../providers/cursor-models.js";
import {
  checkProviderKey,
  providerKeyHint,
  spelledForOther,
} from "../providers/provider-key-check.js";
import {
  chatGptSigningKeys,
  dropRetiredChatGptCredentials,
  removeChatGptCredentials,
  retiredChatGptRow,
} from "./chatgpt-credentials.js";
import { pollChatGptDeviceLogin, startChatGptDeviceLogin } from "./chatgpt-device-login.js";
import { spentResetCredit } from "./chatgpt-reset-credits.js";
import { readChatGptUsage, rereadPlanUsage } from "./chatgpt-usage.js";
import { rereadClaudeUsage } from "./claude-usage.js";
import {
  cancelGeminiPlanLogin,
  type GeminiPlanPoll,
  geminiPlanLoginsDropped,
  pollGeminiPlanLogin,
  sendGeminiPlanLoginCode,
  startGeminiPlanLogin,
} from "./gemini-plan-login.js";
import { type KeyRejection, providerKeyRejected } from "./provider-key-rejected.js";

const SAVE_BRAKE = {
  windowMs: Duration.toMillis(Duration.hours(1)),
  maxRequestsPerWindow: 10,
  maxTrackedUsers: 10_000,
} as const;

const DEVICE_POLL_BRAKE = {
  windowMs: Duration.toMillis(Duration.minutes(1)),
  maxRequestsPerWindow: 30,
  maxTrackedUsers: 10_000,
} as const;

export interface ProviderKeysProcedureSeams {
  resolveUserId: UserIdResolver;
  agentBase?: AgentBaseSeam;
}

const SUBSCRIPTION_KINDS = Object.values(PROVIDER_KEY_KIND).filter(
  (kind) => kind !== PROVIDER_KEY_KIND.API_KEY,
);

const CLAUDE_SETUP_TOKEN_PREFIX = "sk-ant-oat";

function usageOf(row: ProviderKeyRow, now: number): readonly PlanUsage[] {
  return (row.usageWindows ?? [])
    .filter((window) => window.resetsAt === undefined || window.resetsAt > now)
    .map((window) => ({
      ...window,
      usedPercent: Math.min(Math.max(window.usedPercent, 0), 100),
    }))
    .toSorted(
      (a, b) =>
        (a.windowMins ?? Infinity) - (b.windowMins ?? Infinity) ||
        Number(a.model !== undefined) - Number(b.model !== undefined),
    );
}

const summariesOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  { userId, workspaceId, ring }: KeysReader,
  kind: ProviderKeyKind,
) {
  const listed = yield* hostedStoreOrUnavailable(listProviderKeyRows(userId, workspaceId, kind));

  const retired =
    kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH &&
    listed.some((row) => retiredChatGptRow(ring, userId, row));

  if (retired) {
    yield* hostedStoreOrUnavailable(dropRetiredChatGptCredentials(userId, workspaceId, ring));
  }

  const rows = retired ? [] : listed;
  const now = yield* Clock.currentTimeMillis;

  return rows.map((row) => {
    const readable = Result.isSuccess(
      openProviderKey(ring, { userId, provider: row.provider, kind }, row),
    );

    const status = readable ? planStanding(row, now) : PROVIDER_KEY_STATUS.UNREADABLE;
    const limitResetsAt = readable ? planLimitResetsAt(row, now) : undefined;

    const summary: ProviderKeySummary = {
      provider: row.provider,
      hint: row.hint,
      addedAt: row.createdAt.getTime(),
      status,
      statusAt: row.statusAt.getTime(),
      id: row.id,
      position: row.position,
      ...(row.label === null ? undefined : { label: row.label }),
      ...(limitResetsAt === undefined ? undefined : { limitResetsAt }),
      ...(row.baseUrl === null ? undefined : { baseUrl: row.baseUrl }),
    };

    return { summary, row, usage: usageOf(row, now) };
  });
});

interface KeysReader {
  readonly userId: string;
  readonly workspaceId: string;
  readonly ring: KeyRing;
}

export const keysWorkspaceOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  asked: string | undefined,
) {
  if (asked === undefined) {
    const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(userId));

    if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    return home;
  }

  if (!(yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, asked)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return asked;
});

const readerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: { readonly userId: string; readonly ring: KeyRing },
  asked: string | undefined,
) {
  const reader: KeysReader = {
    userId: context.userId,
    ring: context.ring,
    workspaceId: yield* keysWorkspaceOf(context.userId, asked),
  };

  return reader;
});

function otherWorkspacesOf(
  rows: readonly OtherWorkspaceProviderRow[],
): readonly OtherWorkspaceProviders[] {
  const byWorkspace = new Map<
    string,
    { workspaceId: string; workspaceName: string; providers: ProviderKeyProvider[] }
  >();

  for (const row of rows) {
    const existing = byWorkspace.get(row.workspaceId);

    if (existing === undefined) {
      byWorkspace.set(row.workspaceId, {
        workspaceId: row.workspaceId,
        workspaceName: row.workspaceName,
        providers: [row.provider],
      });
    } else if (!existing.providers.includes(row.provider)) {
      existing.providers.push(row.provider);
    }
  }

  return [...byWorkspace.values()];
}

const keysAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  reader: KeysReader,
  rejected?: ProviderKeyRejection,
  revocationUnconfirmed = false,
) {
  const keys = (yield* summariesOf(reader, PROVIDER_KEY_KIND.API_KEY)).map((read) => read.summary);

  const subscriptions: SubscriptionKeySummary[] = [];

  for (const kind of SUBSCRIPTION_KINDS) {
    for (const { summary, row, usage } of yield* summariesOf(reader, kind)) {
      subscriptions.push({
        ...summary,
        kind,
        id: row.id,
        position: row.position,
        forAgents: row.forAgents,
        ...(row.stopAtPercent === null ? undefined : { stopAtPercent: row.stopAtPercent }),
        ...(row.accountEmail === null ? undefined : { email: row.accountEmail }),
        ...(usage.length === 0 ? undefined : { usage: usage[0], usageWindows: usage }),
        ...(row.usageHeardAt === null ? undefined : { usageHeardAt: row.usageHeardAt.getTime() }),
        ...(row.resetCredits === null ? undefined : { resetCredits: row.resetCredits.count }),
        ...(row.resetCredits?.credits === undefined
          ? undefined
          : {
              resetCreditExpiries: row.resetCredits.credits.map(
                (credit) => credit.expiresAt ?? null,
              ),
            }),
      });
    }
  }

  const otherWorkspaces = otherWorkspacesOf(
    yield* hostedStoreOrUnavailable(
      listOtherWorkspaceProviderKeys(reader.userId, reader.workspaceId),
    ),
  );

  return {
    keys,
    ...(subscriptions.length === 0 ? undefined : { subscriptions }),
    ...(otherWorkspaces.length === 0 ? undefined : { otherWorkspaces }),
    ...(rejected === undefined ? undefined : { rejected }),
    ...(revocationUnconfirmed ? { revocationUnconfirmed: true as const } : undefined),
  };
});

function deviceAnswerOf(outcome: ChatGptDeviceLoginOutcome): ChatGptDevicePollAnswer {
  switch (outcome) {
    case CHATGPT_DEVICE_LOGIN.PENDING:
    case CHATGPT_DEVICE_LOGIN.CONNECTED:
      return { outcome };
    default:
      return { outcome, message: CHATGPT_DEVICE_FAILURE_MESSAGE[outcome] };
  }
}

function geminiPlanAnswerOf(outcome: GeminiPlanLoginOutcome): GeminiPlanLoginPollAnswer {
  switch (outcome) {
    case GEMINI_PLAN_LOGIN.EXPIRED:
    case GEMINI_PLAN_LOGIN.REFUSED:
    case GEMINI_PLAN_LOGIN.CANCELED:
      return { outcome, message: GEMINI_PLAN_LOGIN_FAILURE_MESSAGE[outcome] };
    default:
      return { outcome };
  }
}

function subscriptionRefusalOf(
  provider: ProviderKeyProvider,
  kind: Exclude<ProviderKeyKind, typeof PROVIDER_KEY_KIND.API_KEY>,
  key: Redacted.Redacted<string>,
): ProviderKeyRejection | undefined {
  if (SUBSCRIPTION_KIND_PROVIDER[kind] !== provider) return PROVIDER_KEY_REJECTION.WRONG_PROVIDER;

  switch (kind) {
    case PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN:
      return Redacted.value(key).startsWith(CLAUDE_SETUP_TOKEN_PREFIX)
        ? undefined
        : PROVIDER_KEY_REJECTION.INVALID;
    case PROVIDER_KEY_KIND.CHATGPT_OAUTH:
    case PROVIDER_KEY_KIND.GEMINI_PLAN:
      return PROVIDER_KEY_REJECTION.INVALID;
  }
}

interface GatewaySave {
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
  readonly subscriptionId?: string | undefined;
  readonly baseUrl?: string | null | undefined;
}

const writtenBaseUrl = /* @__PURE__ */ Effect.fnUntraced(function* (save: GatewaySave) {
  if (!Predicate.isString(save.baseUrl)) return save.baseUrl;

  if (!takesGatewayBaseUrl(save.provider, save.kind)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const normalized = gatewayBaseUrlOf(save.baseUrl);

  if (Option.isNone(normalized)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return normalized.value;
});

const keptBaseUrl = /* @__PURE__ */ Effect.fnUntraced(function* (
  { userId, workspaceId }: KeysReader,
  save: GatewaySave,
) {
  if (save.subscriptionId === undefined) return null;

  const rows = yield* hostedStoreOrUnavailable(listProviderKeyRows(userId, workspaceId, save.kind));

  const kept = rows.find((row) => row.id === save.subscriptionId && row.provider === save.provider);

  return kept?.baseUrl ?? null;
});

const rejectedKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  reader: KeysReader,
  rejected: KeyRejection & { readonly rejection: ProviderKeyRejection },
) {
  yield* providerKeyRejected(reader.userId, rejected);

  return yield* keysAnswer(reader, rejected.rejection);
});

const geminiPlanAnswered = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: { readonly userId: string; readonly ring: KeyRing },
  polled: GeminiPlanPoll,
) {
  if (polled.connectedNow) {
    yield* recordServerEvent(
      SERVER_EVENT.PROVIDER_KEY_CREATE,
      { userId: context.userId },
      { provider: PROVIDER_KEY_PROVIDER.GOOGLE },
    );
  }

  const answered = geminiPlanAnswerOf(polled.outcome);

  if (polled.outcome === GEMINI_PLAN_LOGIN.CONNECTED) {
    return {
      ...answered,
      keys: yield* keysAnswer(yield* readerOf(context, polled.workspaceId)),
    };
  }

  return polled.loginUrl === undefined ? answered : { ...answered, loginUrl: polled.loginUrl };
});

export function providerKeysProcedures(seams: ProviderKeysProcedureSeams) {
  const brake = createRateBrake(SAVE_BRAKE);
  const pollBrake = createRateBrake(DEVICE_POLL_BRAKE);
  const signingKeys = chatGptSigningKeys();
  const keyed = hosted.account.use(accountMiddleware(seams.resolveUserId)).use(keyRingMiddleware);

  return {
    providerKeys: keyed.providerKeys.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input?.workspaceId);
      yield* readChatGptUsage(reader.userId, reader.workspaceId, reader.ring);

      return yield* keysAnswer(reader);
    }),

    saveProviderKey: keyed.saveProviderKey.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      const { userId, workspaceId, ring } = reader;
      const { provider } = input;
      const kind = input.kind ?? PROVIDER_KEY_KIND.API_KEY;
      const key = Redacted.make(input.key);

      const written = yield* writtenBaseUrl({ ...input, kind });

      const baseUrl =
        written === undefined ? yield* keptBaseUrl(reader, { ...input, kind }) : written;

      if (baseUrl === null && input.key.length < PROVIDER_KEY_BOUNDS.MIN_KEY_CHARS) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      if (!(yield* brake.check(userId))) {
        return yield* rejectedKey(reader, {
          provider,
          kind,
          rejection: PROVIDER_KEY_REJECTION.TOO_MANY_TRIES,
        });
      }

      if (kind !== PROVIDER_KEY_KIND.API_KEY) {
        const refused = subscriptionRefusalOf(provider, kind, key);

        if (refused !== undefined) {
          return yield* rejectedKey(reader, { provider, kind, rejection: refused });
        }

        const now = yield* DateTime.nowAsDate;
        const sealed = sealProviderKey(ring, { userId, provider, kind }, key);

        const placement = {
          ...(input.subscriptionId === undefined
            ? undefined
            : { subscriptionId: input.subscriptionId }),
          ...(input.add === undefined ? undefined : { add: input.add }),
        };

        yield* hostedStoreOrUnavailable(
          saveProviderKey({
            userId,
            workspaceId,
            provider,
            kind,
            sealed,
            hint: providerKeyHint(key),
            fastAccess: null,
            now,
            placement,
          }),
        );
        yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId }, { provider });
        yield* settleProviderKeyAsks(userId, workspaceId, provider);

        return yield* keysAnswer(reader);
      }

      if (baseUrl === null && spelledForOther(provider, key)) {
        return yield* rejectedKey(reader, {
          provider,
          kind,
          rejection: PROVIDER_KEY_REJECTION.WRONG_PROVIDER,
        });
      }

      const planRequired =
        provider === PROVIDER_KEY_PROVIDER.CURSOR && (yield* cursorPlanRequired(key));

      const checked = baseUrl === null ? yield* checkProviderKey(provider, key) : {};

      const sealed = sealProviderKey(ring, { userId, provider, kind }, key);
      const now = yield* DateTime.nowAsDate;

      yield* hostedStoreOrUnavailable(
        saveProviderKey({
          userId,
          workspaceId,
          provider,
          kind,
          sealed,
          hint: baseUrl === null ? providerKeyHint(key) : gatewayTokenHint(Redacted.value(key)),
          fastAccess: checked.fastAccess ?? null,
          now,
          placement: {
            ...(input.subscriptionId === undefined
              ? undefined
              : { subscriptionId: input.subscriptionId }),
            baseUrl,
            status: planRequired ? PROVIDER_KEY_STATUS.INELIGIBLE : checked.refused,
          },
        }),
      );

      yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId }, { provider });
      yield* settleProviderKeyAsks(userId, workspaceId, provider);

      return yield* keysAnswer(reader);
    }),

    copyProviderKeys: keyed.copyProviderKeys.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      const sourceWorkspaceId = yield* keysWorkspaceOf(context.userId, input.sourceWorkspaceId);
      const { userId, workspaceId, ring } = reader;

      if (sourceWorkspaceId === workspaceId) return yield* keysAnswer(reader);

      const sourceRows = yield* hostedStoreOrUnavailable(
        listAccountProviderKeyRows(userId, sourceWorkspaceId),
      );

      const entries: CopiedProviderKeyEntry[] = [];

      for (const row of sourceRows) {
        if (row.kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH && retiredChatGptRow(ring, userId, row)) {
          continue;
        }

        const opened = openProviderKey(
          ring,
          { userId, provider: row.provider, kind: row.kind },
          row,
        );

        if (Result.isFailure(opened)) continue;

        const sealed = sealProviderKey(
          ring,
          { userId, provider: row.provider, kind: row.kind },
          opened.success,
        );

        entries.push({
          provider: row.provider,
          kind: row.kind,
          sealed,
          hint: row.hint,
          status: row.status,
          statusAt: row.statusAt,
          fastAccess: row.fastAccess,
          accessExpiresAt: row.accessExpiresAt,
          forAgents: row.forAgents,
          stopAtPercent: row.stopAtPercent,
          label: row.label,
          accountEmail: row.accountEmail,
          baseUrl: row.baseUrl,
        });
      }

      const now = yield* DateTime.nowAsDate;

      const inserted = yield* hostedStoreOrUnavailable(
        copyProviderKeysToWorkspace(userId, workspaceId, entries, now),
      );

      const settled = new Set<ProviderKeyProvider>();

      for (const provider of inserted) {
        yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId }, { provider });

        if (!settled.has(provider)) {
          settled.add(provider);
          yield* settleProviderKeyAsks(userId, workspaceId, provider);
        }
      }

      return yield* keysAnswer(reader);
    }),

    removeProviderKey: keyed.removeProviderKey.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.query.workspaceId);
      const { userId, workspaceId, ring } = reader;
      const kind = input.query.kind ?? PROVIDER_KEY_KIND.API_KEY;
      const { subscriptionId } = input.query;

      if (
        kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH &&
        input.query.provider === SUBSCRIPTION_KIND_PROVIDER[kind]
      ) {
        const confirmed = yield* hostedStoreOrUnavailable(
          removeChatGptCredentials(userId, workspaceId, ring, subscriptionId),
        );

        return yield* keysAnswer(reader, undefined, !confirmed);
      }

      if (kind === PROVIDER_KEY_KIND.GEMINI_PLAN) {
        yield* hostedStoreOrUnavailable(
          geminiPlanLoginsDropped(userId, workspaceId, subscriptionId),
        );
      }

      yield* hostedStoreOrUnavailable(
        removeProviderKey(userId, workspaceId, input.query.provider, kind, subscriptionId),
      );

      return yield* keysAnswer(reader);
    }),

    setProviderKeyForAgents: keyed.setProviderKeyForAgents.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      yield* hostedStoreOrUnavailable(
        setProviderKeyForAgents(
          reader.userId,
          reader.workspaceId,
          input.provider,
          input.kind,
          input.forAgents,
          input.subscriptionId,
        ),
      );

      return yield* keysAnswer(reader);
    }),

    useResetCredit: keyed.useResetCredit.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);

      const outcome = yield* spentResetCredit(
        reader.userId,
        reader.workspaceId,
        reader.ring,
        input.subscriptionId,
        input.idempotencyKey,
      );

      const keys = yield* keysAnswer(reader);

      return Option.isNone(outcome) ? keys : { ...keys, resetCredit: outcome.value };
    }),

    refreshPlanUsage: keyed.refreshPlanUsage.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      const { userId, workspaceId, ring } = reader;

      const [codex, claude] = yield* hostedStoreOrUnavailable(
        Effect.all([
          listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CHATGPT_OAUTH),
          listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
        ]),
      );

      const mine = (row: ProviderKeyRow) => row.id === input.subscriptionId;
      const codexPlan = codex.find(mine);
      const claudePlan = claude.find(mine);

      if (codexPlan !== undefined) yield* rereadPlanUsage(userId, ring, codexPlan);

      if (claudePlan !== undefined) yield* rereadClaudeUsage(userId, ring, claudePlan);

      return yield* keysAnswer(reader);
    }),

    renameSubscription: keyed.renameSubscription.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      const label = input.label?.trim() ?? "";
      yield* hostedStoreOrUnavailable(
        setSubscriptionLabel(
          reader.userId,
          reader.workspaceId,
          input.provider,
          input.kind,
          input.subscriptionId,
          label === "" ? null : label,
        ),
      );

      return yield* keysAnswer(reader);
    }),

    setSubscriptionStopAt: keyed.setSubscriptionStopAt.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      yield* hostedStoreOrUnavailable(
        setSubscriptionStopAt(
          reader.userId,
          reader.workspaceId,
          input.subscriptionId,
          input.stopAtPercent,
        ),
      );

      return yield* keysAnswer(reader);
    }),

    reorderSubscriptions: keyed.reorderSubscriptions.effect(function* ({ context, input }) {
      const reader = yield* readerOf(context, input.workspaceId);
      yield* hostedStoreOrUnavailable(
        reorderSubscriptions(
          reader.userId,
          reader.workspaceId,
          input.provider,
          input.subscriptionIds,
        ),
      );

      return yield* keysAnswer(reader);
    }),

    startChatGptDeviceLogin: keyed.startChatGptDeviceLogin.effect(function* ({ context, input }) {
      const { userId, workspaceId, ring } = yield* readerOf(context, input?.workspaceId);

      if (!(yield* brake.check(userId))) return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);

      const started = yield* hostedStoreOrUnavailable(
        startChatGptDeviceLogin(userId, workspaceId, ring, input?.add === true),
      );

      if (Option.isNone(started)) return yield* Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR);

      return started.value;
    }),

    pollChatGptDeviceLogin: keyed.pollChatGptDeviceLogin.effect(function* ({ context, input }) {
      const { userId, ring } = context;

      if (!(yield* pollBrake.check(userId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
      }

      const polled = yield* hostedStoreOrUnavailable(
        pollChatGptDeviceLogin({ userId, loginId: input.loginId }, ring, signingKeys),
      );

      if (polled.connectedNow) {
        yield* recordServerEvent(
          SERVER_EVENT.PROVIDER_KEY_CREATE,
          { userId },
          { provider: PROVIDER_KEY_PROVIDER.OPENAI },
        );
      }

      const answered = deviceAnswerOf(polled.outcome);

      if (polled.outcome !== CHATGPT_DEVICE_LOGIN.CONNECTED) return answered;

      return { ...answered, keys: yield* keysAnswer(yield* readerOf(context, polled.workspaceId)) };
    }),

    cancelChatGptDeviceLogin: keyed.cancelChatGptDeviceLogin.effect(function* ({ context, input }) {
      const { userId } = context;

      if (!(yield* pollBrake.check(userId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
      }

      yield* hostedStoreOrUnavailable(dropChatGptDeviceLogin({ userId, loginId: input.loginId }));

      return deviceAnswerOf(CHATGPT_DEVICE_LOGIN.CANCELED);
    }),

    startGeminiPlanLogin: keyed.startGeminiPlanLogin.effect(function* ({ context, input }) {
      const { workspaceId: asked, ...landing } = input ?? {};
      const { userId, workspaceId } = yield* readerOf(context, asked);

      if (seams.agentBase === undefined) {
        return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      }

      if (!(yield* brake.check(userId))) return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);

      const started = yield* hostedStoreOrUnavailable(
        startGeminiPlanLogin(userId, workspaceId, seams.agentBase, landing).pipe(
          Effect.map(Option.some),
          Effect.catchTag("SandboxUnsupported", () => Effect.succeedNone),
        ),
      );

      if (Option.isNone(started)) return yield* Effect.fail(HOSTED_REFUSAL.SANDBOX_UNSUPPORTED);

      if (Option.isNone(started.value)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

      return started.value.value;
    }),

    pollGeminiPlanLogin: keyed.pollGeminiPlanLogin.effect(function* ({ context, input }) {
      const { userId, ring } = context;

      if (!(yield* pollBrake.check(userId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
      }

      return yield* geminiPlanAnswered(
        context,
        yield* hostedStoreOrUnavailable(
          pollGeminiPlanLogin({ userId, loginId: input.loginId }, ring),
        ),
      );
    }),

    sendGeminiPlanLoginCode: keyed.sendGeminiPlanLoginCode.effect(function* ({ context, input }) {
      const { userId, ring } = context;

      if (!(yield* pollBrake.check(userId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
      }

      return yield* geminiPlanAnswered(
        context,
        yield* hostedStoreOrUnavailable(
          sendGeminiPlanLoginCode(
            { userId, loginId: input.loginId },
            Redacted.make(input.code),
            ring,
          ),
        ),
      );
    }),

    cancelGeminiPlanLogin: keyed.cancelGeminiPlanLogin.effect(function* ({ context, input }) {
      const { userId } = context;

      if (!(yield* pollBrake.check(userId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
      }

      yield* hostedStoreOrUnavailable(cancelGeminiPlanLogin({ userId, loginId: input.loginId }));

      return geminiPlanAnswerOf(GEMINI_PLAN_LOGIN.CANCELED);
    }),
  };
}
