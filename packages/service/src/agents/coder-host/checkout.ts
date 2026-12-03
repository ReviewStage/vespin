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
import {
  GitHubApp,
  type GitHubBearer,
  type GitHubTokenAccess,
  type GitHubUser,
  noreplyAddress,
  REPOSITORY_SET_UNREACHED,
} from "../../github/github-app.js";
import { GITHUB_API_FAILURE_TAGS } from "../../github/github-refusal.js";
import {
  agentMember,
  agentWorkspace as workspaceOfAgent,
} from "../../github/workspace-repository.js";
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
import { CODER, CODER_REFUSAL, type CoderRefusal } from "./bounds.js";

/**
 * checkout.ts -- a coding agent's checkout of its repository, whose commits are, and the credential its sandbox pushes through.
 *
 * The agent's repository is checked out in two steps. As a cloud start
 * begins, the installation of its task's workspace is confirmed to reach it
 * and its write token minted, once (`agentRepositoryRead`), which the
 * sandbox's checkout waits on and nothing else of GitHub's. As its sandbox
 * opens, it is checked out on the same terms as the brain's checkout
 * (`repository-shell.ts`), the token set at the sandbox's firewall first,
 * to stand on past the checkout, which reaches GitHub through it with no
 * write of its own (`writeAgentCredential`); a checkout made again before a
 * relaunch sets it there for the clone alone.
 * The clone is whole, since a branch and a pull request are cut from the
 * history, or is no clone at all where its sandbox was created on a fork of
 * its workspace's drive, whose checkout of the repository is claimed and
 * fetched up to the branch instead (`claimAgentCheckout`,
 * `../workspace-drive.ts`), or from the snapshot of the agent it was started from, whose checkout
 * stands as that agent left it. The launch then finishes it (`finishCheckoutWith`): the
 * write token, carrying contents and pull requests write, since the agent
 * pushes a branch and opens a pull request from it, is set at the firewall;
 * the commit identity, read on it beside the checkout (`agentCheckoutPlan`),
 * is set; and the token is handed on for the launch's own firewall write,
 * minted afresh at every write after
 * (`agentFirewallSources`, `../sandbox-firewall.ts`), which is where `gh` and `git push` reach
 * GitHub; it never enters the sandbox's filesystem or environment. An installation token is good for an hour, so
 * the host mints another on the same terms when the session's step hook
 * finds the one standing old. No developer's sign-in token ever stands at
 * the firewall. Where only its starter's own classic token reaches the
 * repository (`agent.githubAccess`), that token is the agent's credential:
 * set on the repository's own git and REST paths alone, taken off as each
 * turn ends, and set again as the next begins.
 *
 * Who the agent writes as is settled once, as its first session starts, and
 * kept on its row (`AGENT_AUTHOR`), so the instructions that session
 * runs under and the checkout agree for the agent's life. An agent a
 * developer started by hand writes as that developer where
 * they signed in with GitHub, their own account may push to the
 * repository, and their Commit author choice (`@repo/settings`'s
 * `COMMIT_AUTHOR`) has them author: its commits are authored as their GitHub account, at the
 * noreply address GitHub links to it, each ending on a trailer that names
 * the App's bot as co-author where the choice credits it, which is how Claude Code names itself beside
 * the person it worked for, and its pull request is opened as them by the
 * service (`pull-request.ts`). An agent an automation started writes as the
 * App's bot, since no developer's hand started it, and so does one whose
 * developer chose the bot, has no GitHub sign-in, or may not push, the row
 * saying why; where the developer chose the bot with themselves credited,
 * the trailer names their GitHub account. An
 * agent on its starter's own token writes as the account the token belongs
 * to, read on it, with the bot's trailer where the choice credits it, since
 * the App does not reach its repository, and its pull request is opened on
 * that token alone. Whether a trailer is written is read from the choice
 * as each session starts, so a change takes from the agent's next session,
 * while who authors stays as it was settled. The identity is set by the
 * machine, as the checkout opens, and never by the model, whose
 * instructions say so; when it is set is one rule, read and set as the
 * checkout is made and kept by the checkout for its life
 * (`launchCheckoutRead`), which each machine applies.
 *
 * The agent publishes through `git` and `gh` of its own, so what it
 * published is read off the checkout rather than guessed: the branch
 * checked out as a turn ends is the one its pull request is on, whatever
 * branches it cut, switched, or deleted on the way, and the session's
 * turn-end hook writes it on the agent's row through the host.
 *
 * An agent with no repository has none of this: no clone, no token, and no
 * identity, only an empty working folder where the checkout would stand.
 */

