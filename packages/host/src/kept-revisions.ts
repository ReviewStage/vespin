/**
 * kept-revisions.ts -- the versions of a task's description a reader opened, kept on the account's disk so its version history draws one again at once, and only while the task's history still says it stands as it was read.
 *
 * A version's content is the description after one revision and before it.
 * It is not written once: a save that follows another closely joins its
 * revision, rewriting the content under the same number. So a kept version
 * is named by its revision's number, its last edit's instant, and the name
 * of the task it was formatted under, and is drawn only where the history
 * the reader holds names that very revision at that very instant
 * (`RevisionStanding`), which it does only once the service answered the
 * history this session, so a copy outlives neither a rewrite nor the
 * reader's access to the task. A refusal of the history, the task gone, or
 * its delete lets go of every version kept of it (`forget`).
 *
 * Each task keeps the few versions read latest, the one read last first, in
 * one entry of the account's store (`held-kept.ts`), deleted with the
 * account at sign-out. Note that only the tasks of a workspace with
 * `EXPERIMENT.INSTANT_SURFACES` on read from or keep here (`keeps`), so with
 * it off a version is read exactly as before.
 */

import { descriptionRevisionAnswerSchema } from "@repo/features/task-wire";
import { Effect, Schema } from "effect";
import { type HeldKeptStore, keptHeld } from "./held-kept.js";

/** How many tasks keep their versions, and how many each keeps, the read latest first. */
const KEPT_REVISIONS = { TASKS: 20, EACH: 4 } as const;

/** The most one task's kept versions may come to together, in characters of JSON; the versions read longest ago go first past it. */
const KEPT_REVISIONS_CHARACTERS = 512 * 1024;

type Revision = (typeof descriptionRevisionAnswerSchema.Type)["revision"];

/** A version as it is kept: the revision, its last edit's instant, and the task's name it was formatted under. */
const keptRevisionSchema = Schema.Struct({
  at: Schema.Number,
  name: Schema.String,
  revision: descriptionRevisionAnswerSchema.fields.revision,
});

type KeptRevision = typeof keptRevisionSchema.Type;

const keptRevisionsSchema = Schema.Struct({
  versions: Schema.Array(keptRevisionSchema).check(Schema.isMaxLength(KEPT_REVISIONS.EACH)),
});

type KeptVersions = typeof keptRevisionsSchema.Type;

/**
 * A revision as the history the reader holds names it now: its number, its
 * last edit's instant, and the task's name. Note that a caller names one
 * only while the service answered the history this session, so a revision
 * named from a copy kept from a launch before draws nothing kept.
 */
interface RevisionStanding {
  readonly seq: number;
  readonly at: number;
  readonly name: string;
}

interface KeptRevisions {
  /**
   * The version `seq` of `taskId`: the one kept where `standing` names it
   * at the instant and name it was kept under, else as `served` answers it,
   * kept where `standing` still names it as it did before the read.
   */
  readonly read: (
    taskId: string,
    seq: number,
    standing: () => RevisionStanding | undefined,
    served: Effect.Effect<Revision | undefined>,
  ) => Effect.Effect<Revision | undefined>;
  /** Lets go of every version kept of `taskId`, as a refusal, a delete, or the task gone asks. */
  readonly forget: (taskId: string) => Effect.Effect<void>;
}

/** Whether `kept` is the version `standing` names, as it stands now. */
function keptAs(kept: KeptRevision, standing: RevisionStanding): boolean {
  return (
    kept.revision.seq === standing.seq && kept.at === standing.at && kept.name === standing.name
  );
}

/** `versions` with `version` first in place of any of its revision, the read longest ago let go past the count or the characters. */
function withVersion(versions: readonly KeptRevision[], version: KeptRevision): KeptVersions {
  const others = versions.filter((each) => each.revision.seq !== version.revision.seq);
  const kept = [version, ...others].slice(0, KEPT_REVISIONS.EACH);

  while (kept.length > 1 && JSON.stringify(kept).length > KEPT_REVISIONS_CHARACTERS) kept.pop();

  return { versions: kept };
}

/** The versions kept in `store`, read and kept only for a task `keeps` names. */
export function keptRevisions(
  store: HeldKeptStore,
  keeps: (taskId: string) => boolean,
): KeptRevisions {
  const kept = keptHeld(store, {
    read: "taskRevisions",
    version: 1,
    entries: KEPT_REVISIONS.TASKS,
    characters: KEPT_REVISIONS_CHARACTERS,
    keyOf: (taskId: string) => taskId,
    schema: keptRevisionsSchema,
    keptOf: (versions: KeptVersions) => versions,
    rowsOf: (versions): KeptVersions => versions,
  });

  return {
    read: (taskId, seq, standing, served) =>
      Effect.gen(function* () {
        const asked = keeps(taskId) ? standing() : undefined;

        if (asked === undefined || asked.seq !== seq) return yield* served;
        const versions = (yield* kept.loaded(taskId))?.versions ?? [];
        const found = versions.find((each) => keptAs(each, asked));

        // Note that the standing is read again once the kept copy is loaded, so a refusal heard meanwhile draws nothing of it.
        const now = standing();

        if (found !== undefined && now !== undefined && keptAs(found, now)) return found.revision;
        const revision = yield* served;

        if (revision === undefined || revision.seq !== seq) return revision;
        const standingKept = (yield* kept.loaded(taskId))?.versions ?? [];
        const after = standing();

        // Note that a version is kept only where the history names it as it did before the read, so content a save rewrote meanwhile, or one read as the task was refused, is never kept under a standing it does not answer.
        if (after === undefined || !keptAs({ at: after.at, name: after.name, revision }, asked)) {
          return revision;
        }

        if (keeps(taskId)) {
          yield* kept.keep(
            taskId,
            withVersion(standingKept, { at: asked.at, name: asked.name, revision }),
          );
        }

        return revision;
      }),
    forget: kept.forget,
  };
}
