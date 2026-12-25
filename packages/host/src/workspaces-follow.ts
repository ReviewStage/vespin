import { orderedLiveParts } from "@repo/features/live-read";
import { SIDEBAR_READ, type SidebarRows, sidebarRowsOfLive } from "@repo/features/sidebar-live";
import {
  WORKSPACES_READ,
  type WorkspacesLiveAnswer,
  workspacesOf,
} from "@repo/features/workspace-live";
import type { Workspace } from "@repo/features/workspace-wire";
import { type Effect, type Schema, Stream } from "effect";
import {
  decodedLiveRows,
  type FirstRead,
  followTakingRows,
  type LiveBroken,
  type LiveFailure,
  type LiveFollowDependencies,
  type SealedRead,
} from "./live-follow.js";

type Sealed<Answer> = Answer | LiveFailure;

export interface LiveReadDependencies<Answer> {
  readonly poll: (after: string | undefined) => Effect.Effect<Sealed<Answer>>;
}

function liveMoves<Part extends string, Rows, Built>(
  dependencies: LiveReadDependencies<SealedRead<Part>>,
  first: FirstRead<SealedRead<Part>>,
  schema: Schema.Decoder<Rows>,
  build: (rows: Rows) => Built,
): Stream.Stream<Built, LiveBroken> {
  return decodedLiveRows({ poll: dependencies.poll }, first, schema).pipe(Stream.map(build));
}

export function workspacesMoves(
  dependencies: LiveReadDependencies<WorkspacesLiveAnswer>,
  first: FirstRead<WorkspacesLiveAnswer>,
): Stream.Stream<readonly Workspace[], LiveBroken> {
  return liveMoves(dependencies, first, WORKSPACES_READ.rows, (rows) =>
    workspacesOf(orderedLiveParts(WORKSPACES_READ, rows)),
  );
}

type SidebarPart = "sections" | "entries" | "agentEntries" | "pins";

export function followSidebarRows(
  dependencies: LiveFollowDependencies<SidebarPart>,
  first: FirstRead<SealedRead<SidebarPart>>,
  take: (rows: SidebarRows) => Effect.Effect<void>,
): Effect.Effect<void, LiveBroken> {
  return followTakingRows(dependencies, first, SIDEBAR_READ.rows, (rows) =>
    take(sidebarRowsOfLive(rows)),
  );
}
