import { renameWorkspace, setWorkspaceLogo } from "@repo/database/models/organization-store";
import {
  setWorkspacePersistentReasoning,
  setWorkspacePullRequestFooter,
} from "@repo/database/models/workspace-preference-store";
import { setWorkspaceSlug } from "@repo/database/models/workspace-slug-store";
import {
  WORKSPACE_SLUG_PROBLEM,
  type WorkspaceSlugProblem,
  workspaceSlugProblemOf,
} from "@repo/features/workspace-wire";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Clock, Effect } from "effect";
import { SERVER_WORKSPACE_MEMBER_ACTION, workspaceRenamed } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import { answeredWorkspace, managedWorkspace, ownedWorkspace } from "./workspace-access.js";
import { memberChanged } from "./workspace-member-operations.js";
import { listFormerMembers, listMembers } from "./workspace-members.js";

const SLUG_REFUSAL = {
  [WORKSPACE_SLUG_PROBLEM.MALFORMED]: HOSTED_REFUSAL.WORKSPACE_SLUG_MALFORMED,
  [WORKSPACE_SLUG_PROBLEM.RESERVED]: HOSTED_REFUSAL.WORKSPACE_SLUG_RESERVED,
  [WORKSPACE_SLUG_PROBLEM.TAKEN]: HOSTED_REFUSAL.WORKSPACE_SLUG_TAKEN,
} as const satisfies Record<WorkspaceSlugProblem, HostedRefusal>;

export const workspaceMembersRead = Effect.fn("web/workspaceMembersRead")(function* (
  userId: string,
  workspaceId: string,
) {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const members = yield* hostedStoreOrUnavailable(listMembers(workspace.id));
  const former = yield* hostedStoreOrUnavailable(listFormerMembers(workspace.id));

  return former.length === 0 ? { members } : { members, former };
});

export const workspaceSlugSet = Effect.fn("web/workspaceSlugSet")(function* (
  userId: string,
  workspaceId: string,
  slug: string,
) {
  const workspace = yield* ownedWorkspace(userId, workspaceId);
  const problem = workspaceSlugProblemOf(slug);

  if (problem !== undefined) return yield* Effect.fail(SLUG_REFUSAL[problem]);

  const set = yield* hostedStoreOrUnavailable(
    setWorkspaceSlug(workspace.id, slug).pipe(
      Effect.as(true),
      Effect.catchTag("WorkspaceSlugTaken", () => Effect.succeed(false)),
    ),
  );

  if (!set) return yield* Effect.fail(SLUG_REFUSAL[WORKSPACE_SLUG_PROBLEM.TAKEN]);
  yield* settleWorkspaceSetupAsks(userId, workspace.id, SETTINGS_SEARCH_ROW.WORKSPACE_SLUG);

  return { workspace: yield* answeredWorkspace(userId, workspace.id) };
});

export const workspaceRename = Effect.fn("web/workspaceRename")(function* (
  userId: string,
  workspaceId: string,
  name: string,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);

  if (workspace.personal === true) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* hostedStoreOrUnavailable(renameWorkspace(workspace.id, name));
  yield* workspaceRenamed(userId, workspace.id);
  yield* memberChanged(userId, workspace.id, SERVER_WORKSPACE_MEMBER_ACTION.RENAME);
  yield* settleWorkspaceSetupAsks(userId, workspace.id, SETTINGS_SEARCH_ROW.WORKSPACE_RENAME);

  return { workspace: yield* answeredWorkspace(userId, workspace.id) };
});

export const workspacePullRequestFooterSet = Effect.fn("web/workspacePullRequestFooterSet")(
  function* (userId: string, workspaceId: string, on: boolean) {
    const workspace = yield* managedWorkspace(userId, workspaceId);
    const now = new Date(yield* Clock.currentTimeMillis);
    yield* hostedStoreOrUnavailable(
      setWorkspacePullRequestFooter({ organizationId: workspace.id, on, changedBy: userId, now }),
    );
    yield* settleWorkspaceSetupAsks(
      userId,
      workspace.id,
      SETTINGS_SEARCH_ROW.WORKSPACE_PULL_REQUESTS,
    );

    return { workspace: yield* answeredWorkspace(userId, workspace.id) };
  },
);

export const workspacePersistentReasoningSet = Effect.fn("web/workspacePersistentReasoningSet")(
  function* (userId: string, workspaceId: string, on: boolean) {
    const workspace = yield* answeredWorkspace(userId, workspaceId);
    const now = new Date(yield* Clock.currentTimeMillis);
    yield* hostedStoreOrUnavailable(
      setWorkspacePersistentReasoning({ organizationId: workspace.id, on, changedBy: userId, now }),
    );

    return { workspace: yield* answeredWorkspace(userId, workspace.id) };
  },
);

export const workspacePhotoSet = Effect.fn("web/workspacePhotoSet")(function* (
  userId: string,
  workspaceId: string,
  photo: string | null,
) {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  yield* hostedStoreOrUnavailable(setWorkspaceLogo(workspace.id, photo));

  return { workspace: yield* answeredWorkspace(userId, workspace.id) };
});
