import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type ManagerActiveAutomation,
  type ManagerActiveTask,
  type ManagerOpenAsk,
  type ManagerWakeup,
  readManagerActiveAutomations,
  readManagerActiveTasks,
  readManagerOpenAsks,
  readManagerWakeup,
} from "@repo/database/models/manager-working-state";
import { AUTOMATION_TRIGGER, scheduleRunsOnce } from "@repo/features/automation-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { taskKey } from "@repo/features/workspace-key";
import { cutText } from "@repo/wire";
import { Effect, Option } from "effect";
import { agentViewer, viewerDb } from "../answer-reach.js";
import { workspaceNamingOf, writtenMention } from "../written-mentions.js";

export const WORKING_STATE = { ASKS: 10, TASKS: 15, AUTOMATIONS: 10, WORDS_CHARS: 100 } as const;

const WORKING_STATE_LEAD =
  "Your context was just compacted. This is your open work read live as this turn opens, handed to you as data; where your summary disagrees, this is newer.";

type Naming = Effect.Success<ReturnType<typeof workspaceNamingOf>>;

function shortWords(text: string): string {
  return cutText(text.replace(/\s+/gu, " ").trim(), WORKING_STATE.WORDS_CHARS);
}

function askLine(ask: ManagerOpenAsk): string {
  const message = ask.chatId === null ? "" : ` · message_id ${ask.chatId}`;
  const waitsOn = ask.waitsOnName === null ? "" : ` · waits on ${shortWords(ask.waitsOnName)}`;

  return `${JSON.stringify(shortWords(ask.title))}${message}${waitsOn} · asked ${ask.postedAt.toISOString()}`;
}

function taskLine(task: ManagerActiveTask, { step, name }: Naming): string {
  const mention = writtenMention(
    { kind: MENTION_KIND.TASK, taskId: task.id },
    shortWords(task.name),
    step,
  );

  return `${task.status} · ${taskKey(name, task.number)} · ${mention}`;
}

function triggerWords({ trigger, nextRunAt }: ManagerActiveAutomation): string {
  if (trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE) return `on ${trigger.kind}`;

  const when = scheduleRunsOnce(trigger) ? `once at ${trigger.at}` : `cron ${trigger.cron}`;
  const next = nextRunAt === null ? "" : ` · next ${nextRunAt.toISOString()}`;

  return `${when} (${trigger.timezone})${next}`;
}

function automationLine(automation: ManagerActiveAutomation): string {
  return `automation ${JSON.stringify(shortWords(automation.name))} · id ${automation.id} · ${triggerWords(automation)}`;
}

function wakeupLine({ at, state }: ManagerWakeup): string {
  return `wakeup at ${at.toISOString()} · ${JSON.stringify(shortWords(state.prompt))}`;
}

function section(heading: string, lines: readonly string[], total: number): readonly string[] {
  if (lines.length === 0) return [];
  const more = total - lines.length;

  return [
    `${heading}:`,
    ...lines.map((line) => `- ${line.replaceAll("<", "&lt;")}`),
    ...(more > 0 ? [`- ${more} more, not shown`] : []),
  ];
}

export function managerWorkingState(
  manager: Agent,
  now: number,
): Effect.Effect<string | undefined, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const db = yield* viewerDb(agentViewer(manager));
    const managerId = manager.id;

    const [asks, tasks, automations, booked, naming] = yield* Effect.all(
      [
        readManagerOpenAsks(db, { managerId, limit: WORKING_STATE.ASKS }),
        readManagerActiveTasks(db, { managerId, limit: WORKING_STATE.TASKS }),
        readManagerActiveAutomations(db, { managerId, limit: WORKING_STATE.AUTOMATIONS }),
        readManagerWakeup(db, { managerId, dueSince: new Date(now) }),
        workspaceNamingOf(manager.userId, manager.organizationId),
      ],
      { concurrency: "unbounded" },
    );

    const wakeups = Option.toArray(booked);

    const lines = [
      ...section("Open asks", asks.map(askLine), asks[0]?.total ?? 0),
      ...section(
        "Active tasks",
        tasks.map((task) => taskLine(task, naming)),
        tasks[0]?.total ?? 0,
      ),
      ...section(
        "Active schedules",
        [...wakeups.map(wakeupLine), ...automations.map(automationLine)],
        wakeups.length + (automations[0]?.total ?? 0),
      ),
    ];

    if (lines.length === 0) return undefined;

    return ["<working-state>", WORKING_STATE_LEAD, ...lines, "</working-state>"].join("\n");
  });
}
