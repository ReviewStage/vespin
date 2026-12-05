import type { HostDoneAnswerView } from "@repo/features/agent-view";
import {
  HOSTS_READ,
  type HostLiveRow,
  type HostsLiveAnswer,
  hostLineSchema,
  hostsOfLiveRows,
  nextHostLapse,
} from "@repo/features/host-live";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppHosts, type AppHostsHeld, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const HOST = fieldKind((row: HostLiveRow) => row.id);

export interface HostsFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<HostsLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppHosts) => void;
  readonly held?: HeldKeptStore | undefined;
}

const keptHostsSchema = Schema.Struct({
  hosts: Schema.Array(hostLineSchema),
  installScriptUrl: Schema.String,
});

function keptHosts(store: HeldKeptStore): HeldKept<string, AppHostsHeld> {
  return keptHeld(store, {
    read: "hosts",
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema: keptHostsSchema,
    keptOf: (held: AppHostsHeld) => held,
    rowsOf: (kept): AppHostsHeld => kept,
  });
}

export function heldHosts(
  dependencies: HostsFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.HOSTS, string>({
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after)
              : Effect.succeed<LiveReadUnanswered>(LIVE_SIGNED_OUT),
          rows: HOSTS_READ.rows,
          part: "hosts",
          pool: dependencies.pool,
          kind: HOST,
          endsFollow: () => false,
          beside: (first) => first.installScriptUrl,
          draw: (rows, installScriptUrl, now) => ({
            hosts: hostsOfLiveRows(rows, now),
            installScriptUrl,
          }),
          edge: nextHostLapse,
        },
        answers,
      ),
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptHosts(dependencies.held),
  });
}

export function hostRemove(
  send: (id: string) => Effect.Effect<HostDoneAnswerView>,
): WriteDeclaration<HostLiveRow, FieldChange<HostLiveRow>, string, HostDoneAnswerView> {
  return {
    kind: HOST,
    keys: (id) => [id],
    change: () => () => ROW_GONE,
    send: (id) =>
      Effect.map(send(id), (answer) =>
        "done" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}
