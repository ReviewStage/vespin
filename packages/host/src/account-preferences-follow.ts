import {
  ACCOUNT_PREFERENCES_READ,
  type AccountPreferencesLive,
  type AccountPreferencesLiveAnswer,
  type AccountPreferencesLiveRow,
  type AccountSoundChoiceLiveRow,
  type AccountSoundLiveRow,
  type AccountSounds,
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import type {
  AgentDefaultAnswer,
  ChaptersProviderAnswer,
  ChaptersProviderWriteParams,
  SoundAddAnswerView,
  SoundAddParams,
  SoundChoiceAnswerView,
  SoundChoiceParams,
  SoundIdParams,
  SoundRenameParams,
  SoundStateView,
} from "@repo/features/agent-view";
import { agentRunsOnRequestSchema } from "@repo/features/agent-wire";
import {
  CHAPTERS_MODEL,
  CHAPTERS_PICK_LIST,
  chaptersModelOn,
} from "@repo/features/chapters-model-choice";
import type { FailureFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { type ModelChoice, modelChoiceSchema } from "@repo/features/models-wire";
import { SOUND_CLIP_SLOT, type Sound, UNSAVED_SOUND_SHA256 } from "@repo/features/sound-clip-wire";
import type {
  TasksWorkspaceSlackBotAnswer,
  TasksWorkspaceSlackBotNotificationsParams,
} from "@repo/features/tasks-view";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppAccountPreferences, type AppHostReads, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED, turningOf } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type TxWait,
} from "./live-follow.js";

export interface AccountPreferencesPoolRow extends AccountPreferencesLiveRow {
  readonly userId: string;
  readonly sounds: AccountSounds;
}

const ACCOUNT_PREFERENCES = fieldKind((row: AccountPreferencesPoolRow) => row.userId);

const NO_SOUNDS = accountSoundsOfLiveRows([], []);

type PreferencesChange = FieldChange<AccountPreferencesPoolRow>;

interface PreferencesUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

export interface AccountPreferencesFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<AccountPreferencesLiveAnswer | PreferencesUnanswered>;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppAccountPreferences) => void;
  readonly kept?: HeldKept<string, AccountPreferencesLive> | undefined;
}

function poolRowOf(
  userId: string,
  rows: readonly AccountPreferencesLiveRow[],
  sounds: readonly AccountSoundLiveRow[],
  choices: readonly AccountSoundChoiceLiveRow[],
): AccountPreferencesPoolRow {
  const [row] = rows;

  return {
    userId,
    agentModel: row?.agentModel ?? null,
    agentEffort: row?.agentEffort ?? null,
    agentContextWindow: row?.agentContextWindow ?? null,
    chaptersModel: row?.chaptersModel ?? null,
    slackNotifications: row?.slackNotifications ?? null,
    runsOnMachine: row?.runsOnMachine ?? null,
    runsOnDeviceId: row?.runsOnDeviceId ?? null,
    sounds: accountSoundsOfLiveRows(sounds, choices),
  };
}

function followPreferences(
  dependencies: AccountPreferencesFollowDependencies,
  userId: string,
  answers: HeldAnswers<AppHostReads[typeof LIVE_READ.ACCOUNT_PREFERENCES]>,
  confirmed: (preferences: AccountPreferencesLive) => void,
): Effect.Effect<void> {
  const seal = (poll: boolean, after?: string) =>
    dependencies.gate()
      ? dependencies.seal(userId, poll, after)
      : Effect.succeed<PreferencesUnanswered>(LIVE_SIGNED_OUT);

  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const first = yield* seal(false);

      if ("failure" in first) {
        if (first.failure === LIVE_SIGNED_OUT.failure) return false;
        answers.unanswered(first.cause);

        return true;
      }

      let wait: TxWait | undefined;
      let answered = false;

      const drawn: Effect.Effect<void> = Effect.sync(() => {
        if (!answered) return;
        const rows = row.rows();
        const [held] = rows;
        answers.answered(accountPreferencesOfLiveRows(rows, held?.sounds ?? NO_SOUNDS));
      });

      const row: HeldRows<AccountPreferencesPoolRow> = yield* dependencies.pool.stand(
        ACCOUNT_PREFERENCES,
        {
          kept: ephemeral(NOT_KEPT.HOLDER),
          redraw: () => drawn,
          confirmation: () => {
            const handed = wait;

            return handed === undefined ? undefined : (txid) => confirmWrite(handed, txid);
          },
        },
      );

      const gone = yield* followTakingRows(
        {
          poll: (after) =>
            Effect.map(seal(true, after), (read) =>
              "failure" in read
                ? { failure: read.failure, gone: read.failure === LIVE_SIGNED_OUT.failure }
                : read,
            ),
          onTxWait: (handed) => {
            wait = handed;
          },
        },
        first,
        ACCOUNT_PREFERENCES_READ.rows,
        (rows) =>
          Effect.andThen(
            Effect.andThen(
              Effect.sync(() =>
                confirmed(
                  accountPreferencesOfLiveRows(
                    rows.preferences,
                    accountSoundsOfLiveRows(rows.sounds, rows.soundChoices),
                  ),
                ),
              ),
              row.answer([poolRowOf(userId, rows.preferences, rows.sounds, rows.soundChoices)]),
            ),
            Effect.suspend(() => {
              answered = true;

              return drawn;
            }),
          ),
      ).pipe(
        Effect.as(false),
        Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
      );

      return !gone;
    }),
  );

  return restarting(attempt);
}

