import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_SHOWER, type PageVersion } from "@repo/features/page-wire";
import {
  TASK_CALL_FAILURE,
  type TasksPageAnswer,
  type TasksPageParams,
} from "@repo/features/tasks-view";
import {
  WORKSPACE_RULE_BOUNDS,
  WORKSPACE_RULE_STATE,
  type WorkspaceRule,
} from "@repo/features/workspace-rule-wire";
import { type AppStateSnapshot, RUN_PROFILE, type RunProfile } from "./app-state.js";
import { FIXTURE_FALLBACKS_PAGE } from "./fixture-fallbacks-agent.js";

export const FIXTURE_IDS = {
  WORKSPACE: "workspace-personal",
  TASK: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  AGENT: "4c8e2a6b-1d3f-4e5a-9b7c-2d4e6f8a0b1c",
  PAGE: "7a1c3e5b-9d2f-4a6c-8e0b-5f7a9c1e3b5d",
  MANAGER_PAGE: "2b8d4f6a-0c1e-4d3b-9a5f-7e9c1b3d5f7a",
} as const;

export const FIXTURE_TASK_NAME = "Teammate invitations";

function funnelPage(version: number, at: string, steps: readonly (readonly [string, number])[]) {
  const rows = steps.map(([step, invites]) => `<tr><td>${step}</td><td>${invites}</td></tr>`);

  return {
    id: FIXTURE_IDS.PAGE,
    title: "Invite funnel",
    version,
    at: Date.parse(at),
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: FIXTURE_IDS.AGENT },
    html: [
      "<!doctype html><html><head><meta charset='utf-8'><title>Invite funnel</title><style>",
      "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
      "table{border-collapse:collapse;margin-top:12px}td,th{padding:6px 12px;border-bottom:1px solid var(--app-border);text-align:left}",
      "td:last-child{text-align:right;font-variant-numeric:tabular-nums}",
      "</style></head><body>",
      "<p>Invites sent in the staging workspace over seven days, and how far each got.</p>",
      "<table><tr><th>Step</th><th>Invites</th></tr>",
      ...rows,
      "</table></body></html>",
    ].join(""),
  } satisfies PageVersion;
}

const FIXTURE_PAGE_FIRST = funnelPage(1, "2026-10-07T16:47:00Z", [
  ["Sent", 120],
  ["Opened", 94],
  ["Accepted", 71],
]);

export const FIXTURE_PAGE: PageVersion = funnelPage(2, "2026-10-07T16:51:00Z", [
  ["Sent", 120],
  ["Opened", 94],
  ["Accepted", 71],
  ["Expired", 9],
]);

export const FIXTURE_MANAGER_PAGE: PageVersion = {
  id: FIXTURE_IDS.MANAGER_PAGE,
  title: "Release plan",
  version: 1,
  at: Date.parse("2026-10-07T17:05:00Z"),
  shownBy: { kind: PAGE_SHOWER.AGENT, agentId: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8" },
  html: [
    "<!doctype html><html><head><meta charset='utf-8'><title>Release plan</title><style>",
    "html,body{margin:0;padding:0}",
    "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
    "ol{padding-left:20px}li{margin:6px 0}.done{color:var(--app-muted-foreground);text-decoration:line-through}",
    ".cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:16px 0}",
    ".card{background:var(--app-surface);border:1px solid var(--app-border);border-radius:var(--app-radius);padding:12px}",
    "</style></head><body>",
    "<p>What ships in the invitations release, in the order it lands.</p><ol>",
    "<li class='done'>Invite a teammate by email</li>",
    "<li>Resend button on pending invites</li>",
    "<li>Audit log line for each invite</li>",
    "</ol><div class='cards'>",
    "<div class='card' style='grid-column:span 2'><strong>Rollout window</strong><br>Ship behind the workspace flag first, then open to everyone.</div>",
    "<div class='card'><strong>Web</strong><br>Invite and resend actions live in team settings.</div>",
    "<div class='card'><strong>iOS</strong><br>Pending invites show a resend action in <code>invitations/resend-sheet.tsx</code>.</div>",
    "</div></body></html>",
  ].join(""),
};

const FIXTURE_PAGE_VERSIONS: readonly PageVersion[] = [
  FIXTURE_PAGE_FIRST,
  FIXTURE_PAGE,
  FIXTURE_FALLBACKS_PAGE,
  FIXTURE_MANAGER_PAGE,
];

export function fixturePage(page: TasksPageParams): TasksPageAnswer {
  const version = FIXTURE_PAGE_VERSIONS.find(
    (each) => each.id === page.pageId && each.version === page.version,
  );

  return version === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page: version };
}

export function fixtureNewestPage(pageId: string): TasksPageAnswer {
  const newest = FIXTURE_PAGE_VERSIONS.filter(({ id }) => id === pageId).at(-1);

  return newest === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page: newest };
}

export const FIXTURE_STAGE = {
  THREAD_DRAFT: "thread-draft",
  RULES_FULL: "rules-full",
} as const;

export type FixtureStage = (typeof FIXTURE_STAGE)[keyof typeof FIXTURE_STAGE];

export interface FixtureStageDefinition {
  readonly name: FixtureStage;
  readonly profiles: readonly RunProfile[];
  readonly description: string;
  readonly apply: (state: AppStateSnapshot) => AppStateSnapshot;
}

