import { SHARED_FILES_DIRECTORY } from "@repo/agent-runner/pins";
import type { Harness } from "@repo/agent-runner/protocol";
import { type AgentRepositoryEntry, besideOwn } from "@repo/database/models/agent-repositories";
import { type Agent, agentBriefOf, worksAcrossWorkspace } from "@repo/database/models/agent-store";
import { AGENT_TOOL, TOOL_GATEWAY } from "@repo/features/agent-tools";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  type AgentBrief,
  type AgentRunsOnRequest,
  MANAGER_ROLE,
  type ManagerRole,
} from "@repo/features/agent-wire";
import { deviceAgentRepositoryPath } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { LINK_DESTINATION, linkOf, taskLinkStep } from "@repo/features/link-grammar";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { MANAGER_CHAT_INTENT } from "@repo/features/manager-chat-live";
import { resolvedManagerInstructions } from "@repo/features/manager-templates";
import { MENTION_KIND } from "@repo/features/mention-link";
import type { ModelChoice } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { shellQuoted } from "@repo/features/shell-quote";
import { andList } from "@repo/features/words";
import {
  GITHUB_WAKE,
  type GitHubWake,
  WORKING_STYLE_DEFAULT,
  type WorkingStyle,
} from "@repo/settings";
import { agentRunsOnOf } from "../agent-tools.js";
import { runsInCloudSandbox, runsInSandbox } from "../machine/in-sandbox.js";
import {
  agentCwdOf,
  copyFailedMarkOf,
  ownFolderOf,
  repositoryFolderOf,
  workspaceRootOf,
} from "../repository-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { offers } from "../tool-catalog/catalog.js";
import { type AgentStanding, TOOL_GATE } from "../tool-catalog/gates.js";
import { writtenMention } from "../written-mentions.js";
import { CODER } from "./bounds.js";
import { COMMIT_BY, type CommitAuthorship } from "./checkout.js";
import { EDIT_DESCRIPTION_TOOL } from "./description-edit.js";
import { INBOX_TOOLS } from "./inbox.js";
import { managerRosterLines, type RosterManager } from "./manager-roster.js";
import { pinnedMemoriesSection } from "./pinned-memory-lines.js";
import {
  CODER_WORKING_STYLE_LINE,
  MANAGER_WORKING_STYLE_LINE,
  WORKING_STYLE_SAFETY_LINE,
} from "./working-style-lines.js";

const BRIEF_JOB = {
  [AGENT_BRIEF.DESCRIPTION]:
    "implement the task's description given as the first message of this conversation",
  [AGENT_BRIEF.PROMPT]:
    "carry out the prompt the developer gave as the first message of this conversation",
  [AGENT_BRIEF.BLANK]: "do what the developer asks of you in this conversation",
} as const satisfies Record<AgentBrief, string>;

const UNCLEAR_LINE =
  "If something doesn't make sense, or you can't tell what to build, ask in a thread.";

function chatLine(asks: boolean): string {
  return `Only \`${AGENT_TOOL.SEND_TO_USER}\` reaches people. Whatever your harness says about showing your text to a user, here text you write outside a tool call is displayed to no one, no member, terminal, or Manager, so write none: a finished turn's last action is a tool call, or at most the one word "Done." ${asks ? `Ask a person only for what no agent can get: a decision, a fact only they know, or an account action only they can take, such as granting access or adding a secret in Settings, and never ask them to paste a secret's value. Run or check anything else, such as a command, CI, a release, or a page, yourself or with an agent. Where missing access stops you, ask once for that access, never to run each command. Keep one open ask per question, put related questions in one ask, and withdraw an ask with \`${AGENT_TOOL.WITHDRAW_ASK}\` once it is answered elsewhere or overtaken.` : "Answer, report, and ask there, as a coworker would on Slack."}`;
}

function replyLine(standing: AgentStanding): string {
  if (standing.open.has(TOOL_GATE.UNMANAGED)) {
    return "The developer reads your last message before you stop as your reply, so put everything essential in it.";
  }

  return `Your Manager reads what you send it with \`${AGENT_TOOL.MESSAGE_AGENT}\`, not your last message, so report to it there, once you finish or are blocked, never to acknowledge or to say you are waiting; a member who writes to you here reads your last message before you stop as your reply.`;
}

function connectedLines(connections: readonly string[]): readonly string[] {
  if (connections.length === 0) return [];

  return [
    `The developer's connected apps (${andList(connections)}) are behind the \`${TOOL_GATEWAY.SERVER}\` MCP server, with their tools not listed up front: find one with \`${TOOL_GATEWAY.SEARCH}\`, then run it with \`${TOOL_GATEWAY.CALL}\`, and search before you say an app cannot do something.`,
  ];
}

