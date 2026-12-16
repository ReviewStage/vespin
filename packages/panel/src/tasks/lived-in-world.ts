import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentStatus,
  type AgentTranscriptMessage,
  CHECK_SUMMARY,
  type CheckSummary,
  type ListedAgent,
  MANAGER_ROLE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { TASK_SECTION_GLYPH, TASK_SECTION_ICON_KIND } from "@repo/features/task-section-wire";
import { TASK_PRIORITY, TASK_STATUS, type Task, type TaskSummary } from "@repo/features/task-wire";
import type { TasksView } from "@repo/features/tasks-view";
import type {
  AppInboxSlice,
  AppInboxTask,
  AppInboxTaskHolding,
  AppTranscript,
} from "@repo/host/app-state";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import {
  LIVED_IN_ME,
  LIVED_IN_REPOSITORY,
  LIVED_IN_WORKSPACE_ID,
  type LivedInPersonKey,
  refOf,
} from "./lived-in-people.js";

const LANDED = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const MODEL = "anthropic/claude-opus-5.5";

function livedId(series: number, n: number): string {
  return `4d1e7a0${series}-5c3b-4e2a-9f1d-${n.toString(16).padStart(12, "0")}`;
}

const ME = refOf("NORA");

export const LIVED_IN_AGENT = {
  CHIEF_OF_STAFF: livedId(1, 1),
  MOBILE_MANAGER: livedId(1, 2),
  BILLING_MANAGER: livedId(1, 3),
  RELIABILITY_MANAGER: livedId(1, 4),
  GROWTH_MANAGER: livedId(1, 5),
  SYNC: livedId(1, 11),
  FEED: livedId(1, 12),
  BOOKING: livedId(1, 13),
  WEBHOOKS: livedId(1, 14),
  GROUP_LINKS: livedId(1, 15),
  POSTGRES: livedId(1, 16),
  RESCHEDULE: livedId(1, 17),
  TIMEZONE: livedId(1, 18),
  CHECKOUT: livedId(1, 19),
  SEARCH: livedId(1, 20),
} as const;

export const LIVED_IN_TASK = {
  SYNC: livedId(2, 1),
  FEED: livedId(2, 2),
  BOOKING: livedId(2, 3),
  WEBHOOKS: livedId(2, 4),
  GROUP_LINKS: livedId(2, 5),
  POSTGRES: livedId(2, 6),
  RESCHEDULE: livedId(2, 7),
  TIMEZONE: livedId(2, 8),
  SEARCH: livedId(2, 9),
  ANDROID_PUSH: livedId(2, 10),
  USAGE_REPORT: livedId(2, 11),
  SSO: livedId(2, 12),
  INVOICE_DARK: livedId(2, 13),
  CHECKOUT: livedId(2, 14),
} as const;

const SECTION = {
  BOOKINGS: livedId(3, 1),
  RELIABILITY: livedId(3, 2),
  MOBILE: livedId(3, 3),
} as const;

interface TaskSpec {
  readonly id: string;
  readonly name: string;
  readonly number: number;
  readonly repository: string;
  readonly status: NonNullable<TaskSummary["status"]>;
  readonly priority: NonNullable<TaskSummary["priority"]>;
  readonly assignee: LivedInPersonKey;
  readonly createdAgo: number;
  readonly updatedAgo: number;
  readonly description: string;
}

const TASK_SPECS: readonly TaskSpec[] = [
  {
    id: LIVED_IN_TASK.SYNC,
    name: "Calendar sync retries",
    number: 214,
    repository: LIVED_IN_REPOSITORY.API,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.HIGH,
    assignee: "NORA",
    createdAgo: 3 * DAY,
    updatedAgo: 12 * MINUTE,
    description:
      "## Goal\n\n- A Google Calendar sync that hits a rate limit retries instead of dropping the change.\n\n## Approach\n\n- Retry 429s with jittered backoff, up to five times, in `sync/google.ts`.\n- Count each retry so the dashboard shows how often it happens.",
  },
  {
    id: LIVED_IN_TASK.FEED,
    name: "Faster iOS home feed",
    number: 209,
    repository: LIVED_IN_REPOSITORY.IOS,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "PAOLO",
    createdAgo: 6 * DAY,
    updatedAgo: 40 * MINUTE,
    description:
      "## Goal\n\n- The home feed draws from cache at once and refreshes behind it.\n\n## Done when\n\n- Cold start to first booking under one second on an iPhone 15.",
  },
  {
    id: LIVED_IN_TASK.BOOKING,
    name: "Booking page redesign",
    number: 198,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.HIGH,
    assignee: "ELENA",
    createdAgo: 16 * DAY,
    updatedAgo: 2 * HOUR,
    description:
      "## Goal\n\n- The public booking page shows the host, the length, and the next three open days without scrolling.\n\n## Approach\n\n- Follow Elena's mockups in Figma; keep the old page behind `?classic=1` for a week.",
  },
  {
    id: LIVED_IN_TASK.WEBHOOKS,
    name: "Stripe webhook dedupe",
    number: 211,
    repository: LIVED_IN_REPOSITORY.API,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.URGENT,
    assignee: "MARCUS",
    createdAgo: 2 * DAY,
    updatedAgo: 25 * MINUTE,
    description:
      "## Context\n\n- Stripe resends `invoice.paid` when we answer slowly, and three customers were charged a seat twice last week.\n\n## Goal\n\n- Each event is handled once, keyed by its event id.",
  },
  {
    id: LIVED_IN_TASK.GROUP_LINKS,
    name: "Group booking links",
    number: 205,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "NORA",
    createdAgo: 9 * DAY,
    updatedAgo: 55 * MINUTE,
    description:
      "## Goal\n\n- One link books a slot when every listed teammate is free.\n\n## Open questions\n\n- Does the host approve each booking, or does it confirm at once?",
  },
  {
    id: LIVED_IN_TASK.POSTGRES,
    name: "Postgres 17 upgrade",
    number: 201,
    repository: LIVED_IN_REPOSITORY.API,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "MARCUS",
    createdAgo: 12 * DAY,
    updatedAgo: 3 * HOUR,
    description:
      "## Goal\n\n- Production runs Postgres 17 with under a minute of read-only time.\n\n## Approach\n\n- Dry-run on a restored snapshot, then a logical replica and a switchover on a Sunday morning.",
  },
  {
    id: LIVED_IN_TASK.RESCHEDULE,
    name: "Reschedule emails",
    number: 207,
    repository: LIVED_IN_REPOSITORY.API,
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.LOW,
    assignee: "OWEN",
    createdAgo: 5 * DAY,
    updatedAgo: 5 * HOUR,
    description:
      "## Goal\n\n- A guest who moves a booking gets one email with the old and new time, not two.",
  },
  {
    id: LIVED_IN_TASK.TIMEZONE,
    name: "Timezone picker fixes",
    number: 212,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.TODO,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "PRIYA",
    createdAgo: 2 * DAY,
    updatedAgo: 7 * HOUR,
    description:
      "## Goal\n\n- The picker finds a zone by city, and shows half-hour offsets such as Adelaide's correctly.",
  },
  {
    id: LIVED_IN_TASK.SEARCH,
    name: "Search by attendee",
    number: 213,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.TODO,
    priority: TASK_PRIORITY.LOW,
    assignee: "OWEN",
    createdAgo: DAY,
    updatedAgo: 20 * HOUR,
    description: "## Goal\n\n- Typing a guest's name or email in Search finds their bookings.",
  },
  {
    id: LIVED_IN_TASK.ANDROID_PUSH,
    name: "Android push opt-in",
    number: 190,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.BACKLOG,
    priority: TASK_PRIORITY.LOW,
    assignee: "SAMI",
    createdAgo: 19 * DAY,
    updatedAgo: 8 * DAY,
    description:
      "## Goal\n\n- Android 13 asks for notification permission after the first booking.",
  },
  {
    id: LIVED_IN_TASK.USAGE_REPORT,
    name: "Weekly usage report",
    number: 186,
    repository: LIVED_IN_REPOSITORY.API,
    status: TASK_STATUS.DONE,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "RUTH",
    createdAgo: 22 * DAY,
    updatedAgo: 10 * DAY,
    description:
      "## Goal\n\n- Every Monday, each workspace admin gets last week's bookings by host.",
  },
  {
    id: LIVED_IN_TASK.SSO,
    name: "SSO for enterprise",
    number: 177,
    repository: LIVED_IN_REPOSITORY.API,
    status: TASK_STATUS.BACKLOG,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "RUTH",
    createdAgo: 25 * DAY,
    updatedAgo: 14 * DAY,
    description: "## Goal\n\n- Okta and Google Workspace sign-in for teams on the Business plan.",
  },
  {
    id: LIVED_IN_TASK.INVOICE_DARK,
    name: "Invoice dark mode",
    number: 181,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.DONE,
    priority: TASK_PRIORITY.LOW,
    assignee: "ELENA",
    createdAgo: 24 * DAY,
    updatedAgo: 17 * DAY,
    description: "## Goal\n\n- Invoices read well in dark mode, and still print on white.",
  },
  {
    id: LIVED_IN_TASK.CHECKOUT,
    name: "Flaky checkout test",
    number: 203,
    repository: LIVED_IN_REPOSITORY.WEB,
    status: TASK_STATUS.DONE,
    priority: TASK_PRIORITY.HIGH,
    assignee: "SAMI",
    createdAgo: 11 * DAY,
    updatedAgo: 4 * DAY,
    description: "## Goal\n\n- `checkout.spec.ts` passes a hundred runs in a row on CI.",
  },
];

