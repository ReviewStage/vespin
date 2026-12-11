import {
  type Harness,
  RUNNER_HARNESS,
  RUNNER_HEARTBEAT,
  RUNNER_RECONNECT,
} from "@repo/agent-runner/protocol";
import {
  ADMIN_LIMIT_UNIT,
  ADMIN_TOOL_LOADING,
  ADMIN_TURN_PIPELINE,
  type AdminCatalog,
  type AdminCatalogLimit,
  type AdminCatalogPrompt,
  type AdminCatalogTool,
  type AdminPromptSection,
  type AdminTurnPipeline,
} from "@repo/features/admin-catalog-wire";
import { AGENT_BRIEF, AGENT_MACHINE } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { SANDBOX_LEASE_TTL } from "@repo/sandbox";
import { Clock, Duration, Effect, Option } from "effect";
import { AGENT_WAKEUP } from "../agents/coder-host/agent-wakeup-bounds.js";
import { CODER } from "../agents/coder-host/bounds.js";
import { coderInstructions, managerInstructions } from "../agents/coder-host/instructions.js";
import { REPLAY_FIT } from "../agents/coder-host/replay-summary.js";
import { TURN_DELIVERY } from "../agents/coder-host/turn-delivery-bounds.js";
import { WAKEUP_DELAY } from "../agents/coder-host/wakeup-tool.js";
import { SANDBOX_RELEASE } from "../agents/sandbox-release-bounds.js";
import { TOOL_CATALOG } from "../agents/tool-catalog/catalog.js";
import { type AgentStanding, TOOL_GATE } from "../agents/tool-catalog/gates.js";
import { DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { CHAPTERS_BOUNDS } from "../chapters/chapters-generator.js";
import { CHAPTERS_INSTRUCTIONS, REPAIR_INSTRUCTIONS } from "../chapters/chapters-prompt.js";
import { MAINTENANCE_SWEEP } from "../maintenance/maintenance-bounds.js";

const PLACEHOLDER_REPOSITORY = "acme/app";

const PLACEHOLDER_MANAGER = "Frontend";

const PLACEHOLDER_TASK = {
  link: "https://vespin.dev/acme/task/1",
  id: "00000000-0000-4000-8000-000000000000",
} as const;

const PLACEHOLDER_AGENT = {
  id: "00000000-0000-4000-8000-000000000001",
  runsOn: { machine: AGENT_MACHINE.VERCEL },
  developer: { userId: "00000000-0000-4000-8000-000000000002", name: "Ada Lovelace" },
  startedByAgent: false,
} as const;

const PLACEHOLDER_STANDING: AgentStanding = {
  agent: Option.none(),
  open: new Set([
    TOOL_GATE.TASK,
    TOOL_GATE.REPOSITORY,
    TOOL_GATE.SANDBOX,
    TOOL_GATE.INBOX,
    TOOL_GATE.UNMANAGED,
  ]),
  experiments: {
    replyButtonsOn: false,
    inboxOn: true,
  },
};

const HEADING_MARK = "## ";

const SCHEMA_INDENT = 2;

const QUEUED_ENVIRONMENTS: ReadonlySet<string> = new Set([
  DEPLOYMENT_ENVIRONMENT.PRODUCTION,
  DEPLOYMENT_ENVIRONMENT.PREVIEW,
]);

const harnessLabel = (harness: Harness): string =>
  `Coding agent instructions, ${HARNESS_SPEC[harness].name}`;

const ms = (duration: Duration.Duration) => Duration.toMillis(duration);

const span = (
  group: string,
  label: string,
  constant: string,
  value: number,
): AdminCatalogLimit => ({
  group,
  label,
  constant,
  unit: ADMIN_LIMIT_UNIT.DURATION_MS,
  value,
});

const count = (
  group: string,
  label: string,
  constant: string,
  value: number,
): AdminCatalogLimit => ({
  group,
  label,
  constant,
  unit: ADMIN_LIMIT_UNIT.COUNT,
  value,
});

const SECOND_MS = 1000;

function serviceLimits(): AdminCatalogLimit[] {
  const runners = "Runners";
  const sandboxes = "Sandboxes";
  const queues = "Queues and the sweep";
  const models = "Model calls";

  return [
    span(runners, "Lease on a runner", "CODER.RUNNER_LEASE.HOLD", ms(CODER.RUNNER_LEASE.HOLD)),
    span(runners, "Wait for a held lease", "CODER.RUNNER_LEASE.WAIT", ms(CODER.RUNNER_LEASE.WAIT)),
    span(runners, "A Mac runner kept warm", "CODER.RUNNER_WARM", ms(CODER.RUNNER_WARM)),
    span(runners, "Runner heartbeat", "RUNNER_HEARTBEAT.EVERY_MS", RUNNER_HEARTBEAT.EVERY_MS),
    span(
      runners,
      "Reconnect gives up after",
      "RUNNER_RECONNECT.GIVE_UP_MS",
      RUNNER_RECONNECT.GIVE_UP_MS,
    ),
    span(
      sandboxes,
      "Backstop stop if the stop at turn end misses",
      "SANDBOX_LEASE_TTL",
      ms(SANDBOX_LEASE_TTL),
    ),
    span(
      sandboxes,
      "Unused sandbox released after",
      "SANDBOX_RELEASE.UNUSED_FOR",
      ms(SANDBOX_RELEASE.UNUSED_FOR),
    ),
    span(
      sandboxes,
      "Archived agent's sandbox released after",
      "SANDBOX_RELEASE.ARCHIVED_FOR",
      ms(SANDBOX_RELEASE.ARCHIVED_FOR),
    ),
    count(
      sandboxes,
      "Sandboxes released a sweep",
      "SANDBOX_RELEASE.SWEEP_LIMIT",
      SANDBOX_RELEASE.SWEEP_LIMIT,
    ),
    span(
      queues,
      "Shortest wakeup",
      "WAKEUP_DELAY.MIN_SECONDS",
      WAKEUP_DELAY.MIN_SECONDS * SECOND_MS,
    ),
    span(
      queues,
      "Longest wakeup",
      "WAKEUP_DELAY.MAX_SECONDS",
      WAKEUP_DELAY.MAX_SECONDS * SECOND_MS,
    ),
    span(
      queues,
      "A wakeup kept past due",
      "AGENT_WAKEUP.RETAINED_PAST_DUE",
      ms(AGENT_WAKEUP.RETAINED_PAST_DUE),
    ),
    span(queues, "A queued turn kept for", "TURN_DELIVERY.RETENTION", ms(TURN_DELIVERY.RETENTION)),
    span(
      queues,
      "Turn function's longest run",
      "TURN_DELIVERY.MAX_DURATION_SECONDS",
      TURN_DELIVERY.MAX_DURATION_SECONDS * SECOND_MS,
    ),
    span(
      queues,
      "Sweep's longest run",
      "MAINTENANCE_SWEEP.MAX_DURATION_SECONDS",
      MAINTENANCE_SWEEP.MAX_DURATION_SECONDS * SECOND_MS,
    ),
    span(models, "Agent title", "CODER.TITLE_TIMEOUT", ms(CODER.TITLE_TIMEOUT)),
    span(models, "Pull request chapters", "CHAPTERS_BOUNDS.TIMEOUT", ms(CHAPTERS_BOUNDS.TIMEOUT)),
    count(
      models,
      "Chapters' output tokens",
      "CHAPTERS_BOUNDS.MAX_OUTPUT_TOKENS",
      CHAPTERS_BOUNDS.MAX_OUTPUT_TOKENS,
    ),
    count(
      models,
      "Replay summary's output tokens",
      "REPLAY_FIT.SUMMARY_OUTPUT_TOKENS",
      REPLAY_FIT.SUMMARY_OUTPUT_TOKENS,
    ),
  ];
}

function sectionsOf(text: string): AdminPromptSection[] {
  const sections: AdminPromptSection[] = [];

  let heading: string | null = null;
  let chars = 0;

  for (const line of text.split("\n")) {
    if (line.startsWith(HEADING_MARK)) {
      if (heading !== null || chars > 0) sections.push({ heading, chars });
      heading = line.slice(HEADING_MARK.length).trim();
      chars = 0;
    }

    chars += line.length + 1;
  }

  sections.push({ heading, chars: Math.max(0, chars - 1) });

  return sections;
}

function prompt(label: string, source: string, text: string): AdminCatalogPrompt {
  return { label, source, chars: text.length, sections: sectionsOf(text), text };
}

function prompts(): AdminCatalogPrompt[] {
  const instructions = Object.values(RUNNER_HARNESS).map((harness) =>
    prompt(
      harnessLabel(harness),
      "coderInstructions",
      coderInstructions(
        PLACEHOLDER_REPOSITORY,
        AGENT_BRIEF.DESCRIPTION,
        PLACEHOLDER_TASK,
        PLACEHOLDER_AGENT,
        PLACEHOLDER_STANDING,
        undefined,
        null,
        false,
        harness,
      ),
    ),
  );

  return [
    ...instructions,
    prompt(
      "Manager",
      "managerInstructions",
      managerInstructions(
        { name: PLACEHOLDER_MANAGER, repositories: [PLACEHOLDER_REPOSITORY] },
        true,
      ),
    ),
    prompt("Pull request chapters", "CHAPTERS_INSTRUCTIONS", CHAPTERS_INSTRUCTIONS),
    prompt("Chapters repair", "REPAIR_INSTRUCTIONS", REPAIR_INSTRUCTIONS),
  ];
}

function tools(): AdminCatalogTool[] {
  return [...TOOL_CATALOG.values()].map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: JSON.stringify(tool.inputSchema, null, SCHEMA_INDENT),
    definitionChars: tool.description.length + JSON.stringify(tool.inputSchema).length,
    loading: tool.alwaysLoad ? ADMIN_TOOL_LOADING.FIRST_TURN : ADMIN_TOOL_LOADING.SEARCH,
    gate: tool.gates?.join(", ") ?? null,
  }));
}

function turnPipelineOf(environment: string | undefined): AdminTurnPipeline {
  return environment !== undefined && QUEUED_ENVIRONMENTS.has(environment)
    ? ADMIN_TURN_PIPELINE.VERCEL_QUEUES
    : ADMIN_TURN_PIPELINE.IN_PROCESS;
}

export function buildAdminCatalog(now: number, environment: string | undefined): AdminCatalog {
  return {
    generatedAt: now,
    tools: tools(),
    prompts: prompts(),
    limits: serviceLimits(),
    pipeline: turnPipelineOf(environment),
  };
}

export interface AdminCatalogOptions {
  readCatalog: (now: number) => Effect.Effect<AdminCatalog>;
}

export function handleAdminCatalog(options: AdminCatalogOptions): Effect.Effect<AdminCatalog> {
  return Effect.flatMap(Clock.currentTimeMillis, options.readCatalog);
}