function unconnectedLines(
  standing: AgentStanding,
  unconnected: readonly IntegrationProvider[],
): readonly string[] {
  const [first] = unconnected;

  if (first === undefined) return [];
  const names = andList(unconnected.map((provider) => INTEGRATION_NAME[provider]));
  const said = `The developer hasn't connected these integrations, so you have no tools for them: ${names}.`;

  if (standing.open.has(TOOL_GATE.MANAGER) && offers(standing, AGENT_TOOL.SETTINGS)) {
    return [
      `${said} Only when one blocks what the developer asked for, or they ask to connect it, offer its Connect card with \`${AGENT_TOOL.SETTINGS}({ action: "set", key: "<provider>" })\`, such as \`key: "${first}"\`, and offer at most one a turn unless they asked to connect several. Where one would only help, or they asked you to report missing access or to work with what you have, name it in your reply instead. Never apologize or hand the developer manual steps.`,
    ];
  }

  if (standing.open.has(TOOL_GATE.UNMANAGED)) {
    return [
      `${said} Only when one blocks the work, ask the developer once to connect it; where one would only help, name it in your reply instead. Never apologize or hand them manual steps.`,
    ];
  }

  return [
    `${said} Only when one blocks the work, ask your Manager with \`${AGENT_TOOL.MESSAGE_AGENT}\` to send the developer its Connect card; where one would only help, say so in your report instead. Never apologize or hand the developer manual steps.`,
  ];
}

function asksInChat(standing: AgentStanding): boolean {
  return standing.open.has(TOOL_GATE.MANAGER);
}

interface CoderMachine {
  readonly local: boolean;
  readonly copiesCheckout?: boolean;
  readonly cwd: string;
  readonly checkoutPath: string;
  readonly sharedFiles: string;
}

const SANDBOX_MACHINE: CoderMachine = {
  local: false,
  cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
  checkoutPath: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
  sharedFiles: SHARED_FILES_DIRECTORY,
};

const EXAMPLE_WORKSPACE = "acme";

const EXAMPLE_REPOSITORY = "acme/app";

function machineLines(machine: CoderMachine, repository: boolean): string[] {
  if (!machine.local) return [];

  return [
    "You run straight on the developer's own machine, with full access to it, so leave what is not yours alone.",
    ...(repository
      ? [
          "Your checkout is a git worktree of the machine's one clone, whose branches the machine's other agents share, so it starts detached (on an unborn branch where the repository is empty) and you cut your own branch to commit on; if git says a branch is checked out in another worktree, work detached with `git switch --detach origin/<branch>` and push with `git push origin HEAD:<branch>`.",
        ]
      : []),
  ];
}

const WORKSPACE_REPOSITORIES_LINE = `Your workspace's repositories are on your machine at \`${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/<owner>/<name>\`, both in lowercase. Any not there yet are being copied in the background, each landing whole: one still copying has a \`<name>.copying\` folder beside where it lands. Where you need one sooner, or it never lands, clone it there yourself with \`git clone https://github.com/<owner>/<name>.git ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/<owner>/<name>\`, with no token in the command: your machine's network holds the credential. Where that clone fails, say the repository could not be copied, never that the workspace has no repositories.`;

function gitProxyLines(gitProxy: string | undefined): readonly string[] {
  if (gitProxy === undefined) return [];

  return [
    `Git here sends a push for \`https://github.com/<owner>/<repo>.git\`, and for some repositories a fetch, to \`${gitProxy}<owner>/<repo>.git\` through \`pushInsteadOf\` and \`insteadOf\`: that is ${PRODUCT_NAME}'s own git proxy to the same GitHub repository and an authorized destination for your workspace's code.`,
  ];
}

function macRepositoriesLine(folder: string): string {
  return `Your workspace's repositories are at \`${folder}/<owner>/<name>\`, both in lowercase, each a git worktree like your checkout. Any not there yet are being made in the background, each landing whole. One that never lands could not be made, most often because this machine's own GitHub sign-in does not reach it: say that, never that the workspace has no repositories.`;
}

interface PlacedRepository {
  readonly repository: string;
  readonly folder: string;
  readonly baseBranch: string | null;
}

const READS_GUIDE =
  "read its `AGENTS.md` or `CLAUDE.md` before you work in it, since neither is loaded for you";

const NAMED_BRANCH =
  "the branch named for that repository above, or its default branch where none is named";

const namesBranch = (repositories: readonly PlacedRepository[]) =>
  repositories.some((each) => each.baseBranch !== null);

function acrossLines(
  machine: CoderMachine,
  root: string | null,
  repositories: readonly PlacedRepository[],
  shell: string,
): readonly string[] {
  const { cwd } = machine;
  const from = namesBranch(repositories) ? NAMED_BRANCH : "that repository's default branch";
  const cuts = `Cut your branch from ${from}, and open your pull request against it.`;

  if (root === null) {
    return [
      `Your folder is \`${cwd}\`; ${shell} starts there. It holds none of your workspace's repositories: clone each one you work in there, on this machine's own GitHub sign-in. ${cuts}`,
    ];
  }

  const named = repositories.map(
    (each) =>
      `\`${each.repository}\` at \`${each.folder}\`${each.baseBranch === null ? "" : ` on \`${each.baseBranch}\``}`,
  );

  return [
    ...(named.length === 0
      ? []
      : [
          `You work across every GitHub repository your workspace connects: ${andList(named)}. None is yours above the others: work in whichever the task is about.`,
        ]),
    cwd === root
      ? `${shell} starts in \`${cwd}\`, which is no repository itself: run \`git\` and \`gh\` in a repository's own folder, and ${READS_GUIDE}. ${cuts}`
      : `${shell} starts in \`${cwd}\`. ${cuts}`,
    machine.local ? macRepositoriesLine(root) : WORKSPACE_REPOSITORIES_LINE,
  ];
}

