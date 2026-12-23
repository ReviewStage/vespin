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
import {
  declaredWrite,
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type WriteDeclaration,
} from "@repo/sync";
import { Data, Effect, Schema, type Scope, Stream } from "effect";
import { type AppAccountPreferences, type AppHostReads, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type TxWait,
} from "./live-follow.js";

export interface AccountPreferencesPoolRow extends AccountPreferencesLiveRow {
  readonly workspaceId: string;
  readonly sounds: AccountSounds;
}

export class AccountPreferencesKey extends Data.Class<{
  readonly userId: string;
  readonly workspaceId: string;
}> {}

const ACCOUNT_PREFERENCES = fieldKind((row: AccountPreferencesPoolRow) => row.workspaceId);

const KEPT_WORKSPACES = 8;

const NO_SOUNDS = accountSoundsOfLiveRows([], []);

type PreferencesChange = FieldChange<AccountPreferencesPoolRow>;

interface PreferencesUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

export interface AccountPreferencesFollowDependencies {
  readonly seal: (
    key: AccountPreferencesKey,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<AccountPreferencesLiveAnswer | PreferencesUnanswered>;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppAccountPreferences) => void;
  readonly kept?: HeldKept<AccountPreferencesKey, AccountPreferencesLive> | undefined;
  readonly storedMoved?: Effect.Effect<void> | undefined;
}

function poolRowOf(
  workspaceId: string,
  rows: readonly AccountPreferencesLiveRow[],
  sounds: readonly AccountSoundLiveRow[],
  choices: readonly AccountSoundChoiceLiveRow[],
): AccountPreferencesPoolRow {
  const [row] = rows;

  return {
    workspaceId,
    agentModel: row?.agentModel ?? null,
    agentEffort: row?.agentEffort ?? null,
    agentContextWindow: row?.agentContextWindow ?? null,
    chaptersModel: row?.chaptersModel ?? null,
    runsOnMachine: row?.runsOnMachine ?? null,
    runsOnDeviceId: row?.runsOnDeviceId ?? null,
    sounds: accountSoundsOfLiveRows(sounds, choices),
  };
}

function followPreferences(
  dependencies: AccountPreferencesFollowDependencies,
  key: AccountPreferencesKey,
  answers: HeldAnswers<AppHostReads[typeof LIVE_READ.ACCOUNT_PREFERENCES]>,
  confirmed: (preferences: AccountPreferencesLive) => void,
): Effect.Effect<void> {
  let storedDigest: string | undefined;

  const storedTaken = (rows: readonly AccountPreferencesLiveRow[]) =>
    Effect.suspend(() => {
      const next = rows[0]?.storedDigest;
      const moved = next !== undefined && next !== storedDigest;
      storedDigest = next ?? storedDigest;

      return moved ? (dependencies.storedMoved ?? Effect.void) : Effect.void;
    });

  const seal = (poll: boolean, after?: string) =>
    dependencies.gate()
      ? dependencies.seal(key, poll, after)
      : Effect.succeed<PreferencesUnanswered>(LIVE_SIGNED_OUT);

  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const first = yield* firstRead(seal(false));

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
              row.answer([
                poolRowOf(key.workspaceId, rows.preferences, rows.sounds, rows.soundChoices),
              ]),
            ),
            Effect.andThen(storedTaken(rows.preferences), () => {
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
): HeldKept<AccountPreferencesKey, AccountPreferencesLive> {
  return keptHeld(store, {
    read: "accountPreferences",
    version: 2,
    entries: KEPT_WORKSPACES,
    keyOf: (key: AccountPreferencesKey) => key.workspaceId,
    schema: keptPreferencesSchema,
    keptOf: keptPreferencesOf,
    rowsOf: preferencesOfKept,
  });
}

export function heldAccountPreferences(
  dependencies: AccountPreferencesFollowDependencies,
): Effect.Effect<HeldSlice<AccountPreferencesKey>, never, Scope.Scope> {
  const confirmed = new Map<string, Map<string, AccountPreferencesLive>>();
  const kept = dependencies.kept;

  return heldSlice<typeof LIVE_READ.ACCOUNT_PREFERENCES, AccountPreferencesKey>({
    empty: NO_KEYS_HELD,
    path: (key) => [key.userId, key.workspaceId],
    gate: dependencies.gate,
    follow: (key, answers) =>
      followPreferences(dependencies, key, answers, (preferences) => {
        const ofUser = confirmed.get(key.userId) ?? new Map<string, AccountPreferencesLive>();
        ofUser.set(key.workspaceId, preferences);
        confirmed.set(key.userId, ofUser);
      }),
    tell: dependencies.tell,
    kept:
      kept === undefined
        ? NOT_STORED
        : {
            loaded: kept.loaded,
            forget: kept.forget,
            keep: (key) => {
              const answered = confirmed.get(key.userId)?.get(key.workspaceId);

              return answered === undefined ? Effect.void : kept.keep(key, answered);
            },
          },
  });
}

export interface PreferenceRows {
  readonly shown: () => readonly string[];
  readonly held: () => readonly string[];
}

export function holdToldPreferences(
  preferences: Pick<HeldSlice<AccountPreferencesKey>, "hold">,
  rows: PreferenceRows,
  moved: Effect.Effect<Stream.Stream<void>, never, Scope.Scope> | undefined,
  userId: string,
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      const holding = new Set<string>();

      const holdTold = Effect.suspend(() =>
        Effect.forEach(
          rows.held().filter((workspaceId) => !holding.has(workspaceId)),
          (workspaceId) => {
            holding.add(workspaceId);

            return preferences.hold(new AccountPreferencesKey({ userId, workspaceId }));
          },
          { discard: true },
        ),
      );

      const moves = moved === undefined ? Stream.empty : yield* moved;
      yield* holdTold;
      yield* Stream.runForEach(moves, () => holdTold);

      yield* Effect.never;
    }),
  );
}