interface AgentSpec {
  readonly id: string;
  readonly taskId: string | null;
  readonly title: string;
  readonly status: AgentStatus;
  readonly startedBy: LivedInPersonKey;
  readonly startedAgo: number;
  readonly managerId?: string;
  readonly pullRequest?: {
    readonly number: number;
    readonly checks: CheckSummary;
    readonly additions: number;
    readonly deletions: number;
    readonly changedFiles: number;
  };
}

const AGENT_SPECS: readonly AgentSpec[] = [
  {
    id: LIVED_IN_AGENT.SYNC,
    taskId: LIVED_IN_TASK.SYNC,
    title: "Retry calendar sync on 429",
    status: AGENT_STATUS.RUNNING,
    startedBy: "NORA",
    startedAgo: 70 * MINUTE,
    managerId: LIVED_IN_AGENT.RELIABILITY_MANAGER,
    pullRequest: {
      number: 486,
      checks: CHECK_SUMMARY.PENDING,
      additions: 142,
      deletions: 18,
      changedFiles: 6,
    },
  },
  {
    id: LIVED_IN_AGENT.FEED,
    taskId: LIVED_IN_TASK.FEED,
    title: "Cache the iOS home feed",
    status: AGENT_STATUS.COMPLETED,
    startedBy: "PAOLO",
    startedAgo: 5 * HOUR,
    managerId: LIVED_IN_AGENT.MOBILE_MANAGER,
    pullRequest: {
      number: 481,
      checks: CHECK_SUMMARY.PASSING,
      additions: 386,
      deletions: 121,
      changedFiles: 14,
    },
  },
  {
    id: LIVED_IN_AGENT.BOOKING,
    taskId: LIVED_IN_TASK.BOOKING,
    title: "Build the new booking page",
    status: AGENT_STATUS.RUNNING,
    startedBy: "ELENA",
    startedAgo: 2 * HOUR,
    managerId: LIVED_IN_AGENT.GROWTH_MANAGER,
  },
  {
    id: LIVED_IN_AGENT.WEBHOOKS,
    taskId: LIVED_IN_TASK.WEBHOOKS,
    title: "Dedupe Stripe webhooks",
    status: AGENT_STATUS.COMPLETED,
    startedBy: "MARCUS",
    startedAgo: 3 * HOUR,
    managerId: LIVED_IN_AGENT.BILLING_MANAGER,
    pullRequest: {
      number: 478,
      checks: CHECK_SUMMARY.FAILING,
      additions: 97,
      deletions: 31,
      changedFiles: 5,
    },
  },
  {
    id: LIVED_IN_AGENT.GROUP_LINKS,
    taskId: LIVED_IN_TASK.GROUP_LINKS,
    title: "Group booking links",
    status: AGENT_STATUS.RUNNING,
    startedBy: "NORA",
    startedAgo: 55 * MINUTE,
  },
  {
    id: LIVED_IN_AGENT.POSTGRES,
    taskId: LIVED_IN_TASK.POSTGRES,
    title: "Dry-run the Postgres 17 upgrade",
    status: AGENT_STATUS.COMPLETED,
    startedBy: "MARCUS",
    startedAgo: 4 * HOUR,
    managerId: LIVED_IN_AGENT.RELIABILITY_MANAGER,
  },
  {
    id: LIVED_IN_AGENT.RESCHEDULE,
    taskId: LIVED_IN_TASK.RESCHEDULE,
    title: "One email per reschedule",
    status: AGENT_STATUS.COMPLETED,
    startedBy: "OWEN",
    startedAgo: 6 * HOUR,
    pullRequest: {
      number: 474,
      checks: CHECK_SUMMARY.PASSING,
      additions: 58,
      deletions: 44,
      changedFiles: 3,
    },
  },
  {
    id: LIVED_IN_AGENT.TIMEZONE,
    taskId: LIVED_IN_TASK.TIMEZONE,
    title: "Audit the timezone picker",
    status: AGENT_STATUS.RUNNING,
    startedBy: "PRIYA",
    startedAgo: 35 * MINUTE,
  },
  {
    id: LIVED_IN_AGENT.CHECKOUT,
    taskId: LIVED_IN_TASK.CHECKOUT,
    title: "Fix the flaky checkout test",
    status: AGENT_STATUS.COMPLETED,
    startedBy: "SAMI",
    startedAgo: 4 * DAY + 2 * HOUR,
    pullRequest: {
      number: 462,
      checks: CHECK_SUMMARY.PASSING,
      additions: 21,
      deletions: 9,
      changedFiles: 2,
    },
  },
  {
    id: LIVED_IN_AGENT.SEARCH,
    taskId: null,
    title: "Find why search misses guests",
    status: AGENT_STATUS.COMPLETED,
    startedBy: "OWEN",
    startedAgo: 20 * HOUR,
  },
];