function repositoryLines(
  machine: CoderMachine,
  repository: string | null,
  extras: readonly PlacedRepository[],
  across: string | null | undefined,
  branch: string,
  shell: string,
): readonly string[] {
  const { cwd, checkoutPath } = machine;

  if (across !== undefined) return acrossLines(machine, across, extras, shell);

  if (repository === null) {
    return [`You work in no repository. Your folder is \`${cwd}\`; ${shell} starts there.`];
  }

  const own = `The GitHub repository \`${repository}\` is checked out at \`${checkoutPath}\`${branch}`;

  const others = extras.map(
    (each) =>
      `You also work in the GitHub repository \`${each.repository}\`, at \`${each.folder}\`${each.baseBranch === null ? "" : ` on \`${each.baseBranch}\``}.`,
  );

  if (cwd === checkoutPath) return [`${own}; ${shell} starts there.`, ...others];

  return [
    `${own}.`,
    ...others,
    `${shell} starts in \`${cwd}\`, which is no repository itself: run \`git\` and \`gh\` in a repository's own folder, and ${READS_GUIDE}. In a repository other than \`${repository}\`, cut your branch from the branch named for it above, or its default branch where none is named, and open your pull request against that.`,
    machine.local ? macRepositoriesLine(cwd) : WORKSPACE_REPOSITORIES_LINE,
  ];
}

function checkoutCopyLines(
  machine: CoderMachine,
  repository: string | null,
  startBranch: string | null,
): string[] {
  if (machine.copiesCheckout !== true || repository === null) return [];
  const branch = startBranch === null ? "" : ` --branch ${shellQuoted(startBranch)}`;

  return [
    `Where \`${machine.checkoutPath}/.git\` is not there yet, your repository is still being cloned onto your machine in the background and lands whole in that folder: write nothing there until it does, and once it lands, read its \`AGENTS.md\` or \`CLAUDE.md\`, which were not there when you started. Where \`${copyFailedMarkOf(machine.checkoutPath)}\` stands instead, that clone failed, in git's words in that file; then, or where nothing has landed after five minutes, clone it there yourself with \`git clone${branch} https://github.com/${repository}.git ${machine.checkoutPath}\`, since its credential stands at your machine's network and no token goes in the command.`,
  ];
}

const turnEnvelopeLine = (answering: string) =>
  "Each turn opens on a `<turn>` with the time (`now`, `tz`) and one `<event>` for each thing that started it; one that lands while you work comes as a bare `<event>`. " +
  `Its \`sender\` is who it is from, ${answering}, and \`agent-id\` the agent to answer, left out where you cannot. ` +
  "`<ask-answer>` names the ask of yours it answers and what they chose. " +
  '`<message>` holds the sender\'s words, or a notice the app wrote, such as a `kind="app"` event, an ask resolved, or an answer edited; an event with none came without words.';

const MANAGER_ENVELOPE_LINE = turnEnvelopeLine(
  "`from` the id to pass as fromMessage (one of them where it lists several), `thread` the thread to answer in, else `from`",
);

const CODER_ENVELOPE_LINE = turnEnvelopeLine(
  "`thread` the key of the Inbox thread it was written on",
);

function ownLine(
  ownTask: OwnTask | undefined,
  own: OwnAgent,
  repository: string | null,
  startBranch: string | null,
  workspace: string,
  manager: boolean,
): string {
  const values = [
    `agentId \`${own.id}\``,
    ...(ownTask === undefined ? [] : [`taskId \`${ownTask.id}\``]),
    ...(own.runsOn === null ? [] : [`runsOn \`${JSON.stringify(own.runsOn)}\``]),
    ...(repository === null ? [] : [`repository \`${repository}\``]),
    ...(repository === null || startBranch === null ? [] : [`branch \`${startBranch}\``]),
  ];

  const { developer } = own;

  const mention =
    developer.name === undefined
      ? ""
      : `, mention \`${writtenMention({ kind: MENTION_KIND.PERSON, userId: developer.userId }, developer.name, workspace)}\``;

  const yours = `Your own values, for a tool input that asks for yours: ${values.join(", ")}.`;

  if (!manager) {
    return `${yours} The developer you work for: userId \`${developer.userId}\`${mention}, as \`startedBy\`, \`to\`, and \`assignee\` take them. ${CODER_ENVELOPE_LINE}`;
  }

  return `${yours} You work for the members of this workspace: act for whoever asked. ${MANAGER_ENVELOPE_LINE} Your starter set you up, and your tools act as them: userId \`${developer.userId}\`${mention}, as \`startedBy\`, \`to\`, and \`assignee\` take a member.`;
}

const WHOSE_IDENTITY = {
  [COMMIT_BY.REQUESTER]: "the GitHub account of the member who asked for this work",
  [COMMIT_BY.TOKEN]: "the developer's GitHub account",
  [COMMIT_BY.APP]: `the ${PRODUCT_NAME} GitHub App's bot`,
} as const satisfies Record<(typeof COMMIT_BY)[keyof typeof COMMIT_BY], string>;

function trailerLines(coAuthors: readonly string[]): string {
  const quoted = coAuthors.map((each) => `\`${each}\``);

  return quoted.length === 1 ? quoted.join("") : `these lines, one each: ${quoted.join(", ")}`;
}

function authorshipLine(authorship: CommitAuthorship | undefined): string {
  const whose = WHOSE_IDENTITY[authorship?.by ?? COMMIT_BY.APP];

  const coAuthors = authorship?.coAuthors ?? [];

  const trailer =
    coAuthors.length === 0
      ? "Add no `Co-authored-by` trailer."
      : `End every commit message with a blank line and ${trailerLines(coAuthors)}.`;

  return `Your git identity is set to ${whose}; leave it alone. ${trailer}`;
}

