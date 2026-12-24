import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { GITHUB_INSTALLATION_STATUS } from "@repo/database/github-installation-vocabulary";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  hasRepository,
  settleAgentAuthor,
  type WithRepository,
} from "@repo/database/models/agent-store";
import { readAgentOriginsUngated, type SubjectOrigin } from "@repo/database/models/origins";
import type { ConversationTarget } from "@repo/database/models/writer";
import { ORIGIN_KIND } from "@repo/database/origin-vocabulary";
import { AGENT_AUTHOR, type AgentAuthor } from "@repo/features/agent-wire";
import type { CheckoutIdentity } from "@repo/features/checkout-identity";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { automationRun } from "@repo/features/model-label";
import type { CommandRun } from "@repo/sandbox";
import {
  appAuthors,
  COMMIT_AUTHOR,
  COMMIT_AUTHOR_DEFAULT,
  type CommitAuthor,
  coAuthorCredited,
} from "@repo/settings";
import { sameRepository } from "@repo/wire";
import { Data, Effect, Option, Predicate, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  GitHubApp,
  type GitHubBearer,
  type GitHubTokenAccess,
  type GitHubUser,
  noreplyAddress,
  REPOSITORY_SET_UNREACHED,
} from "../../github/github-app.js";
import { installationsOfWorkspace } from "../../github/github-installations.js";
import { GITHUB_API_FAILURE_TAGS } from "../../github/github-refusal.js";
import {
  agentMember,
  agentWorkspace as workspaceOfAgent,
} from "../../github/workspace-repository.js";
import {
  GIT_CREDENTIAL_ACCESS,
  type GitCredentialAccess,
  type RepositoryCredential,
} from "../github-credential.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  type BootCheckout,
  CHECKOUT_FELL_BACK,
  type CheckoutSource,
  cloneRepository,
  gitRefusal,
  REPOSITORY_REFUSAL,
  type RepositoryRefusal,
  type RepositorySandbox,
  runInSandbox,
  setCheckoutIdentity,
  stderrSaid,
} from "../repository-shell.js";
import { CODER, CODER_REFUSAL, type CoderRefusal } from "./bounds.js";

export class CheckoutRefused extends Data.TaggedError("CheckoutRefused")<{
  readonly reason: CoderRefusal | string;
  readonly detail?: string | undefined;
}> {}

export type CheckoutServices = DatabaseServices | HttpClient.HttpClient | GitHubApp;

function refusedBy(): CheckoutRefused {
  return new CheckoutRefused({ reason: CODER_REFUSAL.GITHUB_UNAVAILABLE });
}

function agentWorkspace(target: ConversationTarget, agent: Agent) {
  return workspaceOfAgent(target.userId, agent);
}

function identityOf(user: GitHubUser): CheckoutIdentity {
  return { name: user.name ?? user.login, email: noreplyAddress(user) };
}

const commitAuthorOf = (userId: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), readAccountPreferences),
    (row) => row?.preferences.commitAuthor ?? COMMIT_AUTHOR_DEFAULT,
  );

export interface AgentRequesters {
  readonly author: string;
  readonly coRequesters: readonly string[];
  readonly background: boolean;
}

function requestersOf(agent: Agent, origins: readonly SubjectOrigin[]): AgentRequesters {
  const asked = origins.flatMap((each) =>
    each.requesterUserId === null || each.source.kind === ORIGIN_KIND.INITIATIVE
      ? []
      : [each.requesterUserId],
  );

  const [author = agent.userId, ...rest] = [...new Set(asked)];
  const traced = origins.length > 0 || automationRun(agent) !== undefined;

  return { author, coRequesters: rest, background: asked.length === 0 && traced };
}

export const agentRequesters = (agent: Agent) =>
  Effect.map(readAgentOriginsUngated(agent.id), (origins) => requestersOf(agent, origins));

