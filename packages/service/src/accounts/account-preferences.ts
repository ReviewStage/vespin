import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AccountPreferencesRow,
  type AccountPreferencesWrite,
  type AccountPreferencesWritten,
  type AccountSeamEffect,
  accountWideWrite,
  WORKSPACE_PREFERENCE_KEYS,
} from "@repo/database/models/account-store";
import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { accountPreferencesWriteSchema } from "@repo/features/account-wire";
import { contextWindowSchema } from "@repo/features/agent-wire";
import { CHAPTERS_MODEL_DEFAULT, isChaptersModel } from "@repo/features/chapters-model-choice";
import { withoutPersistent } from "@repo/features/model-effort";
import type { ModelChoice } from "@repo/features/models-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  accountPreferencesFromWire,
  accountPreferencesParts,
  DIFF_DISPLAY_FIELDS,
  experimentChoicesFrom,
  GRADUATED_ACCOUNT_EXPERIMENTS_ON,
  introsSeenAnswered,
  introsSeenUnion,
  NO_EXPERIMENTS,
  type OnboardingSurvey,
  onboardingSurveyFrom,
  onboardingSurveyHasAnswer,
  onboardingSurveyStored,
  ownPreferenceFromWire,
  tipsSeenUnion,
} from "@repo/settings";
import { isPreferenceSettingKey } from "@repo/settings/setting-tiers";
import type { UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import { chiefsOfStaffEnsured } from "../agents/chief-of-staff.js";
import { chiefOfStaffRoundsArmed } from "../agents/chief-of-staff-round-clock.js";
import { markedRunnable, unconnectedProviders } from "../agents/coder-host/agent-runtime-choice.js";
import { accountModelChoices } from "../agents/coder-host/start.js";
import { afterResponse } from "../http/after-response.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { settleSetupAsks, settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import { CursorModelCatalog, withCursorModels } from "../providers/cursor-models.js";
import {
  type AccountFastOffer,
  currentChoiceOf,
  ModelCatalog,
  offeredToAccount,
  providerModelOf,
  validateModelChoice,
} from "../providers/model-catalog.js";
import { onboardingSurveyAnswered } from "./onboarding-survey-response.js";

const isWorkspacePreferenceKey = Schema.is(Schema.Literals(WORKSPACE_PREFERENCE_KEYS));

export interface AccountPreferenceSeams {
  readPreferences: (
    userId: string,
    workspaceId: string | undefined,
  ) => AccountSeamEffect<AccountPreferencesRow | undefined>;
  homeWorkspaceOf: (userId: string) => AccountSeamEffect<string | undefined>;
  isWorkspaceMember: (userId: string, workspaceId: string) => AccountSeamEffect<boolean>;
  readCreatedAt: (userId: string) => AccountSeamEffect<Date | undefined>;
  accountFastOffer: (
    userId: string,
    workspaceId: string,
  ) => Effect.Effect<AccountFastOffer, TaskStoreFailure, DatabaseServices | ModelCatalog>;
  writePreferences: (
    userId: string,
    workspaceId: string | undefined,
    write: AccountPreferencesWrite,
  ) => AccountSeamEffect<AccountPreferencesWritten>;
}

const preferenceWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountPreferenceSeams,
  userId: string,
  asked: string | undefined,
) {
  if (asked === undefined) return yield* hostedStoreOrUnavailable(seams.homeWorkspaceOf(userId));
  const member = yield* hostedStoreOrUnavailable(seams.isWorkspaceMember(userId, asked));

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return asked;
});

const ModelChoiceSchema = Schema.Struct({
  model: Schema.String,
  effort: Schema.String,
  contextWindow: Schema.optionalKey(contextWindowSchema),
});

const readModelChoice = readEither(ModelChoiceSchema);