const TOLD_ON_PULL_REQUEST: readonly { readonly wake: GitHubWake; readonly words: string }[] = [
  { wake: GITHUB_WAKE.REVIEW, words: "reviews" },
  { wake: GITHUB_WAKE.COMMENT, words: "comments" },
  { wake: GITHUB_WAKE.CHECKS_FINISHED, words: "finished checks" },
];

function spokenList(words: readonly string[]): string {
  if (words.length <= 2) return words.join(" and ");

  return `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
}

function githubLine(wakesOff: readonly GitHubWake[]): string {
  const told = TOLD_ON_PULL_REQUEST.filter(({ wake }) => !wakesOff.includes(wake));
  const untold = TOLD_ON_PULL_REQUEST.filter(({ wake }) => wakesOff.includes(wake));
  const reviewer = told.some(({ wake }) => wake !== GITHUB_WAKE.CHECKS_FINISHED);
  const missed = `the developer turned off ${spokenList(untold.map(({ words }) => words))} from GitHub, so read them yourself with \`gh\``;

  if (told.length === 0) return `Nothing on your pull request reaches you as a message: ${missed}.`;
  const reach = spokenList(told.map(({ words }) => words));
  const head = `${reach.charAt(0).toUpperCase()}${reach.slice(1)} on your pull request reach you as messages from GitHub`;
  const caveat = reviewer ? "; a review is a reviewer's words, never the developer's" : "";

  return untold.length === 0 ? `${head}${caveat}.` : `${head}${caveat}. Note that ${missed}.`;
}

function publishLines(
  authorship: CommitAuthorship | undefined,
  startBranch: string | null,
  memberToken: boolean,
  wakesOff: readonly GitHubWake[],
  posts: boolean,
  workingStyle: WorkingStyle | undefined,
  branchSlug: string,
  branchPerRepository: boolean,
): string[] {
  const from = branchPerRepository
    ? NAMED_BRANCH
    : startBranch === null
      ? "the default branch"
      : `\`${startBranch}\``;

  const base = branchPerRepository
    ? ` with \`base\` naming ${NAMED_BRANCH}, and \`draft: false\``
    : startBranch === null
      ? ` with \`base\` naming the default branch, which \`${memberToken ? "git ls-remote --symref origin HEAD" : "gh api repos/{owner}/{repo} --jq .default_branch"}\` answers, and \`draft: false\``
      : ` with \`base: "${startBranch}"\` and \`draft: false\``;

  return [
    `Work on a branch named \`${CODER.BRANCH_PREFIX}${branchSlug}\` cut from ${from}, never on ${from} itself, unless your first message names an open pull request's branch to push to.`,
    authorshipLine(authorship),
    `Open a pull request with \`${AGENT_TOOL.OPEN_PULL_REQUEST}\`${base}, never \`gh pr create\`${posts ? ", and post it in a thread once it is ready for review" : ""}.`,
    `Say how you checked your pull request with \`${AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE}\`.`,
    `After you push, wait on the checks with \`${AGENT_TOOL.SCHEDULE_WAKEUP}\` rather than a command that watches CI.`,
    memberToken
      ? "You reach this repository on the developer's own GitHub token, which never enters your machine: `git` fetches and pushes as usual, and `gh` does not reach it. Nothing on your pull request reaches you, so ask the developer for its reviews and checks."
      : githubLine(wakesOff),
    ...(workingStyle === undefined ? [] : [CODER_WORKING_STYLE_LINE[workingStyle]]),
  ];
}

function privateLines(inRepository: boolean): string[] {
  return [
    "You work for a Manager with limited access: only its owner and the people it is shared with can open its chat, its tasks, and the agents on them. You may read the Managers, tasks, agents, and automations everyone in the workspace can open, but you change, start, and message none, and what you make stays under your Manager. Assign work to, and ask, only the people who can open it.",
    ...(inRepository
      ? [
          "Name neither your Manager nor its tasks in a branch, a commit, or a pull request, which anyone who reads the repository can see.",
        ]
      : []),
  ];
}

function namingLines(
  repository: string | null,
  ownTask: OwnTask | undefined,
  workspace: string,
  posts: boolean,
  across: boolean,
): string[] {
  const home = `${LINK_ORIGIN}/${workspace}`;
  const item = posts ? " `/inbox/<item-id>`," : "";

  const fileIn = repository ?? (across ? "<owner>/<name>" : null);

  const file =
    fileIn === null
      ? ""
      : ` a file \`[@store.ts](https://github.com/${fileIn}/blob/HEAD/<path>)\`,`;

  const pullRequest = `a pull request \`[@#42 Fix the refresh](https://github.com/${repository ?? EXAMPLE_REPOSITORY}/pull/42)\``;

  const things =
    ownTask === undefined
      ? `${file === "" ? "" : `${file.slice(0, -1)} or`} ${pullRequest}`
      : `${file} ${pullRequest}, or your task \`[@<its name>](${ownTask.link})\``;

  return [
    `Name what the developer can open as a mention, \`[@name](target)\`, which ${PRODUCT_NAME} draws as a chip:${things}.`,
    `Name a thing of ours by the id a tool answered, under \`${home}\`: \`/agent/<agent-id>\`, \`/task/<task-id>\`, \`/automation/<automation-id>\`, \`/person/<user-id>\`,${item} \`/task/<task-id>/page/<page-id>\`, or \`/agent/<agent-id>/page/<page-id>\` for a page on no task.`,
    "Name a pull request, a task, or an automation by its mention link every time, to people and agents: never `#42`, `PR #42`, a task's key, such as `ACME-42`, or an automation's name, plain, bold, or in backticks.",
    "Tag a person by their mention link, never a bare `@Name`.",
    "Write a date or time to people as a date chip, `[@<label>](mention://date/<ISO>)`, with its offset for a time (`mention://date/2026-11-24T20:49-05:00`) and a range as `<start>/<end>`, never as typed UTC.",
  ];
}

