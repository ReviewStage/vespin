import {
  type WorkspaceMachine,
  workspaceMachinesAnswerSchema,
} from "@repo/features/workspace-wire";
import { Data, Schema } from "effect";
import type { AppPersonPage } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";

export class PersonMachinesKey extends Data.Class<{
  readonly workspaceId: string;
  readonly userId: string;
}> {}

export class PersonPageKey extends Data.Class<{
  readonly workspaceId: string;
  readonly personId: string;
}> {}

interface PersonKeeping {
  readonly store: HeldKeptStore | undefined;
  readonly readerId: () => string | undefined;
}

const KEPT_PEOPLE = 20;

const personPageSchema = Schema.Struct({
  counts: Schema.Struct({
    assigned: Schema.Finite,
    created: Schema.Finite,
    agents: Schema.Finite,
  }),
});

export function keptPersonMachines({
  store,
  readerId,
}: PersonKeeping): HeldKeeping<PersonMachinesKey, readonly WorkspaceMachine[]> {
  return store === undefined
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
      });
}

export function keptPersonPages({
  store,
  readerId,
}: PersonKeeping): HeldKeeping<PersonPageKey, AppPersonPage> {
  return store === undefined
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
      });
}