/** Why the checkout or a mint ran nothing, in the host's own words, and what the sandbox's run said where it threw (`RepositoryRefusal`'s `detail`). */
export class CheckoutRefused extends Data.TaggedError("CheckoutRefused")<{
  readonly reason: CoderRefusal | string;
  readonly detail?: string | undefined;
}> {}

/** What a mint or a checkout may reach: GitHub through the App, and the store for the workspace's installation. */
export type CheckoutServices = DatabaseServices | HttpClient.HttpClient | GitHubApp;

/** A read of the workspace's installation that failed, in the host's word for it: GitHub not answering. */
function refusedBy(): CheckoutRefused {
  return new CheckoutRefused({ reason: CODER_REFUSAL.GITHUB_UNAVAILABLE });
}

/** The agent's workspace, whose installation its repository is reached through; none where its starter no longer reaches it. */
function agentWorkspace(target: ConversationTarget, agent: Agent) {
  return workspaceOfAgent(target.userId, agent);
}

/** An account as a commit names it: the name it set, or its login, at the noreply address GitHub links to it. */
function identityOf(user: GitHubUser): CheckoutIdentity {
  return { name: user.name ?? user.login, email: noreplyAddress(user) };
}

/** The starter's Commit author choice, as their preferences hold it; the default where they never chose. */
const commitAuthorOf = (userId: string) =>
  Effect.map(
    readAccountPreferences(userId),
    (row) => row?.preferences.commitAuthor ?? COMMIT_AUTHOR_DEFAULT,
  );

/**
 * Who the agent writes as, read now: the App's bot for an agent an
 * automation started; its starter's own token for an agent on it; the
 * App's bot where the starter chose it; the developer where their GitHub
 * sign-in may push to the repository; the App's bot otherwise, with why. A
 * GitHub that would not answer is the App's bot too, since an agent's start
 * does not wait on it, and only the store's failure is the caller's.
 */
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
    // Note that GitHub refusing the token outright is a sign-in it no longer honors, whatever the row says.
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

/**
 * Who the agent writes as: the author its row holds, or, on its first
 * session, the one read now and settled on the row, which answers the one
 * standing where another session settled it first.
 */
const agentAuthor = /* @__PURE__ */ Effect.fn("web/agentAuthor")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
): Effect.fn.Return<AgentAuthor, StoreFailure, CheckoutServices> {
  if (agent.author !== null) return agent.author;
  const read = yield* readAuthor(target, agent);
  const settled = yield* settleAgentAuthor(target.userId, agent.id, read);

  return Option.getOrElse(settled, () => read);
});

/** Who an agent's commits are by, as its instructions tell it. */
export const COMMIT_BY = {
  DEVELOPER: "developer",
  APP: "app",
} as const;

type CommitBy = (typeof COMMIT_BY)[keyof typeof COMMIT_BY];

/** Whose the agent's commits are, and the trailer naming the other as co-author, where the starter's choice credits one. */
export interface CommitAuthorship {
  readonly by: CommitBy;
  readonly coAuthor: string | undefined;
}

/** A trailer crediting an account as a commit's co-author. */
function coAuthorTrailer(identity: CheckoutIdentity): string {
  return `Co-authored-by: ${identity.name} <${identity.email}>`;
}