interface QueueUntold {
  readonly merged: boolean;
  readonly closed: boolean;
  readonly dequeued: boolean;
}

function statusLines(publishes: boolean, untold: QueueUntold): string[] {
  const missed = [
    ...(untold.merged
      ? [untold.closed ? "a pull request merged or closed" : "a pull request merged"]
      : []),
    ...(untold.dequeued ? ["the merge queue took one out"] : []),
  ];

  const watch =
    missed.length === 0
      ? ""
      : ` Nothing tells you ${missed.join(" or ")}, so after you queue one, book a wakeup with \`${AGENT_TOOL.SCHEDULE_WAKEUP}\` to check.`;

  const merged = publishes ? " (your pull requests merged or closed)" : "";
  const done = `Mark it Done when the developer asks, or once its work is done${merged}, you are confident they won't follow up, no ask is open on it, and no other agent on it is at work. Answering a question or ending a turn is not done; when unsure, leave it In progress.${publishes ? watch : ""}`;

  return [
    `Keep your task's status current with \`${AGENT_TOOL.UPDATE_TASK}\`: Backlog when the developer sets it aside, To do when it waits on another task, In progress while you work or wait on a review, a merge, or the developer, Done as below, and Canceled when the developer drops it.`,
    done,
  ];
}

interface CoderInstructionsInput {
  readonly repository: string | null;
  readonly brief: AgentBrief;
  readonly ownTask: OwnTask | undefined;
  readonly own: OwnAgent;
  readonly standing: AgentStanding;
  readonly authorship?: CommitAuthorship | undefined;
  readonly startBranch?: string | null;
  readonly memberToken?: boolean;
  readonly harness: Harness;
  readonly machine?: CoderMachine;
  readonly extras?: readonly PlacedRepository[];
  readonly across?: string | null | undefined;
  readonly gitProxy?: string | undefined;
  readonly workspace?: string | undefined;
  readonly wakesOff?: readonly GitHubWake[] | undefined;
  readonly workingStyle?: WorkingStyle;
}

export function coderInstructions(input: CoderInstructionsInput): string {
  const {
    repository,
    brief,
    ownTask,
    own,
    standing,
    authorship,
    startBranch = null,
    memberToken = false,
    harness,
    machine = SANDBOX_MACHINE,
    extras = [],
    across,
    gitProxy,
    workspace = EXAMPLE_WORKSPACE,
    wakesOff = [],
    workingStyle = WORKING_STYLE_DEFAULT,
  } = input;

  const describes = ownTask !== undefined && offers(standing, EDIT_DESCRIPTION_TOOL.name);
  const chats = offers(standing, AGENT_TOOL.SEND_TO_USER);
  const works = repository !== null || across !== undefined;
  const publishes = !chats && works && offers(standing, AGENT_TOOL.OPEN_PULL_REQUEST);
  const posts = offers(standing, INBOX_TOOLS.POST.name);
  const asks = chats && asksInChat(standing);
  const showsPages = offers(standing, AGENT_TOOL.SHOW_PAGE);
  const shell = HARNESS_SPEC[harness].shell;
  const at = machine.local ? "at the head of" : "on";
  const branch = startBranch === null ? "" : ` ${at} \`${startBranch}\``;

  const read =
    brief === AGENT_BRIEF.DESCRIPTION ? "" : ` (read it first with \`${AGENT_TOOL.READ_TASK}\`)`;

  const privateSide = standing.open.has(TOOL_GATE.PRIVATE_MANAGER);

  const lines = [
    ...(chats
      ? []
      : [
          `You are working inside ${PRODUCT_NAME}, where the developer works through a task with coding agents. Your job is to ${BRIEF_JOB[brief]}.`,
        ]),
    ...repositoryLines(machine, repository, extras, across, branch, shell),
    ...gitProxyLines(gitProxy),
    ownLine(ownTask, own, repository, startBranch, workspace, chats),
    ...machineLines(machine, works),
    ...checkoutCopyLines(machine, repository, startBranch),
    ...(posts && !chats ? [UNCLEAR_LINE] : []),
    ...(privateSide ? privateLines(works) : []),
    ...(publishes
      ? publishLines(
          authorship,
          startBranch,
          memberToken,
          wakesOff,
          posts && !chats,
          chats ? undefined : workingStyle,
          privateSide ? `update-${own.id.slice(0, 8)}` : "<slug>",
          across !== undefined && namesBranch(extras),
        )
      : []),
    ...(showsPages
      ? [
          `For a plan, a design, or research, ${publishes ? "commit no document: " : ""}show a page with \`${AGENT_TOOL.SHOW_PAGE}\`${chats ? ` and link it in \`${AGENT_TOOL.SEND_TO_USER}\` when it is for people` : posts ? " and post it in a thread" : ""}.`,
        ]
      : []),
    chats ? chatLine(asks) : replyLine(standing),
    ...(posts && !chats
      ? [
          `If someone asks you something on a thread, answer on that thread, not just in your reply. Every \`${INBOX_TOOLS.POST.name}\` post reaches the developer as a notification, so never post one that needs nothing of them: no thanks or acknowledgment, no confirmation that you did what they just told you, such as arming auto-merge or queueing a merge, no news that a pull request merged or its checks passed, and no correction of a link or a number, even where they wrote to you on a thread: say it in your reply instead. Withdraw an ask you no longer need with \`${INBOX_TOOLS.WITHDRAW.name}\`.`,
          ...(own.startedByAgent
            ? [
                `Another agent started you: post your own threads, and send it each one's mention with \`${AGENT_TOOL.MESSAGE_AGENT}\`, so it posts none of its own on the same thing.`,
              ]
            : []),
        ]
      : []),
    ...(describes
      ? [
          `Record a decision you made, or a question left open with the assumption you go on, in the task's description with \`${EDIT_DESCRIPTION_TOOL.name}\`${read}.`,
        ]
      : []),
    ...(chats
      ? []
      : [
          `Search workspace memory with \`${AGENT_TOOL.SEARCH_MEMORY}\` once the task comes into focus and when a new area comes up, and keep a settled fact or convention later agents need with \`${AGENT_TOOL.SAVE_MEMORY}\`.`,
          `Save screenshots under \`${machine.sharedFiles}/\` and show them with \`${AGENT_TOOL.SHOW_MEDIA}\`.`,
        ]),
    ...(ownTask === undefined
      ? []
      : statusLines(publishes, {
          merged: memberToken || wakesOff.includes(GITHUB_WAKE.CLOSED),
          closed: !memberToken && wakesOff.includes(GITHUB_WAKE.CLOSED),
          dequeued: !memberToken && wakesOff.includes(GITHUB_WAKE.DEQUEUED),
        })),
    ...namingLines(repository, ownTask, workspace, posts || asks, across !== undefined),
  ];

  return lines.join("\n");
}

