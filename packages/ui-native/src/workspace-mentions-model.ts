import type { ListedAgent } from "@repo/features/agent-wire";
import { automationTriggerText } from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import type { InboxRow } from "@repo/features/inbox-digest";
import { inboxLineKind } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { machineOnlineWords, machineWhose } from "@repo/features/machine-card-model";
import { machineName } from "@repo/features/machine-name";
import { readerLast } from "@repo/features/member-order";
import { MENTION_FROM } from "@repo/features/mention-kind";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import {
  agentCandidate,
  automationCandidate,
  MENTION_OFFER_KIND,
  type MentionCandidate,
  type MentionOfferFrom,
  personCandidate,
  taskCandidate,
  threadCandidate,
} from "@repo/features/mention-offer";
import { mentionedAgentNames } from "@repo/features/model-label";
import type { CatalogModel } from "@repo/features/models-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { taskKey } from "@repo/features/workspace-key";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import {
  automationChipMark,
  CHIP_MARK,
  type ChipMark,
  machineChipMark,
} from "./chip-mark-model.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import type {
  SharedAgentMention,
  SharedThreadMention,
  WorkspaceMentions,
} from "./mention-source-model.js";

export interface MentionMember {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly you: boolean;
}

export interface WorkspaceMentionReads {
  readonly workspaceId: string;
  readonly step: string;
  readonly workspaceName: string | undefined;
  readonly members: readonly MentionMember[];
  readonly agents: readonly ListedAgent[];
  readonly tasks: readonly TaskSummary[];
  readonly threads: Readonly<Record<string, readonly InboxRow[]>> | undefined;
  readonly automations: readonly AutomationSummary[] | undefined;
  readonly machines: readonly WorkspaceMachine[] | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly personalNames: boolean;
  readonly now: number;
}

export interface WorkspaceMentionsRead {
  readonly rows: WorkspaceMentions;
  readonly named: ReadonlyMap<string, LinkDestination>;
  readonly marks: ReadonlyMap<string, ChipMark>;
  readonly heard: ReadonlyMap<string, string>;
  readonly tasks: ReadonlyMap<string, TaskSummary>;
  readonly agentNames: ReadonlyMap<string, string>;
  readonly workspaceName: string | undefined;
}

interface KeptTask {
  readonly name: string;
  readonly number: number | undefined;
  readonly row: MentionCandidate;
}

interface KeptAgent {
  readonly name: string;
  readonly role: string | undefined;
  readonly detail: string | undefined;
  readonly row: SharedAgentMention;
}

interface KeptRows {
  readonly step: string;
  readonly workspaceName: string | undefined;
  readonly tasks: ReadonlyMap<string, KeptTask>;
  readonly agents: WeakMap<ListedAgent, KeptAgent>;
}

interface BuiltMentions {
  readonly read: WorkspaceMentionsRead;
  readonly kept: KeptRows;
}

const ROW_DESTINATION = {
  [MENTION_OFFER_KIND.AGENT]: (agentId: string) => ({ kind: LINK_DESTINATION.AGENT, agentId }),
  [MENTION_OFFER_KIND.TASK]: (taskId: string) => ({ kind: LINK_DESTINATION.TASK, taskId }),
  [MENTION_OFFER_KIND.PERSON]: (userId: string) => ({ kind: LINK_DESTINATION.PERSON, userId }),
} as const;

function namedOf(rows: readonly MentionCandidate[]): ReadonlyMap<string, LinkDestination> {
  return new Map(
    rows.flatMap((row): [string, LinkDestination][] =>
      row.kind === MENTION_OFFER_KIND.AGENT ||
      row.kind === MENTION_OFFER_KIND.TASK ||
      row.kind === MENTION_OFFER_KIND.PERSON
        ? [[row.target, ROW_DESTINATION[row.kind](row.id)]]
        : [],
    ),
  );
}

function keptFor(
  kept: KeptRows | undefined,
  step: string,
  workspaceName: string | undefined,
): KeptRows | undefined {
  return kept !== undefined && kept.step === step && kept.workspaceName === workspaceName
    ? kept
    : undefined;
}

