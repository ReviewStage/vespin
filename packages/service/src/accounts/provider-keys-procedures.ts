import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { dropChatGptDeviceLogin } from "@repo/database/models/chatgpt-device-login-store";
import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import {
  type KeyRing,
  sealProviderKey,
  sealWorkspaceProviderKey,
} from "@repo/database/models/provider-key-seal";
import {
  copyProviderKeysToWorkspace,
  type KeysReader,
  listOtherWorkspaceProviderKeys,
  listProviderKeyRows,
  listWorkspaceProviderKeyRows,
  type ProviderKeyRow,
  removeProviderKey,
  removeWorkspaceProviderKey,
  reorderSubscriptions,
  saveProviderKey,
  saveWorkspaceProviderKey,
  setProviderKeyForAgents,
  setSubscriptionLabel,
  setSubscriptionStopAt,
} from "@repo/database/models/provider-key-store";
import { reachesWorkspace } from "@repo/database/models/workspace-store";
import { PLAN_LOGIN_WORDS } from "@repo/features/agent-credentials-model";
import { hostedOperations } from "@repo/features/contract";
import { gatewayBaseUrlOf } from "@repo/features/gateway-base-url";
import {
  type AvailableConnection,
  CHATGPT_DEVICE_FAILURE_MESSAGE,
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDeviceLoginOutcome,
  type ChatGptDevicePollAnswer,
  gatewayTokenHint,
  hasConnectedProvider,
  type OtherWorkspaceProviders,
  PLAN_LOGIN,
  type PlanLoginOutcome,
  type PlanLoginPollAnswer,
  type PlanLoginProvider,
  type PlanLoginStartRequest,
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_SCOPE,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
  type ProviderKeyRejection,
  type ProviderKeySummary,
  planLoginFailureMessage,
  SUBSCRIPTION_KIND_PROVIDER,
  type SubscriptionKeySummary,
  signsInWithCode,
  takesGatewayBaseUrl,
} from "@repo/features/provider-key-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Clock, DateTime, Duration, Effect, Option, Predicate, Redacted } from "effect";
import type { AgentBaseSeam } from "../agents/coder-host/agent-image.js";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { createRateBrake } from "../http/rate-brake.js";
import { settleProviderKeyAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hostedKeyRing, hostedPart, keyRingMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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
import { claudePlanLogin } from "./claude-plan-login.js";
import { claudeUsagePrefetched, saveClaudeSetupToken } from "./claude-setup-token.js";
import { rereadClaudeUsage } from "./claude-usage.js";
import { geminiPlanLogin } from "./gemini-plan-login.js";
import { rereadGeminiUsage } from "./gemini-usage.js";
import { standingOf, usageOf } from "./plan-usage-setting.js";
import { type KeyRejection, providerKeyRejected } from "./provider-key-rejected.js";
import { PLAN_LOGIN_BRAKE, type PlanLoginPoll, planLoginsDropped } from "./sandbox-plan-login.js";
import { workspaceAs } from "./workspace-access.js";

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

type PlanLogin = typeof claudePlanLogin | typeof geminiPlanLogin;

const SUBSCRIPTION_KINDS = Object.values(PROVIDER_KEY_KIND).filter(
  (kind) => kind !== PROVIDER_KEY_KIND.API_KEY,
);

const CLAUDE_SETUP_TOKEN_PREFIX = "sk-ant-oat";

function summaryOf(ring: KeyRing, userId: string, row: ProviderKeyRow, now: number) {
  const { status, limitResetsAt } = standingOf(ring, userId, row, now);

  return {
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
  } satisfies ProviderKeySummary;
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

  return rows.map((row) => ({
    summary: summaryOf(ring, userId, row, now),
    row,
    usage: usageOf(row, now),
  }));
});

const workspaceSummariesOf = /* @__PURE__ */ Effect.fnUntraced(function* ({
  userId,
  workspaceId,
  ring,
}: KeysReader) {
  const rows = yield* hostedStoreOrUnavailable(listWorkspaceProviderKeyRows(workspaceId));
  const now = yield* Clock.currentTimeMillis;

  return rows.map((row) => summaryOf(ring, userId, row, now));
});

export const keysWorkspaceOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: string | undefined,
) {
  if (asked === undefined) {
    const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(db.userId));

    if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    return home;
  }

  if (!(yield* hostedStoreOrUnavailable(reachesWorkspace(db, asked)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return asked;
});

const readerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: string | undefined,
) {
  const reader: KeysReader & { readonly db: MemberDatabase } = {
    db,
    userId: db.userId,
    ring: yield* hostedKeyRing,
    workspaceId: yield* keysWorkspaceOf(db, asked),
  };

  return reader;
});