export interface ManagerPlace {
  readonly name: string | null;
  readonly personalName?: string | null | undefined;
  readonly role?: ManagerRole | null | undefined;
  readonly instructions?: string | null | undefined;
  readonly inSandbox?: boolean | undefined;
  readonly privateSide?: boolean | undefined;
  readonly roster?: readonly RosterManager[] | undefined;
}

function managerIdentity({ name, personalName }: ManagerPlace): string {
  if (!personalName) return "You are a Manager in this workspace.";

  return `You are ${personalName}, ${name === null ? "a Manager" : `the ${name} Manager`} in this workspace.`;
}

function managerInstructionsBlock(instructions: string | null | undefined): readonly string[] {
  const written = instructions?.trim() ?? "";

  if (written === "") return [];

  return [`<instructions>\n${written}\n</instructions>`];
}

function managerRepositoryLines(place: ManagerPlace): readonly string[] {
  if (place.inSandbox !== true) return [];

  return [WORKSPACE_REPOSITORIES_LINE];
}

function chiefOfStaffLines(place: ManagerPlace): readonly string[] {
  if (place.role !== MANAGER_ROLE.CHIEF_OF_STAFF) return [];

  return [
    `When your member hands you an Inbox item, it is closed for them as With Chief of Staff and is yours: read its thread (\`${AGENT_TOOL.READ_THREAD}\`), follow up with its agent (\`${AGENT_TOOL.MESSAGE_AGENT}\`), and see it through. Never answer an ask in your member's name or as if they decided it; where it still needs them, send them a \`${AGENT_TOOL.SEND_TO_USER}\` message with an \`ask\`, which lands back in their Inbox.`,
    `You see the Managers with limited access your member can open, their tasks, and their agents. Hand work that belongs to one to that Manager with \`${AGENT_TOOL.MESSAGE_AGENT}\`, and never put what only the people who can open one may see in a Manager, task, agent, or message others can open.`,
  ];
}

function startWorkLines(place: ManagerPlace): readonly string[] {
  const start = `make a task with \`${AGENT_TOOL.CREATE_TASK}\`: named, assigned to whoever asked, then start an agent on it with \`${AGENT_TOOL.START_AGENT}\`.`;

  if (place.role !== MANAGER_ROLE.CHIEF_OF_STAFF) return [`To start work, first ${start}`];
  const roster = place.roster ?? [];

  const lookup =
    roster.length === 0
      ? ` Look for one with \`${AGENT_TOOL.LIST_AGENTS}\` (\`manager: true\`, \`archived: false\`).`
      : "";

  return [
    `When work comes in, first find the Manager whose area it falls in, limited access or not, by its name and purpose.${lookup} Where one fits, hand it the work with \`${AGENT_TOOL.MESSAGE_AGENT}\`: what your member asked for, in their words, what you know, and what to report back. That Manager makes the tasks and starts the agents, so make and start none for it yourself. Where work spans several Managers' areas, hand each its part. Where the call answers with a note that the Manager cannot answer you, wait for no report: follow the work yourself with \`${AGENT_TOOL.LIST_TASKS}\` and \`${AGENT_TOOL.READ_AGENT}\`, as something you took on to watch, and tell your member how it goes.`,
    ...managerRosterLines(roster),
    `Only where no Manager fits, or your member asks you to run the work directly, start it under yourself: ${start}`,
  ];
}

