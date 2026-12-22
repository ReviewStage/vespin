import type { HostDoneAnswerView, MachineChangeParams } from "@repo/features/agent-view";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { machineCommandModeSchema } from "@repo/features/machine-command-wire";
import {
  MACHINES_READ,
  type MachineLine,
  type MachineLiveRow,
  type MachinesLiveAnswer,
  machinesOfLiveRows,
} from "@repo/features/machine-live";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppMachines, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const MACHINE = fieldKind((row: MachineLiveRow) => row.id);

export interface MachinesFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<MachinesLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppMachines) => void;
  readonly held?: HeldKeptStore | undefined;
}

const keptMachineSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  platform: Schema.optionalKey(Schema.Literals(Object.values(DEVICE_PLATFORM))),
  machineId: Schema.optionalKey(Schema.String),
  model: Schema.optionalKey(Schema.String),
  host: Schema.Boolean,
  listening: Schema.Boolean,
  isDefault: Schema.Boolean,
  agentsPaused: Schema.optionalKey(Schema.Literal(true)),
  sharedIn: Schema.Array(Schema.String),
  settings: Schema.optionalKey(
    Schema.Struct({
      commandMode: machineCommandModeSchema,
      computerUse: Schema.optionalKey(Schema.Boolean),
      alwaysAllowedApps: Schema.Array(Schema.String),
    }),
  ),
});

function keptMachines(store: HeldKeptStore): HeldKept<string, readonly MachineLine[]> {
  return keptHeld(store, {
    read: "machines",
    version: 2,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: Schema.Array(keptMachineSchema),
    keptOf: (machines: readonly MachineLine[]) => machines,
    rowsOf: (kept): readonly MachineLine[] => kept,
  });
}

export function heldMachines(
  dependencies: MachinesFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.MACHINES, string>({
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after)
              : Effect.succeed(LIVE_SIGNED_OUT),
          rows: MACHINES_READ.rows,
          part: "machines",
          pool: dependencies.pool,
          kind: MACHINE,
          endsFollow: () => false,
          beside: () => undefined,
          draw: (rows) => machinesOfLiveRows(rows),
        },
        answers,
      ),
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptMachines(dependencies.held),
  });
}

function sharedInAfter(
  row: MachineLiveRow,
  share: NonNullable<MachineChangeParams["share"]>,
): readonly string[] {
  const others = row.sharedIn.filter((each) => each !== share.workspaceId);

  return share.on ? [...others, share.workspaceId] : others;
}

const awaited = (answer: HostDoneAnswerView) =>
  "done" in answer ? { answer, txid: answer.txid } : { refused: answer };

export function machineChange(
  send: (change: MachineChangeParams) => Effect.Effect<HostDoneAnswerView>,
): WriteDeclaration<
  MachineLiveRow,
  FieldChange<MachineLiveRow>,
  MachineChangeParams,
  HostDoneAnswerView
> {
  return {
    kind: MACHINE,
    keys: (change) => [change.id],
    change: (change) => (row) => ({
      ...(change.commandMode === undefined ? undefined : { commandMode: change.commandMode }),
      ...(change.computerUse === undefined ? undefined : { computerUse: change.computerUse }),
      ...(change.runsAgents === undefined ? undefined : { agentsPaused: !change.runsAgents }),
      ...(change.share === undefined ? undefined : { sharedIn: sharedInAfter(row, change.share) }),
      ...(change.removeApp === undefined || row.alwaysAllowedApps === null
        ? undefined
        : { alwaysAllowedApps: row.alwaysAllowedApps.filter((app) => app !== change.removeApp) }),
    }),
    send: (change) => Effect.map(send(change), awaited),
  };
}

export function machineRemove(
  send: (id: string) => Effect.Effect<HostDoneAnswerView>,
): WriteDeclaration<MachineLiveRow, FieldChange<MachineLiveRow>, string, HostDoneAnswerView> {
  return {
    kind: MACHINE,
    keys: (id) => [id],
    change: () => () => ROW_GONE,
    send: (id) => Effect.map(send(id), awaited),
  };
}