function otherWorkspacesOf(
  rows: readonly AvailableConnection[],
): readonly OtherWorkspaceProviders[] {
  const byWorkspace = new Map<
    string,
    { workspaceId: string; workspaceName: string; providers: ProviderKeyProvider[] }
  >();

  for (const { provider, sources } of rows) {
    for (const source of sources) {
      const existing = byWorkspace.get(source.workspaceId);

      if (existing === undefined)
        byWorkspace.set(source.workspaceId, { ...source, providers: [provider] });
      else if (!existing.providers.includes(provider)) existing.providers.push(provider);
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
  const workspaceKeys = yield* workspaceSummariesOf(reader);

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

  const availableConnections = yield* hostedStoreOrUnavailable(
    listOtherWorkspaceProviderKeys(reader),
  );

  const otherWorkspaces = otherWorkspacesOf(
    availableConnections.filter(
      ({ provider }) => !hasConnectedProvider({ keys, subscriptions }, provider),
    ),
  );

  return {
    keys,
    ...(workspaceKeys.length === 0 ? undefined : { workspaceKeys }),
    ...(subscriptions.length === 0 ? undefined : { subscriptions }),
    ...(availableConnections.length === 0 ? undefined : { availableConnections }),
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

function planLoginAnswerOf(
  provider: PlanLoginProvider,
  outcome: PlanLoginOutcome,
): PlanLoginPollAnswer {
  switch (outcome) {
    case PLAN_LOGIN.EXPIRED:
    case PLAN_LOGIN.REFUSED:
    case PLAN_LOGIN.CANCELED:
      return { outcome, message: planLoginFailureMessage(provider, outcome) };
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
  shared: boolean,
) {
  if (save.subscriptionId === undefined) return null;

  const rows = yield* hostedStoreOrUnavailable(
    shared
      ? listWorkspaceProviderKeyRows(workspaceId)
      : listProviderKeyRows(userId, workspaceId, save.kind),
  );

  const kept = rows.find((row) => row.id === save.subscriptionId && row.provider === save.provider);

  return kept?.baseUrl ?? null;
});

const sharedKeysDb = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  kind: ProviderKeyKind,
) {
  if (kind !== PROVIDER_KEY_KIND.API_KEY) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
});

const rejectedKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  reader: KeysReader,
  rejected: KeyRejection & { readonly rejection: ProviderKeyRejection },
) {
  yield* providerKeyRejected(reader.userId, rejected);

  return yield* keysAnswer(reader, rejected.rejection);
});

const planLoginAnswered = /* @__PURE__ */ Effect.fnUntraced(function* (
  provider: PlanLoginProvider,
  db: MemberDatabase,
  polled: PlanLoginPoll,
) {
  const answered =
    polled.outcome === PLAN_LOGIN.REFUSED && polled.unstarted === true
      ? { outcome: polled.outcome, message: PLAN_LOGIN_WORDS[provider].START_FAILED }
      : planLoginAnswerOf(provider, polled.outcome);

  if (polled.outcome !== PLAN_LOGIN.CONNECTED) {
    return polled.loginUrl === undefined ? answered : { ...answered, loginUrl: polled.loginUrl };
  }

  const reader = yield* readerOf(db, polled.workspaceId);

  if (polled.connectedNow) {
    yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId: db.userId }, { provider });
    yield* settleProviderKeyAsks(db.userId, reader.workspaceId, provider);
  }

  return { ...answered, keys: yield* keysAnswer(reader) };
});