interface ManagerSpec {
  readonly id: string;
  readonly title: string;
  readonly face: ManagerFace;
  readonly owner: LivedInPersonKey;
  readonly createdAgo: number;
  readonly saidAgo: number;
}

const MANAGER_SPECS: readonly ManagerSpec[] = [
  {
    id: LIVED_IN_AGENT.MOBILE_MANAGER,
    title: "Mobile manager",
    face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.GREEN },
    owner: "PAOLO",
    createdAgo: 21 * DAY,
    saidAgo: 40 * MINUTE,
  },
  {
    id: LIVED_IN_AGENT.BILLING_MANAGER,
    title: "Billing manager",
    face: { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.ORANGE },
    owner: "MARCUS",
    createdAgo: 18 * DAY,
    saidAgo: 25 * MINUTE,
  },
  {
    id: LIVED_IN_AGENT.RELIABILITY_MANAGER,
    title: "Reliability manager",
    face: {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.PURPLE,
      glyph: "bug",
    },
    owner: "NORA",
    createdAgo: 26 * DAY,
    saidAgo: 12 * MINUTE,
  },
  {
    id: LIVED_IN_AGENT.GROWTH_MANAGER,
    title: "Growth manager",
    face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.PINK },
    owner: "ELENA",
    createdAgo: 14 * DAY,
    saidAgo: 2 * HOUR,
  },
];

function taskSpecOf(taskId: string | null): TaskSpec | undefined {
  return TASK_SPECS.find((task) => task.id === taskId);
}

function agentOfTask(taskId: string): AgentSpec | undefined {
  return AGENT_SPECS.find((agent) => agent.taskId === taskId);
}

function inboxMessage(
  n: number,
  ago: number,
  text: string,
  ask?: InboxMessage["ask"],
): InboxMessage {
  return {
    id: livedId(4, n),
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    ...(ask === undefined ? undefined : { ask }),
    createdAt: LANDED - ago,
  };
}

function memberSaid(n: number, ago: number, who: LivedInPersonKey, text: string): InboxMessage {
  return {
    id: livedId(4, n),
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: refOf(who),
    text,
    createdAt: LANDED - ago,
  };
}

function decide(
  options: readonly string[],
  recommended?: string,
): NonNullable<InboxMessage["ask"]> {
  return {
    type: INBOX_ASK.DECIDE,
    options: options.map((label) => ({ label })),
    ...(recommended === undefined ? undefined : { recommended }),
    status: INBOX_ASK_STATUS.OPEN,
  };
}