interface AgentDefaultWrite {
  readonly choice: ModelChoice;
  readonly workspaceId: string | undefined;
}

function agentDefaultWritten(
  send: (write: AgentDefaultWrite) => Effect.Effect<AgentDefaultAnswer>,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  AgentDefaultWrite,
  AgentDefaultAnswer
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: ({ workspaceId }) => (workspaceId === undefined ? [] : [workspaceId]),
    change:
      ({ choice }) =>
      () => ({
        agentModel: choice.model,
        agentEffort: choice.effort,
        agentContextWindow: choice.contextWindow ?? null,
      }),
    send: (write) =>
      Effect.map(send(write), (answer) =>
        "choice" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

export function agentDefaultWrite(
  pool: EntityPool,
  shown: () => Effect.Effect<string | undefined>,
  send: (write: AgentDefaultWrite) => Effect.Effect<AgentDefaultAnswer>,
) {
  return declaredWrite(pool, agentDefaultWritten(send), {
    read: (choice: ModelChoice) => Effect.map(shown(), (workspaceId) => ({ choice, workspaceId })),
  });
}

export function chaptersProviderWritten(
  send: (
    provider: ChaptersProviderWriteParams["provider"],
  ) => Effect.Effect<ChaptersProviderAnswer>,
  rows: PreferenceRows,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  ChaptersProviderWriteParams,
  ChaptersProviderAnswer
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: rows.held,
    change: (write) => () => ({
      chaptersModel: chaptersModelOn(write.provider, CHAPTERS_MODEL.HAIKU),
    }),
    send: (write) =>
      Effect.map(send(write.provider), (answer) =>
        "provider" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

export function soundRenamed(
  send: (rename: SoundRenameParams) => Effect.Effect<SoundStateView>,
  rows: PreferenceRows,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  SoundRenameParams,
  SoundStateView
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: rows.held,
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
  rows: PreferenceRows,
): WriteDeclaration<
  AccountPreferencesPoolRow,
  PreferencesChange,
  SoundChoiceParams,
  SoundChoiceAnswerView
> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: rows.held,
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

export interface SoundAdding {
  readonly add: SoundAddParams;
  readonly drawnId: string;
}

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

export function soundAdded(
  send: (add: SoundAddParams) => Effect.Effect<SoundAddAnswerView>,
  rows: PreferenceRows,
): WriteDeclaration<AccountPreferencesPoolRow, PreferencesChange, SoundAdding, SoundAddAnswerView> {
  return {
    kind: ACCOUNT_PREFERENCES,
    keys: rows.held,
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