/**
 * The trailer the agent's commits end on, for the author settled and the
 * starter's choice read now: the App's bot where the agent writes as its
 * developer, through their sign-in or their own token, which the bot is read
 * on; the developer's GitHub account where they chose the bot to author;
 * none where the choice credits no one, and none for an agent the bot
 * writes for any other reason.
 */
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

  // Note that an agent on its starter's own token reads the bot on that token, which stands where their sign-in may not.
  const token =
    author === AGENT_AUTHOR.TOKEN
      ? (yield* agentRepositoryToken(target, agent)).bearer
      : yield* app.userToken(target.userId);

  const bot = yield* app.appBot(token);

  return coAuthorTrailer({ name: bot.login, email: noreplyAddress(bot) });
});

/**
 * Whose the agent's commits are and the trailer they end on, told to the
 * session as it starts: the developer's where it writes as them, through
 * their sign-in or their own token, and the App's bot's otherwise. A read
 * that fails is logged rather than failing the start: an author unread
 * answers the bot's, as the checkout falls back to it, and a trailer
 * unread answers none.
 */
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

/**
 * A write token for the agent's repository, minted as the App where the
 * installation of its task's workspace still reaches the repository, with
 * the repository as GitHub spells it. An agent that works in other
 * repositories beside its own (`readAgentRepositories`) is minted one token
 * for them all, on the one installation that reaches them
 * (`repositoriesWriteToken`), its own repository the one answered unless
 * the caller names another of them, as `open_pull_request` does for a pull
 * request in one; refused as not reachable, naming the first repository the
 * token does not reach, where one is no longer reached, is reached only on
 * its starter's token, or moved to another installation since it started,
 * and where the one named is none of its repositories. Note that an agent in
 * one repository is minted as it always was.
 */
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
      /** Whose the token is: the App's, or the starter's own with their GitHub login. */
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

/**
 * A Manager's credential where it has no repository of its own: the App's
 * write token over every repository of its workspace's first running
 * installation (`workspaceWriteToken`), named by that installation's
 * account; none where the workspace has no running installation, so a
 * disconnect clears it, and refused as GitHub unavailable where GitHub or
 * the store did not answer, so a renewal leaves the token standing.
 */
const managerWorkspaceCredential = Effect.fnUntraced(function* (agent: Agent) {
  const app = yield* GitHubApp;

  const minted = yield* app
    .workspaceWriteToken(agent.organizationId)
    .pipe(Effect.mapError(refusedBy));

  if (Option.isNone(minted)) return undefined;
  const { bearer, account } = minted.value;

  return {
    token: bearer.token,
    // Note that an App token's rules name no repository (`githubEntry`), so its account stands for one.
    fullName: account ?? "",
    access: { kind: GITHUB_ACCESS.APP },
  } satisfies RepositoryCredential;
});

/**
 * What a launch sets at its firewall beside its swaps, as
 * `agentFirewallSources` mints it, but that a Manager in no repository
 * launches with none, logged, where its workspace's token was not minted,
 * since its chat needs no GitHub to answer and its next message renews it.
 */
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

/**
 * The agent's repository credential minted afresh, as `agentRepositoryToken`
 * mints it, for a firewall write to carry (`../sandbox-firewall.ts`); a
 * Manager with no repository carries its workspace's
 * (`managerWorkspaceCredential`), so it reaches GitHub as one in a
 * repository does; none for a coder with no repository.
 */
export const agentFirewallSources = /* @__PURE__ */ Effect.fn("web/agentFirewallSources")(
  function* (
    target: ConversationTarget,
    agent: Agent,
  ): Effect.fn.Return<FirewallSources, CheckoutRefused, CheckoutServices> {
    if (!hasRepository(agent)) {
      if (agent.kind !== AGENT_KIND.MANAGER) return {};
      const github = yield* managerWorkspaceCredential(agent);

      return github === undefined ? {} : { github };
    }

    return { github: repositoryCredentialOf(yield* agentRepositoryToken(target, agent)) };
  },
);

/** The one write token for every repository the agent works in, its own first, as `agentRepositoryToken` mints it for an agent in several, answering the repository at the place given among them. */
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

