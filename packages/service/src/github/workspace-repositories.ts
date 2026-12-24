import { type DatabaseServices, inTransaction } from "@repo/database/core/query";
import { noteGitHubRepositories } from "@repo/database/models/github-repositories";
import {
  checkedAppRepositoryIds,
  setAppRepositoriesChecked,
} from "@repo/database/models/workspace-repositories";
import {
  isWorkspaceMember,
  personalWorkspaceOf,
  workspaceOf,
} from "@repo/database/models/workspace-store";
import {
  addWorkspaceTokenRepositories,
  listWorkspaceTokenRepositories,
  removeWorkspaceTokenRepositories,
  type WorkspaceTokenRepositoryRow,
  workspaceTokenRepositoryAdder,
} from "@repo/database/models/workspace-token-repository-store";
import type { GitHubIssueSummary, GitHubPullRequestSummary } from "@repo/features";
import {
  byLastPushed,
  GITHUB_ACCESS,
  type GitHubRepositoriesAnswer,
  type WorkspaceTokenRepositoriesAnswer,
} from "@repo/features/github-repositories-wire";
import type {
  TaskFileAnswer,
  TaskFileRequest,
  TaskSkillsAnswer,
  TaskTreeAnswer,
} from "@repo/features/task-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import type {
  WorkspaceAppRepositoriesRequest,
  WorkspaceTokenRepositoriesRequest,
} from "@repo/features/workspace-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { DateTime, Effect, Option, Result } from "effect";
import type { HttpClient } from "effect/http";
import { workspaceSeedBuildsStarted } from "../agents/host-workspace-seed.js";
import type { GitHubRepository } from "../core.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  repositoryNotReachable,
} from "../http/http-effect.js";
import { readRepositoryFileWindow } from "../tasks/task-file.js";
import { readWorkspaceSkills } from "../tasks/task-skills.js";
import { type RepositoryTreeRead, readRepositoryTree } from "../tasks/task-tree.js";
import {
  GitHubApp,
  type GitHubWorkspaceReadFailure,
  isChecked,
  listedSighting,
  markRefusedToken,
  type WorkspaceListing,
} from "./github-app.js";
import {
  githubReachOrRefusal,
  githubReadOrRefusal,
  logWorkspaceReadFailure,
} from "./github-refusal.js";
import { issueByNumber } from "./issues.js";
import { PullRequestLinkKey, PullRequestLinks } from "./pull-request-links.js";

export type WorkspaceRepositoriesServices =
  | DatabaseServices
  | GitHubApp
  | HttpClient.HttpClient
  | SandboxRegistry;

export interface RepositoryPlace {
  readonly workspaceId: string;
  readonly repository: string;
  readonly member: string;
}

export const memberPlace = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  place: Omit<RepositoryPlace, "member">,
): Effect.fn.Return<RepositoryPlace, HostedRefusal, DatabaseServices> {
  const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, place.workspaceId));

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { workspaceId: place.workspaceId, repository: place.repository, member: userId };
});

function nameKey(fullName: string): string {
  return fullName.toLowerCase();
}

interface PickedRepositories {
  readonly repositories: GitHubRepository[];
  readonly unchecked: GitHubRepository[];
  readonly addable: GitHubRepository[];
}

function pickedRepositories(
  throughApp: readonly GitHubRepository[],
  onToken: readonly GitHubRepository[],
  added: readonly WorkspaceTokenRepositoryRow[],
  checked: ReadonlySet<number>,
): PickedRepositories {
  const checkedApp = throughApp.filter((one) => isChecked(checked, one));
  const uncheckedApp = throughApp.filter((one) => !isChecked(checked, one));
  const listed = new Set(checkedApp.map((one) => nameKey(one.fullName)));
  const ownByName = new Map(onToken.map((one) => [nameKey(one.fullName), one]));

  const addedOnly = added.flatMap((row) => {
    const key = nameKey(row.repository);
    const own = ownByName.get(key);

    return listed.has(key) || own === undefined ? [] : [own];
  });

  for (const one of addedOnly) listed.add(nameKey(one.fullName));

  return {
    repositories: [
      ...checkedApp.map((one) => ({ ...one, access: GITHUB_ACCESS.APP, checked: true })),
      ...addedOnly.map((one) => ({ ...one, access: GITHUB_ACCESS.TOKEN })),
    ].sort(byLastPushed),
    unchecked: uncheckedApp
      .map((one) => ({ ...one, access: GITHUB_ACCESS.APP, checked: false }))
      .sort(byLastPushed),
    addable: onToken
      .flatMap((one) =>
        listed.has(nameKey(one.fullName)) ? [] : [{ ...one, access: GITHUB_ACCESS.TOKEN }],
      )
      .sort(byLastPushed),
  };
}

const listedWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  named: string | undefined,
): Effect.fn.Return<Option.Option<string>, HostedRefusal, DatabaseServices> {
  if (named === undefined) return yield* hostedStoreOrUnavailable(personalWorkspaceOf(userId));
  const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, named));

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return Option.some(named);
});

export const listWorkspaceRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  named: string | undefined,
): Effect.fn.Return<GitHubRepositoriesAnswer, HostedRefusal, WorkspaceRepositoriesServices> {
  const workspace = yield* listedWorkspace(userId, named);
  const read = yield* readGitHubListing(userId, workspace);

  return yield* answeredListing(userId, workspace, read);
});

interface GitHubListingRead {
  readonly listed: Option.Option<WorkspaceListing>;
  readonly installationUrl: string;
  readonly own: Option.Option<readonly GitHubRepository[]>;
}

const readGitHubListing = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspace: Option.Option<string>,
): Effect.fn.Return<GitHubListingRead, HostedRefusal, WorkspaceRepositoriesServices> {
  const app = yield* GitHubApp;

  const [listed, installationUrl, own] = yield* githubReadOrRefusal(
    Effect.all([
      Option.match(workspace, {
        onNone: () => Effect.succeed(Option.none<WorkspaceListing>()),
        onSome: app.workspaceListing,
      }),
      app.installUrl,
      app.memberRepositories(userId),
    ]),
  );

  return { listed, installationUrl, own };
});

const answeredListing = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspace: Option.Option<string>,
  read: GitHubListingRead,
): Effect.fn.Return<GitHubRepositoriesAnswer, HostedRefusal, DatabaseServices> {
  const { listed, installationUrl, own } = read;

  const [added, checked] = Option.isNone(workspace)
    ? [[], new Set<number>()]
    : yield* hostedStoreOrUnavailable(
        Effect.all([
          listWorkspaceTokenRepositories(userId, workspace.value),
          checkedAppRepositoryIds(workspace.value),
        ]),
      );

  return {
    installed: Option.isSome(listed),
    ...pickedRepositories(
      Option.match(listed, { onNone: () => [], onSome: (listing) => listing.repositories }),
      Option.getOrElse(own, () => []),
      added,
      checked,
    ),
    installations: Option.match(listed, {
      onNone: () => [],
      onSome: (listing) => listing.installations,
    }),
    installationUrl,
  };
});

export const workspaceTokenRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<
  WorkspaceTokenRepositoriesAnswer,
  HostedRefusal,
  WorkspaceRepositoriesServices
> {
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, workspaceId));

  if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const rows = yield* hostedStoreOrUnavailable(listWorkspaceTokenRepositories(userId, workspaceId));

  if (rows.length === 0) return { repositories: [] };
  const app = yield* GitHubApp;

  const throughApp = yield* app.workspaceRepositories(workspaceId).pipe(
    Effect.tapError(logWorkspaceReadFailure),
    Effect.catchTag(
      ["GitHubAppNotConfigured", "GitHubUnavailable"],
      () => Effect.succeed(Option.none<readonly GitHubRepository[]>()),
      () => Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
    ),
  );

  const reached = new Set(
    Option.getOrElse(throughApp, () => []).map((one) => nameKey(one.fullName)),
  );

  const manages = managesWorkspace(workspace.value);

  return {
    repositories: rows
      .filter((row) => !reached.has(nameKey(row.repository)))
      .map((row) => ({
        fullName: row.repository,
        addedBy: row.addedByUserId,
        addedAt: row.addedAt,
        removable: manages || row.addedByUserId === userId,
      })),
  };
});

const addTokenRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  repository: string,
): Effect.fn.Return<void, HostedRefusal, WorkspaceRepositoriesServices> {
  const app = yield* GitHubApp;
  const reach = yield* githubReachOrRefusal(app.repositoryReach(workspaceId, repository, userId));

  if (Result.isFailure(reach)) return yield* Effect.fail(repositoryNotReachable(reach.failure));

  if (reach.success.access !== GITHUB_ACCESS.TOKEN) return;
  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    addWorkspaceTokenRepositories(userId, workspaceId, [reach.success.repository.fullName], now),
  );
});

const removeTokenRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  repository: string,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices> {
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, workspaceId));

  if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const adder = yield* hostedStoreOrUnavailable(
    workspaceTokenRepositoryAdder(userId, workspaceId, repository),
  );

  if (Option.isNone(adder)) return;

  if (adder.value !== userId && !managesWorkspace(workspace.value)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  yield* hostedStoreOrUnavailable(
    removeWorkspaceTokenRepositories(userId, workspaceId, [
      { repository, addedByUserId: adder.value },
    ]),
  );
});

export const setWorkspaceTokenRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  change: { readonly workspaceId: string; readonly repository: string; readonly added: boolean },
): Effect.fn.Return<
  WorkspaceTokenRepositoriesAnswer,
  HostedRefusal,
  WorkspaceRepositoriesServices
> {
  const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, change.workspaceId));

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* change.added
    ? addTokenRepository(userId, change.workspaceId, change.repository)
    : removeTokenRepository(userId, change.workspaceId, change.repository);

  yield* workspaceSeedBuildsStarted(change.workspaceId);

  return yield* workspaceTokenRepositories(userId, change.workspaceId);
});

const addableOnToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  named: ReadonlySet<string>,
): Effect.fn.Return<readonly GitHubRepository[], HostedRefusal, WorkspaceRepositoriesServices> {
  if (named.size === 0) return [];
  const { addable = [] } = yield* listWorkspaceRepositories(userId, workspaceId);

  return addable.filter((one) => named.has(nameKey(one.fullName)));
});

const removableOnToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspace: { readonly id: string; readonly manages: boolean },
  named: ReadonlySet<string>,
): Effect.fn.Return<readonly WorkspaceTokenRepositoryRow[], HostedRefusal, DatabaseServices> {
  if (named.size === 0) return [];

  const rows = yield* hostedStoreOrUnavailable(
    listWorkspaceTokenRepositories(userId, workspace.id),
  );

  const leaving = rows.filter((row) => named.has(nameKey(row.repository)));

  if (!workspace.manages && leaving.some((row) => row.addedByUserId !== userId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  return leaving;
});

export const setWorkspaceTokenRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  change: WorkspaceTokenRepositoriesRequest,
): Effect.fn.Return<
  WorkspaceTokenRepositoriesAnswer,
  HostedRefusal,
  WorkspaceRepositoriesServices
> {
  const { workspaceId, repositories, added, alsoRemoved = [] } = change;
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, workspaceId));

  if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const removing = new Set([...(added ? [] : repositories), ...alsoRemoved].map(nameKey));

  const leaving = yield* removableOnToken(
    userId,
    { id: workspaceId, manages: managesWorkspace(workspace.value) },
    removing,
  );

  const adding = yield* addableOnToken(
    userId,
    workspaceId,
    new Set(added ? repositories.map(nameKey) : []),
  );

  const now = yield* DateTime.nowAsDate;

  yield* hostedStoreOrUnavailable(
    Effect.andThen(
      noteGitHubRepositories(adding.flatMap(listedSighting)),
      inTransaction(
        Effect.andThen(
          removeWorkspaceTokenRepositories(userId, workspaceId, leaving),
          addWorkspaceTokenRepositories(
            userId,
            workspaceId,
            adding.map((one) => one.fullName),
            now,
          ),
        ),
      ),
    ),
  );

  yield* workspaceSeedBuildsStarted(workspaceId);

  return yield* workspaceTokenRepositories(userId, workspaceId);
});

