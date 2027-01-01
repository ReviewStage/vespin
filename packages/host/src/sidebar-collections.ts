import type { TaskCallResult } from "@repo/features";
import { WRITE_UNTAKEN, type WriteUntaken } from "@repo/features/keyed-write";
import type { SidebarRead, SidebarRows } from "@repo/features/sidebar-live";
import type {
  AgentSectionEntry,
  TaskSection,
  TaskSectionEntry,
  TaskSections,
  TaskSectionsWritten,
  TaskSectionWrite,
} from "@repo/features/task-section-wire";
import { applySectionWrite } from "@repo/features/task-section-writes";
import {
  type TasksWriteSectionParams,
  tasksWriteSectionParamsSchema,
} from "@repo/features/tasks-view";
import type { EntityPool, HeldRows, RowKind, WriteDeclaration } from "@repo/sync";
import { Effect, Equal, Order, Schema, type Scope } from "effect";
import { KEPT_LIST } from "./kept-lists.js";
import { confirmationOf, type TxWait } from "./live-follow.js";
import { callKey, TASK_QUEUED_WRITE, untaken, type WriteAnswers } from "./queued-writes.js";

interface SectionsRow extends TaskSections {
  readonly ownerId: string;
}

type SectionsChange = (sections: TaskSections) => TaskSections;

const SECTIONS: RowKind<SectionsRow, SectionsChange> = {
  key: (row) => row.ownerId,
  drawn: (change, row) => {
    if (row === undefined) return undefined;
    const drawn: SectionsRow = { ...change(row), ownerId: row.ownerId };

    return Equal.equals(drawn, row) ? undefined : drawn;
  },
};

function sectionsAfter(writes: readonly TaskSectionWrite[], at: number): SectionsChange {
  return (sections) =>
    writes.reduce<TaskSections>((held, write) => applySectionWrite(held, write, at), sections);
}

const NO_SECTIONS: TaskSections = { sections: [], entries: [], agentEntries: [] };

function sectionsInOrder({ sections, entries, agentEntries }: TaskSections): TaskSections {
  return {
    sections: sections.toSorted(
      (a: TaskSection, b) => a.createdAt - b.createdAt || Order.String(a.id, b.id),
    ),
    entries: entries.toSorted(
      (a: TaskSectionEntry, b) => a.addedAt - b.addedAt || Order.String(a.taskId, b.taskId),
    ),
    agentEntries: agentEntries.toSorted(
      (a: AgentSectionEntry, b) => a.addedAt - b.addedAt || Order.String(a.agentId, b.agentId),
    ),
  };
}

export interface SidebarDependencies {
  readonly pool: EntityPool;
  readonly draw: (read: SidebarRead) => void;
  readonly ownerId: () => string | undefined;
  readonly txWait: () => TxWait | undefined;
}

export interface SidebarCollections {
  readonly answer: (rows: SidebarRows) => Effect.Effect<void>;
  readonly keep: (txid: string | undefined, kept: TaskSections) => Effect.Effect<void>;
}

export function sidebarCollections(
  dependencies: SidebarDependencies,
): Effect.Effect<SidebarCollections, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
    let open = true;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        open = false;
      }),
    );

    const confirmation = () => confirmationOf(dependencies.txWait());

    const redraw = () => Effect.sync(() => drawn());

    const sections: HeldRows<SectionsRow> = yield* pool.stand(SECTIONS, {
      redraw,
      confirmation,
      kept: KEPT_LIST.SIDEBAR_SECTIONS,
    });

    const drawn = () => {
      if (!open) return;
      const [held] = sections.rows();
      dependencies.draw({
        taskSections: held === undefined ? NO_SECTIONS : sectionsInOrder(held),
      });
    };

    if (sections.loaded) drawn();

    const sectionsRows = (answered: TaskSections): readonly SectionsRow[] => {
      const ownerId = dependencies.ownerId();

      if (ownerId === undefined) return [];
      const { sections: kept, entries, agentEntries } = answered;

      return [{ ownerId, sections: kept, entries, agentEntries }];
    };

    return {
      answer: (rows) => Effect.andThen(sections.answer(sectionsRows(rows)), redraw()),
      keep: (txid, kept) => {
        const wait = confirmation();

        if (wait !== undefined && txid !== undefined) return wait(txid);

        return Effect.andThen(sections.answer(sectionsRows(kept)), redraw());
      },
    };
  });
}

type SectionsInput = TasksWriteSectionParams & {
  readonly ownerId: string | undefined;
  readonly at: number;
};

type SidebarWritten = boolean;

export interface SidebarWrites {
  readonly sectionsWritten: WriteDeclaration<
    SectionsRow,
    SectionsChange,
    SectionsInput,
    SidebarWritten
  >;
}

export interface SidebarWriteDependencies {
  readonly gate: () => boolean;
  readonly writeSection: (
    write: TaskSectionWrite,
    key: string | undefined,
  ) => Effect.Effect<TaskCallResult<TaskSectionsWritten, WriteUntaken>>;
  readonly collections: () => SidebarCollections;
}

const REFUSED = { refused: false } as const;

const ANSWERS: WriteAnswers<SidebarWritten> = {
  kept: true,
  refused: false,
};

export function sidebarWrites(dependencies: SidebarWriteDependencies): SidebarWrites {
  const { gate } = dependencies;

  return {
    sectionsWritten: {
      kind: SECTIONS,
      keys: ({ ownerId }) => (ownerId === undefined ? [] : [ownerId]),
      change: ({ writes, at }) => sectionsAfter(writes, at),
      send: ({ writes }, { key }) =>
        gate()
          ? Effect.gen(function* () {
              let kept: TaskSections | undefined;
              let txid: string | undefined;
              let refused = false;

              for (const [call, write] of writes.entries()) {
                const writtenAs = yield* dependencies.writeSection(write, callKey(key, call));

                if (!writtenAs.ok) {
                  if (writtenAs.failure === WRITE_UNTAKEN.UNANSWERED) {
                    return untaken(writtenAs.failure, ANSWERS);
                  }

                  if (writtenAs.failure === WRITE_UNTAKEN.REFUSED) refused = true;
                  continue;
                }

                const { txid: committed, ...sections } = writtenAs.answer;
                kept = sections;
                txid = committed ?? txid;
              }

              const last = kept;

              if (!refused && last !== undefined) {
                return { answer: true, txid, taken: () => last };
              }

              if (!refused) return { answer: true, txid: undefined, settled: true };

              if (last !== undefined) yield* dependencies.collections().keep(txid, last);

              return REFUSED;
            })
          : Effect.succeed(REFUSED),
      queue: {
        name: TASK_QUEUED_WRITE.WRITE_SECTION,
        input: Schema.Struct({
          ...tasksWriteSectionParamsSchema.fields,
          ownerId: Schema.UndefinedOr(Schema.String),
          at: Schema.Number,
        }),
        queued: () => ANSWERS.kept,
      },
    },
  };
}
