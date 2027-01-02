import type { MachineAskAnsweredView } from "@repo/features/agent-view";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  MACHINE_ASKS_READ,
  type MachineAskLiveRow,
  type MachineAsksLiveAnswer,
  machineAsksOfLiveRows,
} from "@repo/features/machine-ask-live";
import type { MachineAskAnswerRequest } from "@repo/features/machine-ask-wire";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  NOT_KEPT,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, type Scope } from "effect";
import { type AppMachineAsks, NO_KEYS_HELD } from "./app-state.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead } from "./live-read-follow.js";

const MACHINE_ASK = fieldKind((row: MachineAskLiveRow) => row.id);

export interface MachineAsksFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after: string | undefined,
    sync: string,
  ) => Effect.Effect<MachineAsksLiveAnswer | { readonly failure: string }>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppMachineAsks) => void;
}

export function heldMachineAsks(
  dependencies: MachineAsksFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.MACHINE_ASKS, string>({
    slice: LIVE_READ.MACHINE_ASKS,
    kept: ephemeral(NOT_KEPT.MOMENT),
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after, sync) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after, sync)
              : Effect.succeed(LIVE_SIGNED_OUT),
          rows: MACHINE_ASKS_READ.rows,
          part: "asks",
          pool: dependencies.pool,
          kind: MACHINE_ASK,
          endsFollow: () => false,
          beside: () => undefined,
          draw: (rows) => machineAsksOfLiveRows(rows),
        },
        answers,
      ),
    tell: dependencies.tell,
  });
}

export function machineAskAnswered(
  send: (answer: MachineAskAnswerRequest) => Effect.Effect<MachineAskAnsweredView>,
): WriteDeclaration<
  MachineAskLiveRow,
  FieldChange<MachineAskLiveRow>,
  MachineAskAnswerRequest,
  MachineAskAnsweredView
> {
  return {
    kind: MACHINE_ASK,
    keys: ({ id }) => [id],
    change:
      ({ decision, note }) =>
      () => ({ decision, note: note ?? null }),
    send: (request) =>
      Effect.map(send(request), (answer) =>
        "failure" in answer
          ? { refused: answer }
          : {
              answer,
              txid: undefined,
              taken: () => ({ decision: answer.decision, note: answer.note ?? null }),
            },
      ),
  };
}
