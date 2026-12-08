import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  hasRepository,
  settleAgentAuthor,
  type WithRepository,
} from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_AUTHOR, AGENT_KIND, type AgentAuthor } from "@repo/features/agent-wire";
import type { CheckoutIdentity } from "@repo/features/checkout-identity";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { automationRun } from "@repo/features/model-label";
import {
  appAuthors,
  COMMIT_AUTHOR_DEFAULT,
  type CommitAuthor,
  coAuthorCredited,
} from "@repo/settings";
import { Data, Effect, Option, Predicate, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { GitHubRepository } from "../../core.js";
import {
  GitHubApp,
  type GitHubBearer,
  type GitHubTokenAccess,
  type GitHubUser,
  noreplyAddress,
  REPOSITORY_SET_UNREACHED,
  TOKEN_REPOSITORIES_MAX,
} from "../../github/github-app.js";
import { GITHUB_API_FAILURE_TAGS } from "../../github/github-refusal.js";
import {
  agentMember,
  agentWorkspace as workspaceOfAgent,
} from "../../github/workspace-repository.js";
import { runsInDeviceVm } from "../machine/in-sandbox.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  claimWorkspaceCheckout,
  cloneRepository,
  linkWorkspaceFolder,
  REPOSITORY_REFUSAL,
  type RepositoryRefusal,
  type RepositorySandbox,
  runInSandbox,
  setCheckoutIdentity,
} from "../repository-shell.js";
import type { FirewallSources, RepositoryCredential } from "../sandbox-firewall.js";
import { connectedRepositories, workspaceFolderOf } from "../workspace-drive.js";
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
    readAccountPreferences(userId),
    (row) => row?.preferences.commitAuthor ?? COMMIT_AUTHOR_DEFAULT,
  );

const readAuthor = /* @__PURE__ */ Effect.fn("web/agentReadAuthor")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
): Effect.fn.Return<AgentAuthor, StoreFailure, CheckoutServices> {
  if (automationRun(agent) !== undefined) return AGENT_AUTHOR.APP_AUTOMATION;

  if (agent.githubAccess === GITHUB_ACCESS.TOKEN) return AGENT_AUTHOR.TOKEN;

  if (appAuthors(yield* commitAuthorOf(target.userId))) return AGENT_AUTHOR.APP_CHOSEN;
  const app = yield* GitHubApp;

  return yield* app.userPusher(target.userId, agent.repository).pipe(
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
  const read = yield* readAuthor(target, agent);
  const settled = yield* settleAgentAuthor(target.userId, agent.id, read);

  return Option.getOrElse(settled, () => read);
});

export const COMMIT_BY = {
  DEVELOPER: "developer",
  APP: "app",
} as const;

type CommitBy = (typeof COMMIT_BY)[keyof typeof COMMIT_BY];

export interface CommitAuthorship {
  readonly by: CommitBy;
  readonly coAuthor: string | undefined;
}

function coAuthorTrailer(identity: CheckoutIdentity): string {
  return `Co-authored-by: ${identity.name} <${identity.email}>`;
}

const coAuthorOf = /* @__PURE__ */ Effect.fn("web/agentCoAuthorOf")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  author: AgentAuthor,
  choice: CommitAuthor,
) {
  if (!coAuthorCredited(choice)) return undefined;
  const app = yield* GitHubApp;

  if (author === AGENT_AUTHOR.APP_CHOSEN) {
    const token = yield* app.userToken(target.userId);

    return coAuthorTrailer(identityOf(yield* app.tokenUser(token)));
  }

  if (author !== AGENT_AUTHOR.DEVELOPER && author !== AGENT_AUTHOR.TOKEN) return undefined;

  const token =
    author === AGENT_AUTHOR.TOKEN
      ? (yield* agentRepositoryToken(target, agent)).bearer
      : yield* app.userToken(target.userId);

  const bot = yield* app.appBot(token);

  return coAuthorTrailer({ name: bot.login, email: noreplyAddress(bot) });
});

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

  if (Option.isNone(author)) return { by: COMMIT_BY.APP, coAuthor: undefined };

  const by =
    author.value === AGENT_AUTHOR.DEVELOPER || author.value === AGENT_AUTHOR.TOKEN
      ? COMMIT_BY.DEVELOPER
      : COMMIT_BY.APP;

  const coAuthor = yield* Effect.flatMap(commitAuthorOf(target.userId), (choice) =>
    coAuthorOf(target, agent, author.value, choice),
  ).pipe(
    Effect.tapError(unread("co-author")),
    Effect.orElseSucceed(() => undefined),
  );

  return { by, coAuthor };
});