function inboxItem(
  n: number,
  agentId: string,
  title: string,
  thread: readonly InboxMessage[],
  startedBy: LivedInPersonKey,
  standing: Partial<InboxItem> = {},
): InboxItem {
  const first = thread[0]?.createdAt ?? LANDED;
  const last = thread.at(-1)?.createdAt ?? first;
  const latestPost = thread.findLast((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT);

  return {
    id: livedId(5, n),
    agentId,
    key: `lived-in-${n}`,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: latestPost?.ask !== undefined,
    status: INBOX_STATUS.OPEN,
    startedBy: refOf(startedBy),
    waitsOn: ME,
    thread,
    postedAt: first,
    updatedAt: last,
    unread: true,
    ...standing,
  };
}

const TASK_INBOX_ITEMS: ReadonlyMap<string, readonly InboxItem[]> = new Map([
  [
    LIVED_IN_TASK.SYNC,
    [
      inboxItem(
        1,
        LIVED_IN_AGENT.SYNC,
        "Retry rate-limited syncs, or wait for the nightly run?",
        [
          inboxMessage(
            101,
            6 * MINUTE,
            "Google answered 429 on 3% of syncs yesterday, mostly between 9 and 10 am. Retrying with backoff clears them within a minute; the nightly run would pick them up after midnight.",
            decide(["Retry with backoff", "Wait for the nightly run"], "Retry with backoff"),
          ),
        ],
        "NORA",
      ),
    ],
  ],
  [
    LIVED_IN_TASK.FEED,
    [
      inboxItem(
        2,
        LIVED_IN_AGENT.FEED,
        "Merge #481: home feed draws in 0.8 s",
        [
          inboxMessage(
            102,
            38 * MINUTE,
            "The home feed now draws from cache and refreshes behind it: 0.8 s to first booking on an iPhone 15, down from 2.4 s. Checks pass and Paolo approved.",
            decide(["Merge #481", "Hold for TestFlight"], "Merge #481"),
          ),
        ],
        "PAOLO",
      ),
    ],
  ],
  [
    LIVED_IN_TASK.WEBHOOKS,
    [
      inboxItem(
        3,
        LIVED_IN_AGENT.WEBHOOKS,
        "Webhook dedupe fails one check on CI",
        [
          inboxMessage(
            103,
            2 * HOUR,
            "The dedupe works, but `idempotency.test.ts` times out on CI's smaller runner.",
          ),
          memberSaid(
            104,
            90 * MINUTE,
            "MARCUS",
            "Nora, okay to raise the timeout to 20 s for this one?",
          ),
          inboxMessage(
            105,
            24 * MINUTE,
            "Marcus suggests raising that test's timeout to 20 s. Or I can split it into two faster tests.",
            decide(["Raise the timeout", "Split the test"], "Split the test"),
          ),
        ],
        "MARCUS",
      ),
    ],
  ],
  [
    LIVED_IN_TASK.GROUP_LINKS,
    [
      inboxItem(
        4,
        LIVED_IN_AGENT.GROUP_LINKS,
        "Should the host approve each group booking?",
        [
          inboxMessage(
            106,
            52 * MINUTE,
            "A group link books when every teammate is free. Should the host approve each booking first, or should it confirm at once like a single link?",
            decide(["Confirm at once", "Host approves each one"], "Confirm at once"),
          ),
        ],
        "NORA",
      ),
    ],
  ],
  [
    LIVED_IN_TASK.POSTGRES,
    [
      inboxItem(
        5,
        LIVED_IN_AGENT.POSTGRES,
        "Postgres 17 dry run finished in 41 minutes",
        [
          inboxMessage(
            107,
            3 * HOUR,
            "The dry run on last night's snapshot finished in 41 minutes with no errors. Two extensions need a version bump first: `pg_trgm` and `pgcrypto`.",
          ),
        ],
        "MARCUS",
        { unread: false },
      ),
    ],
  ],
  [
    LIVED_IN_TASK.RESCHEDULE,
    [
      inboxItem(
        6,
        LIVED_IN_AGENT.RESCHEDULE,
        "Ship the combined reschedule email?",
        [
          inboxMessage(
            108,
            5 * HOUR,
            "Guests who move a booking now get one email with the old time struck through. #474 passes; Owen asked you to look at the copy before it ships.",
            decide(["Ship it", "Change the copy"], "Ship it"),
          ),
        ],
        "OWEN",
      ),
    ],
  ],
]);

const AGENT_INBOX_ITEMS = {
  [LIVED_IN_AGENT.MOBILE_MANAGER]: [
    inboxItem(
      21,
      LIVED_IN_AGENT.MOBILE_MANAGER,
      "Cut Friday's TestFlight build from main?",
      [
        inboxMessage(
          121,
          40 * MINUTE,
          "Paolo wants a TestFlight build on Friday for the beta group. Main has the faster feed once #481 merges; the booking page work isn't on iOS yet.",
          decide(["Cut it from main", "Wait a week"], "Cut it from main"),
        ),
      ],
      "PAOLO",
    ),
  ],
  [LIVED_IN_AGENT.BILLING_MANAGER]: [
    inboxItem(
      22,
      LIVED_IN_AGENT.BILLING_MANAGER,
      "Refund the three double-charged seats?",
      [
        inboxMessage(
          122,
          25 * MINUTE,
          "Stripe's resent `invoice.paid` events charged Brightline, Okapi Studio and Fernwood a second seat last week, $36 in all. Refund them now, or after the dedupe ships?",
          decide(["Refund now", "After the fix ships"], "Refund now"),
        ),
      ],
      "MARCUS",
    ),
  ],
  [LIVED_IN_AGENT.RELIABILITY_MANAGER]: [
    inboxItem(
      23,
      LIVED_IN_AGENT.RELIABILITY_MANAGER,
      "Schedule the Postgres switchover for Sunday?",
      [
        inboxMessage(
          123,
          12 * MINUTE,
          "The dry run is clean. I'd switch over Sunday at 7 am Eastern, our quietest hour, with Marcus on call.",
          decide(["Sunday 7 am", "Pick another time"], "Sunday 7 am"),
        ),
      ],
      "NORA",
    ),
  ],
  [LIVED_IN_AGENT.CHIEF_OF_STAFF]: [],
  [LIVED_IN_AGENT.GROWTH_MANAGER]: [],
} satisfies Readonly<Record<string, readonly InboxItem[]>>;

export function livedInTaskInboxes(): ReadonlyMap<string, readonly InboxItem[]> {
  return TASK_INBOX_ITEMS;
}

export function livedInAgentInboxes() {
  return AGENT_INBOX_ITEMS;
}

function asking(item: InboxItem): boolean {
  return (
    item.status === INBOX_STATUS.OPEN &&
    (item.thread ?? []).some((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN)
  );
}

function holdingsOf(
  inboxes: ReadonlyMap<string, readonly InboxItem[]>,
): readonly AppInboxTaskHolding[] {
  return [...inboxes]
    .map(([taskId, items]) => ({
      taskId,
      items: items.length,
      toDo: items.filter((each) => each.status === INBOX_STATUS.OPEN).length,
      updatedAt: Math.max(...items.map((each) => each.updatedAt)),
    }))
    .toSorted((one, other) => other.updatedAt - one.updatedAt);
}

function waitingOf(
  inboxes: ReadonlyMap<string, readonly InboxItem[]>,
  holdings: readonly AppInboxTaskHolding[],
): readonly AppInboxTask[] {
  return holdings.map(({ taskId }) => ({
    taskId,
    items: (inboxes.get(taskId) ?? [])
      .filter((each) => each.status === INBOX_STATUS.OPEN)
      .map((each) => ({
        id: each.id,
        agentId: each.agentId,
        title: each.title,
        postedAt: each.postedAt,
        asking: asking(each),
      })),
  }));
}

export function livedInInbox(
  inbox: AppInboxSlice,
  inboxes: ReadonlyMap<string, readonly InboxItem[]>,
): AppInboxSlice {
  const holdings = holdingsOf(inboxes);

  return { ...inbox, waiting: waitingOf(inboxes, holdings), tasks: holdings };
}

export function livedInItem(itemId: string): InboxItem | undefined {
  return [...TASK_INBOX_ITEMS.values(), ...Object.values(AGENT_INBOX_ITEMS)]
    .flat()
    .find((each) => each.id === itemId);
}

function summaryOf(spec: TaskSpec): TaskSummary {
  const assignee = refOf(spec.assignee);
  const agent = agentOfTask(spec.id);
  const items = TASK_INBOX_ITEMS.get(spec.id) ?? [];
  const settled = spec.status === TASK_STATUS.DONE || spec.status === TASK_STATUS.CANCELED;

  return {
    id: spec.id,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    name: spec.name,
    createdAt: LANDED - spec.createdAgo,
    updatedAt: LANDED - spec.updatedAgo,
    repository: spec.repository,
    status: spec.status,
    priority: spec.priority,
    number: spec.number,
    ownerId: assignee.userId,
    createdBy: assignee,
    assignee,
    blockedBy: [],
    blocks: [],
    ...(settled ? { completedAt: LANDED - spec.updatedAgo } : undefined),
    ...(agent === undefined
      ? undefined
      : {
          agents: {
            total: 1,
            working: agent.status === AGENT_STATUS.RUNNING ? 1 : 0,
            activityAt: Math.max(LANDED - spec.updatedAgo, ...items.map((item) => item.updatedAt)),
            pullRequestTotal: agent.pullRequest === undefined ? 0 : 1,
          },
        }),
  };
}

export const LIVED_IN_TASKS: readonly TaskSummary[] = TASK_SPECS.map(summaryOf);

export function livedInDocument(taskId: string): Task | undefined {
  const spec = taskSpecOf(taskId);
  const listed = LIVED_IN_TASKS.find((task) => task.id === taskId);

  if (spec === undefined || listed === undefined) return undefined;
  const { agents: _agents, ...task } = listed;

  return { ...task, description: { body: spec.description, assumptions: [] } };
}

function listedAgent(spec: AgentSpec): ListedAgent {
  const repository = taskSpecOf(spec.taskId)?.repository ?? LIVED_IN_REPOSITORY.WEB;
  const createdAt = LANDED - spec.startedAgo;
  const items = spec.taskId === null ? [] : (TASK_INBOX_ITEMS.get(spec.taskId) ?? []);
  const saidAt = Math.max(createdAt, ...items.map((item) => item.updatedAt));

  return {
    id: spec.id,
    taskId: spec.taskId,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    model: MODEL,
    effort: "high",
    title: spec.title,
    createdAt,
    status: spec.status,
    turnId: null,
    runStartedAt: createdAt,
    startedBy: refOf(spec.startedBy),
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    repository,
    messagedAt: saidAt,
    saidAt,
    ...(spec.managerId === undefined ? undefined : { startedByAgentId: spec.managerId }),
    ...(spec.status === AGENT_STATUS.RUNNING ? undefined : { settledAt: saidAt }),
  };
}

function listedManager(spec: ManagerSpec): ListedAgent {
  const createdAt = LANDED - spec.createdAgo;

  return {
    id: spec.id,
    taskId: null,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    kind: AGENT_KIND.MANAGER,
    face: spec.face,
    model: MODEL,
    effort: "high",
    title: spec.title,
    createdAt,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    runStartedAt: createdAt,
    startedBy: refOf(spec.owner),
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    repository: null,
    saidAt: LANDED - spec.saidAgo,
    settledAt: LANDED - spec.saidAgo,
  };
}

const CHIEF_OF_STAFF_CREATED = LANDED - 27 * DAY;

const CHIEF_OF_STAFF: ListedAgent = {
  id: LIVED_IN_AGENT.CHIEF_OF_STAFF,
  taskId: null,
  workspaceId: LIVED_IN_WORKSPACE_ID,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  face: { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.BLUE },
  model: MODEL,
  effort: "high",
  title: "Chief of Staff",
  createdAt: CHIEF_OF_STAFF_CREATED,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  runStartedAt: CHIEF_OF_STAFF_CREATED,
  startedBy: ME,
  runtime: AGENT_RUNTIME.CLAUDE_CODE,
  repository: null,
  saidAt: LANDED - 18 * MINUTE,
  readThrough: LANDED - 18 * MINUTE,
  settledAt: LANDED - 18 * MINUTE,
};

export const LIVED_IN_AGENTS: readonly ListedAgent[] = [
  CHIEF_OF_STAFF,
  ...MANAGER_SPECS.map(listedManager),
  ...AGENT_SPECS.map(listedAgent),
];

export const LIVED_IN_PINS = [
  { agentId: LIVED_IN_AGENT.RELIABILITY_MANAGER, taskId: null, pinnedAt: LANDED - 20 * DAY },
  { agentId: LIVED_IN_AGENT.GROUP_LINKS, taskId: null, pinnedAt: LANDED - 50 * MINUTE },
];

export const LIVED_IN_SECTIONS: NonNullable<TasksView["taskSections"]> = {
  sections: [
    {
      id: SECTION.BOOKINGS,
      workspaceId: LIVED_IN_WORKSPACE_ID,
      title: "Bookings 2.0",
      icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.ROCKET },
      createdAt: LANDED - 18 * DAY,
    },
    {
      id: SECTION.RELIABILITY,
      workspaceId: LIVED_IN_WORKSPACE_ID,
      title: "Reliability",
      icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.ZAP },
      createdAt: LANDED - 24 * DAY,
    },
    {
      id: SECTION.MOBILE,
      workspaceId: LIVED_IN_WORKSPACE_ID,
      title: "Mobile",
      icon: { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "📱" },
      createdAt: LANDED - 21 * DAY,
    },
  ],
  entries: [],
  agentEntries: [
    { agentId: LIVED_IN_AGENT.BOOKING, sectionId: SECTION.BOOKINGS, addedAt: LANDED - 2 * HOUR },
    { agentId: LIVED_IN_AGENT.RESCHEDULE, sectionId: SECTION.BOOKINGS, addedAt: LANDED - 6 * HOUR },
    {
      agentId: LIVED_IN_AGENT.TIMEZONE,
      sectionId: SECTION.BOOKINGS,
      addedAt: LANDED - 30 * MINUTE,
    },
    { agentId: LIVED_IN_AGENT.SYNC, sectionId: SECTION.RELIABILITY, addedAt: LANDED - HOUR },
    {
      agentId: LIVED_IN_AGENT.WEBHOOKS,
      sectionId: SECTION.RELIABILITY,
      addedAt: LANDED - 3 * HOUR,
    },
    {
      agentId: LIVED_IN_AGENT.POSTGRES,
      sectionId: SECTION.RELIABILITY,
      addedAt: LANDED - 4 * HOUR,
    },
    { agentId: LIVED_IN_AGENT.FEED, sectionId: SECTION.MOBILE, addedAt: LANDED - 5 * HOUR },
  ],
};

