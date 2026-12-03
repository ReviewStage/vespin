/**
 * person-page-reads.ts -- what a person's page holds of the host under Instant surfaces: their machines, and their counts with the first page of their tasks, each kept by the reader, the workspace, and the person.
 *
 * A person's page reads their machines (`WORKSPACE_MACHINES_READ`) and how
 * many tasks and agents of theirs the service counts beside the newest of
 * their tasks (`PERSON_PAGE_READ`). Under Instant surfaces in the page's
 * workspace, each is a held read the host asks for while a window holds it
 * (`heldFetch`), and its last answer is kept on the account's disk
 * (`held-kept.ts`), so a launch draws the page at once while the service is
 * asked again. Note that each is kept under the account that read it as well
 * as the person, so whatever a store holds, one account's answer about a
 * member is never drawn for another; and that a kept answer of another shape
 * reads as nothing kept, so the page waits on the service as it did before.
 */

import { taskSummarySchema } from "@repo/features/task-wire";
import {
  type WorkspaceMachine,
  workspaceMachinesAnswerSchema,
} from "@repo/features/workspace-wire";
import { Data, Schema } from "effect";
import type { AppPersonPage } from "./app-state.js";
import {
  gatedKept,
  type HeldKeeping,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";

/** Whose machines one held read is: a member's, in a workspace. */
export class PersonMachinesKey extends Data.Class<{
  readonly workspaceId: string;
  readonly userId: string;
}> {}

/** Whose page one held read is: a person's, in a workspace. */
export class PersonPageKey extends Data.Class<{
  readonly workspaceId: string;
  readonly personId: string;
}> {}

/** Where a person's reads are kept and gated: the store, Instant surfaces in a workspace, and the account signed in, which each kept answer is filed under. Note that the account is read as an answer is kept or loaded, since a window's hold outlives a sign-in as another. */
interface PersonKeeping {
  readonly store: HeldKeptStore | undefined;
  readonly instantIn: (workspaceId: string) => boolean;
  readonly readerId: () => string | undefined;
}

/** How many people's pages a device keeps each read of, the oldest kept let go first. */
const KEPT_PEOPLE = 20;

const personPageSchema = Schema.Struct({
  counts: Schema.Struct({
    assigned: Schema.Finite,
    created: Schema.Finite,
    agents: Schema.Finite,
  }),
  tasks: Schema.Array(taskSummarySchema),
});

/** Each member's machines last read, kept by the account reading them behind Instant surfaces in their workspace; nothing where the platform keeps no store. */
export function keptPersonMachines({
  store,
  instantIn,
  readerId,
}: PersonKeeping): HeldKeeping<PersonMachinesKey, readonly WorkspaceMachine[]> {
  return gatedKept(
    store === undefined
      ? NOT_STORED
      : keptHeld(store, {
          read: "person-machines",
          version: 1,
          entries: KEPT_PEOPLE,
          keyOf: ({ workspaceId, userId }: PersonMachinesKey) =>
            JSON.stringify([readerId() ?? "", workspaceId, userId]),
          schema: workspaceMachinesAnswerSchema.fields.machines,
          keptOf: (machines: readonly WorkspaceMachine[]) => machines,
          rowsOf: (machines): readonly WorkspaceMachine[] => machines,
        }),
    (key) => instantIn(key.workspaceId),
  );
}

/** Each person's counts and first page of tasks last read, kept by the account reading them behind Instant surfaces in their workspace; nothing where the platform keeps no store. */
export function keptPersonPages({
  store,
  instantIn,
  readerId,
}: PersonKeeping): HeldKeeping<PersonPageKey, AppPersonPage> {
  return gatedKept(
    store === undefined
      ? NOT_STORED
      : keptHeld(store, {
          read: "person-page",
          version: 1,
          entries: KEPT_PEOPLE,
          keyOf: ({ workspaceId, personId }: PersonPageKey) =>
            JSON.stringify([readerId() ?? "", workspaceId, personId]),
          schema: personPageSchema,
          keptOf: (page: AppPersonPage) => page,
          rowsOf: (page): AppPersonPage => page,
        }),
    (key) => instantIn(key.workspaceId),
  );
}
