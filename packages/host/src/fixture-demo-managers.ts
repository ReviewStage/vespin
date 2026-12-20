import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { runningPart } from "./fixture-agent-transcript.js";
import { patched, type ReleaseWork, ran, read, said, searched } from "./fixture-release-agents.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const DEMO_MANAGER = {
  DOCS: "docs",
  TRIAGE: "triage",
  ALERTS: "alerts",
} as const;

export type DemoManager = (typeof DEMO_MANAGER)[keyof typeof DEMO_MANAGER];

interface DemoManagedWork {
  readonly manager: DemoManager;
  readonly startedAgo: number;
  readonly work: ReleaseWork;
}

const RATE_LIMITS: ReleaseWork = {
  key: "rate-limits",
  task: "Rate limit docs",
  title: "Update the rate limit page",
  status: AGENT_STATUS.COMPLETED,
  brief:
    "The API now allows 600 requests a minute per token, up from 300. Update the rate limit page and its examples to match.",
  work: [
    searched(
      "demo-rate-limits-grep",
      "300 requests",
      "docs",
      "docs/reference/rate-limits.md:12\ndocs/reference/rate-limits.md:41",
    ),
    patched("demo-rate-limits-patch", ["*** Update File: docs/reference/rate-limits.md"]),
  ],
  last: [
    said(
      "The rate limit page and both of its examples now say 600 a minute. Nothing else in the docs quotes the old limit.",
    ),
  ],
};

const INVITES_DOCS: ReleaseWork = {
  key: "invites-docs",
  task: "Invitations docs",
  title: "Document teammate invitations",
  status: AGENT_STATUS.RUNNING,
  brief:
    "Write the docs page for teammate invitations: how a member invites a teammate, when an invite expires, and who can withdraw one.",
  work: [
    read(
      "demo-invites-docs-read",
      "src/members/invite.ts",
      "export const INVITE_LIFETIME = days(7);\n\nexport async function invite(member: Member, email: string) {\n  …",
    ),
    said("An invite lasts 7 days, and opening it after that shows a fresh-invite prompt."),
    patched("demo-invites-docs-patch", ["*** Add File: docs/members/invitations.md"]),
  ],
  last: [
    said(
      "Drafting the section on withdrawing an invite. The rule isn't settled yet, so it stays a placeholder until the Release manager decides.",
    ),
    runningPart(AGENT_TOOL.APPLY_PATCH, "demo-invites-docs-withdraw", {
      patchText: "*** Begin Patch\n*** Update File: docs/members/invitations.md\n*** End Patch",
    }),
  ],
};

const BILLING_TYPO: ReleaseWork = {
  key: "billing-typo",
  task: "Billing page typo",
  title: "Fix the billing page typo",
  status: AGENT_STATUS.COMPLETED,
  brief: 'The billing page says "anually". Fix the spelling everywhere it appears.',
  work: [
    searched(
      "demo-billing-grep",
      "anually",
      "src",
      "src/billing/page.tsx:58\nsrc/billing/plan-picker.tsx:23",
    ),
    patched("demo-billing-patch", [
      "*** Update File: src/billing/page.tsx",
      "*** Update File: src/billing/plan-picker.tsx",
    ]),
  ],
  last: [said("Fixed in both places it appeared: the billing page and the plan picker.")],
};

const CSV_DATES: ReleaseWork = {
  key: "csv-dates",
  task: "CSV export dates",
  title: "Reproduce the CSV date shift",
  status: AGENT_STATUS.RUNNING,
  brief:
    "A customer reports that dates in a CSV export land a day early. Reproduce it, find the cause, and fix it with a test.",
  work: [
    ran(
      "demo-csv-reproduce",
      "TZ=America/Los_Angeles pnpm tsx scripts/export-csv.ts --sample customer-sample.json",
      "Export the customer's sample in Los Angeles time",
      "due_date\n2026-12-14\n2026-12-19",
    ),
    said(
      "Reproduced: the sample says Dec 15 and Dec 20. A date-only field is stored as midnight UTC, and the export formats it in the workspace's time zone, so anywhere west of UTC it lands on the day before.",
    ),
    patched("demo-csv-patch", [
      "*** Update File: src/export/csv.ts",
      "*** Update File: src/export/csv.test.ts",
    ]),
  ],
  last: [
    said("Adding tests for a workspace in Los Angeles and one in Tokyo."),
    runningPart(AGENT_TOOL.BASH, "demo-csv-test", {
      command: "pnpm vitest run src/export",
      description: "Run the export tests",
    }),
  ],
};