function pullRequestOf(spec: AgentSpec) {
  const repository = taskSpecOf(spec.taskId)?.repository ?? LIVED_IN_REPOSITORY.WEB;
  const pullRequest = spec.pullRequest;

  if (pullRequest === undefined || spec.taskId === null) return undefined;

  return {
    agentId: spec.id,
    taskId: spec.taskId,
    pullRequest: {
      number: pullRequest.number,
      title: spec.title,
      url: `https://github.com/${repository}/pull/${pullRequest.number}`,
      state: PULL_REQUEST_STATE.OPEN,
      checks: pullRequest.checks,
      additions: pullRequest.additions,
      deletions: pullRequest.deletions,
      changedFiles: pullRequest.changedFiles,
    },
  };
}

export const LIVED_IN_AGENT_PULL_REQUESTS = AGENT_SPECS.flatMap((spec) => {
  const each = pullRequestOf(spec);

  return each === undefined ? [] : [each];
});

export const LIVED_IN_TASK_PULL_REQUESTS = LIVED_IN_AGENT_PULL_REQUESTS.map(
  ({ agentId, taskId, pullRequest }) => ({ taskId, pullRequests: [{ ...pullRequest, agentId }] }),
);

function chatLine(
  seq: number,
  ago: number,
  text: string,
  from: LivedInPersonKey | undefined,
  threadRoot: string | null = null,
): ManagerChatLiveMessage {
  const id = `c0${seq.toString(16).padStart(6, "0")}`;
  const person = from === undefined ? undefined : refOf(from);

  return {
    id,
    clientKey: `lived-in-chief-of-staff-${id}`,
    seq,
    authorKind: person === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: person?.userId ?? null,
    authorName: person?.name ?? "Chief of Staff",
    text,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: LANDED - ago,
    editedAt: null,
  };
}