function mentionsOf(reads: WorkspaceMentionReads, earlier: KeptRows | undefined): BuiltMentions {
  const { workspaceId, step, workspaceName } = reads;
  const reused = keptFor(earlier, step, workspaceName);
  const marks = new Map<string, ChipMark>();

  const ownTasks = reads.tasks.filter((task) => task.workspaceId === workspaceId);
  const tasks = new Map(ownTasks.map((task) => [task.id, task]));

  const ownAgents = reads.agents.filter(
    (agent) => agent.workspaceId === workspaceId && agent.archivedAt === undefined,
  );

  const agentNames = new Map(
    ownAgents.map((agent) => [
      agent.id,
      mentionedAgentNames(agent, reads.personalNames, reads.models).name,
    ]),
  );

  const keptAgents = reused?.agents ?? new WeakMap<ListedAgent, KeptAgent>();

  const agents = ownAgents.map((agent): SharedAgentMention => {
    const { name, role } = mentionedAgentNames(agent, reads.personalNames, reads.models);
    const detail = agent.taskId === null ? undefined : tasks.get(agent.taskId)?.name;
    const known = keptAgents.get(agent);

    if (known?.name === name && known.role === role && known.detail === detail) return known.row;

    const row: SharedAgentMention = {
      ...agentCandidate({ id: agent.id, name, role, detail }, step),
      taskId: agent.taskId ?? undefined,
      archived: false,
      summary: agent,
    };

    keptAgents.set(agent, { name, role, detail, row });

    return row;
  });

  const keptTasks = new Map<string, KeptTask>();

  const taskRows = ownTasks.map((task) => {
    const known = reused?.tasks.get(task.id);

    const row =
      known !== undefined && known.name === task.name && known.number === task.number
        ? known.row
        : taskCandidate(
            task,
            workspaceName === undefined || task.number === undefined
              ? undefined
              : taskKey(workspaceName, task.number),
            step,
          );

    keptTasks.set(task.id, { name: task.name, number: task.number, row });

    return row;
  });

  const threads = Object.entries(reads.threads ?? {})
    .flatMap(([holderTaskId, items]) => {
      const holder = tasks.get(holderTaskId)?.name;

      return holder === undefined ? [] : items.map((item) => ({ item, holder, holderTaskId }));
    })
    .map(({ item, holder, holderTaskId }): SharedThreadMention => {
      const row = threadCandidate(item, holder, step);
      const look = INBOX_LINE_LOOK[inboxLineKind(item)];

      if (look !== undefined) {
        marks.set(row.target, { kind: CHIP_MARK.GLYPH, glyph: look.symbol, tone: look.tone });
      }

      return { ...row, holderTaskId, updatedAt: item.updatedAt };
    });

  const people = readerLast(reads.members, reads.members.find((member) => member.you)?.userId).map(
    (member) => personCandidate(member, member.you, step),
  );

  const unread: readonly [MentionOfferFrom, boolean][] = [
    [MENTION_FROM.AUTOMATIONS, reads.automations === undefined],
    [MENTION_FROM.MACHINES, reads.machines === undefined],
  ];

  const automations = (reads.automations ?? []).map((automation) => {
    const row = automationCandidate(
      automation,
      automationTriggerText(automation.trigger, automation.repositories ?? [], reads.now),
      step,
    );

    marks.set(row.target, automationChipMark(automation));

    return row;
  });

  const heard = new Map<string, string>();

  const listed = (reads.machines ?? []).map(({ id, name }) => ({ deviceId: id, name }));

  const machines = (reads.machines ?? []).map((machine) => {
    const owner = reads.members.find((member) => member.userId === machine.userId);

    const target = encodeMention(
      { kind: MENTION_KIND.MACHINE, machineId: machine.id },
      { workspace: step, repository: null },
    );

    marks.set(target, machineChipMark(machine));
    heard.set(
      target,
      `${machineWhose(machine, { isThis: false, yours: owner?.you === true, owner: owner?.name })}, ${machineOnlineWords(machine.online)}`,
    );

    const twinned = listed.some(
      ({ deviceId, name }) => deviceId !== machine.id && name === machine.name,
    );

    return {
      id: machine.id,
      name: machineName(
        {
          deviceId: machine.id,
          name: machine.name,
          owner: twinned && owner?.you === false ? owner : undefined,
        },
        listed,
        undefined,
      ),
      written: machine.name,
      ownerId: machine.userId,
      terms: [machine.name, owner?.name, DEVICE_PLATFORM_NAME[machine.platform]].filter(
        (term) => term !== undefined,
      ),
    };
  });

  const rows: WorkspaceMentions = {
    workspaceId,
    step,
    agents,
    tasks: taskRows,
    people,
    threads,
    automations,
    machines,
    readerId: reads.members.find((member) => member.you)?.userId,
    pending: new Set(unread.flatMap(([from, waits]) => (waits ? [from] : []))),
  };

  return {
    read: {
      rows,
      named: namedOf([...agents, ...taskRows, ...people]),
      marks,
      heard,
      tasks,
      agentNames,
      workspaceName,
    },
    kept: { step, workspaceName, tasks: keptTasks, agents: keptAgents },
  };
}

export function workspaceMentionsBuilder(): (
  reads: WorkspaceMentionReads,
) => WorkspaceMentionsRead {
  let kept: KeptRows | undefined;

  return (reads) => {
    const built = mentionsOf(reads, kept);
    kept = built.kept;

    return built.read;
  };
}
