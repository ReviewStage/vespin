import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_SENDER, AGENT_STATUS, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";
import { runningPart, toolPart } from "./fixture-agent-transcript.js";

const MINUTE = 60_000;

type ReleaseStatus = typeof AGENT_STATUS.RUNNING | typeof AGENT_STATUS.COMPLETED;

export interface ReleaseWork {
  readonly key: string;
  readonly title: string;
  readonly task: string;
  readonly status: ReleaseStatus;
  readonly brief: string;
  readonly work: readonly WireRecord[];
  readonly last: readonly WireRecord[];
}

interface ReleaseRun {
  readonly startedAt: number;
  readonly reader: { readonly userId: string; readonly name: string };
  readonly pullRequest?: { readonly number: number; readonly url: string };
}

export function said(text: string): WireRecord {
  return { type: "text", text };
}

export function ran(
  callId: string,
  command: string,
  description: string,
  stdout: string,
): WireRecord {
  return toolPart(
    AGENT_TOOL.BASH,
    callId,
    { command, description },
    {
      stdout,
      stderr: "",
      exitCode: 0,
    },
  );
}

export function read(callId: string, filePath: string, content: string): WireRecord {
  return toolPart(AGENT_TOOL.READ_FILE, callId, { filePath }, { content });
}

export function searched(
  callId: string,
  pattern: string,
  path: string,
  content: string,
): WireRecord {
  return toolPart(AGENT_TOOL.GREP, callId, { pattern, path }, { content });
}

export function patched(callId: string, files: readonly string[]): WireRecord {
  return toolPart(
    AGENT_TOOL.APPLY_PATCH,
    callId,
    { patchText: ["*** Begin Patch", ...files, "*** End Patch"].join("\n") },
    { output: "Done." },
  );
}