const CHIEF_LINES: readonly ManagerChatLiveMessage[] = [
  chatLine(
    1,
    6 * DAY + 3 * HOUR,
    "Set up a Manager for billing. Marcus owns it; it should watch Stripe and the invoices.",
    "NORA",
  ),
  chatLine(
    2,
    6 * DAY + 3 * HOUR - 2 * MINUTE,
    "Done: Billing manager is in the Managers section, with Marcus as its owner. It reads Stripe's dashboard and the invoices code in harbor-hq/api, and asks Marcus before any refund.",
    undefined,
  ),
  chatLine(3, 2 * DAY + 5 * HOUR, "What's blocking the Bookings 2.0 launch?", "NORA"),
  chatLine(
    4,
    2 * DAY + 5 * HOUR - 3 * MINUTE,
    "Two things. The booking page redesign is about half done; Elena's agent is on the mobile layout. And group booking links need your call on whether the host approves each booking. Reschedule emails and the timezone picker can land after launch.",
    undefined,
  ),
  chatLine(
    5,
    3 * HOUR,
    "Marcus says three customers were double charged. Can you get someone on it today?",
    "NORA",
  ),
  chatLine(
    6,
    3 * HOUR - 2 * MINUTE,
    "On it. Billing manager started an agent on Stripe webhook dedupe; it opened #478 and is fixing one slow test. I've asked Billing manager to draft the refunds for Marcus to approve.",
    undefined,
  ),
  chatLine(7, 20 * MINUTE, "What should I look at before standup?", "NORA"),
  chatLine(
    8,
    18 * MINUTE,
    "Three things wait on you: merge #481 (iOS home feed, 0.8 s cold start), decide how calendar sync handles rate limits, and approve Sunday's Postgres switchover. Everything else is moving: 5 agents at work, 2 pull requests waiting on review.",
    undefined,
  ),
];

const SLACK_THREAD = "https://harbor-hq.slack.com/archives/C0HARBORBILL/p1765900000000100";

function billingLine(
  seq: number,
  ago: number,
  text: string,
  from: LivedInPersonKey | undefined,
  slack: Partial<ManagerChatLiveMessage>,
): ManagerChatLiveMessage {
  const line = chatLine(seq, ago, text, from);

  return {
    ...line,
    id: `b0${seq.toString(16).padStart(6, "0")}`,
    clientKey: `lived-in-billing-${seq}`,
    authorName: from === undefined ? "Billing manager" : line.authorName,
    ...slack,
  };
}

const BILLING_LINES: readonly ManagerChatLiveMessage[] = [
  billingLine(
    1,
    2 * DAY,
    "Check Stripe payouts against our invoices every Monday, and tell me about any difference over a dollar.",
    "MARCUS",
    {},
  ),
  billingLine(
    2,
    2 * DAY - 3 * MINUTE,
    "Will do. I set up the Weekly billing check automation for Mondays at 9:00 AM.",
    undefined,
    {},
  ),
  billingLine(
    3,
    3 * HOUR + 10 * MINUTE,
    "@Billing manager why was Okapi Studio charged for two seats this month? They only have one.",
    "ELENA",
    { slackMirrored: true, slackThreadUrl: SLACK_THREAD, slackWritten: true },
  ),
  billingLine(
    4,
    3 * HOUR + 6 * MINUTE,
    "Stripe sent `invoice.paid` twice on Dec 2 and we handled both. Brightline and Fernwood were hit the same way. Marcus's agent is fixing it in #478; I'll draft the three refunds.",
    undefined,
    {
      slackMirrored: true,
      slackThreadUrl: SLACK_THREAD,
      slackMessageUrl: `${SLACK_THREAD}?reply=1`,
    },
  ),
  billingLine(
    5,
    25 * MINUTE,
    "Refunds are drafted: $36 across three customers. Approve them in your Inbox, Marcus.",
    undefined,
    {},
  ),
];

export const LIVED_IN_BILLING_CHAT = {
  messages: BILLING_LINES.toReversed(),
};

export const LIVED_IN_CHIEF_CHAT = {
  messages: CHIEF_LINES.toReversed(),
};

function asked(
  id: string,
  at: number,
  text: string,
  who: LivedInPersonKey,
): AgentTranscriptMessage {
  const sender = refOf(who);

  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text }],
    sentAt: at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: sender.userId, name: sender.name },
  };
}

function bash(callId: string, command: string, description: string, stdout?: string): WireRecord {
  return stdout === undefined
    ? {
        type: `tool-${AGENT_TOOL.BASH}`,
        toolCallId: callId,
        state: "input-available",
        input: { command, description },
      }
    : {
        type: `tool-${AGENT_TOOL.BASH}`,
        toolCallId: callId,
        state: "output-available",
        input: { command, description },
        output: { stdout, stderr: "", exitCode: 0 },
      };
}

interface AgentStory {
  readonly brief: string;
  readonly search: readonly [command: string, description: string, stdout: string];
  readonly finding: string;
  readonly test: readonly [command: string, description: string, stdout?: string];
  readonly wrapUp: string;
  readonly followUp?: readonly [who: LivedInPersonKey, ask: string, reply: string];
}

