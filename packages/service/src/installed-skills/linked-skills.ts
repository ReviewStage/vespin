import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  type ClaimedSkillLink,
  claimStaleSkillLinks,
  loseSkillLink,
  refreshSkillLink,
} from "@repo/database/models/installed-skill-store";
import { reachesWorkspace } from "@repo/database/models/workspace-store";
import { skillRefusal } from "@repo/features/installed-skill-check";
import type {
  InstalledSkillDiscoverRequest,
  InstalledSkillLinkRequest,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import { Array as Arr, Duration, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type RepositorySkill,
  readRepositorySkill,
  readRepositorySkills,
} from "../agents/repository-skills.js";
import { GitHubApp, type GitHubRepositoryToken, markRefusedToken } from "../github/github-app.js";
import { githubReachOrRefusal } from "../github/github-refusal.js";
import { readBranchHead } from "../github/repository-file.js";
import { HOSTED_REFUSAL, type HostedRefusal, installedSkillRefused } from "../http/http-effect.js";
import type { MadeSkill } from "./skill-paste-install.js";

export type LinkedSkillServices = DatabaseServices | GitHubApp | HttpClient.HttpClient;

const LINK_READ = {
  STALE_AFTER: Duration.minutes(1),
  TIMEOUT: Duration.seconds(5),
  CONCURRENCY: 8,
} as const;

type GithubSource = Extract<
  MadeSkill["source"],
  { readonly type: typeof INSTALLED_SKILL_SOURCE.GITHUB }
>;

type GithubLink = ClaimedSkillLink & { readonly source: GithubSource };

interface RepositoryHead {
  readonly token: GitHubRepositoryToken;
  readonly sha: string;
}

function readsAs(scope: InstalledSkillScope, userId: string): string | undefined {
  return scope === INSTALLED_SKILL_SCOPE.PERSONAL ? userId : undefined;
}

const repositoryHead = /* @__PURE__ */ Effect.fnUntraced(function* (
  workspaceId: string,
  repository: string,
  member: string | undefined,
) {
  const app = yield* GitHubApp;
  const reached = yield* app.repositoryReadToken(workspaceId, repository, member);

  if (Option.isNone(reached)) return Option.none<RepositoryHead>();
  const token = reached.value;

  const sha = yield* readBranchHead(
    token.bearer,
    token.repository,
    token.repository.defaultBranch,
  ).pipe(markRefusedToken(token.access));

  return sha === undefined ? Option.none<RepositoryHead>() : Option.some({ token, sha });
});

function refusalOf(skill: RepositorySkill) {
  return skillRefusal(skill, [{ path: INSTALLED_SKILL_MAIN_FILE, bytes: skill.bytes }]);
}

function linkedSkill({ token, sha }: RepositoryHead, skill: RepositorySkill) {
  return {
    description: skill.description,
    userInvocable: skill.userInvocable,
    source: {
      type: INSTALLED_SKILL_SOURCE.GITHUB,
      owner: token.repository.owner,
      repo: token.repository.name,
      path: skill.folder,
      ref: token.repository.defaultBranch,
      sha,
      link: INSTALLED_SKILL_LINK.LIVE,
    },
    files: [{ path: INSTALLED_SKILL_MAIN_FILE, bytes: skill.bytes }],
  } as const;
}

const headOrRefusal = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  asked: InstalledSkillDiscoverRequest,
): Effect.fn.Return<RepositoryHead, HostedRefusal, LinkedSkillServices> {
  const head = yield* githubReachOrRefusal(
    repositoryHead(asked.workspaceId, asked.repository, readsAs(asked.scope, userId)),
  );

  if (Option.isNone(head)) return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);

  return head.value;
});

export const discoverRepositorySkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  asked: InstalledSkillDiscoverRequest,
) {
  const { token, sha } = yield* headOrRefusal(userId, asked);

  const skills = yield* githubReachOrRefusal(
    readRepositorySkills(token.bearer, token.repository, sha),
  );

  return {
    repository: token.repository.fullName,
    branch: token.repository.defaultBranch,
    sha,
    skills: skills.map(({ name, description, folder }) => ({ name, description, path: folder })),
  };
});