const WEBHOOK_OUTAGE: ReleaseWork = {
  key: "webhook-502",
  task: "Webhook 502s",
  title: "Trace last night's webhook 502s",
  status: AGENT_STATUS.COMPLETED,
  brief:
    "Webhook deliveries returned 502s for 12 minutes last night. Find out why, and whether we need to change anything.",
  work: [
    ran(
      "demo-webhook-query",
      "pnpm tsx scripts/deliveries.ts --status 502 --since 24h --by upstream",
      "Count last night's 502s by upstream",
      "upstream            count  first     last\ndelivery-provider     41  02:10:04  02:21:47",
    ),
    said(
      "Every 502 came from the delivery provider between 02:10 and 02:22 UTC, and their status page lists an outage in that window.",
    ),
  ],
  last: [
    said(
      "Nothing to change on our side. The retries the Release manager's webhook work adds would have covered all 41.",
    ),
  ],
};

const DISK_ALERTS: ReleaseWork = {
  key: "disk-alerts",
  task: "Duplicate disk alerts",
  title: "Merge duplicate disk alerts",
  status: AGENT_STATUS.RUNNING,
  brief:
    "Each volume on a host pages on its own, so one full disk sends four alerts. Send one alert per host instead, naming every volume that's full.",
  work: [
    read(
      "demo-disk-read",
      "alerts/disk.yaml",
      "- alert: DiskAlmostFull\n  expr: volume_free_ratio < 0.1\n  labels:\n    page: true",
    ),
    patched("demo-disk-patch", ["*** Update File: alerts/disk.yaml"]),
  ],
  last: [
    said("Replaying last month's alerts against the new rule to check nothing goes quiet."),
    runningPart(AGENT_TOOL.BASH, "demo-disk-replay", {
      command: "pnpm tsx scripts/replay-alerts.ts --rule alerts/disk.yaml --since 30d",
      description: "Replay last month's disk alerts",
    }),
  ],
};

export const DEMO_MANAGED_WORK: readonly DemoManagedWork[] = [
  { manager: DEMO_MANAGER.DOCS, startedAgo: 20 * HOUR, work: RATE_LIMITS },
  { manager: DEMO_MANAGER.DOCS, startedAgo: 50 * MINUTE, work: INVITES_DOCS },
  { manager: DEMO_MANAGER.TRIAGE, startedAgo: 2 * DAY - 20 * MINUTE, work: BILLING_TYPO },
  { manager: DEMO_MANAGER.TRIAGE, startedAgo: 3 * HOUR, work: CSV_DATES },
  { manager: DEMO_MANAGER.ALERTS, startedAgo: 14 * HOUR, work: WEBHOOK_OUTAGE },
  { manager: DEMO_MANAGER.ALERTS, startedAgo: 35 * MINUTE, work: DISK_ALERTS },
];

export const DEMO_INVITES_PLAN = {
  startedAgo: 100 * MINUTE,
  work: {
    key: "invites-plan",
    task: "Teammate invitations",
    title: "Map what invitations still need",
    status: AGENT_STATUS.COMPLETED,
    brief:
      "List what teammate invitations still need before they ship, and write it into the task.",
    work: [
      read(
        "demo-invites-plan-read",
        "src/members/invite.ts",
        "export async function invite(member: Member, email: string) {\n  …\n}\n\nexport async function accept(token: string) {\n  …\n}",
      ),
      searched("demo-invites-plan-grep", "withdraw", "src/members", "No matches."),
    ],
    last: [
      said(
        "Left before invitations ship: a rule for who may withdraw a pending invite, a Resend button on pending invites, and the audit log line. The withdraw rule waits on a decision.",
      ),
    ],
  },
} satisfies Omit<DemoManagedWork, "manager">;

