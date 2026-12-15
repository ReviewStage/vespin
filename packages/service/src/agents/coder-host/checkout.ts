import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { GITHUB_INSTALLATION_STATUS } from "@repo/database/github-installation-vocabulary";
import { readAccountPreferences } from "@repo/database/models/account-store";
import {
  type Agent,
  hasRepository,
  readVisibleAgentWorkspace,
  settleAgentAuthor,
  type WithRepository,
} from "@repo/database/models/agent-store";
import type { BaseDriveWorkspace } from "@repo/database/models/base-drive-repositories";
import { readAgentOriginsUngated, type SubjectOrigin } from "@repo/database/models/origins";
import { workspaceTokenRepositoryAdder } from "@repo/database/models/workspace-token-repository-store";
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
import { Data, Effect, Option, Predicate } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  GitHubApp,
  type GitHubBearer,
  type GitHubTokenAccess,
  type GitHubUser,
  noreplyAddress,
} from "../../github/github-app.js";
import { installationsOfWorkspace } from "../../github/github-installations.js";
import { GITHUB_API_FAILURE_TAGS } from "../../github/github-refusal.js";
import { memberTokenRepositories, repositoryMember } from "../../github/workspace-repository.js";
import {
  GIT_CREDENTIAL_ACCESS,
  type GitCredentialAccess,
  type RepositoryCredential,
  type SandboxCredential,
} from "../github-credential.js";
import { ownFolderOf } from "../repository-folder.js";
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
import { CODER_REFUSAL, type CoderRefusal } from "./bounds.js";

export class CheckoutRefused extends Data.TaggedError("CheckoutRefused")<{
  readonly reason: CoderRefusal | string;
  readonly detail?: string | undefined;
  readonly transient?: boolean | undefined;
}> {}

export type CheckoutServices = DatabaseServices | HttpClient.HttpClient | GitHubApp;