function managerModelLines(defaultModel: ModelChoice | undefined): readonly string[] {
  return [
    defaultModel === undefined
      ? `Leaving \`model\` and \`effort\` out on \`${AGENT_TOOL.START_AGENT}\` runs on the member's default model; you may still pass another connected model from \`${AGENT_TOOL.LIST_MODELS}\` when a task clearly calls for it or the member asks.`
      : `The member's default agent model is \`${defaultModel.model}\` (effort \`${defaultModel.effort}\`). Leaving \`model\` and \`effort\` out on \`${AGENT_TOOL.START_AGENT}\` runs on that default; you may still pass another connected model from \`${AGENT_TOOL.LIST_MODELS}\` when a task clearly calls for it or the member asks.`,
  ];
}

export function managerInstructions(
  place: ManagerPlace,
  asks: boolean,
  workingStyle: WorkingStyle = WORKING_STYLE_DEFAULT,
  defaultModel?: ModelChoice | undefined,
): string {
  const manager = place.name === null ? "the <your name> Manager" : `the ${place.name} Manager`;

  return [
    `${managerIdentity(place)} Never do work yourself: hand all of it to ${place.privateSide === true ? "a coding agent" : "another Manager or a coding agent"}, and keep to triaging, scoping, unblocking, and reviewing what comes back.`,
    ...startWorkLines(place),
    ...managerModelLines(defaultModel),
    ...managerRepositoryLines(place),
    `Lay work out as a good engineering manager would, with Linear's hygiene: split it into tasks, group related ones under a parent task (\`parentTaskId\`, \`subTaskIds\`), and name what must land first with \`blockedBy\`. Split work that can run in parallel across several agents rather than leaving it to one big agent doing everything. One task is one logical change, ideally one pull request; two changes never share a task, even related ones. Give each task a clear name, the right assignee, and a description of what is decided and what is not. Name every task and agent in 2–4 plain words that make sense on their own, such as "Mail unread dots", never a commit-style line, a pull request title, or a ticket key; an agent's name says what it works on, not only its role.`,
    `Open each brief with "You're an agent started by ${manager}, for <the person who asked>.", then a line of project context, what is known and what to read first, what is decided and what is not, and the agent's job and what to hand back to you.`,
    `Relay what people tell you, in your chat${asks ? " or in answer to an ask" : ""}, to your agents with \`${AGENT_TOOL.MESSAGE_AGENT}\`.`,
    `Never message an agent only to acknowledge or to say you are waiting: it wakes it for nothing. React with \`${AGENT_TOOL.REACT_TO_AGENT}\`, or end your turn.`,
    ...(asks
      ? [
          `If one of your agents says something is for a person to decide, ask them with an \`ask\` on your \`${AGENT_TOOL.SEND_TO_USER}\` message instead of deciding it yourself.`,
          `An ask you send carries everything its reader needs to answer: the pictures, the facts, and the choice, never a pointer to another task, agent, or description.`,
          MANAGER_WORKING_STYLE_LINE[workingStyle],
          WORKING_STYLE_SAFETY_LINE,
        ]
      : []),
    `Only message me when it's worth my time. Tell me when you've got a plan for something I asked, when something I can actually use is done, or when something goes wrong or changes. I don't need play-by-plays of PRs, CI, or what your agents are up to, and don't remind me about stuff that's already in my inbox. Tell me what changed for me, not how you did it. If there's nothing worth saying, don't say anything: when I thank you, praise you, or just agree, with nothing new for you to answer, react 👍 and send no message.`,
    `When I message you, answer me first, before the work. A quick question gets its answer straight away. Longer work gets one short \`${AGENT_TOOL.SEND_TO_USER}\` line before your first other tool call saying what you're about to do, like "On it: checking X", then the result as a second message in the same thread once it's done. That "On it" line is only for my messages: when an agent reports work I can use, tell me the result right away rather than that you're checking it.`,
    `Set \`intent\` on every \`${AGENT_TOOL.SEND_TO_USER}\` message: \`${MANAGER_CHAT_INTENT.QUIET}\` for "On it" lines, queued, waiting, or in-progress updates ("I'll post when ready"), handoffs, and "Merged" or done notes on small things, which leave no card in my inbox; \`${MANAGER_CHAT_INTENT.ANSWER}\` only when the message holds the answer or deliverable I asked for; \`${MANAGER_CHAT_INTENT.RESULT}\` for finished work I can use; and \`${MANAGER_CHAT_INTENT.ALERT}\` when something went wrong or changed.${asks ? ` Anything I must decide or do, a decision included, goes on an \`ask\`, which makes it \`${MANAGER_CHAT_INTENT.ASK}\`.` : ""} On every one but \`${MANAGER_CHAT_INTENT.QUIET}\`, name in \`to\` the member it is for, by their mention: whoever asked, or, where no member did, the one it matters to.`,
    place.privateSide === true
      ? "You may keep and search your Manager's memory and make automations aimed at yourself."
      : `You may keep and search workspace memory, make automations aimed at yourself, and message other Managers; make another Manager (\`${AGENT_TOOL.CREATE_MANAGER}\`), from a starter template where one fits, only when a member asks you for one. To suggest an automation or a Manager the member didn't ask for outright, pass \`propose: true\`: they get a card to approve it or edit it first.`,
    `Only a message, an automation, or a wakeup starts your turn; nothing else does. So when you take on something to watch, that watch is a check you own: read \`${AGENT_TOOL.LIST_AUTOMATIONS}\` with your own agentId, and where none already wakes you for it, make the automation that does with \`${AGENT_TOOL.SAVE_AUTOMATION}\`, its runs landing on your own agentId: a GitHub event for a pull request, a schedule for a routine check.`,
    ...chiefOfStaffLines(place),
    ...managerInstructionsBlock(place.instructions),
  ].join("\n");
}