const keptPreferencesSchema = Schema.Struct({
  agent: Schema.optionalKey(modelChoiceSchema),
  chaptersModel: Schema.Literals(CHAPTERS_PICK_LIST),
  slackNotifications: Schema.Boolean,
  sounds: Schema.Struct({
    list: Schema.Array(
      Schema.Struct({ id: Schema.String, name: Schema.String, sha256: Schema.String }),
    ),
    finish: Schema.optionalKey(Schema.String),
    ask: Schema.optionalKey(Schema.String),
  }),
  runsOn: Schema.optionalKey(agentRunsOnRequestSchema),
});

type KeptPreferences = typeof keptPreferencesSchema.Type;

function keptPreferencesOf(held: AccountPreferencesLive): KeptPreferences {
  const { finish, ask } = held.sounds.choices;

  return {
    ...(held.agent === undefined ? undefined : { agent: held.agent }),
    chaptersModel: held.chaptersModel,
    slackNotifications: held.slackNotifications,
    sounds: {
      list: held.sounds.list,
      ...(finish === undefined ? undefined : { finish }),
      ...(ask === undefined ? undefined : { ask }),
    },
    ...(held.runsOn === undefined ? undefined : { runsOn: held.runsOn }),
  };
}

function preferencesOfKept(kept: KeptPreferences): AccountPreferencesLive {
  return {
    agent: kept.agent,
    chaptersModel: kept.chaptersModel,
    slackNotifications: kept.slackNotifications,
    sounds: {
      list: kept.sounds.list,
      choices: {
        [SOUND_CLIP_SLOT.FINISH]: kept.sounds.finish,
        [SOUND_CLIP_SLOT.ASK]: kept.sounds.ask,
      },
    },
    runsOn: kept.runsOn,
  };
}

export function keptAccountPreferences(
  store: HeldKeptStore,
): HeldKept<string, AccountPreferencesLive> {
  return keptHeld(store, {
    read: "accountPreferences",
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: keptPreferencesSchema,
    keptOf: keptPreferencesOf,
    rowsOf: preferencesOfKept,
  });
}

export function heldAccountPreferences(
  dependencies: AccountPreferencesFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  const confirmed = new Map<string, AccountPreferencesLive>();
  const kept = dependencies.kept;

  return heldSlice<typeof LIVE_READ.ACCOUNT_PREFERENCES, string>({
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followPreferences(dependencies, userId, answers, (preferences) =>
        confirmed.set(userId, preferences),
      ),
    tell: dependencies.tell,
    kept:
      kept === undefined
        ? NOT_STORED
        : {
            loaded: kept.loaded,
            forget: kept.forget,
            ...turningOf(kept),
            keep: (userId) => {
              const answered = confirmed.get(userId);

              return answered === undefined ? Effect.void : kept.keep(userId, answered);
            },
          },
  });
}

function readerRow(readerId: () => string | undefined): readonly string[] {
  const userId = readerId();

  return userId === undefined ? [] : [userId];
}