export const RELEASE_SWEEP: readonly ReleaseWork[] = [
  {
    key: "terminals",
    task: "Stop unattended Terminals after 5m or 1h",
    title: "Stop unattended Terminals after 1h",
    status: AGENT_STATUS.RUNNING,
    brief:
      "Stop a Terminal nobody has typed in for an hour, and tell whoever opened it before it closes.",
    work: [
      said("Finding where a Terminal keeps track of its last keystroke."),
      searched(
        "release-terminals-grep",
        "lastInputAt",
        "src/terminals",
        "src/terminals/session.ts:41\nsrc/terminals/reaper.ts:12",
      ),
      patched("release-terminals-patch", [
        "*** Update File: src/terminals/reaper.ts",
        "*** Update File: src/terminals/session.ts",
        "*** Add File: src/terminals/reaper.test.ts",
      ]),
      ran(
        "release-terminals-test",
        "pnpm vitest run src/terminals",
        "Run the Terminal tests",
        " ✓ src/terminals/reaper.test.ts (6 tests)\n ✓ src/terminals/session.test.ts (11 tests)\n\n Test Files  2 passed (2)\n      Tests  17 passed (17)",
      ),
    ],
    last: [
      said("Checks are green. Adding the notice a Terminal shows a minute before it stops."),
      runningPart(AGENT_TOOL.APPLY_PATCH, "release-terminals-notice", {
        patchText: "*** Begin Patch\n*** Update File: src/terminals/notice.tsx\n*** End Patch",
      }),
    ],
  },
  {
    key: "audit-export",
    task: "Audit log export",
    title: "Paginate the audit log export",
    status: AGENT_STATUS.RUNNING,
    brief: "Paginate the audit log export: a large workspace's export times out after 30 seconds.",
    work: [
      said("Reading how the export reads the audit log today."),
      read(
        "release-audit-read",
        "src/audit/export.ts",
        "export async function exportAuditLog(workspaceId: string) {\n  const rows = await db.select().from(auditLog).where(eq(auditLog.workspaceId, workspaceId));\n  …",
      ),
      said("It loads every row at once. I'll stream it in pages of 5,000, keyed on the row id."),
      patched("release-audit-patch", [
        "*** Update File: src/audit/export.ts",
        "*** Add File: src/audit/export.test.ts",
      ]),
      ran(
        "release-audit-test",
        "pnpm vitest run src/audit",
        "Run the audit log tests",
        " ✓ src/audit/export.test.ts (8 tests)\n\n Test Files  1 passed (1)\n      Tests  8 passed (8)",
      ),
    ],
    last: [
      said("Trying it on the load-test workspace, which holds 2 million entries."),
      runningPart(AGENT_TOOL.BASH, "release-audit-load", {
        command: "pnpm tsx scripts/export-audit.ts --workspace load-test",
        description: "Export the load-test workspace's audit log",
      }),
    ],
  },
  {
    key: "webhooks",
    task: "Webhook retries",
    title: "Retry webhook deliveries on 5xx",
    status: AGENT_STATUS.RUNNING,
    brief:
      "Retry a webhook delivery that answers 5xx, backing off between tries, and give up after a day.",
    work: [
      said("Reading how a delivery is sent and recorded."),
      read(
        "release-webhooks-read",
        "src/webhooks/deliver.ts",
        'export async function deliver(hook: Webhook, event: Event) {\n  const answer = await fetch(hook.url, { method: "POST", body: JSON.stringify(event) });\n  await recordDelivery(hook, event, answer.status);\n}',
      ),
      said(
        "A failed delivery is recorded and dropped. I'll queue a 5xx for another try at 1, 5, and 30 minutes, then hourly, up to a day.",
      ),
      patched("release-webhooks-patch", [
        "*** Update File: src/webhooks/deliver.ts",
        "*** Add File: src/webhooks/retry.ts",
        "*** Add File: src/webhooks/retry.test.ts",
      ]),
      ran(
        "release-webhooks-test",
        "pnpm vitest run src/webhooks",
        "Run the webhook tests",
        " ✓ src/webhooks/retry.test.ts (9 tests)\n ✓ src/webhooks/deliver.test.ts (5 tests)\n\n Test Files  2 passed (2)\n      Tests  14 passed (14)",
      ),
    ],
    last: [
      said("Checking that a 429 waits for its Retry-After before the next try."),
      runningPart(AGENT_TOOL.BASH, "release-webhooks-429", {
        command: "pnpm vitest run src/webhooks/retry.test.ts -t 'Retry-After'",
        description: "Run the Retry-After test",
      }),
    ],
  },
  {
    key: "trim-docs",
    task: "Trim the agent and privacy docs",
    title: "Trim AGENTS.md and PRIVACY.md",
    status: AGENT_STATUS.COMPLETED,
    brief:
      "Trim AGENTS.md and PRIVACY.md: drop rules nothing holds any more, and keep each entry to a sentence or two.",
    work: [
      read(
        "release-trim-agents",
        "AGENTS.md",
        "# Agent guide\n\n## Commands\n\n| Command | What it does |\n…",
      ),
      read(
        "release-trim-privacy",
        "PRIVACY.md",
        "# Privacy\n\nRelay keeps what a workspace needs to run…",
      ),
      patched("release-trim-patch", ["*** Update File: AGENTS.md", "*** Update File: PRIVACY.md"]),
    ],
    last: [
      said(
        "AGENTS.md is down from 212 lines to 148, and PRIVACY.md from 1,940 words to 1,610. Three rules named a check that no longer runs, so they're gone; no other rule changed meaning.",
      ),
    ],
  },
  {
    key: "rounding-fix",
    task: "Ledger rounding flake",
    title: "Fix the flaky rounding test",
    status: AGENT_STATUS.COMPLETED,
    brief:
      "`totals.test.ts` fails about one run in twenty on CI. Make it pass every time without hiding a real rounding bug.",
    work: [
      read(
        "release-rounding-read",
        "src/ledger/totals.test.ts",
        'it("rounds a total to the cent", () => {\n  const amount = Math.random() * 100;\n  …',
      ),
      said(
        "The test draws its amounts from `Math.random()`, so now and then it lands on a half-cent, which the ledger rounds to even and the test expects rounded up.",
      ),
      patched("release-rounding-patch", ["*** Update File: src/ledger/totals.test.ts"]),
      ran(
        "release-rounding-repeat",
        "pnpm vitest run src/ledger/totals.test.ts --repeat 200",
        "Run the rounding test 200 times",
        " ✓ src/ledger/totals.test.ts (12 tests) × 200\n\n Test Files  1 passed (1)\n      Tests  2400 passed (2400)",
      ),
    ],
    last: [
      said(
        "The test now checks fixed half-cent cases, rounded to even as the ledger does, and 200 runs in a row pass.",
      ),
    ],
  },
  {
    key: "legacy-invites",
    task: "Drop legacy invites",
    title: "Drop the legacy invite table",
    status: AGENT_STATUS.COMPLETED,
    brief:
      "Drop the `legacy_invites` table: nothing should write to it since invites became pending memberships.",
    work: [
      searched(
        "release-legacy-grep",
        "legacy_invites",
        "src",
        "src/admin/invite-count.ts:9\nsrc/db/schema.ts:212",
      ),
      said(
        "Only the admin page's invite count still reads it. I'll point that at pending memberships.",
      ),
      patched("release-legacy-patch", [
        "*** Update File: src/admin/invite-count.ts",
        "*** Update File: src/db/schema.ts",
        "*** Add File: migrations/0142_drop_legacy_invites.sql",
      ]),
      ran(
        "release-legacy-test",
        "pnpm vitest run src/admin",
        "Run the admin tests",
        " ✓ src/admin/invite-count.test.ts (4 tests)\n\n Test Files  1 passed (1)\n      Tests  4 passed (4)",
      ),
    ],
    last: [
      said(
        "`0142_drop_legacy_invites.sql` drops the table, and the admin page counts pending memberships instead. Nothing else read it.",
      ),
    ],
  },
  {
    key: "logos",
    task: "Workspace logo caching",
    title: "Cache workspace logos at the edge",
    status: AGENT_STATUS.COMPLETED,
    brief:
      "Serve workspace logos with a long cache at the edge. They rarely change, and every page load fetches them.",
    work: [
      read(
        "release-logos-read",
        "src/routes/logo.ts",
        'export function GET(request: Request) {\n  return new Response(logo, { headers: { "cache-control": "no-store" } });\n}',
      ),
      patched("release-logos-patch", [
        "*** Update File: src/routes/logo.ts",
        "*** Update File: src/workspaces/logo-url.ts",
      ]),
      ran(
        "release-logos-check",
        "curl -sI http://localhost:3000/logos/acme-3f9a1c.png",
        "Check the logo's cache headers",
        "HTTP/1.1 200 OK\ncontent-type: image/png\ncache-control: public, max-age=31536000, immutable",
      ),
    ],
    last: [
      said(
        "A logo is now served at a URL with its content hash, cached for a year, so a new logo gets a new URL rather than waiting out the cache.",
      ),
    ],
  },
];

