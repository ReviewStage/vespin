import type {
  AgentOverviewChecks,
  AgentOverviewConversation,
  AgentOverviewPullRequest,
  ConversationEntry,
} from "@repo/features/agent-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { cliPullRequestRefOf } from "@repo/features/cli-pull-request-ref";
import {
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestViewedAnswer,
} from "@repo/features/pull-request-write-wire";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { answer, CommandFailed, columns, note } from "../output.js";
import { askService, session } from "../session.js";
import { resolveWorkspace } from "../workspace.js";
import { fileDiffLines, fileStatRow } from "./agent-pull-request.js";

const PULL_REQUEST_WORDS = "owner/name#number, or the pull request's page on GitHub";

export const pullRequestArgument = Argument.String("pr|agent").pipe(
  Argument.withDescription(
    `The pull request, as ${PULL_REQUEST_WORDS}, or an agent's id for its pull request`,
  ),
);

export const agentNumberFlag = Flag.Int("number").pipe(
  Flag.optional,
  Flag.withDescription("With an agent's id, another pull request of its repository"),
);

export const NAMED_BY = { REPOSITORY: "repository", AGENT: "agent" } as const;

export const pullRequestNamed = Effect.fnUntraced(function* (
  argument: string,
  number: Option.Option<number>,
) {
  const named = cliPullRequestRefOf(argument);

  if (named === undefined) {
    return {
      by: NAMED_BY.AGENT,
      id: argument,
      ...(Option.isSome(number) && { number: String(number.value) }),
    } as const;
  }

  if (Option.isSome(number)) {
    return yield* new CommandFailed({
      exit: CLI_EXIT.USAGE,
      message: "--number goes with an agent's id alone; a pull request's link names its own.",
    });
  }

  const { workspace } = yield* resolveWorkspace;

  return {
    by: NAMED_BY.REPOSITORY,
    query: {
      workspaceId: workspace.id,
      repository: named.repository,
      number: String(named.number),
    },
  } as const;
});

const readsOf = Effect.fnUntraced(function* (
  named: Effect.Success<ReturnType<typeof pullRequestNamed>>,
) {
  const { hosted } = yield* session;

  if (named.by === NAMED_BY.REPOSITORY) {
    const { query } = named;

    return {
      pullRequest: askService(hosted.pullRequests.pullRequest, query),
      overview: askService(hosted.pullRequests.overviewPullRequest, query),
      checks: askService(hosted.pullRequests.overviewChecks, query),
      conversation: askService(hosted.pullRequests.overviewConversation, query),
      changes: askService(hosted.pullRequests.changes, query),
      viewed: askService(hosted.pullRequests.viewed, query),
    };
  }

  const { by: _by, ...input } = named;

  return {
    pullRequest: askService(hosted.agentPullRequests.pullRequest, input),
    overview: askService(hosted.agentPullRequests.overviewPullRequest, input),
    checks: askService(hosted.agentPullRequests.overviewChecks, input),
    conversation: askService(hosted.agentPullRequests.overviewConversation, input),
    changes: askService(hosted.agents.changes, input),
    viewed: askService(hosted.agentPullRequests.viewed, input),
  };
});

type PullRequestReads = Effect.Success<ReturnType<typeof readsOf>>;

type ReadOf<Name extends keyof PullRequestReads> = Effect.Success<PullRequestReads[Name]>;

interface PullRequestViewJson {
  pullRequest?: ReadOf<"pullRequest">["pullRequest"];
  branch?: ReadOf<"pullRequest">["branch"];
  overview?: ReadOf<"overview">["pullRequest"];
  checks?: ReadOf<"checks">["pullRequest"];
  conversation?: ReadOf<"conversation">["pullRequest"];
  changes?: ReadOf<"changes">["pullRequest"];
  viewed?: ReadOf<"viewed">;
}

function indented(text: string, indent = "    "): string[] {
  return text === "" ? [] : text.split("\n").map((line) => `${indent}${line}`);
}

function overviewLines(
  pullRequest: { readonly checks: string; readonly additions: number; readonly deletions: number },
  overview: AgentOverviewPullRequest | null,
): string[] {
  const counts = `checks ${pullRequest.checks}  +${pullRequest.additions} -${pullRequest.deletions}`;

  if (overview === null) return [counts];
  const labels = overview.labels?.map((label) => label.name).join(", ") ?? "";

  return [
    `${overview.title} #${overview.number}`,
    `${overview.state}  merge ${overview.merge}  ${counts}`,
    `${overview.base} <- ${overview.head}${overview.author === undefined ? "" : `  by ${overview.author.login}`}`,
    ...(labels === "" ? [] : [`labels: ${labels}`]),
    overview.url,
    "",
    ...(overview.body ?? "").split("\n"),
  ];
}