export const setWorkspaceAppRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  change: WorkspaceAppRepositoriesRequest,
): Effect.fn.Return<GitHubRepositoriesAnswer, HostedRefusal, WorkspaceRepositoriesServices> {
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, change.workspaceId));

  if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (!managesWorkspace(workspace.value)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  const place = Option.some(change.workspaceId);
  const read = yield* readGitHubListing(userId, place);

  const listedAmong = (repositories: readonly string[]) => {
    const names = new Set(repositories.map(nameKey));

    return Option.match(read.listed, {
      onNone: () => [],
      onSome: (listing) =>
        listing.repositories
          .filter((one) => names.has(nameKey(one.fullName)))
          .flatMap(listedSighting),
    });
  };

  const named = listedAmong(change.repositories);
  const unchecking = listedAmong(change.alsoUnchecked ?? []);

  if (named.length + unchecking.length === 0) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const now = yield* DateTime.nowAsDate;

  yield* hostedStoreOrUnavailable(
    inTransaction(
      Effect.andThen(
        setAppRepositoriesChecked(userId, change.workspaceId, named, change.checked, now),
        setAppRepositoriesChecked(userId, change.workspaceId, unchecking, false, now),
      ),
    ),
  );

  yield* workspaceSeedBuildsStarted(change.workspaceId);

  return yield* answeredListing(userId, place, read);
});

export function setWorkspaceAppRepository(
  userId: string,
  {
    repository,
    ...change
  }: { readonly workspaceId: string; readonly repository: string; readonly checked: boolean },
) {
  return setWorkspaceAppRepositories(userId, { ...change, repositories: [repository] });
}

export const readPlaceFile = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  named: Omit<RepositoryPlace, "member">,
  window: TaskFileRequest,
): Effect.fn.Return<TaskFileAnswer, HostedRefusal, WorkspaceRepositoriesServices> {
  const place = yield* memberPlace(userId, named);

  return yield* readRepositoryFileWindow(place.workspaceId, place.repository, place.member, window);
});

export const readPlaceTree = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  named: Omit<RepositoryPlace, "member">,
  folder: RepositoryTreeRead,
): Effect.fn.Return<TaskTreeAnswer, HostedRefusal, WorkspaceRepositoriesServices> {
  const place = yield* memberPlace(userId, named);

  return yield* readRepositoryTree(place.workspaceId, place.repository, place.member, folder);
});

export const readPlaceSkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  repository: string | null,
  installed: boolean,
): Effect.fn.Return<TaskSkillsAnswer, HostedRefusal, WorkspaceRepositoriesServices> {
  const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId));

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return yield* hostedStoreOrUnavailable(
    readWorkspaceSkills(workspaceId, repository, userId, installed),
  );
});

export const readPlacePullRequest = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  named: Omit<RepositoryPlace, "member">,
  number: number,
): Effect.fn.Return<
  GitHubPullRequestSummary | null,
  HostedRefusal,
  WorkspaceRepositoriesServices | PullRequestLinks
> {
  const place = yield* memberPlace(userId, named);
  const links = yield* PullRequestLinks;

  return yield* links
    .read(new PullRequestLinkKey({ ...place, number }))
    .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));
});

const issueOfPlace = /* @__PURE__ */ Effect.fnUntraced(function* (
  place: RepositoryPlace,
  number: number,
): Effect.fn.Return<
  GitHubIssueSummary | null,
  GitHubWorkspaceReadFailure,
  WorkspaceRepositoriesServices
> {
  const app = yield* GitHubApp;

  const reached = yield* app.repositoryIssueToken(
    place.workspaceId,
    place.repository,
    place.member,
  );

  if (Option.isNone(reached)) return null;

  const found = yield* issueByNumber(reached.value.bearer, place.repository, number).pipe(
    markRefusedToken(reached.value.access),
  );

  return Option.getOrNull(found);
});

export const readPlaceIssue = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  named: Omit<RepositoryPlace, "member">,
  number: number,
): Effect.fn.Return<GitHubIssueSummary | null, HostedRefusal, WorkspaceRepositoriesServices> {
  const place = yield* memberPlace(userId, named);

  return yield* githubReadOrRefusal(issueOfPlace(place, number));
});
