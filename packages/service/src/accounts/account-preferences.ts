import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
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
  type AccountPreferenceField,
  accountPreferencesParts,
  DIFF_DISPLAY_FIELDS,
  experimentChoicesFrom,
  GRADUATED_ACCOUNT_EXPERIMENTS_ON,
  introsSeenAnswered,
  NO_EXPERIMENTS,
  type OnboardingSurvey,
  onboardingSurveyFrom,
  onboardingSurveyHasAnswer,
  onboardingSurveyStored,
  ownPreferenceFromWire,
  seenIdsUnion,
} from "@repo/settings";
import { isPreferenceSettingKey } from "@repo/settings/setting-tiers";
import { isRecord, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import { chiefsOfStaffEnsured } from "../agents/chief-of-staff.js";
import { chiefOfStaffRoundsArmed } from "../agents/chief-of-staff-round-clock.js";
import { markedRunnable, unconnectedProviders } from "../agents/coder-host/agent-runtime-choice.js";
import { accountModelChoices } from "../agents/coder-host/start.js";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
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

const PLAIN_PREFERENCE_FIELDS = [
  "linkOpen",
  "pullRequestOpen",
  "agentEnter",
  "commitAuthor",
  "agentPermissionMode",
  "workingStyle",
  "setupFinished",
  "setupPlace",
  "soundWhen",
  "completionSound",
  "askSound",
  "voice",
  "turnNotifications",
  "githubWakesOff",
  "newAgentServersOff",
  "workspaceOrder",
  "inbox",
  ...DIFF_DISPLAY_FIELDS,
] as const satisfies readonly (AccountPreferenceField & keyof AccountPreferencesWrite)[];

const MERGED_PREFERENCE_FIELDS = [
  "onboardingSurvey",
  "introsSeen",
  "tipsSeen",
] as const satisfies readonly (AccountPreferenceField & keyof AccountPreferencesWrite)[];

type HandledPreferenceField =
  | (typeof PLAIN_PREFERENCE_FIELDS)[number]
  | (typeof MERGED_PREFERENCE_FIELDS)[number];

const HANDLED_PREFERENCE_FIELDS = [
  ...PLAIN_PREFERENCE_FIELDS,
  ...MERGED_PREFERENCE_FIELDS,
] as const satisfies [AccountPreferenceField] extends [HandledPreferenceField]
  ? readonly AccountPreferenceField[]
  : never;

export interface AccountPreferenceSeams {
  readPreferences: (
    db: MemberDatabase,
    workspaceId: string | undefined,
  ) => AccountSeamEffect<AccountPreferencesRow | undefined>;
  homeWorkspaceOf: (userId: string) => AccountSeamEffect<string | undefined>;
  reachesWorkspace: (db: MemberDatabase, workspaceId: string) => AccountSeamEffect<boolean>;
  readCreatedAt: (db: MemberDatabase) => AccountSeamEffect<Date | undefined>;
  accountFastOffer: (
    userId: string,
    workspaceId: string,
  ) => Effect.Effect<AccountFastOffer, TaskStoreFailure, DatabaseServices | ModelCatalog>;
  writePreferences: (
    db: MemberDatabase,
    workspaceId: string | undefined,
    write: AccountPreferencesWrite,
  ) => AccountSeamEffect<AccountPreferencesWritten>;
}

const preferenceWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountPreferenceSeams,
  db: MemberDatabase,
  asked: string | undefined,
) {
  if (asked === undefined) return yield* hostedStoreOrUnavailable(seams.homeWorkspaceOf(db.userId));
  const member = yield* hostedStoreOrUnavailable(seams.reachesWorkspace(db, asked));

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
  db: MemberDatabase,
  workspaceId: string | undefined,
  row: AccountPreferencesRow | undefined,
): Effect.Effect<ModelChoice, never, DatabaseServices | ModelCatalog> =>
  workspaceId === undefined
    ? Effect.succeed(row?.agent ?? AGENT_DEFAULT_CHOICE)
    : accountModelChoices(db.userId, workspaceId).pipe(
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
  db: MemberDatabase,
  workspaceId: string,
  value: UnparsedWireValue,
): Effect.fn.Return<ModelChoice, HostedRefusal, ModelCatalog | DatabaseServices> {
  const read = readModelChoice(value);

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(db.userId));

  if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const fastOffer = yield* hostedStoreOrUnavailable(seams.accountFastOffer(db.userId, workspaceId));

  const catalog = yield* (yield* ModelCatalog).read;

  const row = yield* hostedStoreOrUnavailable(seams.readPreferences(db, workspaceId));

  const cursorPicked = providerModelOf(read.success.model)?.provider === MODEL_PROVIDER.CURSOR;

  const cursorModels = cursorPicked
    ? yield* (yield* CursorModelCatalog).forAccount(db.userId, home)
    : [];

  const listed = withoutPersistent(
    withCursorModels(offeredToAccount(catalog, fastOffer), cursorModels),
  );

  const offered = yield* hostedStoreOrUnavailable(markedRunnable(db.userId, home, listed));
  const validated = validateModelChoice(offered, currentChoiceOf(listed, read.success));

  if (Result.isFailure(validated)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const accepted = validated.success;
  const standing = yield* snapshotAgent(db, workspaceId, row);

  if (accepted.model === standing.model) return accepted;
  const unconnected = yield* hostedStoreOrUnavailable(unconnectedProviders(db.userId, home));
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
  db: MemberDatabase,
  asked: string | undefined,
) {
  const workspaceId = yield* preferenceWorkspace(seams, db, asked);
  const row = yield* hostedStoreOrUnavailable(seams.readPreferences(db, workspaceId));
  const createdAt = yield* hostedStoreOrUnavailable(seams.readCreatedAt(db));

  return snapshotAnswer(row, yield* snapshotAgent(db, workspaceId, row), createdAt);
});