function checksLines(checks: AgentOverviewChecks | null): string[] {
  if (checks === null) return ["No checks."];

  return [
    ...columns(checks.checks.map((check) => [check.state, check.name, check.url ?? ""])),
    ...columns(
      (checks.deployments ?? []).map((deployment) => [
        deployment.state,
        deployment.environment,
        deployment.url ?? "",
      ]),
    ),
  ];
}

function entryLines(entry: ConversationEntry): string[] {
  const state = entry.state === undefined ? entry.kind : `${entry.kind} ${entry.state}`;
  const at = new Date(entry.at).toISOString();

  return [
    `${entry.by.login} (${state}) ${at}`,
    ...indented(entry.body),
    ...(entry.threads ?? []).flatMap((thread) => [
      `    ${thread.path}${thread.line === null ? "" : `:${thread.line}`}${thread.resolved ? " (resolved)" : ""}`,
      ...thread.comments.flatMap((comment) => [
        `      ${comment.by.login}:`,
        ...indented(comment.body, "        "),
      ]),
    ]),
    "",
  ];
}

function conversationLines(conversation: AgentOverviewConversation | null): string[] {
  if (conversation === null) return ["No conversation."];

  return [
    ...(conversation.earlier > 0
      ? [`${conversation.earlier} earlier entries are on GitHub alone.`, ""]
      : []),
    ...conversation.conversation.flatMap(entryLines),
    ...columns(conversation.reviewers.map((reviewer) => [reviewer.state, reviewer.by.login])),
  ];
}

function viewedMarks(viewed: PullRequestViewedAnswer) {
  return viewed.outcome === PULL_REQUEST_WRITE_OUTCOME.DONE
    ? new Map(viewed.files.map((file) => [file.path, file.state]))
    : undefined;
}

export const viewCommand = Command.make(
  "view",
  {
    pr: pullRequestArgument,
    number: agentNumberFlag,
    checks: Flag.Boolean("checks").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Its head's checks and deployments"),
    ),
    conversation: Flag.Boolean("conversation").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Its comments and reviews, with their review threads"),
    ),
    diff: Flag.Boolean("diff").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Every changed file's patch"),
    ),
    stat: Flag.Boolean("stat").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Each changed file as one line, with whether you marked it viewed"),
    ),
  },
  ({ pr, number, checks, conversation, diff, stat }) =>
    Effect.gen(function* () {
      const reads = yield* readsOf(yield* pullRequestNamed(pr, number));
      const overview = !(checks || conversation || diff || stat);
      const json: PullRequestViewJson = {};
      const lines: string[] = [];
      let ids: readonly string[] | undefined;

      if (overview) {
        const published = yield* reads.pullRequest;
        const read = yield* reads.overview;
        json.pullRequest = published.pullRequest;
        json.branch = published.branch;
        json.overview = read.pullRequest;

        if (published.pullRequest === null) {
          lines.push("No pull request: the agent opened none yet.");
        } else {
          lines.push(...overviewLines(published.pullRequest, read.pullRequest));
          ids = [published.pullRequest.url];
        }
      }

      if (checks) {
        const read = yield* reads.checks;
        json.checks = read.pullRequest;
        lines.push(...checksLines(read.pullRequest));
      }

      if (conversation) {
        const read = yield* reads.conversation;
        json.conversation = read.pullRequest;
        lines.push(...conversationLines(read.pullRequest));
      }

      if (diff || stat) {
        const { pullRequest: changes } = yield* reads.changes;
        json.changes = changes;

        if (changes?.truncated === true) {
          yield* note(`GitHub listed only the first ${changes.files.length} files.`);
        }

        const files = changes?.files ?? [];
        ids = files.map((file) => file.path);

        if (stat) {
          const viewed = yield* reads.viewed;
          json.viewed = viewed;
          const marks = viewedMarks(viewed);

          if (marks === undefined) yield* note("Could not read which files you marked viewed.");
          lines.push(
            ...columns(files.map((file) => [...fileStatRow(file), marks?.get(file.path) ?? ""])),
          );
        }

        if (diff) lines.push(...files.flatMap(fileDiffLines));
      }

      yield* answer({ json, lines, ...(ids !== undefined && { ids }) });
    }),
).pipe(
  Command.withDescription(
    "Read an agent's pull request, or any of a repository the workspace reaches: its overview, checks, conversation, or diff",
  ),
  Command.withExamples([
    { command: "vespin pr view acme/relay#42", description: "Its overview and description" },
    {
      command: "vespin pr view https://github.com/acme/relay/pull/42 --checks --conversation",
      description: "Its checks, then its comments and reviews",
    },
    {
      command: "vespin pr view acme/relay#42 --stat",
      description: "Its files, and which you viewed",
    },
    { command: "vespin pr view acme/relay#42 --diff", description: "Every file's patch" },
    {
      command: "vespin pr view <agent-id> --conversation",
      description: "The agent's own pull request's comments and reviews",
    },
  ]),
);