export function providerKeysProcedures(seams: ProviderKeysProcedureSeams) {
  const brake = createRateBrake(SAVE_BRAKE);
  const pollBrake = createRateBrake(DEVICE_POLL_BRAKE);
  const planLoginBrake = createRateBrake(PLAN_LOGIN_BRAKE);
  const signingKeys = chatGptSigningKeys();
  const keyed = hostedPart.use(accountMiddleware(seams.resolveUserId)).use(keyRingMiddleware);

  const polledWithinBrake = Effect.fnUntraced(function* (userId: string) {
    if (!(yield* planLoginBrake.check(userId))) {
      return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
    }
  });

  const planLoginStarted = Effect.fnUntraced(function* (
    login: PlanLogin,
    db: MemberDatabase,
    input: PlanLoginStartRequest | undefined,
  ) {
    const { workspaceId: asked, ...landing } = input ?? {};
    const { userId, workspaceId } = yield* readerOf(db, asked);

    if (seams.agentBase === undefined) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

    if (!(yield* brake.check(userId))) return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);

    const started = yield* hostedStoreOrUnavailable(
      login.start(userId, workspaceId, seams.agentBase, landing).pipe(
        Effect.map(Option.some),
        Effect.catchTag("SandboxUnsupported", () => Effect.succeedNone),
      ),
    );

    if (Option.isNone(started)) return yield* Effect.fail(HOSTED_REFUSAL.SANDBOX_UNSUPPORTED);

    if (Option.isNone(started.value)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

    return started.value.value;
  });

  const planLoginPolled = Effect.fnUntraced(function* (
    login: PlanLogin,
    db: MemberDatabase,
    { loginId }: { readonly loginId: string },
  ) {
    const ring = yield* hostedKeyRing;
    const { userId } = db;
    yield* polledWithinBrake(userId);

    return yield* planLoginAnswered(
      login.provider,
      db,
      yield* hostedStoreOrUnavailable(login.poll({ userId, loginId }, ring)),
    );
  });

  const planLoginCoded = Effect.fnUntraced(function* (
    login: PlanLogin,
    db: MemberDatabase,
    { loginId, code }: { readonly loginId: string; readonly code: string },
  ) {
    const ring = yield* hostedKeyRing;
    const { userId } = db;
    yield* polledWithinBrake(userId);

    return yield* planLoginAnswered(
      login.provider,
      db,
      yield* hostedStoreOrUnavailable(
        login.sendCode({ userId, loginId }, Redacted.make(code), ring),
      ),
    );
  });

  const planLoginCanceled = Effect.fnUntraced(function* (
    login: PlanLogin,
    { userId }: MemberDatabase,
    { loginId }: { readonly loginId: string },
  ) {
    yield* polledWithinBrake(userId);
    yield* hostedStoreOrUnavailable(login.cancel({ userId, loginId }));

    return planLoginAnswerOf(login.provider, PLAN_LOGIN.CANCELED);
  });

  return keyed.router({
    providerKeys: handle(hostedOperations["account.providerKeys"], function* ({ input, db }) {
      const reader = yield* readerOf(db, input?.workspaceId);
      yield* readChatGptUsage(reader.userId, reader.workspaceId, reader.ring);

      return yield* keysAnswer(reader);
    }),

    saveProviderKey: handle(
      hostedOperations["account.saveProviderKey"],
      function* ({ input, db, userId }) {
        const reader = yield* readerOf(db, input.workspaceId);
        const { workspaceId, ring } = reader;
        const { provider } = input;
        const kind = input.kind ?? PROVIDER_KEY_KIND.API_KEY;
        const shared = input.scope === PROVIDER_KEY_SCOPE.WORKSPACE;
        const key = Redacted.make(input.key);

        const sharedDb = shared ? yield* sharedKeysDb(db, workspaceId, kind) : undefined;

        const written = yield* writtenBaseUrl({ ...input, kind });

        const baseUrl =
          written === undefined ? yield* keptBaseUrl(reader, { ...input, kind }, shared) : written;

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

          const savedId = yield* hostedStoreOrUnavailable(
            saveClaudeSetupToken({
              userId,
              workspaceId,
              ring,
              token: key,
              now: yield* DateTime.nowAsDate,
              placement: {
                ...(input.subscriptionId === undefined
                  ? undefined
                  : { subscriptionId: input.subscriptionId }),
                ...(input.add === undefined ? undefined : { add: input.add }),
              },
            }),
          );

          yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId }, { provider });
          yield* settleProviderKeyAsks(userId, workspaceId, provider);

          yield* claudeUsagePrefetched(userId, workspaceId, savedId);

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

        const saved = {
          provider,
          hint: baseUrl === null ? providerKeyHint(key) : gatewayTokenHint(Redacted.value(key)),
          fastAccess: checked.fastAccess ?? null,
          now: yield* DateTime.nowAsDate,
          placement: {
            ...(input.subscriptionId === undefined
              ? undefined
              : { subscriptionId: input.subscriptionId }),
            baseUrl,
            status: planRequired ? PROVIDER_KEY_STATUS.INELIGIBLE : checked.refused,
          },
        };

        yield* hostedStoreOrUnavailable(
          sharedDb !== undefined
            ? saveWorkspaceProviderKey(sharedDb, {
                ...saved,
                sealed: sealWorkspaceProviderKey(
                  ring,
                  { organizationId: workspaceId, provider },
                  key,
                ),
              })
            : saveProviderKey({
                ...saved,
                userId,
                workspaceId,
                kind,
                sealed: sealProviderKey(ring, { userId, provider, kind }, key),
              }),
        );

        yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId }, { provider });

        if (!shared) yield* settleProviderKeyAsks(userId, workspaceId, provider);

        return yield* keysAnswer(reader);
      },
    ),

    copyProviderKeys: handle(
      hostedOperations["account.copyProviderKeys"],
      function* ({ input, db, userId }) {
        const ring = yield* hostedKeyRing;
        const { workspaceId, sourceWorkspaceId } = input;

        if (sourceWorkspaceId === workspaceId) {
          return yield* keysAnswer(yield* readerOf(db, workspaceId));
        }

        const now = yield* DateTime.nowAsDate;

        const result = yield* hostedStoreOrUnavailable(
          copyProviderKeysToWorkspace({ ...input, userId, ring, now }),
        );

        if (Option.isNone(result)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
        const { copied, connected } = result.value;

        for (const provider of copied) {
          yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_CREATE, { userId }, { provider });
        }

        for (const provider of connected) {
          yield* settleProviderKeyAsks(userId, workspaceId, provider);
        }

        return {
          ...(yield* keysAnswer({ userId, workspaceId, ring })),
          connectedFromSource: connected,
        };
      },
    ),

    removeProviderKey: handle(
      hostedOperations["account.removeProviderKey"],
      function* ({ input, db, userId }) {
        const reader = yield* readerOf(db, input.query.workspaceId);
        const { workspaceId, ring } = reader;
        const kind = input.query.kind ?? PROVIDER_KEY_KIND.API_KEY;
        const { subscriptionId } = input.query;

        if (input.query.scope === PROVIDER_KEY_SCOPE.WORKSPACE) {
          const sharedDb = yield* sharedKeysDb(db, workspaceId, kind);
          yield* hostedStoreOrUnavailable(
            removeWorkspaceProviderKey(sharedDb, input.query.provider, subscriptionId),
          );

          return yield* keysAnswer(reader);
        }

        if (
          kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH &&
          input.query.provider === SUBSCRIPTION_KIND_PROVIDER[kind]
        ) {
          const confirmed = yield* hostedStoreOrUnavailable(
            removeChatGptCredentials(userId, workspaceId, ring, subscriptionId),
          );

          return yield* keysAnswer(reader, undefined, !confirmed);
        }

        if (signsInWithCode(kind)) {
          yield* hostedStoreOrUnavailable(
            planLoginsDropped(kind, userId, workspaceId, subscriptionId),
          );
        }

        yield* hostedStoreOrUnavailable(
          removeProviderKey(reader.db, workspaceId, input.query.provider, kind, subscriptionId),
        );

        return yield* keysAnswer(reader);
      },
    ),

    setProviderKeyForAgents: handle(
      hostedOperations["account.setProviderKeyForAgents"],
      function* ({ input, db }) {
        const reader = yield* readerOf(db, input.workspaceId);
        yield* hostedStoreOrUnavailable(
          setProviderKeyForAgents(
            reader.db,
            reader.workspaceId,
            input.provider,
            input.kind,
            input.forAgents,
            input.subscriptionId,
          ),
        );

        return yield* keysAnswer(reader);
      },
    ),

    useResetCredit: handle(hostedOperations["account.useResetCredit"], function* ({ input, db }) {
      const reader = yield* readerOf(db, input.workspaceId);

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

    refreshPlanUsage: handle(
      hostedOperations["account.refreshPlanUsage"],
      function* ({ input, db, userId }) {
        const reader = yield* readerOf(db, input.workspaceId);
        const { workspaceId, ring } = reader;

        const [codex, claude, gemini] = yield* hostedStoreOrUnavailable(
          Effect.all([
            listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CHATGPT_OAUTH),
            listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
            listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.GEMINI_PLAN),
          ]),
        );

        const mine = (row: ProviderKeyRow) => row.id === input.subscriptionId;
        const codexPlan = codex.find(mine);
        const claudePlan = claude.find(mine);
        const geminiPlan = gemini.find(mine);

        if (codexPlan !== undefined) yield* rereadPlanUsage(userId, ring, codexPlan);

        if (claudePlan !== undefined) yield* rereadClaudeUsage(userId, ring, claudePlan);

        if (geminiPlan !== undefined && seams.agentBase !== undefined) {
          yield* rereadGeminiUsage(userId, ring, geminiPlan, seams.agentBase);
        }

        return yield* keysAnswer(reader);
      },
    ),

    renameSubscription: handle(
      hostedOperations["account.renameSubscription"],
      function* ({ input, db }) {
        const reader = yield* readerOf(db, input.workspaceId);
        const label = input.label?.trim() ?? "";
        yield* hostedStoreOrUnavailable(
          setSubscriptionLabel(
            reader.db,
            reader.workspaceId,
            input.provider,
            input.kind,
            input.subscriptionId,
            label === "" ? null : label,
          ),
        );

        return yield* keysAnswer(reader);
      },
    ),

    setSubscriptionStopAt: handle(
      hostedOperations["account.setSubscriptionStopAt"],
      function* ({ input, db }) {
        const reader = yield* readerOf(db, input.workspaceId);
        yield* hostedStoreOrUnavailable(
          setSubscriptionStopAt(
            reader.db,
            reader.workspaceId,
            input.subscriptionId,
            input.stopAtPercent,
          ),
        );

        return yield* keysAnswer(reader);
      },
    ),

    reorderSubscriptions: handle(
      hostedOperations["account.reorderSubscriptions"],
      function* ({ input, db }) {
        const reader = yield* readerOf(db, input.workspaceId);
        yield* hostedStoreOrUnavailable(
          reorderSubscriptions(
            reader.db,
            reader.workspaceId,
            input.provider,
            input.subscriptionIds,
          ),
        );

        return yield* keysAnswer(reader);
      },
    ),

    startChatGptDeviceLogin: handle(
      hostedOperations["account.startChatGptDeviceLogin"],
      function* ({ input, db, userId }) {
        const { workspaceId, ring } = yield* readerOf(db, input?.workspaceId);

        if (!(yield* brake.check(userId)))
          return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);

        const started = yield* hostedStoreOrUnavailable(
          startChatGptDeviceLogin(userId, workspaceId, ring, input?.add === true),
        );

        if (Option.isNone(started)) return yield* Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR);

        return started.value;
      },
    ),

    pollChatGptDeviceLogin: handle(
      hostedOperations["account.pollChatGptDeviceLogin"],
      function* ({ input, db, userId }) {
        const ring = yield* hostedKeyRing;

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

        return {
          ...answered,
          keys: yield* keysAnswer(yield* readerOf(db, polled.workspaceId)),
        };
      },
    ),

    cancelChatGptDeviceLogin: handle(
      hostedOperations["account.cancelChatGptDeviceLogin"],
      function* ({ input, userId }) {
        if (!(yield* pollBrake.check(userId))) {
          return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
        }

        yield* hostedStoreOrUnavailable(dropChatGptDeviceLogin({ userId, loginId: input.loginId }));

        return deviceAnswerOf(CHATGPT_DEVICE_LOGIN.CANCELED);
      },
    ),

    startGeminiPlanLogin: handle(
      hostedOperations["account.startGeminiPlanLogin"],
      function* ({ input, db }) {
        return yield* planLoginStarted(geminiPlanLogin, db, input);
      },
    ),

    pollGeminiPlanLogin: handle(
      hostedOperations["account.pollGeminiPlanLogin"],
      function* ({ input, db }) {
        return yield* planLoginPolled(geminiPlanLogin, db, input);
      },
    ),

    sendGeminiPlanLoginCode: handle(
      hostedOperations["account.sendGeminiPlanLoginCode"],
      function* ({ input, db }) {
        return yield* planLoginCoded(geminiPlanLogin, db, input);
      },
    ),

    cancelGeminiPlanLogin: handle(
      hostedOperations["account.cancelGeminiPlanLogin"],
      function* ({ input, db }) {
        return yield* planLoginCanceled(geminiPlanLogin, db, input);
      },
    ),

    startClaudePlanLogin: handle(
      hostedOperations["account.startClaudePlanLogin"],
      function* ({ input, db }) {
        return yield* planLoginStarted(claudePlanLogin, db, input);
      },
    ),

    pollClaudePlanLogin: handle(
      hostedOperations["account.pollClaudePlanLogin"],
      function* ({ input, db }) {
        return yield* planLoginPolled(claudePlanLogin, db, input);
      },
    ),

    sendClaudePlanLoginCode: handle(
      hostedOperations["account.sendClaudePlanLoginCode"],
      function* ({ input, db }) {
        return yield* planLoginCoded(claudePlanLogin, db, input);
      },
    ),

    cancelClaudePlanLogin: handle(
      hostedOperations["account.cancelClaudePlanLogin"],
      function* ({ input, db }) {
        return yield* planLoginCanceled(claudePlanLogin, db, input);
      },
    ),
  });
}