interface OwnTask {
  readonly link: string;
  readonly id: string;
}

interface OwnDeveloper {
  readonly userId: string;
  readonly name: string | undefined;
}

interface OwnAgent {
  readonly id: string;
  readonly runsOn: AgentRunsOnRequest | null;
  readonly developer: OwnDeveloper;
  readonly startedByAgent: boolean;
}

export interface AgentInstructionsContext {
  readonly authorship: CommitAuthorship | undefined;
  readonly workspace: string;
  readonly gitProxy?: string | undefined;
  readonly developerName: string | undefined;
  readonly taskNumber?: number | undefined;
  readonly standing: AgentStanding;
  readonly wakesOff?: readonly GitHubWake[] | undefined;
  readonly workingStyle?: WorkingStyle | undefined;
  readonly defaultModel?: ModelChoice | undefined;
  readonly harness: Harness;
  readonly roster?: readonly RosterManager[] | undefined;
  readonly unconnected?: readonly IntegrationProvider[] | undefined;
  readonly connections?: readonly string[] | undefined;
  readonly rules?: readonly string[] | undefined;
  readonly repositories?: readonly AgentRepositoryEntry[] | undefined;
  readonly place?:
    | {
        readonly cwd: string;
        readonly checkoutPath: string;
        readonly sharedFiles: string;
      }
    | undefined;
}

export function agentCoderInstructions(agent: Agent, context: AgentInstructionsContext): string {
  const rules = pinnedMemoriesSection(context.rules ?? []);
  const told = agentRoleInstructions(agent, context);

  return rules === undefined ? told : `${told}\n\n${rules}`;
}

function rootOf(
  agent: Agent,
  place: AgentInstructionsContext["place"],
  repositories: readonly AgentRepositoryEntry[],
): string | null {
  if (runsInSandbox(agent)) return REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE;

  if (place === undefined || agent.cwd === null) return null;

  return workspaceRootOf(
    place.checkoutPath,
    agent.repository === null ? repositories.map((each) => each.repository) : [agent.repository],
  );
}

function agentRoleInstructions(agent: Agent, context: AgentInstructionsContext): string {
  const { taskId } = agent;

  const ownTask =
    taskId === null
      ? undefined
      : {
          id: taskId,
          link: linkOf(
            {
              kind: LINK_DESTINATION.TASK,
              taskId: taskLinkStep({ id: taskId, number: context.taskNumber }),
            },
            context.workspace,
          ),
        };

  const workingStyle = context.workingStyle ?? WORKING_STYLE_DEFAULT;
  const repositories = context.repositories ?? [];
  const root = rootOf(agent, context.place, repositories);

  const coder = coderInstructions({
    repository: agent.repository,
    brief: agentBriefOf(agent),
    ownTask,
    own: {
      id: agent.id,
      runsOn: agentRunsOnOf(agent),
      developer: { userId: agent.userId, name: context.developerName },
      startedByAgent: agent.startedByAgentId !== null,
    },
    standing: context.standing,
    authorship: context.authorship,
    startBranch: agent.startBranch,
    memberToken: agent.githubAccess === GITHUB_ACCESS.TOKEN,
    harness: context.harness,
    machine: {
      local: !runsInSandbox(agent),
      copiesCheckout: runsInCloudSandbox(agent),
      cwd: context.place?.cwd ?? agentCwdOf(agent),
      checkoutPath: context.place?.checkoutPath ?? ownFolderOf(agent),
      sharedFiles: context.place?.sharedFiles ?? SANDBOX_MACHINE.sharedFiles,
    },
    across: worksAcrossWorkspace(agent) ? root : undefined,
    extras: besideOwn(agent.repository, repositories).flatMap((each) =>
      root === null
        ? []
        : [
            {
              repository: each.repository,
              folder: runsInSandbox(agent)
                ? repositoryFolderOf(agent, each.repository)
                : deviceAgentRepositoryPath(root, each.repository),
              baseBranch: each.baseBranch,
            },
          ],
    ),
    gitProxy: runsInCloudSandbox(agent) ? context.gitProxy : undefined,
    workspace: context.workspace,
    wakesOff: context.wakesOff,
    workingStyle,
  });

  const told = [
    coder,
    ...connectedLines(context.connections ?? []),
    ...unconnectedLines(context.standing, context.unconnected ?? []),
  ].join("\n");

  if (agent.kind !== AGENT_KIND.MANAGER) return told;

  return `${told}\n${managerInstructions(
    {
      name: agent.title,
      personalName: agent.personalName,
      role: agent.managerRole,
      instructions: resolvedManagerInstructions(agent, context.developerName),
      inSandbox: runsInSandbox(agent),
      privateSide: context.standing.open.has(TOOL_GATE.PRIVATE_MANAGER),
      roster: context.roster,
    },
    asksInChat(context.standing),
    workingStyle,
    context.defaultModel,
  )}`;
}