export const writeOwnPreferences = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountPreferenceSeams,
  db: MemberDatabase,
  input: typeof accountPreferencesWriteSchema.Type,
) {
  const workspaceId = yield* preferenceWorkspace(seams, db, input.workspaceId);

  // SAFETY: Request JSON is untrusted boundary data; each part's reader validates it before use.
  const body = input as Readonly<Record<keyof typeof input, UnparsedWireValue>>;

  if (
    body.preferences === undefined &&
    body.showTips === undefined &&
    HANDLED_PREFERENCE_FIELDS.every((field) => body[field] === undefined) &&
    body.agent === undefined &&
    body.chaptersModel === undefined &&
    body.experiments === undefined
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const write: AccountPreferencesWrite = {};

  if (body.preferences !== undefined) {
    if (!isRecord(body.preferences)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.preferences = {};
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
    const introsSeen = seenIdsUnion(ownPreferenceFromWire("introsSeen", body.introsSeen), "[]");

    if (introsSeen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.introsSeen = introsSeen;
  }

  if (body.tipsSeen !== undefined) {
    const tipsSeen = seenIdsUnion(ownPreferenceFromWire("tipsSeen", body.tipsSeen), "[]");

    if (tipsSeen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    write.tipsSeen = tipsSeen;
  }

  for (const field of PLAIN_PREFERENCE_FIELDS) {
    if (body[field] === undefined) continue;
    const chosen = ownPreferenceFromWire(field, body[field]);

    if (chosen === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    Object.assign(write, { [field]: chosen });
  }

  if (body.agent !== undefined) {
    if (workspaceId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    write.agent = yield* acceptedAgentChoice(seams, db, workspaceId, body.agent);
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
    return yield* readOwnPreferences(seams, db, workspaceId);
  }

  if (workspaceId === undefined && accountWideWrite(write) === undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const preferencesBefore =
    write.onboardingSurvey === undefined && write.setupFinished !== true
      ? undefined
      : (yield* hostedStoreOrUnavailable(seams.readPreferences(db, workspaceId)))?.preferences;

  const keptBefore = onboardingSurveyFrom(preferencesBefore?.onboardingSurvey);

  const row = yield* hostedStoreOrUnavailable(seams.writePreferences(db, workspaceId, write));
  const answered = onboardingSurveyFrom(write.onboardingSurvey);
  yield* Effect.forEach(
    Object.keys(write).filter(isPreferenceSettingKey),
    (key) =>
      workspaceId !== undefined && isWorkspacePreferenceKey(key)
        ? settleWorkspaceSetupAsks(db.userId, workspaceId, key)
        : settleSetupAsks(db.userId, key),
    { discard: true },
  );

  if (write.setupFinished === true && preferencesBefore?.setupFinished !== true) {
    yield* recordServerEvent(SERVER_EVENT.ONBOARDING_COMPLETE, { userId: db.userId }, {});
  }

  if (write.setupFinished === true) {
    yield* afterResponse("Chiefs of Staff at setup's finish", chiefsOfStaffEnsured(db.userId));
  }

  if (write.experiments !== undefined) {
    yield* afterResponse("Chief of Staff rounds", chiefOfStaffRoundsArmed(db.userId));
  }

  if (
    answered !== undefined &&
    onboardingSurveyHasAnswer(answered) &&
    !sameSurvey(keptBefore, answered)
  ) {
    yield* onboardingSurveyAnswered(db.userId, answered);
  }

  const createdAt = yield* hostedStoreOrUnavailable(seams.readCreatedAt(db));

  return {
    ...snapshotAnswer(row, yield* snapshotAgent(db, workspaceId, row), createdAt),
    txid: row.txid,
  };
});
