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
import { SOUND_CLIP_SLOT } from "@repo/features/sound-clip-wire";
import type {
  TasksWorkspaceSlackBotAnswer,
  TasksWorkspaceSlackBotNotificationsParams,
} from "@repo/features/tasks-view";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppAccountPreferences, type AppHostReads, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type TxWait,
} from "./live-follow.js";

/**
 * account-preferences-follow.ts -- the account's preferences row, held for the signed-in session, followed over the service's held poll into the sync engine's pool by the account, told whole on its app-state slice, and every write to it drawn over it the moment it is asked.
 *
 * Every surface that draws the default agent, the chapters model, the
 * Slack notifications switch, or where New task's Runs on starts reads them
 * from this one row, as the sound
 * player and Settings read the sounds the account keeps of its own, which the host
 * follows from the gate opening until the session ends, so a default chosen
 * on another device draws on every open window within the service's
 * coalesce window. The row is one row of the pool (`@repo/sync`), by the
 * account, and stands there whether or not the account ever stored one: an
 * account that stored none is held as a row of nothing chosen, so a write
 * has a row to draw over before the service makes it.
 *
 * The default, the chapters model, the switch, and a sound's rename or
 * choice are writes the pool draws over the row at once, standing until the read carries the transaction
 * each committed in, and taken back where the service refused them.
 *
 * A read the service did not answer is told unanswered and asked for again
 * after `LIVE_RESTART`, as a follow that stops is; one refused because the
 * session is no longer the account the follow started for ends unsaid, and
 * the next sign-in follows it again.
 */

/** The account's row as the pool holds it: the live row, under the account it is the row of, with the sounds it keeps of its own and which each of its two sounds plays. */
export interface AccountPreferencesPoolRow extends AccountPreferencesLiveRow {
  readonly userId: string;
  readonly sounds: AccountSounds;
}

/** The account's row as the pool holds it, by the account, every write to it a change of its fields. */
const ACCOUNT_PREFERENCES = fieldKind((row: AccountPreferencesPoolRow) => row.userId);

/** An account that keeps no sounds of its own, as a row the read has not answered holds. */
const NO_SOUNDS = accountSoundsOfLiveRows([], []);

/** A change to the account's row. */
type PreferencesChange = FieldChange<AccountPreferencesPoolRow>;

/** A read the service did not answer, as the client and the gate tell it. */
interface PreferencesUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

export interface AccountPreferencesFollowDependencies {
  /** The account's preferences sealed for `userId`, its row inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<AccountPreferencesLiveAnswer | PreferencesUnanswered>;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** The sync engine's pool, which the account's row stands in while it is followed. */
  readonly pool: EntityPool;
  readonly tell: (held: AppAccountPreferences) => void;
  /** What the device keeps of the account's choices across a launch (`keptAccountPreferences`); none keeps nothing past the session. */
  readonly kept?: HeldKept<string, AccountPreferencesLive> | undefined;
}

/** The account's row as the read answered it, or a row of nothing chosen where it answered none. */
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

/**
 * Follows the account's row until let go, each change told through
 * `answers`: the row as the read last answered it, with every write standing
 * drawn over it. Nothing is told before the read first answers, since a
 * write drawn on no row shows nothing of the account.
 */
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

/** The account's choices as the device keeps them across a launch: each as the row holds it, a sound's choice absent where it plays none. */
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

/** The account's choices as the device keeps them. */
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

/** The account's choices as a kept copy lays them back. */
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

/**
 * The account's choices kept in `store` across a launch, the account
 * signed in alone, so a sheet draws the account's own default model, not
 * the models' fallback, before the service answers.
 */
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

/**
 * The lifetime over the account's row (`heldSlice`), keyed by the account,
 * told whole on its slice: as its follow last told it, kept where a later
 * read does not answer, and failed where it never answered; and, where the
 * account keeps it (`kept`), laid from what the device kept before the
 * follow first answers. The host holds it for the signed-in session
 * (`accountReads`), so no window holds it.
 */
export function heldAccountPreferences(
  dependencies: AccountPreferencesFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  /** Each account's choices as the service last answered them, without a write still standing drawn over them. */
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
    // Note that what the device keeps is the service's own answer, never the rows drawn with a write still standing over them, so a write refused, or one a relaunch cut off before its answer, is never laid back as the account's choice.
    kept:
      kept === undefined
        ? undefined
        : {
            loaded: kept.loaded,
            forget: kept.forget,
            keep: (userId) => {
              const answered = confirmed.get(userId);

              return answered === undefined ? Effect.void : kept.keep(userId, answered);
            },
          },
  });
}

/** The account's row a write changes: the account signed in, or none while nobody is. */
function readerRow(readerId: () => string | undefined): readonly string[] {
  const userId = readerId();

  return userId === undefined ? [] : [userId];
}

/** The account's default drawn at once over its row, sent as `send` asks, standing until the read carries the transaction it committed in. */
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

/** Whose API key the account's chapters run on, kept as its chapters model, its provider's model of Haiku's tier, drawn at once over its row, sent as `send` asks, standing until the read carries the transaction it committed in. */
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

/** The account's Slack notifications switch drawn at once over its row, sent as `send` asks, standing until the read carries the transaction it committed in. */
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

/** One of the account's own sounds renamed, drawn at once over its row, sent as `send` asks, standing until the read carries the transaction it committed in. */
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

/**
 * Which of the account's own sounds one of its two sounds plays, drawn at
 * once over its row, sent as `send` asks, standing until the read carries
 * the transaction it committed in. Note that a choice of a sound the row
 * does not list draws nothing, because the service chooses nothing for it.
 */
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
