import { descriptionRevisionAnswerSchema } from "@repo/features/task-wire";
import { Effect, Schema } from "effect";
import { type HeldKeptStore, keptHeld } from "./held-kept.js";

const KEPT_REVISIONS = { TASKS: 20, EACH: 4 } as const;

const KEPT_REVISIONS_CHARACTERS = 512 * 1024;

type Revision = (typeof descriptionRevisionAnswerSchema.Type)["revision"];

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

interface RevisionStanding {
  readonly seq: number;
  readonly at: number;
  readonly name: string;
}

interface KeptRevisions {
  readonly read: (
    taskId: string,
    seq: number,
    standing: () => RevisionStanding | undefined,
    served: Effect.Effect<Revision | undefined>,
  ) => Effect.Effect<Revision | undefined>;
  readonly forget: (taskId: string) => Effect.Effect<void>;
}

function keptAs(kept: KeptRevision, standing: RevisionStanding): boolean {
  return (
    kept.revision.seq === standing.seq && kept.at === standing.at && kept.name === standing.name
  );
}

function withVersion(versions: readonly KeptRevision[], version: KeptRevision): KeptVersions {
  const others = versions.filter((each) => each.revision.seq !== version.revision.seq);
  const kept = [version, ...others].slice(0, KEPT_REVISIONS.EACH);

  while (kept.length > 1 && JSON.stringify(kept).length > KEPT_REVISIONS_CHARACTERS) kept.pop();

  return { versions: kept };
}

export function keptRevisions(
  store: HeldKeptStore,
  reaches: (taskId: string) => boolean,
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
        const asked = reaches(taskId) ? standing() : undefined;

        if (asked === undefined || asked.seq !== seq) return yield* served;
        const versions = (yield* kept.loaded(taskId))?.versions ?? [];
        const found = versions.find((each) => keptAs(each, asked));

        const now = standing();

        if (found !== undefined && now !== undefined && keptAs(found, now)) return found.revision;
        const revision = yield* served;

        if (revision === undefined || revision.seq !== seq) return revision;
        const standingKept = (yield* kept.loaded(taskId))?.versions ?? [];
        const after = standing();

        if (after === undefined || !keptAs({ at: after.at, name: after.name, revision }, asked)) {
          return revision;
        }

        if (reaches(taskId)) {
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