const STORIES = new Map<string, AgentStory>([
  [
    LIVED_IN_AGENT.SYNC,
    {
      brief:
        "Google Calendar sync fails on 429s every morning. Retry with backoff, and keep the nightly run as the fallback.",
      search: [
        'rg -n "status === 429" src/calendar',
        "Find where sync reads rate limits",
        'src/calendar/google-sync.ts:88:    if (response.status === 429) throw new SyncError("rate_limited");',
      ],
      finding:
        "The 429s cluster between 9 and 10 am, when every team's calendars refresh at once. I'll retry with jittered backoff in `syncCalendar`, three tries at most.",
      test: [
        "pnpm vitest run src/calendar",
        "Run the calendar tests",
        "Test Files  12 passed (12)\n     Tests  141 passed (141)",
      ],
      wrapUp:
        "Backoff is in and the calendar tests pass. Waiting on your call about the nightly run.",
    },
  ],
  [
    LIVED_IN_AGENT.FEED,
    {
      brief:
        "The iOS home feed takes 2.4 s on a cold start. Cache the last feed and refresh it in the background.",
      search: [
        'rg -n "fetchHomeFeed" App/',
        "Find the feed request",
        "App/Home/HomeFeedModel.swift:41:        let feed = try await api.fetchHomeFeed()",
      ],
      finding:
        "Most of the cold start is the feed request waiting on attendee avatars. Drawing the cached feed first and refreshing behind it gets the first frame to 0.8 s.",
      test: [
        "xcodebuild test -scheme Harbor -destination 'platform=iOS Simulator,name=iPhone 16'",
        "Run the iOS tests",
        "Executed 214 tests, with 0 failures (0 unexpected) in 38.112 seconds",
      ],
      wrapUp: "Opened #481. Cold start is 0.8 s on the simulator, and every check passed.",
    },
  ],
  [
    LIVED_IN_AGENT.BOOKING,
    {
      brief:
        "Build the new booking page from Elena's mockups: one column on phones, the calendar beside the form on desktop.",
      search: [
        "ls src/booking",
        "List the booking page files",
        "BookingForm.tsx\nBookingPage.tsx\nSlotPicker.tsx\nuse-slots.ts",
      ],
      finding:
        "`SlotPicker` already takes a layout prop, so the desktop split is mostly CSS. The confirmation step moves into the form so the page never jumps.",
      test: [
        "pnpm vitest run src/booking",
        "Run the booking tests",
        "Test Files  9 passed (9)\n     Tests  77 passed (77)",
      ],
      wrapUp: "The desktop layout is done; working on the phone layout next.",
      followUp: [
        "ELENA",
        "Keep the old page behind a flag until launch, so support can switch back.",
        "Done: the new page is behind `booking_v2`, off by default. Support can turn it on per team from the admin page.",
      ],
    },
  ],
  [
    LIVED_IN_AGENT.WEBHOOKS,
    {
      brief:
        "Stripe sometimes sends `invoice.paid` twice and we charge twice. Make the webhook handler idempotent.",
      search: [
        'rg -n "invoice.paid" src/billing',
        "Find the invoice webhook",
        'src/billing/stripe-webhooks.ts:52:  case "invoice.paid":',
      ],
      finding:
        "The handler keys nothing on the event id. I'll store each Stripe event id with a unique index and skip any id already seen.",
      test: [
        "pnpm vitest run src/billing",
        "Run the billing tests",
        "Test Files  14 passed (14)\n     Tests  168 passed (168)",
      ],
      wrapUp:
        "Opened #478. One check fails: `idempotency.test.ts` times out on CI's smaller runner.",
    },
  ],
  [
    LIVED_IN_AGENT.GROUP_LINKS,
    {
      brief:
        "Let a host share one booking link for a group, so any teammate who's free can take the meeting.",
      search: [
        'rg -n "assignHost" src/booking',
        "Find where a booking picks its host",
        "src/booking/assign-host.ts:12:export function assignHost(slot: Slot, hosts: Host[]): Host {",
      ],
      finding:
        "Round-robin already exists for teams, so group links can reuse `assignHost`. One question is open: does the host approve each booking, or does it go straight on the calendar?",
      test: [
        "pnpm vitest run src/booking/assign-host.test.ts",
        "Run the host assignment tests",
        "Test Files  1 passed (1)\n     Tests  18 passed (18)",
      ],
      wrapUp: "Asked Nora whether hosts approve each booking.",
    },
  ],
  [
    LIVED_IN_AGENT.POSTGRES,
    {
      brief:
        "Dry-run the Postgres 17 upgrade on a copy of production and write down anything that breaks.",
      search: [
        "psql -c 'select version()'",
        "Check the copy's Postgres version",
        "PostgreSQL 17.2 on x86_64-pc-linux-gnu",
      ],
      finding:
        "The upgrade took 6 minutes on the copy, and no extension needed a change. Two slow queries got faster with the new planner.",
      test: [
        "pnpm test:db",
        "Run the database tests against the copy",
        "Test Files  31 passed (31)\n     Tests  402 passed (402)",
      ],
      wrapUp: "The dry run is clean. Proposed Sunday at 7 am Eastern for the switchover.",
    },
  ],
  [
    LIVED_IN_AGENT.RESCHEDULE,
    {
      brief:
        "Guests get three emails when a host reschedules. Send one email that says what changed.",
      search: [
        'rg -n "sendRescheduleEmail" src/',
        "Find every reschedule email",
        'src/booking/reschedule.ts:64:  await sendRescheduleEmail(guest, "cancelled");\nsrc/booking/reschedule.ts:71:  await sendRescheduleEmail(guest, "created");',
      ],
      finding:
        "Reschedule cancels and recreates the booking, and each step sends its own email. I'll send one email from `reschedule` and quiet the other two.",
      test: [
        "pnpm vitest run src/booking/reschedule.test.ts",
        "Run the reschedule tests",
        "Test Files  1 passed (1)\n     Tests  23 passed (23)",
      ],
      wrapUp: "Opened #474 with a preview of the new email. Checks passed.",
    },
  ],
  [
    LIVED_IN_AGENT.TIMEZONE,
    {
      brief:
        "Audit the timezone picker. Customers in Adelaide and Kathmandu report the wrong times.",
      search: [
        'rg -n "getTimezoneOffset" src/',
        "Find offset math",
        "src/time/zones.ts:27:  const offset = -new Date().getTimezoneOffset() / 60;",
      ],
      finding:
        "The picker rounds offsets to whole hours, which breaks every half-hour and 45-minute zone. I'm moving it to `Intl` names instead of offsets.",
      test: ["pnpm vitest run src/time", "Run the time zone tests"],
      wrapUp: "",
    },
  ],
  [
    LIVED_IN_AGENT.CHECKOUT,
    {
      brief: "`checkout.spec.ts` fails about one run in ten. Find out why and fix it.",
      search: [
        "pnpm playwright test checkout.spec.ts --repeat-each 20",
        "Run the checkout test 20 times",
        "2 failed\n18 passed (1.4m)",
      ],
      finding:
        "The test clicks Pay before Stripe's iframe is ready. Waiting for the iframe's ready message fixes it.",
      test: [
        "pnpm playwright test checkout.spec.ts --repeat-each 50",
        "Run the checkout test 50 times",
        "50 passed (3.2m)",
      ],
      wrapUp: "Merged #462. The test passed 50 runs in a row.",
    },
  ],
  [
    LIVED_IN_AGENT.SEARCH,
    {
      brief:
        "Searching bookings by a guest's name misses guests who were added after booking. Find out why.",
      search: [
        'rg -n "attendee_names" db/',
        "Find the search index",
        "db/migrations/0142_booking_search.sql:8:  attendee_names tsvector generated always as (...)",
      ],
      finding:
        "The search column is built when a booking is created and never refreshed. Guests added later aren't in it. A trigger on `booking_attendees` keeps it current.",
      test: [
        "pnpm vitest run src/search",
        "Run the search tests",
        "Test Files  6 passed (6)\n     Tests  58 passed (58)",
      ],
      wrapUp: "Wrote up the cause and the fix in the task. The migration is ready for review.",
    },
  ],
]);