export const agentRepositoryToken = /* @__PURE__ */ Effect.fn("web/agentRepositoryToken")(
  function* (
    target: ConversationTarget,
    agent: WithRepository<Agent>,
    named?: string,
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

      return yield* agentRepositoriesToken(target, agent, names, answered);
    }

    const reached = yield* Effect.gen(function* () {
      const workspace = yield* agentWorkspace(target, agent);

      if (Option.isNone(workspace)) return Option.none();

      return yield* app.repositoryWriteToken(workspace.value, agent.repository, agentMember(agent));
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

const managerWorkspaceCredential = Effect.fnUntraced(function* (agent: Agent) {
  const app = yield* GitHubApp;

  const minted = yield* app
    .workspaceWriteToken(agent.organizationId)
    .pipe(Effect.mapError(refusedBy));

  if (Option.isNone(minted)) return undefined;
  const { bearer, account } = minted.value;

  return {
    token: bearer.token,
    fullName: account ?? "",
    access: { kind: GITHUB_ACCESS.APP },
  } satisfies RepositoryCredential;
});

export interface DeviceVmRepositoryToken {
  readonly bearer: GitHubBearer;
  readonly access: GitHubTokenAccess;
  readonly own: readonly GitHubRepository[];
  readonly copies: readonly GitHubRepository[];
}

function ownerOf(fullName: string): string {
  return (fullName.split("/")[0] ?? "").toLowerCase();
}

const ownRepositoriesOf = (
  target: ConversationTarget,
  agent: Agent,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> =>
  hasRepository(agent)
    ? Effect.map(readAgentRepositories(target.userId, agent.id), (rows) =>
        rows.length > 1 ? rows.map((row) => row.repository) : [agent.repository],
      )
    : Effect.succeed([]);

const deviceVmMint = Effect.fnUntraced(function* (target: ConversationTarget, agent: Agent) {
  if (agent.githubAccess === GITHUB_ACCESS.TOKEN) return Option.none<DeviceVmRepositoryToken>();
  const app = yield* GitHubApp;
  const workspace = yield* agentWorkspace(target, agent);

  if (Option.isNone(workspace)) return Option.none<DeviceVmRepositoryToken>();
  const own = yield* ownRepositoriesOf(target, agent);
  const ownFolders = new Set(own.map(workspaceFolderOf));

  const connected = yield* connectedRepositories({
    workspaceId: workspace.value,
    userId: target.userId,
  });

  const onApp = connected.filter(
    (each) => each.member === undefined && !ownFolders.has(workspaceFolderOf(each.fullName)),
  );

  const anchor = own[0] ?? onApp[0]?.fullName;

  if (anchor === undefined) return Option.none<DeviceVmRepositoryToken>();

  const copied = onApp
    .filter((each) => ownerOf(each.fullName) === ownerOf(anchor))
    .slice(0, Math.max(0, TOKEN_REPOSITORIES_MAX - own.length));

  const minted = yield* app.repositoriesWriteToken(
    workspace.value,
    [...own, ...copied.map((each) => each.fullName)],
    undefined,
  );

  if (Result.isFailure(minted)) {
    yield* Effect.logWarning(
      `a VM agent's one GitHub token was not minted (${minted.failure.why}), so it reaches its own repository alone`,
    );

    return Option.none<DeviceVmRepositoryToken>();
  }

  const { repositories, bearer, access } = minted.success;

  return Option.some<DeviceVmRepositoryToken>({
    bearer,
    access,
    own: repositories.slice(0, own.length),
    copies: repositories.slice(own.length),
  });
});

export const deviceVmRepositoryToken = (
  target: ConversationTarget,
  agent: Agent,
): Effect.Effect<Option.Option<DeviceVmRepositoryToken>, never, CheckoutServices> =>
  deviceVmMint(target, agent).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `a VM agent's one GitHub token was not minted (${failure._tag}), so it reaches its own repository alone`,
        ),
        Option.none<DeviceVmRepositoryToken>(),
      ),
    ),
    Effect.withSpan("web/deviceVmRepositoryToken"),
  );

