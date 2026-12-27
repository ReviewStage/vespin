import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { renameWorkspace, setWorkspaceLogo } from "@repo/database/models/organization-store";
import { setWorkspaceSlug } from "@repo/database/models/workspace-slug-store";
import {
  WORKSPACE_ROLE,
  WORKSPACE_SLUG_PROBLEM,
  type WorkspaceSlugProblem,
  workspaceSlugProblemOf,
} from "@repo/features/workspace-wire";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Effect } from "effect";
import { SERVER_WORKSPACE_MEMBER_ACTION, workspaceRenamed } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import { workspaceMembersServed } from "../live/reads/workspace-members.js";
import { workspaceAs } from "./workspace-access.js";
import { memberChanged } from "./workspace-member-operations.js";

const SLUG_REFUSAL = {
  [WORKSPACE_SLUG_PROBLEM.MALFORMED]: HOSTED_REFUSAL.WORKSPACE_SLUG_MALFORMED,
  [WORKSPACE_SLUG_PROBLEM.RESERVED]: HOSTED_REFUSAL.WORKSPACE_SLUG_RESERVED,
  [WORKSPACE_SLUG_PROBLEM.TAKEN]: HOSTED_REFUSAL.WORKSPACE_SLUG_TAKEN,
} as const satisfies Record<WorkspaceSlugProblem, HostedRefusal>;

export const workspaceNow = (db: MemberDatabase, workspaceId: string) =>
  Effect.map(workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER), ({ workspace }) => ({
    workspace,
  }));

export const workspaceMembersRead = Effect.fn("web/workspaceMembersRead")(function* (
  db: MemberDatabase,
  workspaceId: string,
) {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return yield* hostedStoreOrUnavailable(
    workspaceMembersServed.read({ userId: db.userId, input: { workspaceId: workspace.id } }),
  );
});

export const workspaceSlugSet = Effect.fn("web/workspaceSlugSet")(function* (
  db: MemberDatabase,
  workspaceId: string,
  slug: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.OWNER);
  const problem = workspaceSlugProblemOf(slug);

  if (problem !== undefined) return yield* Effect.fail(SLUG_REFUSAL[problem]);

  const set = yield* hostedStoreOrUnavailable(
    setWorkspaceSlug(scoped, slug).pipe(
      Effect.as(true),
      Effect.catchTag("WorkspaceSlugTaken", () => Effect.succeed(false)),
    ),
  );

  if (!set) return yield* Effect.fail(SLUG_REFUSAL[WORKSPACE_SLUG_PROBLEM.TAKEN]);
  yield* workspaceRenamed(db.userId, workspaceId);
  yield* settleWorkspaceSetupAsks(db.userId, workspaceId, SETTINGS_SEARCH_ROW.WORKSPACE_SLUG);

  return yield* workspaceNow(db, workspaceId);
});

export const workspaceRename = Effect.fn("web/workspaceRename")(function* (
  db: MemberDatabase,
  workspaceId: string,
  name: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

  if (scoped.workspace.personal === true) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* hostedStoreOrUnavailable(renameWorkspace(scoped, name));
  yield* workspaceRenamed(db.userId, workspaceId);
  yield* memberChanged(db.userId, workspaceId, SERVER_WORKSPACE_MEMBER_ACTION.RENAME);
  yield* settleWorkspaceSetupAsks(db.userId, workspaceId, SETTINGS_SEARCH_ROW.WORKSPACE_RENAME);

  return yield* workspaceNow(db, workspaceId);
});

export const workspacePullRequestFooterSet = Effect.fn("web/workspacePullRequestFooterSet")(
  function* (db: MemberDatabase, workspaceId: string) {
    yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

    return yield* workspaceNow(db, workspaceId);
  },
);

export const workspacePhotoSet = Effect.fn("web/workspacePhotoSet")(function* (
  db: MemberDatabase,
  workspaceId: string,
  photo: string | null,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  yield* hostedStoreOrUnavailable(setWorkspaceLogo(scoped, photo));

  return yield* workspaceNow(db, workspaceId);
});