export const RELEASE_FLAKE_CHECK: ReleaseWork = {
  key: "flake-check",
  task: "Rounding flake cause",
  title: "Find why the rounding test flakes",
  status: AGENT_STATUS.RUNNING,
  brief: "Find out why the rounding test flakes, and report what you find to the Release manager.",
  work: [
    said("Running `totals.test.ts` until it fails, with the seed printed so a failure replays."),
    ran(
      "release-flake-repeat",
      "pnpm vitest run src/ledger/totals.test.ts --repeat 100",
      "Run the rounding test 100 times",
      " × src/ledger/totals.test.ts > rounds a total to the cent (seed 0.4150)\n   expected 41.51 to be 41.50\n\n      Tests  6 failed | 1194 passed (1200)",
    ),
    said(
      "Every failure is a half-cent amount: the test rounds half up, and the ledger rounds half to even. The test is wrong, not the ledger.",
    ),
  ],
  last: [
    said("Running the nightly suite to check nothing else in the ledger flakes the same way."),
    runningPart(AGENT_TOOL.BASH, "release-flake-nightly", {
      command: "pnpm vitest run src/ledger --repeat 50",
      description: "Run the ledger suite 50 times",
    }),
  ],
};

function briefed(
  work: ReleaseWork,
  reader: ReleaseRun["reader"],
  at: number,
): AgentTranscriptMessage {
  return {
    id: `release-${work.key}-brief`,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: work.brief }],
    sentAt: at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: reader.userId, name: reader.name },
  };
}

function opened(work: ReleaseWork, pullRequest: ReleaseRun["pullRequest"]): readonly WireRecord[] {
  if (pullRequest === undefined) return [];

  return [
    toolPart(
      AGENT_TOOL.OPEN_PULL_REQUEST,
      `release-${work.key}-pull-request`,
      { head: `agent/${work.key}`, title: work.title, body: work.brief },
      { url: pullRequest.url, number: pullRequest.number },
    ),
  ];
}

export function fixtureReleaseTranscript(work: ReleaseWork, run: ReleaseRun): AppTranscript {
  const turnAt = run.startedAt + MINUTE;
  const running = work.status === AGENT_STATUS.RUNNING;

  const messages: readonly AgentTranscriptMessage[] = [
    briefed(work, run.reader, run.startedAt),
    {
      id: `release-${work.key}-turn`,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "step-start" }, ...work.work, ...opened(work, run.pullRequest), ...work.last],
      startedAt: turnAt,
      ...(running ? undefined : { finishedAt: turnAt + 6 * MINUTE }),
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: work.status, runStartedAt: run.startedAt, title: work.title, caughtUp: true },
    pages: 1,
  };
}