interface DemoManagerLine {
  readonly ago: number;
  readonly by: typeof MANAGER_CHAT_AUTHOR.AGENT | typeof MANAGER_CHAT_AUTHOR.PERSON;
  readonly text: string;
}

export function demoManagerLines(
  manager: DemoManager,
  agentLink: (work: ReleaseWork) => string,
): readonly DemoManagerLine[] {
  const AGENT = MANAGER_CHAT_AUTHOR.AGENT;
  const PERSON = MANAGER_CHAT_AUTHOR.PERSON;

  switch (manager) {
    case DEMO_MANAGER.DOCS:
      return [
        {
          ago: DAY,
          by: PERSON,
          text: "Keep the docs site in step with what ships, and start an agent when a page falls behind the code.",
        },
        {
          ago: DAY - 2 * MINUTE,
          by: AGENT,
          text: "Will do. The docs site matches the last release, so nothing is behind yet.",
        },
        {
          ago: 20 * HOUR - MINUTE,
          by: AGENT,
          text: `The API's rate limit went from 300 to 600 requests a minute, and the docs still say 300. ${agentLink(RATE_LIMITS)} is on it.`,
        },
        {
          ago: 19 * HOUR,
          by: AGENT,
          text: "The rate limit page is fixed, examples included. Nothing else quoted the old limit.",
        },
        {
          ago: 50 * MINUTE - MINUTE,
          by: AGENT,
          text: `Teammate invitations ship this week, so ${agentLink(INVITES_DOCS)} is writing their page. The part on withdrawing an invite waits on the Release manager's call.`,
        },
      ];
    case DEMO_MANAGER.TRIAGE:
      return [
        {
          ago: 2 * DAY - 10 * MINUTE,
          by: AGENT,
          text: "Two issues came in overnight. Both are filed as tasks, and neither needs you.",
        },
        { ago: 2 * DAY - 15 * MINUTE, by: PERSON, text: "Which one matters more?" },
        {
          ago: 2 * DAY - 16 * MINUTE,
          by: AGENT,
          text: `The CSV export one: some dates land a day early. I asked the customer for a sample export. The other is a typo on the billing page, and ${agentLink(BILLING_TYPO)} is fixing it.`,
        },
        {
          ago: 3 * HOUR - MINUTE,
          by: AGENT,
          text: `The customer sent their sample, so ${agentLink(CSV_DATES)} is on the date shift now.`,
        },
        {
          ago: HOUR,
          by: AGENT,
          text: "Reproduced: date-only fields land a day early for any workspace west of UTC. The fix is small, and tests for it are on the way.",
        },
      ];
    case DEMO_MANAGER.ALERTS:
      return [
        {
          ago: 3 * DAY,
          by: AGENT,
          text: "I watch Relay's usage and error alerts, and tell you here only when one needs you.",
        },
        {
          ago: 14 * HOUR - MINUTE,
          by: AGENT,
          text: `Webhook deliveries returned 502s for 12 minutes last night. ${agentLink(WEBHOOK_OUTAGE)} is looking into it.`,
        },
        {
          ago: 13 * HOUR,
          by: AGENT,
          text: "It was the delivery provider's outage, which their status page confirms. Nothing to change on our side.",
        },
        {
          ago: 40 * MINUTE,
          by: PERSON,
          text: "Can disk alerts page once per host? One full disk sent me four pages yesterday.",
        },
        {
          ago: 35 * MINUTE - MINUTE,
          by: AGENT,
          text: `Yes. ${agentLink(DISK_ALERTS)} is folding the per-volume alerts into one per host. I'll tell you once it's live.`,
        },
      ];
  }
}