function transcriptOf(spec: AgentSpec): AppTranscript {
  const startedAt = LANDED - spec.startedAgo;
  const story = STORIES.get(spec.id);
  const running = spec.status === AGENT_STATUS.RUNNING;
  const followed = story?.followUp !== undefined;

  const messages: readonly AgentTranscriptMessage[] =
    story === undefined
      ? []
      : [
          asked(`${spec.id}-ask`, startedAt, story.brief, spec.startedBy),
          {
            id: `${spec.id}-work`,
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [
              { type: "step-start" },
              bash(`${spec.id}-search`, ...story.search),
              { type: "text", text: story.finding },
              bash(`${spec.id}-test`, ...story.test),
              ...(story.wrapUp === "" ? [] : [{ type: "text", text: story.wrapUp }]),
            ],
            startedAt: startedAt + MINUTE,
            ...(running && !followed ? undefined : { finishedAt: startedAt + 12 * MINUTE }),
          },
          ...(story.followUp === undefined
            ? []
            : [
                asked(
                  `${spec.id}-follow`,
                  startedAt + 20 * MINUTE,
                  story.followUp[1],
                  story.followUp[0],
                ),
                {
                  id: `${spec.id}-followed`,
                  role: MESSAGE_ROLE.ASSISTANT,
                  parts: [{ type: "step-start" }, { type: "text", text: story.followUp[2] }],
                  startedAt: startedAt + 21 * MINUTE,
                  ...(running ? undefined : { finishedAt: startedAt + 22 * MINUTE }),
                },
              ]),
        ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: spec.status, runStartedAt: startedAt, title: spec.title, caughtUp: true },
    pages: 1,
  };
}

export const LIVED_IN_TRANSCRIPTS: ReadonlyMap<string, AppTranscript> = new Map(
  AGENT_SPECS.map((spec) => [spec.id, transcriptOf(spec)]),
);

function automationId(n: number): string {
  return livedId(6, n);
}

function automationRun(n: number, agoHours: number, title: string): AutomationRunSummary {
  const firedAt = LANDED - agoHours * HOUR;

  return {
    id: livedId(7, n),
    firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: firedAt },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: { id: livedId(8, n), title, status: AGENT_STATUS.COMPLETED },
    firedAt,
    settledAt: firedAt + 6 * MINUTE,
  };
}

export function livedInAutomations(): readonly AutomationSummary[] {
  const common = {
    taskId: null,
    taskName: null,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    enabled: true,
    pausedReason: null,
    guards: AUTOMATION_DEFAULT_GUARDS,
    scope: AUTOMATION_SCOPE.WORKSPACE,
  } as const;

  return [
    {
      ...common,
      id: automationId(1),
      name: "Morning standup notes",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "30 8 * * 1-5",
        timezone: "America/New_York",
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: "Tell me what merged yesterday, what's blocked, and what waits on me.",
      },
      nextRunAt: LANDED + 14 * HOUR,
      lastRun: automationRun(1, 10, "Standup notes for Wednesday"),
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: LIVED_IN_AGENT.CHIEF_OF_STAFF },
      createdAt: LANDED - 20 * DAY,
      repositories: [LIVED_IN_REPOSITORY.WEB, LIVED_IN_REPOSITORY.API],
      mine: true,
      creatorId: ME.userId,
    },
    {
      ...common,
      id: automationId(2),
      name: "Review pull requests",
      trigger: {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
        drafts: false,
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: "Review the pull request and comment on the lines that need a change.",
      },
      nextRunAt: null,
      lastRun: automationRun(2, 1, "Review #486"),
      target: { kind: AUTOMATION_TARGET.NEW_AGENT },
      createdAt: LANDED - 25 * DAY,
      repositories: Object.values(LIVED_IN_REPOSITORY),
      mine: false,
      creatorId: refOf("MARCUS").userId,
    },
    {
      ...common,
      id: automationId(3),
      name: "Nightly flaky-test sweep",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "0 2 * * 1-5",
        timezone: "America/New_York",
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: "Find last night's flakiest test, fix or quarantine it, and open a pull request.",
      },
      nextRunAt: LANDED + 8 * HOUR,
      lastRun: automationRun(3, 16, "Quarantine the calendar import test"),
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: LIVED_IN_AGENT.RELIABILITY_MANAGER },
      createdAt: LANDED - 22 * DAY,
      repositories: [LIVED_IN_REPOSITORY.WEB],
      mine: false,
      creatorId: refOf("SAMI").userId,
    },
    {
      ...common,
      id: automationId(4),
      name: "Weekly billing check",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "0 9 * * 1",
        timezone: "America/New_York",
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: "Compare last week's Stripe payouts with our invoices and flag any difference.",
      },
      nextRunAt: LANDED + 5 * DAY,
      lastRun: automationRun(4, 50, "Billing check for last week"),
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: LIVED_IN_AGENT.BILLING_MANAGER },
      createdAt: LANDED - 18 * DAY,
      repositories: [LIVED_IN_REPOSITORY.API],
      mine: false,
      creatorId: refOf("MARCUS").userId,
    },
  ];
}

export const LIVED_IN_ME_REF = { userId: LIVED_IN_ME.userId, name: LIVED_IN_ME.name };