const readAuthor = /* @__PURE__ */ Effect.fn("web/agentReadAuthor")(function* (
  agent: WithRepository<Agent>,
): Effect.fn.Return<AgentAuthor, StoreFailure, CheckoutServices> {
  if (agent.githubAccess === GITHUB_ACCESS.TOKEN) return AGENT_AUTHOR.TOKEN;
  const { author, background } = yield* agentRequesters(agent);

  if (background) return AGENT_AUTHOR.APP_AUTOMATION;

  if (appAuthors(yield* commitAuthorOf(author))) return AGENT_AUTHOR.APP_CHOSEN;
  const app = yield* GitHubApp;

  return yield* app.userPusher(author, agent.repository).pipe(
    Effect.map((pusher) =>
      Option.isSome(pusher) ? AGENT_AUTHOR.DEVELOPER : AGENT_AUTHOR.APP_NO_PUSH,
    ),
    Effect.catchTag("GitHubSignInRequired", () => Effect.succeed(AGENT_AUTHOR.APP_UNLINKED)),
    Effect.catchTag(GITHUB_API_FAILURE_TAGS, (failure) =>
      Effect.succeed(
        Predicate.isTagged(failure, "GitHubUnauthorized")
          ? AGENT_AUTHOR.APP_UNLINKED
          : AGENT_AUTHOR.APP_UNREAD,
      ),
    ),
    Effect.catchTag("GitHubAppNotConfigured", () => Effect.succeed(AGENT_AUTHOR.APP_UNREAD)),
  );
});

const agentAuthor = /* @__PURE__ */ Effect.fn("web/agentAuthor")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
): Effect.fn.Return<AgentAuthor, StoreFailure, CheckoutServices> {
  if (agent.author !== null) return agent.author;
  const read = yield* readAuthor(agent);
  const settled = yield* settleAgentAuthor(target.userId, agent.id, read);

  return Option.getOrElse(settled, () => read);
});

export const COMMIT_BY = {
  REQUESTER: "requester",
  TOKEN: "token",
  APP: "app",
} as const;

type CommitBy = (typeof COMMIT_BY)[keyof typeof COMMIT_BY];

const COMMIT_BY_OF: Partial<Record<AgentAuthor, CommitBy>> = {
  [AGENT_AUTHOR.DEVELOPER]: COMMIT_BY.REQUESTER,
  [AGENT_AUTHOR.TOKEN]: COMMIT_BY.TOKEN,
};

export interface CommitAuthorship {
  readonly by: CommitBy;
  readonly coAuthors: readonly string[];
}

const TRAILER_UNSAFE = /[`<>\p{Cc}]/gu;

function coAuthorTrailer(identity: CheckoutIdentity): string {
  const name = identity.name.replace(TRAILER_UNSAFE, "").trim();

  return `Co-authored-by: ${name} <${identity.email}>`;
}

const memberTrailer = Effect.fnUntraced(function* (userId: string) {
  const app = yield* GitHubApp;
  const token = yield* app.userToken(userId);

  return coAuthorTrailer(identityOf(yield* app.tokenUser(token)));
});

const coAuthorOf = /* @__PURE__ */ Effect.fn("web/agentCoAuthorOf")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  author: AgentAuthor,
  requester: string,
  choice: CommitAuthor,
) {
  if (!coAuthorCredited(choice)) return undefined;
  const app = yield* GitHubApp;

  if (author === AGENT_AUTHOR.APP_CHOSEN) return yield* memberTrailer(requester);

  if (author !== AGENT_AUTHOR.DEVELOPER && author !== AGENT_AUTHOR.TOKEN) return undefined;

  const token =
    author === AGENT_AUTHOR.TOKEN
      ? (yield* agentRepositoryToken(target, agent)).bearer
      : yield* app.userToken(requester);

  const bot = yield* app.appBot(token);

  return coAuthorTrailer({ name: bot.login, email: noreplyAddress(bot) });
});

const coRequesterTrailer = (userId: string) =>
  Effect.flatMap(commitAuthorOf(userId), (choice) =>
    choice === COMMIT_AUTHOR.APP ? Effect.succeed(undefined) : memberTrailer(userId),
  );

const coRequesterTrailers = (target: ConversationTarget, coRequesters: readonly string[]) =>
  Effect.map(
    Effect.forEach(coRequesters, (userId) =>
      coRequesterTrailer(userId).pipe(
        Effect.tapError((failure) =>
          Effect.logWarning(
            `A co-requester of conversation ${target.conversationId}'s commits was not read: ${failure._tag}`,
          ),
        ),
        Effect.option,
      ),
    ),
    (read) =>
      read.flatMap((each) => (Option.isSome(each) && each.value !== undefined ? [each.value] : [])),
  );