const snapshotAgent = (
  userId: string,
  workspaceId: string | undefined,
  row: AccountPreferencesRow | undefined,
): Effect.Effect<ModelChoice, never, DatabaseServices | ModelCatalog> =>
  workspaceId === undefined
    ? Effect.succeed(row?.agent ?? AGENT_DEFAULT_CHOICE)
    : accountModelChoices(userId, workspaceId).pipe(
        Effect.map((choices) => choices.defaultChoice),
        Effect.catch(() => Effect.succeed(row?.agent ?? AGENT_DEFAULT_CHOICE)),
      );

function snapshotAnswer(
  row: AccountPreferencesRow | undefined,
  agent: ModelChoice,
  createdAt: Date | undefined,
) {
  const updatedAt = row?.updatedAt;
  const { introsSeen: stored, ...preferences } = row?.preferences ?? {};
  const introsSeen = introsSeenAnswered(stored, createdAt);

  return {
    ...accountPreferencesParts(
      introsSeen === undefined
        ? { ...preferences, inbox: true }
        : { ...preferences, introsSeen, inbox: true },
    ),
    agent,
    chaptersModel: row?.chaptersModel ?? CHAPTERS_MODEL_DEFAULT,
    experiments: { ...(row?.experiments ?? NO_EXPERIMENTS), ...GRADUATED_ACCOUNT_EXPERIMENTS_ON },
    ...(updatedAt === undefined ? undefined : { updatedAt: updatedAt.getTime() }),
  };
}

const acceptedAgentChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountPreferenceSeams,
  userId: string,
  workspaceId: string,
  value: UnparsedWireValue,
): Effect.fn.Return<ModelChoice, HostedRefusal, ModelCatalog | DatabaseServices> {
  const read = readModelChoice(value);

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(userId));

  if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const fastOffer = yield* hostedStoreOrUnavailable(seams.accountFastOffer(userId, home));

  const catalog = yield* (yield* ModelCatalog).read;

  const row = yield* hostedStoreOrUnavailable(seams.readPreferences(userId, workspaceId));

  const cursorPicked = providerModelOf(read.success.model)?.provider === MODEL_PROVIDER.CURSOR;

  const cursorModels = cursorPicked
    ? yield* (yield* CursorModelCatalog).forAccount(userId, home)
    : [];

  const listed = withoutPersistent(
    withCursorModels(offeredToAccount(catalog, fastOffer), cursorModels),
  );

  const offered = yield* hostedStoreOrUnavailable(markedRunnable(userId, home, listed));
  const validated = validateModelChoice(offered, currentChoiceOf(listed, read.success));

  if (Result.isFailure(validated)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const accepted = validated.success;
  const standing = yield* snapshotAgent(userId, workspaceId, row);

  if (accepted.model === standing.model) return accepted;
  const unconnected = yield* hostedStoreOrUnavailable(unconnectedProviders(userId, home));
  const provider = providerModelOf(accepted.model)?.provider;

  if (provider !== undefined && unconnected.has(provider)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return accepted;
});

function sameSurvey(one: OnboardingSurvey | undefined, other: OnboardingSurvey): boolean {
  return one !== undefined && onboardingSurveyStored(one) === onboardingSurveyStored(other);
}

export const readOwnPreferences = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountPreferenceSeams,
  userId: string,
  asked: string | undefined,
) {
  const workspaceId = yield* preferenceWorkspace(seams, userId, asked);
  const row = yield* hostedStoreOrUnavailable(seams.readPreferences(userId, workspaceId));
  const createdAt = yield* hostedStoreOrUnavailable(seams.readCreatedAt(userId));

  return snapshotAnswer(row, yield* snapshotAgent(userId, workspaceId, row), createdAt);
});