/**
 * Who the checkout's commits are by: the developer's GitHub account where
 * the agent writes as them and that account still pushes to the repository,
 * the account a member's own token belongs to where the agent writes on it,
 * read on that token, and the App's bot otherwise, read on the token just
 * minted for the repository. Note that a developer whose push lapsed since
 * the agent started is said in the log and leaves the commits the bot's, as
 * does an agent on a token whose repository an installation reaches since.
 */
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

/** Who the checkout's commits are by, on a token just minted for the repository: the agent's author settled, then the account it names (`commitIdentity`). */
const identityOn = (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  minted: MintedRepository,
) =>
  Effect.flatMap(agentAuthor(target, agent), (author) =>
    commitIdentity(target, agent, author, minted),
  );

/** A refusal of the repository's shell, as the checkout's own. */
function refusedWith(failure: RepositoryRefusal): CheckoutRefused {
  return new CheckoutRefused({ reason: failure.reason, detail: failure.detail });
}

/** The agent's repository as its workspace reaches it: the workspace, the repository as GitHub spells it, its default branch, and its write token with whose it is. */
export interface AgentRepositoryRead {
  readonly workspaceId: string;
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly bearer: GitHubBearer;
  readonly access: GitHubTokenAccess;
}

/** A repository's token as minted for the agent: its bearer, the repository as GitHub spells it, and whose the token is. */
type MintedRepository = Pick<AgentRepositoryRead, "bearer" | "fullName" | "access">;

/**
 * The agent's repository as its workspace reaches it now, read on the one
 * write token a cloud start mints for it (`agentRepositoryToken`): the
 * workspace, the repository as GitHub spells it with its default branch,
 * and the token with whose it is, which the checkout clones or fetches
 * through, the firewall carries, and the commit identity is read on
 * (`agentCheckoutPlan`), so a start mints it once and its checkout waits on
 * nothing else of GitHub's. Refused as not reachable where neither the
 * workspace's installation nor the starter's own token reaches it, and as
 * GitHub unavailable where GitHub did not say.
 */
export const agentRepositoryRead = /* @__PURE__ */ Effect.fn("web/agentRepositoryRead")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
): Effect.fn.Return<AgentRepositoryRead, CheckoutRefused, CheckoutServices> {
  // Note that a store that could not be read refuses as GitHub unavailable.
  const workspace = yield* agentWorkspace(target, agent).pipe(Effect.mapError(refusedBy));

  if (Option.isNone(workspace))
    return yield* new CheckoutRefused({ reason: CODER_REFUSAL.NOT_REACHABLE });
  const minted = yield* agentRepositoryToken(target, agent);

  return { workspaceId: workspace.value, ...minted };
});

/** The agent's write token as the firewall carries it, from the read its start made. */
export function repositoryCredentialOf(read: MintedRepository): RepositoryCredential {
  return { token: read.bearer.token, fullName: read.fullName, access: read.access };
}

/**
 * The agent's repository cloned whole into the sandbox on the read the
 * caller made of it, at the branch it was started on where its row names one
 * and at the default branch otherwise, the read's token standing at the
 * firewall for the clone alone where none stands there for it already
 * (`writeAgentCredential`). The checkout is recorded under the name the
 * agent's row holds. Nothing else is set: no commit identity and no
 * credential, which the launch sets (`finishCheckoutWith`). Note that a
 * start branch deleted since the start fails the clone, which says so in
 * git's own words.
 */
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

/**
 * The agent's checkout made on a fresh fork of its workspace's drive, on
 * the read the caller made of it: the repository's folder on the drive
 * (`folder`) claimed as the checkout and brought up to the branch the agent
 * was started on where its row names one and to the default branch
 * otherwise (`claimWorkspaceCheckout`), or, where the fork holds no
 * checkout there, the repository cloned whole as from the image alone
 * (`cloneAgentRepository`) and linked at its folder, so it stands among the
 * drive's other repositories either way. The token stands at the firewall
 * for the fetch alone where none stands there for it already
 * (`writeAgentCredential`), and the checkout is recorded under the name the
 * agent's row holds. As after a clone, no identity and no credential is
 * set (`finishCheckoutWith`).
 */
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