const THREAD_DRAFT_TEXT = "Ship the expired-invite copy behind a quick smoke check first.";

function applyThreadDraft(state: AppStateSnapshot): AppStateSnapshot {
  if (state.account.status !== ACCOUNT_STATUS.SIGNED_IN) return state;

  const taskInboxes = state[LIVE_READ.INBOX_ITEMS].rows?.[INBOX_SCOPE_KIND.TASK];

  if (taskInboxes === undefined) return state;

  const firstEntry = Object.entries(taskInboxes).find(([, items]) => items.length > 0);
  const firstItem = firstEntry?.[1][0];

  if (firstEntry === undefined || firstItem === undefined) return state;

  const [taskId] = firstEntry;

  const place = {
    kind: COMPOSER_DRAFT_PLACE.INBOX,
    taskId,
    agentId: firstItem.agentId,
    itemId: firstItem.id,
  } as const;

  const key = composerDraftPlaceKey(place);

  const draft: ComposerDraftLiveRow = {
    id: key,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    placeKey: key,
    place,
    text: THREAD_DRAFT_TEXT,
    choices: null,
    values: null,
    steps: null,
    press: null,
    revision: null,
    updatedAt: firstItem.updatedAt + 60_000,
  };

  const userId = state.account.id;

  if (userId === undefined) return state;

  const current = state[LIVE_READ.COMPOSER_DRAFTS][userId]?.rows ?? [];
  const next = [...current.filter((row) => row.placeKey !== key), draft];

  return {
    ...state,
    [LIVE_READ.COMPOSER_DRAFTS]: {
      ...state[LIVE_READ.COMPOSER_DRAFTS],
      [userId]: { rows: next },
    },
  };
}

const FILLER_RULES = [
  "Keep each pull request to one concern; split a refactor from the change it enables.",
  "Name a branch after its Conventional Commits type, such as `fix/<slug>`.",
  "Write American English in code, comments, and copy.",
  "Use the design tokens for every color and size; never a literal.",
  "Log no customer data, token, or secret.",
  "Add a test only where it catches a regression nothing else would.",
] as const;

function fillerRule(index: number, at: number, addedBy: WorkspaceRule["addedBy"]): WorkspaceRule {
  const hex = index.toString(16).padStart(12, "0");

  return {
    id: `9a3e7c1b-5d8f-4a2c-9e6b-${hex}`,
    text: FILLER_RULES[index % FILLER_RULES.length] ?? FILLER_RULES[0],
    state: WORKSPACE_RULE_STATE.PINNED,
    addedBy,
    pinnedAt: at,
    editedBy: null,
    editedAt: null,
    source: null,
    createdAt: at,
    updatedAt: at,
  };
}

function applyRulesFull(state: AppStateSnapshot): AppStateSnapshot {
  const held = state[LIVE_READ.WORKSPACE_RULES];

  const full = Object.fromEntries(
    Object.entries(held).map(([workspaceId, each]) => {
      const rows = each.rows;

      if (rows === undefined) return [workspaceId, each];
      const first = rows.pinned[0];
      const at = first?.createdAt ?? 0;

      const filler = Array.from(
        { length: Math.max(0, WORKSPACE_RULE_BOUNDS.MAX_PINNED - rows.pinned.length) },
        (_, index) => fillerRule(index, at - (index + 1) * 3_600_000, first?.addedBy ?? null),
      );

      return [
        workspaceId,
        { ...each, rows: { ...rows, pinned: [...filler.reverse(), ...rows.pinned] } },
      ];
    }),
  );

  return { ...state, [LIVE_READ.WORKSPACE_RULES]: full };
}

export const FIXTURE_STAGES = {
  [FIXTURE_STAGE.THREAD_DRAFT]: {
    name: FIXTURE_STAGE.THREAD_DRAFT,
    profiles: [RUN_PROFILE.INBOX, RUN_PROFILE.INBOX_LARGE, RUN_PROFILE.INBOX_PRIORITY],
    description: "Pre-populate an unsent reply draft on the top Inbox thread",
    apply: applyThreadDraft,
  },
  [FIXTURE_STAGE.RULES_FULL]: {
    name: FIXTURE_STAGE.RULES_FULL,
    profiles: [RUN_PROFILE.SETTINGS_MEMORY],
    description: "Fill the workspace's pinned rules to the limit of 25",
    apply: applyRulesFull,
  },
} as const satisfies Record<FixtureStage, FixtureStageDefinition>;

export function fixtureStageNamed(name: string | null | undefined): FixtureStage | undefined {
  if (name === null || name === undefined) return undefined;

  return Object.values(FIXTURE_STAGE).find((stage) => stage === name);
}

export function fixtureStageApplies(stage: FixtureStage, profile: string): boolean {
  return FIXTURE_STAGES[stage].profiles.some((supported) => supported === profile);
}

export function applyFixtureStage(state: AppStateSnapshot): AppStateSnapshot {
  const stage = fixtureStageNamed(state.run.fixtureStage);

  if (stage === undefined || !fixtureStageApplies(stage, state.run.profile)) return state;

  return FIXTURE_STAGES[stage].apply(state);
}