function refusedBy(): CheckoutRefused {
  return new CheckoutRefused({ reason: CODER_REFUSAL.GITHUB_UNAVAILABLE });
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

export const readAuthor = /* @__PURE__ */ Effect.fn("web/agentReadAuthor")(function* (
  agent: Agent,
  repository: string | null,
): Effect.fn.Return<AgentAuthor, StoreFailure, CheckoutServices> {
  if (agent.githubAccess === GITHUB_ACCESS.TOKEN) return AGENT_AUTHOR.TOKEN;
  const { author, background } = yield* agentRequesters(agent);

  if (background) return AGENT_AUTHOR.APP_AUTOMATION;

  if (appAuthors(yield* commitAuthorOf(author))) return AGENT_AUTHOR.APP_CHOSEN;
  const app = yield* GitHubApp;

  const pushes =
    repository === null
      ? Effect.as(app.userToken(author), true)
      : Effect.map(app.userPusher(author, repository), Option.isSome);

  return yield* pushes.pipe(
    Effect.map((may) => (may ? AGENT_AUTHOR.DEVELOPER : AGENT_AUTHOR.APP_NO_PUSH)),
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
  agent: Agent,
): Effect.fn.Return<AgentAuthor, StoreFailure, CheckoutServices> {
  if (agent.author !== null) return agent.author;
  const read = yield* readAuthor(agent, agent.repository);

  if (!hasRepository(agent)) return read;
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
  agent: Agent,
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
  agent: Agent,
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
    agent: Agent,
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
    const asked = named ?? agent.repository;

    if (asked === null) return yield* new CheckoutRefused({ reason: CODER_REFUSAL.NO_REPOSITORY });

    const reached = yield* Effect.gen(function* () {
      const workspace = yield* readVisibleAgentWorkspace(target.userId, agent.id);

      if (Option.isNone(workspace)) return Option.none();

      const member = yield* repositoryMember(agent, asked);

      const mint =
        level === GIT_CREDENTIAL_ACCESS.READ ? app.repositoryReadToken : app.repositoryWriteToken;

      return yield* mint(workspace.value, asked, member);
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

export const copiedRepositoryCredential = /* @__PURE__ */ Effect.fn(
  "web/copiedRepositoryCredential",
)(function* (
  { workspaceId, userId }: BaseDriveWorkspace,
  repository: string,
): Effect.fn.Return<RepositoryCredential | undefined, CheckoutRefused, CheckoutServices> {
  const app = yield* GitHubApp;

  const minted = yield* Effect.gen(function* () {
    const adder = yield* workspaceTokenRepositoryAdder(
      yield* memberDb(userId),
      workspaceId,
      repository,
    );

    return Option.isNone(adder)
      ? Option.none()
      : yield* app.repositoryReadToken(workspaceId, repository, adder.value);
  }).pipe(Effect.mapError(refusedBy));

  return Option.isNone(minted)
    ? undefined
    : repositoryCredentialOf({ ...minted.value, fullName: minted.value.repository.fullName });
});

export const proxiedGitHubCredential = /* @__PURE__ */ Effect.fn("web/proxiedGitHubCredential")(
  function* (
    target: ConversationTarget,
    agent: Agent,
    repository: string,
    level: GitCredentialAccess = GIT_CREDENTIAL_ACCESS.WRITE,
  ): Effect.fn.Return<RepositoryCredential | undefined, CheckoutRefused, CheckoutServices> {
    if (level === GIT_CREDENTIAL_ACCESS.READ && !sameRepository(repository, agent.repository)) {
      const copied = yield* copiedRepositoryCredential(
        { workspaceId: agent.organizationId, userId: agent.userId },
        repository,
      );

      if (copied !== undefined) return copied;
    }

    const member = yield* repositoryMember(agent, repository).pipe(Effect.mapError(refusedBy));

    return member === undefined
      ? yield* agentGitHubCredential(target, agent, GIT_CREDENTIAL_ACCESS.WRITE, repository)
      : repositoryCredentialOf(yield* agentRepositoryToken(target, agent, repository));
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

const commitIdentity = /* @__PURE__ */ Effect.fn("web/agentCommitIdentity")(function* (
  target: ConversationTarget,
  agent: Agent,
  author: AgentAuthor,
  minted: Pick<MintedRepository, "bearer" | "access">,
): Effect.fn.Return<CheckoutIdentity, CheckoutRefused, CheckoutServices> {
  const app = yield* GitHubApp;

  if (author === AGENT_AUTHOR.TOKEN && minted.access.kind === GITHUB_ACCESS.TOKEN) {
    return identityOf(yield* app.tokenUser(minted.bearer).pipe(Effect.mapError(refusedBy)));
  }

  if (author === AGENT_AUTHOR.DEVELOPER) {
    const pusher = yield* Effect.option(
      Effect.flatMap(agentRequesters(agent), (requesters) =>
        hasRepository(agent)
          ? Effect.map(
              app.userPusher(requesters.author, agent.repository),
              Option.map(({ user }) => user),
            )
          : Effect.map(
              Effect.flatMap(app.userToken(requesters.author), app.tokenUser),
              Option.some,
            ),
      ),
    );

    const developer = Option.flatten(pusher);

    if (Option.isSome(developer)) return identityOf(developer.value);
    yield* Effect.logWarning(
      `The requester of conversation ${target.conversationId} no longer pushes to its repository; its commits are the App's`,
    );
  }

  const bot = yield* app.appBot(minted.bearer).pipe(Effect.mapError(refusedBy));

  return { name: bot.login, email: noreplyAddress(bot) };
});

export const identityOn = (
  target: ConversationTarget,
  agent: Agent,
  minted: Pick<MintedRepository, "bearer" | "access">,
) =>
  Effect.flatMap(agentAuthor(target, agent), (author) =>
    commitIdentity(target, agent, author, minted),
  );

function refusedWith(failure: RepositoryRefusal): CheckoutRefused {
  return new CheckoutRefused({
    reason: failure.reason,
    detail: failure.detail,
    ...(failure.transient === true ? { transient: true } : undefined),
  });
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
  const workspace = yield* readVisibleAgentWorkspace(target.userId, agent.id).pipe(
    Effect.mapError(refusedBy),
  );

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

export const cloneAgentRepository = /* @__PURE__ */ Effect.fn("web/cloneAgentRepository")(
  function* (
    agent: Pick<WithRepository<Agent>, "repository" | "startBranch" | "cwd">,
    sandbox: RepositorySandbox,
    read: Pick<AgentRepositoryRead, "fullName" | "defaultBranch">,
    credentials: readonly SandboxCredential[],
  ): Effect.fn.Return<void, CheckoutRefused> {
    const clone = (defaultBranch: string) =>
      cloneRepository(
        sandbox,
        {
          fullName: read.fullName,
          defaultBranch,
          folder: ownFolderOf(agent),
          recordedAs: agent.repository,
        },
        credentials,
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
  agent: Pick<WithRepository<Agent>, "repository" | "startBranch" | "cwd">,
  read: Pick<AgentRepositoryRead, "fullName" | "defaultBranch">,
  identity: CheckoutIdentity,
  source: CheckoutSource,
): BootCheckout {
  return {
    fullName: read.fullName,
    recordedAs: agent.repository,
    folder: ownFolderOf(agent),
    branch: agent.startBranch ?? read.defaultBranch,
    defaultBranch: read.defaultBranch,
    identity,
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

export const openWorkingFolder = /* @__PURE__ */ Effect.fn("web/openWorkingFolder")(function* (
  sandbox: RepositorySandbox,
  folder: string,
): Effect.fn.Return<void, CheckoutRefused> {
  const command = `mkdir -p ${folder}`;

  const made = yield* runInSandbox(
    sandbox,
    { command, workingDirectory: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE },
    REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE,
  ).pipe(Effect.mapError(refusedWith));

  if (made.exitCode !== 0) {
    const said = stderrSaid(made);
    const exited = `\`${command}\` exited ${made.exitCode}`;

    return yield* new CheckoutRefused({ reason: said === "" ? exited : `${exited}: ${said}` });
  }
});

export const workspaceIdentity = /* @__PURE__ */ Effect.fn("web/workspaceIdentity")(function* (
  target: ConversationTarget,
  agent: Agent,
): Effect.fn.Return<CheckoutIdentity | undefined, never, CheckoutServices> {
  const app = yield* GitHubApp;

  return yield* Effect.gen(function* () {
    const minted = yield* app.workspaceReadToken(agent.organizationId);

    if (Option.isSome(minted)) {
      const { bearer } = minted.value;
      const access = { kind: GITHUB_ACCESS.APP } as const;

      return yield* identityOn(target, agent, { bearer, access });
    }

    const [onToken] = yield* memberTokenRepositories(agent);

    if (onToken === undefined) return undefined;
    const held = yield* agentRepositoryToken(target, agent, onToken, GIT_CREDENTIAL_ACCESS.READ);

    return yield* identityOn(target, agent, held);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`an agent launched without its commit identity: ${failure._tag}`),
        undefined,
      ),
    ),
  );
});

export interface LaunchCheckoutRead {
  readonly identity: CheckoutIdentity;
  readonly defaultBranch: string;
}

export const launchCheckoutRead = /* @__PURE__ */ Effect.fn("web/launchCheckoutRead")(function* (
  target: ConversationTarget,
  agent: Agent,
  repository: string,
  keepsIdentity: boolean,
): Effect.fn.Return<
  LaunchCheckoutRead | undefined,
  CheckoutRefused | StoreFailure,
  CheckoutServices
> {
  const read = Effect.flatMap(agentRepositoryToken(target, agent, repository), (minted) =>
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
  folder: string,
  identity: CheckoutIdentity,
): Effect.fn.Return<void, CheckoutRefused> {
  yield* setCheckoutIdentity(sandbox, folder, identity).pipe(Effect.mapError(refusedWith));
});