export function deviceVmCredentialOf(token: DeviceVmRepositoryToken): RepositoryCredential {
  const [first] = [...token.own, ...token.copies];

  return { token: token.bearer.token, fullName: first?.fullName ?? "", access: token.access };
}

const deviceVmFirewallSources = Effect.fnUntraced(function* (
  target: ConversationTarget,
  agent: Agent,
): Effect.fn.Return<FirewallSources, CheckoutRefused, CheckoutServices> {
  if (!hasRepository(agent)) {
    const minted = yield* deviceVmMint(target, agent).pipe(Effect.mapError(refusedBy));

    return Option.isSome(minted) ? { github: deviceVmCredentialOf(minted.value) } : {};
  }

  const minted = yield* deviceVmRepositoryToken(target, agent);

  if (Option.isSome(minted)) return { github: deviceVmCredentialOf(minted.value) };

  return { github: repositoryCredentialOf(yield* agentRepositoryToken(target, agent)) };
});

export const launchFirewallSources = (target: ConversationTarget, agent: Agent) =>
  hasRepository(agent)
    ? agentFirewallSources(target, agent)
    : agentFirewallSources(target, agent).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(
              `a Manager launched without its workspace's token: ${failure.reason}`,
            ),
            {},
          ),
        ),
      );

export const agentFirewallSources = /* @__PURE__ */ Effect.fn("web/agentFirewallSources")(
  function* (
    target: ConversationTarget,
    agent: Agent,
  ): Effect.fn.Return<FirewallSources, CheckoutRefused, CheckoutServices> {
    if (!hasRepository(agent) && agent.kind !== AGENT_KIND.MANAGER) return {};

    if (runsInDeviceVm(agent)) return yield* deviceVmFirewallSources(target, agent);

    if (!hasRepository(agent)) {
      const github = yield* managerWorkspaceCredential(agent);

      return github === undefined ? {} : { github };
    }

    return { github: repositoryCredentialOf(yield* agentRepositoryToken(target, agent)) };
  },
);