export const madeFromLinks = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  asked: InstalledSkillLinkRequest,
): Effect.fn.Return<readonly MadeSkill[], HostedRefusal, LinkedSkillServices> {
  const head = yield* headOrRefusal(userId, asked);
  const { bearer, repository } = head.token;

  return yield* Effect.forEach(
    new Set(asked.paths),
    (path) =>
      Effect.gen(function* () {
        const skill = yield* githubReachOrRefusal(
          readRepositorySkill(bearer, repository, head.sha, path),
        );

        const refusal =
          skill === undefined ? INSTALLED_SKILL_REFUSAL.NO_SKILL_FILE : refusalOf(skill);

        if (skill === undefined || refusal !== undefined) {
          return yield* Effect.fail(
            installedSkillRefused(HOSTED_REFUSAL.SKILL_FILES_REFUSED, skill?.name ?? path, refusal),
          );
        }

        return {
          ...linkedSkill(head, skill),
          name: skill.name,
          linkedThrough: asked.workspaceId,
        };
      }),
    { concurrency: LINK_READ.CONCURRENCY },
  );
});

const refreshRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  repository: string,
  links: readonly GithubLink[],
) {
  const member = links[0] === undefined ? undefined : readsAs(links[0].scope, db.userId);

  const head = (yield* reachesWorkspace(db, workspaceId))
    ? yield* repositoryHead(workspaceId, repository, member)
    : Option.none<RepositoryHead>();

  yield* Effect.forEach(
    links,
    (link) =>
      Effect.gen(function* () {
        if (Option.isNone(head)) return yield* loseSkillLink(db, link.id);
        const { token, sha } = head.value;

        if (link.source.link === INSTALLED_SKILL_LINK.LIVE && link.source.sha === sha) return;

        const skill = yield* readRepositorySkill(
          token.bearer,
          token.repository,
          sha,
          link.source.path,
        );

        yield* skill === undefined || refusalOf(skill) !== undefined
          ? loseSkillLink(db, link.id)
          : refreshSkillLink(db, link.id, linkedSkill(head.value, skill));
      }),
    { concurrency: LINK_READ.CONCURRENCY, discard: true },
  );
});

export const refreshLinkedSkills = /* @__PURE__ */ Effect.fn("web/refreshLinkedSkills")(function* (
  db: MemberDatabase,
  workspaceId: string | null,
): Effect.fn.Return<void, never, LinkedSkillServices> {
  const refreshed = Effect.gen(function* () {
    const claimed = yield* claimStaleSkillLinks(db, workspaceId, LINK_READ.STALE_AFTER);

    const links = claimed.flatMap(({ source, ...link }) =>
      source.type === INSTALLED_SKILL_SOURCE.GITHUB ? [{ ...link, source }] : [],
    );

    const byRepository = Arr.groupBy(links, ({ scope, linkOrganizationId, source }) =>
      JSON.stringify([scope, linkOrganizationId, source.owner, source.repo]),
    );

    yield* Effect.forEach(
      Object.values(byRepository),
      (group) => {
        const [first] = group;

        if (first === undefined || first.linkOrganizationId === null) return Effect.void;
        const repository = `${first.source.owner}/${first.source.repo}`;

        return Effect.catch(
          refreshRepository(db, first.linkOrganizationId, repository, group),
          (failure) => Effect.logWarning(`Linked skills kept their last copy: ${failure._tag}`),
        );
      },
      { concurrency: LINK_READ.CONCURRENCY, discard: true },
    );
  });

  yield* refreshed.pipe(
    Effect.timeout(LINK_READ.TIMEOUT),
    Effect.catch((failure) =>
      Effect.logWarning(`Linked skills kept their last copy: ${failure._tag}`),
    ),
  );
});
