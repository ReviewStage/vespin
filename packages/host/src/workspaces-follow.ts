import { orderedLiveParts } from "@repo/features/live-read";
import { SIDEBAR_READ, type SidebarRows, sidebarRowsOfLive } from "@repo/features/sidebar-live";
import {
  WORKSPACES_READ,
  type WorkspacesLiveAnswer,
  workspacesOf,
} from "@repo/features/workspace-live";
import type { Workspace } from "@repo/features/workspace-wire";
import { type Effect, Stream } from "effect";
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

export function workspacesMoves(
  dependencies: LiveReadDependencies<WorkspacesLiveAnswer>,
  first: FirstRead<WorkspacesLiveAnswer>,
): Stream.Stream<readonly Workspace[], LiveBroken> {
  return decodedLiveRows({ poll: dependencies.poll }, first, WORKSPACES_READ.rows).pipe(
    Stream.map((rows) => workspacesOf(orderedLiveParts(WORKSPACES_READ, rows))),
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