const agentRepositoriesToken = Effect.fnUntraced(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  repositories: readonly string[],
  answered: number,
) {
  const app = yield* GitHubApp;

  const minted = yield* Effect.gen(function* () {
    const workspace = yield* agentWorkspace(target, agent);

    if (Option.isNone(workspace)) return Option.none();

    return Option.some(
      yield* app.repositoriesWriteToken(workspace.value, repositories, agentMember(agent)),
    );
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
    const pusher = yield* Effect.option(app.userPusher(target.userId, agent.repository));
    const developer = Option.flatten(pusher);

    if (Option.isSome(developer)) return identityOf(developer.value.user);
    yield* Effect.logWarning(
      `The developer of conversation ${target.conversationId} no longer pushes to its repository; its commits are the App's`,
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

  const inVm = runsInDeviceVm(agent)
    ? yield* deviceVmRepositoryToken(target, agent)
    : Option.none<DeviceVmRepositoryToken>();

  const [first] = Option.isSome(inVm) ? inVm.value.own : [];

  if (Option.isSome(inVm) && first !== undefined) {
    const { bearer, access } = inVm.value;

    return {
      workspaceId: workspace.value,
      bearer,
      access,
      fullName: first.fullName,
      defaultBranch: first.defaultBranch,
    };
  }

  const minted = yield* agentRepositoryToken(target, agent);

  return { workspaceId: workspace.value, ...minted };
});

export function repositoryCredentialOf(read: MintedRepository): RepositoryCredential {
  return { token: read.bearer.token, fullName: read.fullName, access: read.access };
}

export const cloneAgentRepository = /* @__PURE__ */ Effect.fn("web/cloneAgentRepository")(
  function* (
    agent: WithRepository<Agent>,
    sandbox: RepositorySandbox,
    read: AgentRepositoryRead,
  ): Effect.fn.Return<void, CheckoutRefused> {
    yield* cloneRepository(
      sandbox,
      {
        fullName: read.fullName,
        defaultBranch: agent.startBranch ?? read.defaultBranch,
        recordedAs: agent.repository,
      },
      read.bearer.token,
      { access: read.access },
    ).pipe(Effect.mapError(refusedWith));
  },
);

export const claimAgentCheckout = /* @__PURE__ */ Effect.fn("web/claimAgentCheckout")(function* (
  agent: WithRepository<Agent>,
  sandbox: RepositorySandbox,
  read: AgentRepositoryRead,
  folder: string,
): Effect.fn.Return<void, CheckoutRefused> {
  const claimed = yield* claimWorkspaceCheckout(
    sandbox,
    {
      fullName: read.fullName,
      defaultBranch: agent.startBranch ?? read.defaultBranch,
      recordedAs: agent.repository,
      folder,
    },
    read.bearer.token,
    read.access,
  ).pipe(Effect.mapError(refusedWith));

  if (claimed) return;
  yield* cloneAgentRepository(agent, sandbox, read);
  yield* linkWorkspaceFolder(sandbox, folder).pipe(Effect.mapError(refusedWith));
});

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
    return yield* new CheckoutRefused({
      reason: `\`${MAKE_WORKING_FOLDER}\` exited ${made.exitCode}`,
    });
  }
});

export interface AgentCheckoutPlan {
  readonly credential: RepositoryCredential;
  readonly identity: CheckoutIdentity;
}

export const agentCheckoutPlan = /* @__PURE__ */ Effect.fn("web/agentCheckoutPlan")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  read: AgentRepositoryRead,
): Effect.fn.Return<AgentCheckoutPlan, CheckoutRefused | StoreFailure, CheckoutServices> {
  return {
    credential: repositoryCredentialOf(read),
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

export const writeAgentCredential = /* @__PURE__ */ Effect.fn("web/writeAgentCredential")(
  function* (
    sandbox: RepositorySandbox,
    credential: RepositoryCredential,
  ): Effect.fn.Return<void, CheckoutRefused> {
    const firewall = sandbox.firewall;

    if (firewall === undefined) {
      return yield* new CheckoutRefused({ reason: REPOSITORY_REFUSAL.NO_FIREWALL });
    }

    yield* firewall
      .write({ github: credential })
      .pipe(
        Effect.mapError(() => new CheckoutRefused({ reason: REPOSITORY_REFUSAL.CHECKOUT_FAILED })),
      );
  },
);

export const finishCheckoutWith = /* @__PURE__ */ Effect.fn("web/finishCheckoutWith")(function* (
  sandbox: RepositorySandbox,
  plan: AgentCheckoutPlan,
): Effect.fn.Return<void, CheckoutRefused> {
  yield* writeAgentCredential(sandbox, plan.credential);
  yield* setCheckoutIdentity(sandbox, plan.identity).pipe(Effect.mapError(refusedWith));
});