export function agentDefaultWritten(
  send: (choice: ModelChoice) => Effect.Effect<AgentDefaultAnswer>,
  readerId: () => string | undefined,
): WriteDeclaration<AccountPreferencesPoolRow, PreferencesChange, ModelChoice, AgentDefaultAnswer> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change: (choice) => () => ({
      agentModel: choice.model,
      agentEffort: choice.effort,
      agentContextWindow: choice.contextWindow ?? null,
    }),
    send: (choice) =>
      Effect.map(send(choice), (answer) =>
        "choice" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

export function chaptersProviderWritten(
  send: (
    provider: ChaptersProviderWriteParams["provider"],
  ) => Effect.Effect<ChaptersProviderAnswer>,
  readerId: () => string | undefined,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  ChaptersProviderWriteParams,
  ChaptersProviderAnswer
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change: (write) => () => ({
      chaptersModel: chaptersModelOn(write.provider, CHAPTERS_MODEL.HAIKU),
    }),
    send: (write) =>
      Effect.map(send(write.provider), (answer) =>
        "provider" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

export function slackNotificationsWritten(
  send: (
    write: TasksWorkspaceSlackBotNotificationsParams,
  ) => Effect.Effect<TasksWorkspaceSlackBotAnswer>,
  readerId: () => string | undefined,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  TasksWorkspaceSlackBotNotificationsParams,
  TasksWorkspaceSlackBotAnswer
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change: (write) => () => ({ slackNotifications: write.notifications }),
    send: (write) =>
      Effect.map(send(write), (answer) =>
        "slackBot" in answer ? { answer, txid: answer.slackBot.txid } : { refused: answer },
      ),
  };
}

export function soundRenamed(
  send: (rename: SoundRenameParams) => Effect.Effect<SoundStateView>,
  readerId: () => string | undefined,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  SoundRenameParams,
  SoundStateView
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change:
      ({ id, name }) =>
      ({ sounds }) => ({
        sounds: {
          ...sounds,
          list: sounds.list.map((sound) => (sound.id === id ? { ...sound, name } : sound)),
        },
      }),
    send: (rename) =>
      Effect.map(send(rename), (answer) =>
        "sound" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

export function soundChosen(
  send: (choice: SoundChoiceParams) => Effect.Effect<SoundChoiceAnswerView>,
  readerId: () => string | undefined,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  SoundChoiceParams,
  SoundChoiceAnswerView
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change:
      ({ slot, id }) =>
      ({ sounds }) =>
        id !== null && !sounds.list.some((sound) => sound.id === id)
          ? {}
          : { sounds: { ...sounds, choices: { ...sounds.choices, [slot]: id ?? undefined } } },
    send: (choice) =>
      Effect.map(send(choice), (answer) =>
        "slot" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

/** A sound added as the pool holds it: what was asked, and the id it is drawn under until the service names its own. */
export interface SoundAdding {
  readonly add: SoundAddParams;
  readonly drawnId: string;
}

/** `sounds` with `sound` among them where it is not yet, playing in `slot` where one is named. */
function soundWith(
  sounds: AccountSounds,
  sound: Sound,
  slot: SoundAddParams["slot"],
): AccountSounds {
  return {
    list: sounds.list.some((each) => each.id === sound.id) ? sounds.list : [...sounds.list, sound],
    choices: slot === undefined ? sounds.choices : { ...sounds.choices, [slot]: sound.id },
  };
}

/** `sounds` without the sound `id`, in their list and in any slot that played it. */
function soundWithout(sounds: AccountSounds, id: string): AccountSounds {
  const kept = (chosen: string | undefined) => (chosen === id ? undefined : chosen);

  return {
    list: sounds.list.filter((each) => each.id !== id),
    choices: {
      [SOUND_CLIP_SLOT.FINISH]: kept(sounds.choices[SOUND_CLIP_SLOT.FINISH]),
      [SOUND_CLIP_SLOT.ASK]: kept(sounds.choices[SOUND_CLIP_SLOT.ASK]),
    },
  };
}

/**
 * A sound added, in the list at once under an id the host mints, and
 * playing in the slot the press named, as the service plays it. An add
 * answers no transaction, so once the service answers, the sound it kept
 * is taken in the drawn one's place until the read carries it. Its hash is
 * unknown until then (`UNSAVED_SOUND_SHA256`), so nothing names it by its
 * minted id or finds its clip by its hash while it is drawn.
 */
export function soundAdded(
  send: (add: SoundAddParams) => Effect.Effect<SoundAddAnswerView>,
  readerId: () => string | undefined,
): WriteDeclaration<AccountPreferencesPoolRow, PreferencesChange, SoundAdding, SoundAddAnswerView> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change:
      ({ add, drawnId }) =>
      ({ sounds }) => ({
        sounds: soundWith(
          sounds,
          { id: drawnId, name: add.name, sha256: UNSAVED_SOUND_SHA256 },
          add.slot,
        ),
      }),
    send: ({ add }) =>
      Effect.map(send(add), (answer) =>
        "sound" in answer
          ? {
              answer,
              txid: undefined,
              taken: ({ sounds }: AccountPreferencesPoolRow) => ({
                sounds: soundWith(sounds, answer.sound, add.slot),
              }),
            }
          : { refused: answer },
      ),
  };
}

/** A sound removed, gone from the list and from any slot that played it at once, as the service lets it go. */
export function soundRemoved(
  send: (removal: SoundIdParams) => Effect.Effect<SoundStateView>,
  readerId: () => string | undefined,
): WriteDeclaration<AccountPreferencesPoolRow, PreferencesChange, SoundIdParams, SoundStateView> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: () => readerRow(readerId),
    change:
      ({ id }) =>
      ({ sounds }) => ({ sounds: soundWithout(sounds, id) }),
    send: (removal) =>
      Effect.map(send(removal), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: undefined },
      ),
  };
}
