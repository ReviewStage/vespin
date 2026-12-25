import type { DatabaseServices } from "@repo/database/core/query";
import { githubAutomationsOn } from "@repo/database/models/automation-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import {
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
  type AutomationFiring,
  type AutomationTrigger,
  GITHUB_DEFAULT_SENDERS,
  GITHUB_SENDER,
  GITHUB_TRIGGER_EVENT,
  type GitHubSender,
  type GitHubTriggerEvent,
  PULL_REQUEST_DEFAULT_MOMENTS,
  PULL_REQUEST_MOMENT,
  type PullRequestMoment,
} from "@repo/features/automation-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { Clock, Effect } from "effect";
import { isAgentBranch } from "../agents/coder-host/bounds.js";
import { decodeGitHubDelivery, type GitHubDelivery } from "../github/github-delivery.js";
import { GITHUB_WEBHOOK_EVENT } from "../github/github-webhook-event.js";
import { AutomationCadence, type AutomationCadenceUnavailable } from "./automation-cadence.js";

const GITHUB_ACTION = {
  OPENED: "opened",
  LABELED: "labeled",
  COMPLETED: "completed",
  CLOSED: "closed",
  PUBLISHED: "published",
} as const;

const FAILED_CONCLUSIONS: ReadonlySet<string> = new Set(["failure", "timed_out"]);

const BOT_SENDER = "Bot";

const UPDATE_MOMENT: ReadonlyMap<string, PullRequestMoment> = new Map([
  [GITHUB_ACTION.OPENED, PULL_REQUEST_MOMENT.OPENED],
  ["reopened", PULL_REQUEST_MOMENT.OPENED],
  ["ready_for_review", PULL_REQUEST_MOMENT.READY],
  ["synchronize", PULL_REQUEST_MOMENT.PUSHED],
]);

const BRANCH_REF = "refs/heads/";

const AGENT_OPENING_ACTIONS: ReadonlySet<string> = new Set([
  GITHUB_ACTION.OPENED,
  "reopened",
  "ready_for_review",
]);

type PullRequestDelivery = GitHubDelivery<typeof GITHUB_WEBHOOK_EVENT.PULL_REQUEST>;

interface TypedSender {
  readonly type: string;
  readonly login: string;
}

interface GitHubEventRead {
  readonly event: GitHubTriggerEvent;
  readonly repository: string;
  readonly firing: AutomationFiring;
  readonly labels: readonly string[];
  readonly branch: string | undefined;
  readonly defaultBranch: string | undefined;
  readonly sender: GitHubSender | undefined;
  readonly moment: PullRequestMoment | undefined;
  readonly draft: boolean;
  readonly fork: boolean;
  readonly tag: string | undefined;
  readonly prerelease: boolean;
}

function senderOf(sender: TypedSender, agentLogin: string | undefined): GitHubSender {
  if (agentLogin !== undefined && sender.login.toLowerCase() === agentLogin.toLowerCase()) {
    return GITHUB_SENDER.APP_AGENTS;
  }

  return sender.type === BOT_SENDER ? GITHUB_SENDER.OTHER_BOTS : GITHUB_SENDER.PEOPLE;
}

function isMerge(read: PullRequestDelivery): boolean {
  return read.action === GITHUB_ACTION.CLOSED && read.pull_request.merged === true;
}

function pullRequestSender(
  read: PullRequestDelivery,
  by: TypedSender,
  agentLogin: string | undefined,
  fork: boolean,
): GitHubSender {
  const merged = isMerge(read);
  const actor = merged ? (read.pull_request.user ?? by) : by;
  const sender = senderOf(actor, agentLogin);
  const agentBranch = isAgentBranch(read.pull_request.head.ref);
  const agentOpened = !fork && agentBranch && (merged || AGENT_OPENING_ACTIONS.has(read.action));

  return sender === GITHUB_SENDER.PEOPLE && agentOpened ? GITHUB_SENDER.APP_AGENTS : sender;
}

function itemEvent(
  read: { readonly action: string },
  events: { readonly opened: GitHubTriggerEvent; readonly labeled: GitHubTriggerEvent },
  applied: string | undefined,
): GitHubTriggerEvent | undefined {
  if (read.action === GITHUB_ACTION.OPENED) return events.opened;

  if (read.action === GITHUB_ACTION.LABELED && applied !== undefined) return events.labeled;

  return undefined;
}