export const agentAuthorship = /* @__PURE__ */ Effect.fn("web/agentAuthorship")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
): Effect.fn.Return<CommitAuthorship, never, CheckoutServices> {
  const unread = (what: string) => (failure: { readonly _tag: string }) =>
    Effect.logWarning(
      `The ${what} of conversation ${target.conversationId}'s commits was not read: ${failure._tag}`,
    );

  const author = yield* agentAuthor(target, agent).pipe(
    Effect.tapError(unread("author")),
    Effect.option,
  );

  const requesters = yield* agentRequesters(agent).pipe(
    Effect.tapError(unread("requester")),
    Effect.option,
  );

  if (Option.isNone(author) || Option.isNone(requesters)) {
    return { by: COMMIT_BY.APP, coAuthors: [] };
  }

  const by = COMMIT_BY_OF[author.value] ?? COMMIT_BY.APP;
  const requester = requesters.value.author;
  const chooser = author.value === AGENT_AUTHOR.TOKEN ? agent.userId : requester;

  const coAuthor = yield* Effect.flatMap(commitAuthorOf(chooser), (choice) =>
    coAuthorOf(target, agent, author.value, requester, choice),
  ).pipe(
    Effect.tapError(unread("co-author")),
    Effect.orElseSucceed(() => undefined),
  );

  const coRequesters = yield* coRequesterTrailers(target, requesters.value.coRequesters);

  return { by, coAuthors: [...coRequesters, ...(coAuthor === undefined ? [] : [coAuthor])] };
});

export const agentRepositoryToken = /* @__PURE__ */ Effect.fn("web/agentRepositoryToken")(
  function* (
    target: ConversationTarget,
    agent: WithRepository<Agent>,
    named?: string,
    level: GitCredentialAccess = GIT_CREDENTIAL_ACCESS.WRITE,
  ): Effect.fn.Return<
    {
      readonly bearer: GitHubBearer;
      readonly defaultBranch: string;
      readonly fullName: string;
      readonly access: GitHubTokenAccess;
    },
    CheckoutRefused,
    CheckoutServices
  > {
    const app = yield* GitHubApp;

    const repositories = yield* readAgentRepositories(target.userId, agent.id).pipe(
      Effect.mapError(refusedBy),
    );

    if (repositories.length > 1) {
      const names = repositories.map((each) => each.repository);

      const answered =
        named === undefined
          ? 0
          : names.findIndex((each) => each.toLowerCase() === named.toLowerCase());

      if (answered < 0) {
        return yield* new CheckoutRefused({
          reason: CODER_REFUSAL.NOT_REACHABLE,
          detail: `Not reached: ${named}.`,
        });
      }

      return yield* agentRepositoriesToken(target, agent, names, answered, level);
    }

    const reached = yield* Effect.gen(function* () {
      const workspace = yield* agentWorkspace(target, agent);

      if (Option.isNone(workspace)) return Option.none();

      const mint =
        level === GIT_CREDENTIAL_ACCESS.READ ? app.repositoryReadToken : app.repositoryWriteToken;

      return yield* mint(workspace.value, agent.repository, agentMember(agent));
    }).pipe(Effect.mapError(refusedBy));

    if (Option.isNone(reached))
      return yield* new CheckoutRefused({ reason: CODER_REFUSAL.NOT_REACHABLE });
    const { repository, bearer, access } = reached.value;

    return {
      bearer,
      defaultBranch: repository.defaultBranch,
      fullName: repository.fullName,
      access,
    };
  },
);

function repositoryOwner(repository: string | null | undefined): string | undefined {
  if (repository === null || repository === undefined) return undefined;
  const [owner] = repository.split("/");

  return owner === undefined || owner === "" ? undefined : owner;
}