/**
 * The empty folder an agent with no repository works in, made where a
 * checkout would stand, so its shell and its file reads start there as an
 * agent's with a repository do (`claude-code-sessions.ts`'s and
 * `codex-sessions.ts`'s `cwd`); refused where the
 * sandbox is gone or the folder could not be made. Nothing is cloned and no
 * credential is set at the firewall.
 */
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

/** What a checkout's finish sets of GitHub's: the write token for the firewall, and who the commits are by. */
export interface AgentCheckoutPlan {
  readonly credential: RepositoryCredential;
  readonly identity: CheckoutIdentity;
}

/**
 * What a checkout's finish sets, on the write token its start minted: the
 * token itself, and the commit identity read on it, which a launch reads
 * while its checkout is made, since the checkout waits on the token alone.
 */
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

/** What a launch reads of GitHub for a checkout its machine may make: who its commits are by, and the name of the repository's default branch, which a checkout with no start branch is made at. */
export interface LaunchCheckoutRead {
  readonly identity: CheckoutIdentity;
  readonly defaultBranch: string;
}

/**
 * The one rule for when a checkout's commit identity is set, which every
 * machine applies and none decides for itself: it is read and set as the
 * checkout is made, and the checkout keeps it in its own git config for its
 * life (`@repo/features/checkout-identity`), so neither a developer whose
 * push lapsed since nor GitHub out of reach changes a checkout that stands.
 * A cloud checkout is made as its sandbox opens (`finishCheckoutWith`), and
 * a relaunch sets it again only where it finds the checkout holding none
 * (`machine/sandbox-machine.ts`'s `ownCheckoutRestored`). A device's
 * checkout is made by its Mac at a launch the service cannot tell from a
 * later one, so each launch line carries what is read here, read as a
 * cloud checkout's finish reads it (`agentCheckoutPlan`), and the Mac sets
 * the identity only where the agent's worktree holds none. Where GitHub
 * could not be read, a Mac that keeps its checkout's identity
 * (`DEVICE_CAPABILITY.KEEPS_IDENTITY`) is handed nothing, and refuses only a
 * worktree that holds none; an older one sets what it is handed at every
 * launch, so its launch is refused with the read, as it always was.
 */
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

/**
 * The agent's write token set at the firewall: by a checkout's finish, and
 * in a sandbox just created ahead of its checkout, to stand on past it, so
 * the checkout reaches GitHub through it rather than a read token of its
 * own (`RepositoryFirewall`'s `carries`) and the launch writes it again
 * beside its swaps.
 */
export const writeAgentCredential = /* @__PURE__ */ Effect.fn("web/writeAgentCredential")(
  function* (
    sandbox: RepositorySandbox,
    credential: RepositoryCredential,
  ): Effect.fn.Return<void, CheckoutRefused> {
    const firewall = sandbox.firewall;

    if (firewall === undefined) {
      return yield* new CheckoutRefused({ reason: REPOSITORY_REFUSAL.NO_FIREWALL });
    }

    // The token is revealed only into the firewall rules set for GitHub.
    yield* firewall
      .write({ github: credential })
      .pipe(
        Effect.mapError(() => new CheckoutRefused({ reason: REPOSITORY_REFUSAL.CHECKOUT_FAILED })),
      );
  },
);

/**
 * A checkout's finish in the sandbox, on a plan already read: the write
 * token at the firewall, and the identity set.
 */
export const finishCheckoutWith = /* @__PURE__ */ Effect.fn("web/finishCheckoutWith")(function* (
  sandbox: RepositorySandbox,
  plan: AgentCheckoutPlan,
): Effect.fn.Return<void, CheckoutRefused> {
  yield* writeAgentCredential(sandbox, plan.credential);
  yield* setCheckoutIdentity(sandbox, plan.identity).pipe(Effect.mapError(refusedWith));
});