export const writeOwnPreferences = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountPreferenceSeams,
  userId: string,
  input: typeof accountPreferencesWriteSchema.Type,
) {
  const workspaceId = yield* preferenceWorkspace(seams, userId, input.workspaceId);

  // SAFETY: Request JSON is untrusted boundary data; each part's reader validates it before use.
  const body = input as Readonly<Record<keyof typeof input, UnparsedWireValue>>;

  if (
    body.preferences === undefined &&
    body.linkOpen === undefined &&
    body.pullRequestOpen === undefined &&
    body.agentEnter === undefined &&
    body.commitAuthor === undefined &&
    body.agentPermissionMode === undefined &&
    body.workingStyle === undefined &&
    body.setupFinished === undefined &&
    body.setupPlace === undefined &&
    body.soundWhen === undefined &&
    body.completionSound === undefined &&
    body.askSound === undefined &&
    body.voice === undefined &&
    body.turnNotifications === undefined &&
    body.onboardingSurvey === undefined &&
    body.introsSeen === undefined &&
    body.tipsSeen === undefined &&
    body.githubWakesOff === undefined &&
    body.newAgentServersOff === undefined &&
    body.workspaceOrder === undefined &&
    body.inbox === undefined &&
    body.showTips === undefined &&
    DIFF_DISPLAY_FIELDS.every((field) => body[field] === undefined) &&
    body.agent === undefined &&
    body.chaptersModel === undefined &&
    body.experiments === undefined
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const write: AccountPreferencesWrite = {};

  if (body.preferences !== undefined) {
    const preferences = accountPreferencesFromWire(body.preferences);

    if (preferences === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.preferences = preferences;
  }

  if (body.linkOpen !== undefined) {
    const linkOpen = ownPreferenceFromWire("linkOpen", body.linkOpen);

    if (linkOpen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.linkOpen = linkOpen;
  }

  if (body.pullRequestOpen !== undefined) {
    const pullRequestOpen = ownPreferenceFromWire("pullRequestOpen", body.pullRequestOpen);

    if (pullRequestOpen === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.pullRequestOpen = pullRequestOpen;
  }

  if (body.agentEnter !== undefined) {
    const agentEnter = ownPreferenceFromWire("agentEnter", body.agentEnter);

    if (agentEnter === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.agentEnter = agentEnter;
  }

  if (body.commitAuthor !== undefined) {
    const commitAuthor = ownPreferenceFromWire("commitAuthor", body.commitAuthor);

    if (commitAuthor === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.commitAuthor = commitAuthor;
  }

  if (body.agentPermissionMode !== undefined) {
    const agentPermissionMode = ownPreferenceFromWire(
      "agentPermissionMode",
      body.agentPermissionMode,
    );

    if (agentPermissionMode === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.agentPermissionMode = agentPermissionMode;
  }

  if (body.workingStyle !== undefined) {
    const workingStyle = ownPreferenceFromWire("workingStyle", body.workingStyle);

    if (workingStyle === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.workingStyle = workingStyle;
  }

  if (body.setupFinished !== undefined) {
    const setupFinished = ownPreferenceFromWire("setupFinished", body.setupFinished);

    if (setupFinished === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.setupFinished = setupFinished;
  }

  if (body.setupPlace !== undefined) {
    const setupPlace = ownPreferenceFromWire("setupPlace", body.setupPlace);

    if (setupPlace === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.setupPlace = setupPlace;
  }

  if (body.soundWhen !== undefined) {
    const soundWhen = ownPreferenceFromWire("soundWhen", body.soundWhen);

    if (soundWhen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.soundWhen = soundWhen;
  }

  if (body.completionSound !== undefined) {
    const completionSound = ownPreferenceFromWire("completionSound", body.completionSound);

    if (completionSound === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.completionSound = completionSound;
  }

  if (body.askSound !== undefined) {
    const askSound = ownPreferenceFromWire("askSound", body.askSound);

    if (askSound === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.askSound = askSound;
  }

  if (body.voice !== undefined) {
    const voice = ownPreferenceFromWire("voice", body.voice);

    if (voice === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.voice = voice;
  }

  if (body.turnNotifications !== undefined) {
    const turnNotifications = ownPreferenceFromWire("turnNotifications", body.turnNotifications);

    if (turnNotifications === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.turnNotifications = turnNotifications;
  }

  if (body.onboardingSurvey !== undefined) {
    const onboardingSurvey = onboardingSurveyFrom(
      ownPreferenceFromWire("onboardingSurvey", body.onboardingSurvey),
    );

    if (onboardingSurvey === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.onboardingSurvey = onboardingSurveyStored(onboardingSurvey);
  }

  if (body.introsSeen !== undefined) {
    const introsSeen = introsSeenUnion(ownPreferenceFromWire("introsSeen", body.introsSeen), "[]");

    if (introsSeen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.introsSeen = introsSeen;
  }

  if (body.tipsSeen !== undefined) {
    const tipsSeen = tipsSeenUnion(ownPreferenceFromWire("tipsSeen", body.tipsSeen), "[]");

    if (tipsSeen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.tipsSeen = tipsSeen;
  }

  if (body.githubWakesOff !== undefined) {
    const githubWakesOff = ownPreferenceFromWire("githubWakesOff", body.githubWakesOff);

    if (githubWakesOff === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.githubWakesOff = githubWakesOff;
  }

  if (body.newAgentServersOff !== undefined) {
    const newAgentServersOff = ownPreferenceFromWire("newAgentServersOff", body.newAgentServersOff);

    if (newAgentServersOff === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.newAgentServersOff = newAgentServersOff;
  }

  if (body.workspaceOrder !== undefined) {
    const workspaceOrder = ownPreferenceFromWire("workspaceOrder", body.workspaceOrder);

    if (workspaceOrder === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.workspaceOrder = workspaceOrder;
  }

  if (body.inbox !== undefined) {
    const inbox = ownPreferenceFromWire("inbox", body.inbox);

    if (inbox === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.inbox = inbox;
  }

  for (const field of DIFF_DISPLAY_FIELDS) {
    if (body[field] === undefined) continue;
    const chosen = ownPreferenceFromWire(field, body[field]);

    if (chosen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    Object.assign(write, { [field]: chosen });
  }

  if (body.agent !== undefined) {
    if (workspaceId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    write.agent = yield* acceptedAgentChoice(seams, userId, workspaceId, body.agent);
  }

  if (body.chaptersModel !== undefined) {
    if (!isChaptersModel(body.chaptersModel)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    write.chaptersModel = body.chaptersModel;
  }

  if (body.experiments !== undefined) {
    const experiments = experimentChoicesFrom(body.experiments);

    if (experiments === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.experiments = experiments;
  }

  if (Object.keys(write).length === 0) {
    return yield* readOwnPreferences(seams, userId, workspaceId);
  }

  if (workspaceId === undefined && accountWideWrite(write) === undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const answeredBefore =
    write.onboardingSurvey === undefined
      ? undefined
      : (yield* hostedStoreOrUnavailable(seams.readPreferences(userId, workspaceId)))?.preferences
          .onboardingSurvey;

  const keptBefore = onboardingSurveyFrom(answeredBefore);

  const row = yield* hostedStoreOrUnavailable(seams.writePreferences(userId, workspaceId, write));
  const answered = onboardingSurveyFrom(write.onboardingSurvey);
  yield* Effect.forEach(
    Object.keys(write).filter(isPreferenceSettingKey),
    (key) =>
      workspaceId !== undefined && isWorkspacePreferenceKey(key)
        ? settleWorkspaceSetupAsks(userId, workspaceId, key)
        : settleSetupAsks(userId, key),
    { discard: true },
  );

  if (write.setupFinished === true) {
    yield* afterResponse("Chiefs of Staff at setup's finish", chiefsOfStaffEnsured(userId));
  }

  if (write.experiments !== undefined) {
    yield* afterResponse("Chief of Staff rounds", chiefOfStaffRoundsArmed(userId));
  }

  if (
    answered !== undefined &&
    onboardingSurveyHasAnswer(answered) &&
    !sameSurvey(keptBefore, answered)
  ) {
    yield* onboardingSurveyAnswered(userId, answered);
  }

  const createdAt = yield* hostedStoreOrUnavailable(seams.readCreatedAt(userId));

  return {
    ...snapshotAnswer(row, yield* snapshotAgent(userId, workspaceId, row), createdAt),
    txid: row.txid,
  };
});