const workspaceCredential = Effect.fnUntraced(function* (
  agent: Agent,
  level: GitCredentialAccess,
  owner?: string,
) {
  const app = yield* GitHubApp;

  const mint =
    level === GIT_CREDENTIAL_ACCESS.READ ? app.workspaceReadToken : app.workspaceWriteToken;

  const minted = yield* mint(agent.organizationId, owner).pipe(Effect.mapError(refusedBy));

  if (Option.isNone(minted)) return undefined;
  const { bearer, account } = minted.value;

  return {
    token: bearer.token,
    fullName: account ?? "",
    access: { kind: GITHUB_ACCESS.APP },
  } satisfies RepositoryCredential;
});

export const launchGitHubCredential = (target: ConversationTarget, agent: Agent) =>
  hasRepository(agent)
    ? agentGitHubCredential(target, agent)
    : agentGitHubCredential(target, agent).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`an agent launched without its workspace's token: ${failure.reason}`),
            undefined,
          ),
        ),
      );

export const agentGitHubCredential = /* @__PURE__ */ Effect.fn("web/agentGitHubCredential")(
  function* (
    target: ConversationTarget,
    agent: Agent,
    level: GitCredentialAccess = GIT_CREDENTIAL_ACCESS.WRITE,
    asked?: string,
  ): Effect.fn.Return<RepositoryCredential | undefined, CheckoutRefused, CheckoutServices> {
    if (
      hasRepository(agent) &&
      agent.githubAccess === GITHUB_ACCESS.TOKEN &&
      (asked === undefined || sameRepository(asked, agent.repository))
    ) {
      return repositoryCredentialOf(yield* agentRepositoryToken(target, agent, undefined, level));
    }

    return yield* workspaceCredential(
      agent,
      level,
      repositoryOwner(asked) ?? repositoryOwner(agent.repository),
    );
  },
);

export const agentGitHubCredentials = /* @__PURE__ */ Effect.fn("web/agentGitHubCredentials")(
  function* (
    agent: Agent,
    own: Effect.Effect<RepositoryCredential | undefined, CheckoutRefused, CheckoutServices>,
  ): Effect.fn.Return<readonly RepositoryCredential[], CheckoutRefused, CheckoutServices> {
    const first = yield* own;

    const linked = yield* installationsOfWorkspace(agent.organizationId).pipe(
      Effect.mapError(refusedBy),
    );

    const covered =
      first?.access.kind === GITHUB_ACCESS.APP ? first.fullName.toLowerCase() : undefined;

    const owners = linked
      .filter((one) => one.status === GITHUB_INSTALLATION_STATUS.ACTIVE)
      .map((one) => one.accountLogin)
      .filter((owner) => owner.toLowerCase() !== covered);

    const others = yield* Effect.forEach(
      owners,
      (owner) =>
        workspaceCredential(agent, GIT_CREDENTIAL_ACCESS.WRITE, owner).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `an agent went without another installation's token: ${failure.reason}`,
              ),
              undefined,
            ),
          ),
        ),
      { concurrency: "unbounded" },
    );

    return [first, ...others].filter((one) => one !== undefined);
  },
);

const agentRepositoriesToken = Effect.fnUntraced(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  repositories: readonly string[],
  answered: number,
  level: GitCredentialAccess,
) {
  const app = yield* GitHubApp;

  const mint =
    level === GIT_CREDENTIAL_ACCESS.READ ? app.repositoriesReadToken : app.repositoriesWriteToken;

  const minted = yield* Effect.gen(function* () {
    const workspace = yield* agentWorkspace(target, agent);

    if (Option.isNone(workspace)) return Option.none();

    return Option.some(yield* mint(workspace.value, repositories, agentMember(agent)));
  }).pipe(Effect.mapError(refusedBy));

  if (Option.isNone(minted))
    return yield* new CheckoutRefused({ reason: CODER_REFUSAL.NOT_REACHABLE });

  if (Result.isFailure(minted.value)) {
    const refused = minted.value.failure;

    const repository =
      refused.why === REPOSITORY_SET_UNREACHED.UNREACHED
        ? refused.unreached.repository
        : refused.repository;

    return yield* new CheckoutRefused({
      reason: CODER_REFUSAL.NOT_REACHABLE,
      detail: `Not reached: ${repository}.`,
    });
  }

  const { repositories: reached, bearer, access } = minted.value.success;
  const one = reached[answered];

  if (one === undefined)
    return yield* Effect.die("a set of repositories answered fewer than asked");

  return { bearer, defaultBranch: one.defaultBranch, fullName: one.fullName, access };
});