function pullRequestEvents(
  read: PullRequestDelivery,
  agentLogin: string | undefined,
): readonly GitHubEventRead[] {
  const { pull_request: pull, label, repository, sender } = read;
  const { title, html_url: url, labels, base } = pull;

  if (
    sender?.type === undefined ||
    title === undefined ||
    url === undefined ||
    labels === undefined ||
    base === undefined
  ) {
    return [];
  }

  const by = { type: sender.type, login: sender.login };

  const kind = itemEvent(
    read,
    {
      opened: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
      labeled: GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED,
    },
    label?.name,
  );

  const moment = UPDATE_MOMENT.get(read.action);
  const head = pull.head.repo === undefined ? repository.full_name : pull.head.repo?.full_name;
  const fork = head?.toLowerCase() !== repository.full_name.toLowerCase();

  const shared = {
    repository: repository.full_name,
    labels: label === undefined ? labels.map((one) => one.name) : [label.name],
    branch: base.ref,
    defaultBranch: repository.default_branch,
    sender: pullRequestSender(read, by, agentLogin, fork),
    draft: pull.draft === true,
    fork,
    tag: undefined,
    prerelease: false,
  };

  const kinds = [
    ...(kind === undefined ? [] : [{ event: kind, moment: undefined }]),
    ...(moment === undefined ? [] : [{ event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED, moment }]),
    ...(isMerge(read)
      ? [{ event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED, moment: undefined }]
      : []),
  ];

  return kinds.map(({ event, moment: at }) => ({
    ...shared,
    event,
    moment: at,
    firing: {
      kind: AUTOMATION_FIRING.GITHUB,
      event,
      repository: repository.full_name,
      number: pull.number,
      title,
      branch: base.ref,
      url,
    },
  }));
}

const githubEventOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  event: string,
  payload: UnparsedWireValue,
  agentLogin: string | undefined,
): Effect.fn.Return<GitHubEventRead | undefined> {
  const plain = {
    moment: undefined,
    draft: false,
    fork: false,
    tag: undefined,
    prerelease: false,
  } as const;

  switch (event) {
    case GITHUB_WEBHOOK_EVENT.ISSUES: {
      const read = yield* decodeGitHubDelivery(event, payload);

      if (read === undefined || read.issue.pull_request !== undefined) return undefined;
      const { issue, label, repository } = read;

      const kind = itemEvent(
        read,
        {
          opened: GITHUB_TRIGGER_EVENT.ISSUE_OPENED,
          labeled: GITHUB_TRIGGER_EVENT.ISSUE_LABELED,
        },
        label?.name,
      );

      if (kind === undefined) return undefined;

      return {
        ...plain,
        sender: senderOf(read.sender, agentLogin),
        event: kind,
        repository: repository.full_name,
        labels: label === undefined ? issue.labels.map((each) => each.name) : [label.name],
        branch: undefined,
        defaultBranch: repository.default_branch,
        firing: {
          kind: AUTOMATION_FIRING.GITHUB,
          event: kind,
          repository: repository.full_name,
          number: issue.number,
          title: issue.title,
          url: issue.html_url,
        },
      };
    }

    case GITHUB_WEBHOOK_EVENT.CHECK_SUITE: {
      const read = yield* decodeGitHubDelivery(event, payload);

      if (read === undefined) return undefined;
      const { check_suite: suite, repository, action } = read;
      const branch = suite.head_branch;

      if (
        action !== GITHUB_ACTION.COMPLETED ||
        !FAILED_CONCLUSIONS.has(suite.conclusion ?? "") ||
        branch === null ||
        repository.html_url === undefined ||
        suite.head_sha === undefined ||
        isAgentBranch(branch)
      ) {
        return undefined;
      }

      return {
        ...plain,
        sender: undefined,
        event: GITHUB_TRIGGER_EVENT.CHECK_FAILED,
        repository: repository.full_name,
        labels: [],
        branch,
        defaultBranch: repository.default_branch,
        firing: {
          kind: AUTOMATION_FIRING.GITHUB,
          event: GITHUB_TRIGGER_EVENT.CHECK_FAILED,
          repository: repository.full_name,
          branch,
          url: `${repository.html_url}/commit/${suite.head_sha}`,
        },
      };
    }

    case GITHUB_WEBHOOK_EVENT.PUSH: {
      const read = yield* decodeGitHubDelivery(event, payload);

      if (read === undefined) return undefined;
      const { ref, deleted, compare, repository, sender } = read;

      if (deleted || !ref.startsWith(BRANCH_REF)) return undefined;
      const branch = ref.slice(BRANCH_REF.length);

      return {
        ...plain,
        sender: senderOf(sender, agentLogin),
        event: GITHUB_TRIGGER_EVENT.PUSH,
        repository: repository.full_name,
        labels: [],
        branch,
        defaultBranch: repository.default_branch,
        firing: {
          kind: AUTOMATION_FIRING.GITHUB,
          event: GITHUB_TRIGGER_EVENT.PUSH,
          repository: repository.full_name,
          branch,
          url: compare,
        },
      };
    }

    case GITHUB_WEBHOOK_EVENT.RELEASE: {
      const read = yield* decodeGitHubDelivery(event, payload);

      if (read === undefined || read.action !== GITHUB_ACTION.PUBLISHED) {
        return undefined;
      }

      const { release, repository, sender } = read;
      const name = release.name?.trim();

      return {
        ...plain,
        sender: senderOf(sender, agentLogin),
        event: GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED,
        repository: repository.full_name,
        labels: [],
        branch: undefined,
        defaultBranch: repository.default_branch,
        tag: release.tag_name,
        prerelease: release.prerelease,
        firing: {
          kind: AUTOMATION_FIRING.GITHUB,
          event: GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED,
          repository: repository.full_name,
          ...(name === undefined || name === "" ? undefined : { title: name }),
          tag: release.tag_name,
          url: release.html_url,
        },
      };
    }

    default:
      return undefined;
  }
});

const githubEventsOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  event: string,
  payload: UnparsedWireValue,
  agentLogin: string | undefined,
): Effect.fn.Return<readonly GitHubEventRead[]> {
  if (event === GITHUB_WEBHOOK_EVENT.PULL_REQUEST) {
    const read = yield* decodeGitHubDelivery(event, payload);

    return read === undefined ? [] : pullRequestEvents(read, agentLogin);
  }

  const read = yield* githubEventOf(event, payload, agentLogin);

  return read === undefined ? [] : [read];
});

function triggerMatches(trigger: AutomationTrigger, read: GitHubEventRead): boolean {
  if (trigger.kind !== AUTOMATION_TRIGGER.GITHUB || trigger.event !== read.event) return false;

  if (
    read.sender !== undefined &&
    !(trigger.senders ?? GITHUB_DEFAULT_SENDERS).includes(read.sender)
  ) {
    return false;
  }

  const moments = trigger.moments ?? PULL_REQUEST_DEFAULT_MOMENTS;

  if (read.moment !== undefined && !moments.includes(read.moment)) return false;

  if (
    (read.draft && trigger.drafts !== true) ||
    (read.fork && trigger.forks !== true) ||
    (read.prerelease && trigger.prereleases !== true)
  ) {
    return false;
  }

  const labels = trigger.labels ?? [];
  const branches = trigger.branches ?? [];
  const tags = trigger.tags ?? [];
  const tagged = tags.length === 0 || (read.tag !== undefined && tags.includes(read.tag));

  const labeled =
    labels.length === 0 ||
    labels.some((wanted) =>
      read.labels.some((label) => label.toLowerCase() === wanted.toLowerCase()),
    );

  const onDefault =
    trigger.defaultBranch === true &&
    read.branch !== undefined &&
    read.branch === read.defaultBranch;

  const branched =
    (branches.length === 0 && trigger.defaultBranch !== true) ||
    onDefault ||
    (read.branch !== undefined && branches.includes(read.branch));

  return labeled && branched && tagged;
}

const queueRunsOf = Effect.fnUntraced(function* (deliveryId: string, read: GitHubEventRead) {
  const listening = (yield* githubAutomationsOn(read.repository, read.event)).filter((automation) =>
    triggerMatches(automation.trigger, read),
  );

  const firedAt = yield* Clock.currentTimeMillis;
  const cadence = yield* AutomationCadence;
  yield* Effect.forEach(listening, (automation) =>
    cadence.publish({
      automationId: automation.id,
      dedupeKey: deliveryId,
      firing: read.firing,
      firedAt,
    }),
  );

  return listening.length;
});

export const queueGithubRuns = /* @__PURE__ */ Effect.fnUntraced(function* (
  deliveryId: string,
  event: string,
  payload: UnparsedWireValue,
  agentLogin: string | undefined,
): Effect.fn.Return<number, TaskStoreFailure | AutomationCadenceUnavailable, DatabaseServices> {
  const reads = yield* githubEventsOf(event, payload, agentLogin);

  if (deliveryId.length === 0) return 0;
  const counts = yield* Effect.forEach(reads, (read) => queueRunsOf(deliveryId, read));

  return counts.reduce((sum, count) => sum + count, 0);
});