const commitIdentity = /* @__PURE__ */ Effect.fn("web/agentCommitIdentity")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  author: AgentAuthor,
  minted: MintedRepository,
): Effect.fn.Return<CheckoutIdentity, CheckoutRefused, CheckoutServices> {
  const app = yield* GitHubApp;

  if (author === AGENT_AUTHOR.TOKEN && minted.access.kind === GITHUB_ACCESS.TOKEN) {
    return identityOf(yield* app.tokenUser(minted.bearer).pipe(Effect.mapError(refusedBy)));
  }

  if (author === AGENT_AUTHOR.DEVELOPER) {
    const pusher = yield* Effect.option(
      Effect.flatMap(agentRequesters(agent), (requesters) =>
        app.userPusher(requesters.author, agent.repository),
      ),
    );

    const developer = Option.flatten(pusher);

    if (Option.isSome(developer)) return identityOf(developer.value.user);
    yield* Effect.logWarning(
      `The requester of conversation ${target.conversationId} no longer pushes to its repository; its commits are the App's`,
    );
  }

  const bot = yield* app.appBot(minted.bearer).pipe(Effect.mapError(refusedBy));

  return { name: bot.login, email: noreplyAddress(bot) };
});

const identityOn = (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  minted: MintedRepository,
) =>
  Effect.flatMap(agentAuthor(target, agent), (author) =>
    commitIdentity(target, agent, author, minted),
  );

function refusedWith(failure: RepositoryRefusal): CheckoutRefused {
  return new CheckoutRefused({ reason: failure.reason, detail: failure.detail });
}

export interface AgentRepositoryRead {
  readonly workspaceId: string;
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly bearer: GitHubBearer;
  readonly access: GitHubTokenAccess;
}

type MintedRepository = Pick<AgentRepositoryRead, "bearer" | "fullName" | "access">;

export const agentRepositoryRead = /* @__PURE__ */ Effect.fn("web/agentRepositoryRead")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
): Effect.fn.Return<AgentRepositoryRead, CheckoutRefused, CheckoutServices> {
  const workspace = yield* agentWorkspace(target, agent).pipe(Effect.mapError(refusedBy));

  if (Option.isNone(workspace))
    return yield* new CheckoutRefused({ reason: CODER_REFUSAL.NOT_REACHABLE });
  const minted = yield* agentRepositoryToken(target, agent);

  return { workspaceId: workspace.value, ...minted };
});

export function repositoryCredentialOf(read: MintedRepository): RepositoryCredential {
  return { token: read.bearer.token, fullName: read.fullName, access: read.access };
}

const FALLBACK_BRANCH_WARNING =
  "An agent's start branch is no longer on origin; checking out the repository's default branch instead";

function canFallbackToDefaultBranch(
  agent: Pick<WithRepository<Agent>, "startBranch">,
  read: Pick<AgentRepositoryRead, "defaultBranch">,
): boolean {
  return agent.startBranch !== null && agent.startBranch !== read.defaultBranch;
}

type CheckoutRepositoryRead = Pick<AgentRepositoryRead, "fullName" | "defaultBranch" | "access"> & {
  readonly bearer: Pick<AgentRepositoryRead["bearer"], "token">;
};

export const cloneAgentRepository = /* @__PURE__ */ Effect.fn("web/cloneAgentRepository")(
  function* (
    agent: Pick<WithRepository<Agent>, "repository" | "startBranch">,
    sandbox: RepositorySandbox,
    read: CheckoutRepositoryRead,
  ): Effect.fn.Return<void, CheckoutRefused> {
    const clone = (defaultBranch: string) =>
      cloneRepository(
        sandbox,
        {
          fullName: read.fullName,
          defaultBranch,
          recordedAs: agent.repository,
        },
        read.bearer.token,
        { access: read.access },
      );

    yield* clone(agent.startBranch ?? read.defaultBranch).pipe(
      Effect.catchIf(
        (failure) => failure.branchMissing === true && canFallbackToDefaultBranch(agent, read),
        () =>
          Effect.logWarning(FALLBACK_BRANCH_WARNING).pipe(
            Effect.andThen(clone(read.defaultBranch)),
          ),
      ),
      Effect.mapError(refusedWith),
    );
  },
);

export function agentBootCheckout(
  agent: Pick<WithRepository<Agent>, "repository" | "startBranch">,
  read: Pick<AgentRepositoryRead, "fullName" | "defaultBranch">,
  plan: AgentCheckoutPlan,
  source: CheckoutSource,
): BootCheckout {
  return {
    fullName: read.fullName,
    recordedAs: agent.repository,
    branch: agent.startBranch ?? read.defaultBranch,
    defaultBranch: read.defaultBranch,
    identity: plan.identity,
    source,
  };
}

export const bootCheckoutFellBack = (stdout: string) =>
  stdout.split("\n").includes(CHECKOUT_FELL_BACK)
    ? Effect.logWarning(FALLBACK_BRANCH_WARNING)
    : Effect.void;

export function bootCheckoutRefused(ran: CommandRun): CheckoutRefused {
  return refusedWith(gitRefusal(ran));
}

const MAKE_WORKING_FOLDER = `mkdir -p ${CODER.CHECKOUT_PATH}`;

export const openWorkingFolder = /* @__PURE__ */ Effect.fn("web/openWorkingFolder")(function* (
  sandbox: RepositorySandbox,
): Effect.fn.Return<void, CheckoutRefused> {
  const made = yield* runInSandbox(
    sandbox,
    { command: MAKE_WORKING_FOLDER, workingDirectory: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE },
    REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE,
  ).pipe(Effect.mapError(refusedWith));

  if (made.exitCode !== 0) {
    const said = stderrSaid(made);
    const exited = `\`${MAKE_WORKING_FOLDER}\` exited ${made.exitCode}`;

    return yield* new CheckoutRefused({ reason: said === "" ? exited : `${exited}: ${said}` });
  }
});

export interface AgentCheckoutPlan {
  readonly identity: CheckoutIdentity;
}

export const agentCheckoutPlan = /* @__PURE__ */ Effect.fn("web/agentCheckoutPlan")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  read: AgentRepositoryRead,
): Effect.fn.Return<AgentCheckoutPlan, CheckoutRefused | StoreFailure, CheckoutServices> {
  return {
    identity: yield* identityOn(target, agent, read),
  };
});

export interface LaunchCheckoutRead {
  readonly identity: CheckoutIdentity;
  readonly defaultBranch: string;
}

export const launchCheckoutRead = /* @__PURE__ */ Effect.fn("web/launchCheckoutRead")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  keepsIdentity: boolean,
): Effect.fn.Return<
  LaunchCheckoutRead | undefined,
  CheckoutRefused | StoreFailure,
  CheckoutServices
> {
  const read = Effect.flatMap(agentRepositoryToken(target, agent), (minted) =>
    Effect.map(identityOn(target, agent, minted), (identity) => ({
      identity,
      defaultBranch: minted.defaultBranch,
    })),
  );

  if (!keepsIdentity) return yield* read;

  return yield* read.pipe(
    Effect.catchIf(
      (failure) =>
        failure instanceof CheckoutRefused && failure.reason === CODER_REFUSAL.GITHUB_UNAVAILABLE,
      () =>
        Effect.as(
          Effect.logWarning(
            `GitHub could not be read for conversation ${target.conversationId}'s commit identity; its Mac keeps its checkout's own`,
          ),
          undefined,
        ),
    ),
  );
});

export const finishCheckoutWith = /* @__PURE__ */ Effect.fn("web/finishCheckoutWith")(function* (
  sandbox: RepositorySandbox,
  plan: AgentCheckoutPlan,
): Effect.fn.Return<void, CheckoutRefused> {
  yield* setCheckoutIdentity(sandbox, plan.identity).pipe(Effect.mapError(refusedWith));
});
